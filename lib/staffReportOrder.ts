/**
 * Record a Quantemo report purchase for an existing EmoSpace round so
 * "Send to Quantemo" has a paid order to deliver against.
 *
 * The Shop purchase path is left untouched. This writes the same Quantemo
 * rows a Shop buy would (unpaid order → DC grant → DC debit → paid →
 * "Preparing…" report), with two deliberate differences:
 *
 *   * referrer_id is always NULL, so fn_mark_order_paid's commission step
 *     has nobody to pay.
 *   * the EmoSpace report_purchases row is written BEFORE the order is
 *     marked paid, so the paid-order sync / "Add to EmoSpace" check sees
 *     the order as already imported and does not open a duplicate round.
 *
 * Every write uses a fixed idempotency key, so a retry or a double click
 * continues the same order instead of creating a second one.
 *
 * The store is injected so the node:test file can run this without a
 * database.
 */

import {
  STAFF_REPORT_PRODUCTS,
  UNLINKED_CLIENT_MESSAGE,
  isStaffReportSku,
  isStaffRequestId,
  staffCreditIdempotencyKey,
  staffDebitIdempotencyKey,
  staffOrderIdempotencyKey,
  staffOrderKeyPrefix,
  staffPaymentRef,
  staffReportLabel,
  staffReportSlug,
} from "./staffReportCatalog.ts";

export type StaffReportProduct = {
  id: number;
  sku: string;
  name: string;
  priceRm: number;
  category: string | null;
  tier: string;
  variant: string;
  isActive: boolean;
};

export type StaffReportBuyer = {
  id: number;
  uuid: string;
  firstName: string | null;
  lastName: string | null;
  referrerId: number | null;
};

export type StaffReportOrder = {
  id: number;
  buyerId: number;
  productId: number;
  status: string;
  amountRm: number;
  referrerId: number | null;
  idempotencyKey: string | null;
  subjectProfileId: number | null;
};

export type StaffReportAssessment = {
  id: bigint;
  customerId: string;
  quantemoOrderId: number | null;
  client: {
    id: bigint;
    quantemoUuid: string | null;
    subjectProfileId: number | null;
  } | null;
};

export type StaffLedgerInsert = {
  walletId: number;
  entryType: string;
  amount: number;
  status: "cleared";
  refType: string;
  refId: number;
  idempotencyKey: string;
};

export type StaffReportInsert = {
  userId: number;
  productId: number;
  productName: string;
  tier: string;
  variant: string;
  orderId: number;
  subjectProfileId: number | null;
};

export type StaffPendingOrderInsert = {
  buyerId: number;
  productId: number;
  productName: string;
  amountRm: number;
  referrerId: null;
  idempotencyKey: string;
  subjectProfileId: number | null;
};

export type StaffReportStore = {
  getAssessment(id: bigint): Promise<StaffReportAssessment | null>;
  findPurchaseByOrderId(orderId: number): Promise<{ assessmentId: bigint } | null>;
  createPurchase(input: {
    assessmentId: bigint;
    orderId: number;
    productId: number;
    slug: string;
  }): Promise<"created" | "exists">;
  fillAssessmentOrderId(assessmentId: bigint, orderId: number): Promise<void>;

  getBuyerByUuid(uuid: string): Promise<StaffReportBuyer | null>;
  getProductBySku(sku: string): Promise<StaffReportProduct | null>;
  familyMemberBelongsTo(profileId: number, buyerId: number): Promise<boolean>;

  findOrdersByKeyPrefix(prefix: string): Promise<StaffReportOrder[]>;
  findOrderByKey(key: string): Promise<StaffReportOrder | null>;
  insertPendingOrder(input: StaffPendingOrderInsert): Promise<StaffReportOrder>;
  getOrder(id: number): Promise<StaffReportOrder | null>;
  setOrderSubject(orderId: number, subjectProfileId: number): Promise<void>;

  getDcWalletId(userId: number): Promise<number>;
  findLedgerByKey(key: string): Promise<boolean>;
  insertLedgerIgnoreDuplicate(row: StaffLedgerInsert): Promise<void>;

  markOrderPaid(orderId: number, paymentRef: string): Promise<void>;
  findReportByOrderId(orderId: number): Promise<{ id: number } | null>;
  insertPlaceholderReport(row: StaffReportInsert): Promise<{ id: number }>;
  setReportSubject(reportId: number, subjectProfileId: number): Promise<void>;
};

export type RecordStaffReportInput = {
  assessmentId: string;
  sku: string;
  requestId: string;
  staffUserId?: number | null;
};

