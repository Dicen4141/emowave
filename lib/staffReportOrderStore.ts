import { createClient } from "@supabase/supabase-js";
import { prisma } from "./db";
import type {
  StaffLedgerInsert,
  StaffPendingOrderInsert,
  StaffReportAssessment,
  StaffReportBuyer,
  StaffReportInsert,
  StaffReportOrder,
  StaffReportProduct,
  StaffReportStore,
} from "./staffReportOrder";

/**
 * Live Quantemo + EmoSpace adapter for recordStaffReport.
 *
 * Uses the same service-role connection as the rest of EmoSpace
 * (QUANTEMO_SUPABASE_SERVICE_KEY). Tests inject an in-memory store instead
 * of this module, so they never open a database connection.
 */

type QuantemoDb = {
  public: {
    Tables: {
      users: {
        Row: {
          id: number;
          uuid: string | null;
          first_name: string | null;
          last_name: string | null;
          referrer_id: number | null;
          email: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      products: {
        Row: {
          id: number;
          sku: string | null;
          name: string;
          price_rm: number | string;
          category: string | null;
          tier: string;
          variant: string;
          is_active: boolean | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      orders: {
        Row: {
          id: number;
          buyer_id: number;
          product_id: number;
          status: string;
          amount_rm: number | string;
          referrer_id: number | null;
          idempotency_key: string | null;
          subject_profile_id: number | null;
        };
        Insert: {
          buyer_id: number;
          product_id: number;
          product_name: string;
          amount_rm: number;
          status: "pending";
          referrer_id: null;
          idempotency_key: string;
          subject_profile_id?: number | null;
        };
        Update: { subject_profile_id?: number | null };
        Relationships: [];
      };
      user_family_members: {
        Row: { id: number; user_id: number };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      wallet_ledger: {
        Row: { id: number; idempotency_key: string | null };
        Insert: {
          wallet_id: number;
          entry_type: string;
          amount: number;
          status: "cleared";
          ref_type: string;
          ref_id: number;
          idempotency_key: string;
        };
        Update: never;
        Relationships: [];
      };
      reports: {
        Row: { id: number; order_id: number | null; subject_profile_id?: number | null };
        Insert: {
          user_id: number;
          product_id: number;
          product_name: string;
          tier: string;
          variant: string;
          birthday: null;
          ic_number: null;
          order_id: number;
          subject_profile_id?: number | null;
        };
        Update: { subject_profile_id?: number | null };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      fn_get_wallet: { Args: { p_user_id: number; p_kind: "DC" }; Returns: number };
      fn_mark_order_paid: { Args: { p_order_id: number; p_payment_ref: string }; Returns: unknown };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let cached: ReturnType<typeof createClient<QuantemoDb>> | null = null;
function quantemo() {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.QUANTEMO_SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or QUANTEMO_SUPABASE_SERVICE_KEY.");
  cached = createClient<QuantemoDb>(url, key, { auth: { persistSession: false } });
  return cached;
}

function asNumber(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function mapOrder(row: QuantemoDb["public"]["Tables"]["orders"]["Row"]): StaffReportOrder {
  return {
    id: row.id,
    buyerId: row.buyer_id,
    productId: row.product_id,
    status: row.status,
    amountRm: asNumber(row.amount_rm),
    referrerId: row.referrer_id,
    idempotencyKey: row.idempotency_key,
    subjectProfileId: row.subject_profile_id ?? null,
  };
}

function throwIf(error: { message: string; code?: string } | null, fallback: string): void {
  if (!error) return;
  const err = new Error(error.message || fallback) as Error & { code?: string };
  err.code = error.code;
  throw err;
}

const ORDER_COLUMNS = "id, buyer_id, product_id, status, amount_rm, referrer_id, idempotency_key, subject_profile_id";

export function createLiveStaffReportStore(): StaffReportStore {
  return {
    async getAssessment(id) {
      const row = await prisma.assessment.findUnique({
        where: { id },
        select: {
          id: true,
          customerId: true,
          quantemoOrderId: true,
          client: { select: { id: true, quantemoUuid: true, subjectProfileId: true } },
        },
      });
      if (!row) return null;
      const assessment: StaffReportAssessment = {
        id: row.id,
        customerId: row.customerId,
        quantemoOrderId: row.quantemoOrderId,
        client: row.client
          ? {
              id: row.client.id,
              quantemoUuid: row.client.quantemoUuid,
              subjectProfileId: row.client.subjectProfileId,
            }
          : null,
      };
      return assessment;
    },

    async findPurchaseByOrderId(orderId) {
      const row = await prisma.reportPurchase.findUnique({
        where: { quantemoOrderId: orderId },
        select: { assessmentId: true },
      });
      return row ? { assessmentId: row.assessmentId } : null;
    },

    async createPurchase(input) {
      try {
        await prisma.reportPurchase.create({
          data: {
            assessmentId: input.assessmentId,
            quantemoOrderId: input.orderId,
            quantemoProductId: input.productId,
            slug: input.slug,
          },
        });
        return "created";
      } catch (err) {
        const code = err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "";
        if (code === "P2002") return "exists";
        throw err;
      }
    },

    async fillAssessmentOrderId(assessmentId, orderId) {
      await prisma.assessment.updateMany({
        where: { id: assessmentId, quantemoOrderId: null },
        data: { quantemoOrderId: orderId },
      });
    },

    async getBuyerByUuid(uuid) {
      const { data, error } = await quantemo()
        .from("users")
        .select("id, uuid, first_name, last_name, referrer_id")
        .eq("uuid", uuid)
        .maybeSingle();
      throwIf(error, "Could not read the Quantemo account.");
      if (!data?.uuid) return null;
      const buyer: StaffReportBuyer = {
        id: data.id,
        uuid: data.uuid,
        firstName: data.first_name,
        lastName: data.last_name,
        referrerId: data.referrer_id,
      };
      return buyer;
    },

    async getProductBySku(sku) {
      const wanted = sku.trim().toUpperCase();
      const { data, error } = await quantemo()
        .from("products")
        .select("id, sku, name, price_rm, category, tier, variant, is_active")
        .eq("sku", wanted)
        .maybeSingle();
      throwIf(error, "Could not read the Quantemo product.");
      let row = data;
      if (!row?.sku) {
        const listed = await quantemo()
          .from("products")
          .select("id, sku, name, price_rm, category, tier, variant, is_active");
        throwIf(listed.error, "Could not read the Quantemo product.");
        row =
          ((listed.data ?? []) as QuantemoDb["public"]["Tables"]["products"]["Row"][]).find(
            (p) => (p.sku ?? "").trim().toUpperCase() === wanted,
          ) ?? null;
      }
      if (!row?.sku) return null;
      const dataRow = row;
      const product: StaffReportProduct = {
        id: dataRow.id,
        sku: dataRow.sku ?? wanted,
        name: dataRow.name,
        priceRm: asNumber(dataRow.price_rm),
        category: dataRow.category,
        tier: dataRow.tier,
        variant: dataRow.variant,
        isActive: dataRow.is_active !== false,
      };
      return product;
    },

    async familyMemberBelongsTo(profileId, buyerId) {
      const { data, error } = await quantemo()
        .from("user_family_members")
        .select("id, user_id")
        .eq("id", profileId)
        .eq("user_id", buyerId)
        .maybeSingle();
      throwIf(error, "Could not read the family member profile.");
      return Boolean(data);
    },

    async findOrdersByKeyPrefix(prefix) {
      const { data, error } = await quantemo()
        .from("orders")
        .select(ORDER_COLUMNS)
        .like("idempotency_key", `${prefix}%`)
        .order("id", { ascending: true });
      throwIf(error, "Could not look up an earlier staff order.");
      return ((data ?? []) as QuantemoDb["public"]["Tables"]["orders"]["Row"][]).map(mapOrder);
    },

    async findOrderByKey(key) {
      const { data, error } = await quantemo().from("orders").select(ORDER_COLUMNS).eq("idempotency_key", key).maybeSingle();
      throwIf(error, "Could not look up the staff order.");
      return data ? mapOrder(data as QuantemoDb["public"]["Tables"]["orders"]["Row"]) : null;
    },

    async insertPendingOrder(input: StaffPendingOrderInsert) {
      const row: QuantemoDb["public"]["Tables"]["orders"]["Insert"] = {
        buyer_id: input.buyerId,
        product_id: input.productId,
        product_name: input.productName,
        amount_rm: input.amountRm,
        status: "pending",
        referrer_id: null,
        idempotency_key: input.idempotencyKey,
      };
      if (input.subjectProfileId != null) row.subject_profile_id = input.subjectProfileId;
      const { data, error } = await quantemo().from("orders").insert(row).select(ORDER_COLUMNS).single();
      throwIf(error, "Could not create the Quantemo order.");
      if (!data) throw new Error("Could not create the Quantemo order.");
      return mapOrder(data as QuantemoDb["public"]["Tables"]["orders"]["Row"]);
    },

    async getOrder(id) {
      const { data, error } = await quantemo().from("orders").select(ORDER_COLUMNS).eq("id", id).maybeSingle();
      throwIf(error, "Could not read the Quantemo order.");
      return data ? mapOrder(data as QuantemoDb["public"]["Tables"]["orders"]["Row"]) : null;
    },

    async setOrderSubject(orderId, subjectProfileId) {
      const { error } = await quantemo().from("orders").update({ subject_profile_id: subjectProfileId }).eq("id", orderId);
      throwIf(error, "Could not file the order under the family member.");
    },

    async getDcWalletId(userId) {
      const { data, error } = await quantemo().rpc("fn_get_wallet", { p_user_id: userId, p_kind: "DC" });
      throwIf(error, "Could not open the client's DC wallet.");
      const walletId = typeof data === "number" ? data : Number(data);
      if (!Number.isInteger(walletId) || walletId <= 0) throw new Error("Could not open the client's DC wallet.");
      return walletId;
    },

    async findLedgerByKey(key) {
      const { data, error } = await quantemo().from("wallet_ledger").select("id").eq("idempotency_key", key).maybeSingle();
      throwIf(error, "Could not read the wallet ledger.");
      return Boolean(data);
    },

    async insertLedgerIgnoreDuplicate(row: StaffLedgerInsert) {
      const { error } = await quantemo()
        .from("wallet_ledger")
        .upsert(
          {
            wallet_id: row.walletId,
            entry_type: row.entryType,
            amount: row.amount,
            status: row.status,
            ref_type: row.refType,
            ref_id: row.refId,
            idempotency_key: row.idempotencyKey,
          },
          { onConflict: "idempotency_key", ignoreDuplicates: true },
        );
      throwIf(error, "Could not update the client's DC wallet.");
    },

    async markOrderPaid(orderId, paymentRef) {
      const { error } = await quantemo().rpc("fn_mark_order_paid", {
        p_order_id: orderId,
        p_payment_ref: paymentRef,
      });
      if (!error) return;
      // A retry after the first call already marked it paid must not fail
      // the rest of the recording (the Preparing… report row may still be missing).
      const { data } = await quantemo().from("orders").select("status").eq("id", orderId).maybeSingle();
      if ((data as { status?: string } | null)?.status === "paid") return;
      throwIf(error, "Could not mark the Quantemo order paid.");
    },

    async findReportByOrderId(orderId) {
      const { data, error } = await quantemo()
        .from("reports")
        .select("id")
        .eq("order_id", orderId)
        .is("payload", null)
        .limit(1)
        .maybeSingle();
      throwIf(error, "Could not read the Quantemo report row.");
      if (data) return { id: (data as { id: number }).id };
      // A delivered row also means the placeholder step already ran.
      const { data: anyRow, error: anyErr } = await quantemo()
        .from("reports")
        .select("id")
        .eq("order_id", orderId)
        .limit(1)
        .maybeSingle();
      throwIf(anyErr, "Could not read the Quantemo report row.");
      return anyRow ? { id: (anyRow as { id: number }).id } : null;
    },

    async insertPlaceholderReport(row: StaffReportInsert) {
      const insert: QuantemoDb["public"]["Tables"]["reports"]["Insert"] = {
        user_id: row.userId,
        product_id: row.productId,
        product_name: row.productName,
        tier: row.tier,
        variant: row.variant,
        birthday: null,
        ic_number: null,
        order_id: row.orderId,
      };
      if (row.subjectProfileId != null) insert.subject_profile_id = row.subjectProfileId;
      const { data, error } = await quantemo().from("reports").insert(insert).select("id").single();
      if (error && row.subjectProfileId != null && (error.code === "42703" || (error.message ?? "").includes("subject_profile_id"))) {
        const retry = await quantemo()
          .from("reports")
          .insert({
            user_id: row.userId,
            product_id: row.productId,
            product_name: row.productName,
            tier: row.tier,
            variant: row.variant,
            birthday: null,
            ic_number: null,
            order_id: row.orderId,
          })
          .select("id")
          .single();
        throwIf(retry.error, "Could not create the Preparing report row.");
        if (!retry.data) throw new Error("Could not create the Preparing report row.");
        return { id: (retry.data as { id: number }).id };
      }
      throwIf(error, "Could not create the Preparing report row.");
      if (!data) throw new Error("Could not create the Preparing report row.");
      return { id: (data as { id: number }).id };
    },

    async setReportSubject(reportId, subjectProfileId) {
      const { error } = await quantemo().from("reports").update({ subject_profile_id: subjectProfileId }).eq("id", reportId);
      if (error && (error.code === "42703" || (error.message ?? "").includes("subject_profile_id"))) return;
      throwIf(error, "Could not file the report under the family member.");
    },
  };
}

/** Quantemo users.id for the signed-in staff member, used as the grant's ref_id. */
export async function lookupStaffQuantemoUserId(email: string): Promise<number | null> {
  if (!email) return null;
  try {
    const { data, error } = await quantemo().from("users").select("id").eq("email", email).maybeSingle();
    if (error || !data) return null;
    return (data as { id: number }).id;
  } catch {
    return null;
  }
}