export type RecordStaffReportResult =
  | {
      ok: true;
      orderId: number;
      assessmentId: string;
      sku: string;
      slug: string;
      priceRm: number;
      clientName: string;
      alreadyRecorded: boolean;
    }
  | { ok: false; status: number; error: string };

function fail(status: number, error: string): RecordStaffReportResult {
  return { ok: false, status, error };
}

function isUniqueConflict(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const message = err instanceof Error ? err.message : String(err);
  return code === "23505" || /duplicate|unique/i.test(message);
}

async function orderIsComplete(store: StaffReportStore, order: StaffReportOrder, assessmentId: bigint): Promise<boolean> {
  if (order.status !== "paid") return false;
  const purchase = await store.findPurchaseByOrderId(order.id);
  if (!purchase || purchase.assessmentId !== assessmentId) return false;
  if (order.amountRm > 0) {
    const credited = await store.findLedgerByKey(staffCreditIdempotencyKey(order.id));
    const debited = await store.findLedgerByKey(staffDebitIdempotencyKey(order.id));
    if (!credited || !debited) return false;
  }
  const report = await store.findReportByOrderId(order.id);
  return report !== null;
}

async function findOrCreateOrder(
  store: StaffReportStore,
  args: {
    assessmentId: string;
    product: StaffReportProduct;
    buyer: StaffReportBuyer;
    requestId: string;
    subjectProfileId: number | null;
  },
): Promise<StaffReportOrder> {
  const prefix = staffOrderKeyPrefix(args.assessmentId, args.product.id);
  const requestKey = staffOrderIdempotencyKey(args.assessmentId, args.product.id, args.requestId);

  const existingForRequest = await store.findOrderByKey(requestKey);
  if (existingForRequest) return existingForRequest;

  // A previous confirmation that failed halfway is resumed, even if staff
  // reopened the window and minted a new requestId. Without this, a retry
  // after a dropped response would open a second unpaid order.
  const prior = await store.findOrdersByKeyPrefix(prefix);
  for (const order of prior) {
    if (order.buyerId !== args.buyer.id) continue;
    const complete = await orderIsComplete(store, order, BigInt(args.assessmentId));
    if (!complete) return order;
  }

  try {
    return await store.insertPendingOrder({
      buyerId: args.buyer.id,
      productId: args.product.id,
      productName: args.product.name,
      amountRm: args.product.priceRm,
      referrerId: null,
      idempotencyKey: requestKey,
      subjectProfileId: args.subjectProfileId,
    });
  } catch (err) {
    if (!isUniqueConflict(err)) throw err;
    const raced = await store.findOrderByKey(requestKey);
    if (raced) return raced;
    throw err;
  }
}

/**
 * Record one report against an existing round. Safe to call twice with the
 * same requestId: the second call finds the first order and finishes any
 * step that did not land.
 */
export async function recordStaffReport(
  store: StaffReportStore,
  input: RecordStaffReportInput,
): Promise<RecordStaffReportResult> {
  if (!isStaffReportSku(input.sku)) {
    return fail(400, "Choose a report type: EmoWave Lite, Full, Career, Relationship, or Financial.");
  }
  if (!isStaffRequestId(input.requestId)) {
    return fail(400, "This recording request is missing its retry key. Close the window and try again.");
  }

  let assessmentId: bigint;
  try {
    assessmentId = BigInt(input.assessmentId);
  } catch {
    return fail(400, "assessmentId must be a number.");
  }

  const assessment = await store.getAssessment(assessmentId);
  if (!assessment) return fail(404, "That round was not found.");
  if (!assessment.client) return fail(422, "This round is not attached to a client.");

  const quantemoUuid = assessment.client.quantemoUuid?.trim() || null;
  if (!quantemoUuid) return fail(422, UNLINKED_CLIENT_MESSAGE);

  const buyer = await store.getBuyerByUuid(quantemoUuid);
  if (!buyer) {
    return fail(422, "This client's Quantemo account could not be found. Link them again, then retry.");
  }

  const sku = input.sku.trim().toUpperCase();
  const product = await store.getProductBySku(sku);
  if (!product || !isStaffReportSku(product.sku)) {
    return fail(422, `The ${staffReportLabel(sku)} product is not in the Quantemo catalogue.`);
  }
  if (!product.isActive) {
    return fail(422, `${staffReportLabel(sku)} is not currently on sale in Quantemo.`);
  }
  if (product.category === "other") {
    return fail(422, `${staffReportLabel(sku)} is not a report product.`);
  }
  if (!Number.isFinite(product.priceRm) || product.priceRm < 0) {
    return fail(422, `The ${staffReportLabel(sku)} price could not be read from Quantemo.`);
  }

  const subjectProfileId = assessment.client.subjectProfileId;
  if (subjectProfileId != null) {
    const owned = await store.familyMemberBelongsTo(subjectProfileId, buyer.id);
    if (!owned) {
      return fail(422, "This family member is not on the linked Quantemo account.");
    }
  }

  const slug = staffReportSlug(product.sku);
  const clientName = assessment.customerId;

  let order: StaffReportOrder;
  try {
    order = await findOrCreateOrder(store, {
      assessmentId: assessment.id.toString(),
      product,
      buyer,
      requestId: input.requestId,
      subjectProfileId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return fail(502, `Could not create the Quantemo order: ${message}`);
  }

  if (order.buyerId !== buyer.id || order.productId !== product.id) {
    return fail(409, "That retry key already belongs to a different order. Close the window and try again.");
  }
  if (order.referrerId != null) {
    return fail(500, "The staff order was saved with a referrer. Nothing further was charged. Ask a developer to check this order.");
  }

  const alreadyComplete = await orderIsComplete(store, order, assessment.id);
  if (alreadyComplete) {
    return {
      ok: true,
      orderId: order.id,
      assessmentId: assessment.id.toString(),
      sku: product.sku,
      slug,
      priceRm: product.priceRm,
      clientName,
      alreadyRecorded: true,
    };
  }

  try {
    if (subjectProfileId != null && order.subjectProfileId !== subjectProfileId) {
      await store.setOrderSubject(order.id, subjectProfileId);
    }

    // Link BEFORE marking paid. The automatic paid-order pull and the
    // "Add to EmoSpace" list both skip an order that already has a
    // report_purchases row, which is what stops a duplicate round.
    const existingPurchase = await store.findPurchaseByOrderId(order.id);
    if (existingPurchase && existingPurchase.assessmentId !== assessment.id) {
      return fail(409, `Order ${order.id} is already linked to a different round.`);
    }
    if (!existingPurchase) {
      await store.createPurchase({
        assessmentId: assessment.id,
        orderId: order.id,
        productId: product.id,
        slug,
      });
    }
    await store.fillAssessmentOrderId(assessment.id, order.id);

    if (product.priceRm > 0) {
      const walletId = await store.getDcWalletId(buyer.id);
      const staffRef = input.staffUserId && input.staffUserId > 0 ? input.staffUserId : order.id;
      await store.insertLedgerIgnoreDuplicate({
        walletId,
        entryType: "admin_grant",
        amount: product.priceRm,
        status: "cleared",
        refType: "admin_grant",
        refId: staffRef,
        idempotencyKey: staffCreditIdempotencyKey(order.id),
      });
      await store.insertLedgerIgnoreDuplicate({
        walletId,
        entryType: "report_purchase",
        amount: -product.priceRm,
        status: "cleared",
        refType: "order",
        refId: order.id,
        idempotencyKey: staffDebitIdempotencyKey(order.id),
      });
    }

    const latest = (await store.getOrder(order.id)) ?? order;
    if (latest.status !== "paid") {
      await store.markOrderPaid(order.id, staffPaymentRef(order.id));
    }

    let report = await store.findReportByOrderId(order.id);
    if (!report) {
      report = await store.insertPlaceholderReport({
        userId: buyer.id,
        productId: product.id,
        productName: product.name,
        tier: product.tier,
        variant: product.variant,
        orderId: order.id,
        subjectProfileId,
      });
    }
    if (subjectProfileId != null) {
      await store.setReportSubject(report.id, subjectProfileId);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return fail(
      502,
      `Recording the report did not finish: ${message} Click Record report again — it will continue from where it stopped and will not create a second order.`,
    );
  }

  const paid = await store.getOrder(order.id);
  if (!paid || paid.status !== "paid") {
    return fail(502, "The order was created but could not be marked paid. Click Record report again to retry.");
  }

  return {
    ok: true,
    orderId: order.id,
    assessmentId: assessment.id.toString(),
    sku: product.sku,
    slug,
    priceRm: product.priceRm,
    clientName,
    alreadyRecorded: false,
  };
}

export async function listStaffReportProducts(
  store: Pick<StaffReportStore, "getProductBySku">,
): Promise<{ sku: string; label: string; name: string; priceRm: number; available: boolean }[]> {
  const rows = [];
  for (const item of STAFF_REPORT_PRODUCTS) {
    const product = await store.getProductBySku(item.sku);
    rows.push({
      sku: item.sku,
      label: item.label,
      name: product?.name ?? item.label,
      priceRm: product?.priceRm ?? 0,
      available: Boolean(product?.isActive && product.category !== "other"),
    });
  }
  return rows;
}
