import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  UNLINKED_CLIENT_MESSAGE,
  staffCreditIdempotencyKey,
  staffDebitIdempotencyKey,
  staffOrderIdempotencyKey,
} from "./staffReportCatalog.ts";
import {
  recordStaffReport,
  type StaffLedgerInsert,
  type StaffPendingOrderInsert,
  type StaffReportBuyer,
  type StaffReportInsert,
  type StaffReportOrder,
  type StaffReportProduct,
  type StaffReportStore,
} from "./staffReportOrder.ts";

const REQUEST_A = "11111111-1111-4111-8111-111111111111";
const REQUEST_B = "22222222-2222-4222-8222-222222222222";
const ACCOUNT_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

type Memory = {
  assessments: Map<string, { id: bigint; customerId: string; quantemoOrderId: number | null; client: { id: bigint; quantemoUuid: string | null; subjectProfileId: number | null } | null }>;
  buyers: StaffReportBuyer[];
  products: StaffReportProduct[];
  family: { id: number; userId: number }[];
  orders: StaffReportOrder[];
  purchases: { assessmentId: bigint; orderId: number; productId: number; slug: string }[];
  ledger: StaffLedgerInsert[];
  reports: (StaffReportInsert & { id: number })[];
  wallets: Map<number, number>;
  ops: string[];
  failOnce: { grant?: boolean; debit?: boolean; markPaid?: boolean; report?: boolean };
  nextOrderId: number;
  nextReportId: number;
};

function careerProduct(): StaffReportProduct {
  return {
    id: 44,
    sku: "EMOWAVE-CAREER",
    name: "EmoWave Career",
    priceRm: 199,
    category: "report",
    tier: "tier0",
    variant: "full",
    isActive: true,
  };
}

function makeMemory(overrides?: Partial<{ linked: boolean; family: boolean; referrerId: number | null }>): Memory {
  const linked = overrides?.linked ?? true;
  const family = overrides?.family ?? false;
  return {
    assessments: new Map([
      [
        "10",
        {
          id: 10n,
          customerId: family ? "Mrs Tan" : "Alex Tan",
          quantemoOrderId: null,
          client: {
            id: 3n,
            quantemoUuid: linked ? ACCOUNT_UUID : null,
            subjectProfileId: family ? 77 : null,
          },
        },
      ],
    ]),
    buyers: [
      {
        id: 5,
        uuid: ACCOUNT_UUID,
        firstName: "Alex",
        lastName: "Tan",
        referrerId: overrides?.referrerId === undefined ? 99 : overrides.referrerId,
      },
    ],
    products: [
      careerProduct(),
      { id: 41, sku: "EMOWAVE-OVERVIEW", name: "EmoWave Report", priceRm: 49, category: "report", tier: "tier0", variant: "full", isActive: true },
      { id: 42, sku: "EMOWAVE-FULL", name: "EmoWave Full", priceRm: 149, category: "report", tier: "tier0", variant: "full", isActive: true },
      { id: 43, sku: "EMOWAVE-RELATIONSHIP", name: "EmoWave Relationship", priceRm: 199, category: "report", tier: "tier0", variant: "full", isActive: true },
      { id: 45, sku: "EMOWAVE-FWM", name: "Financial Wealth Management Report", priceRm: 199, category: "report", tier: "tier0", variant: "full", isActive: true },
    ],
    family: family ? [{ id: 77, userId: 5 }] : [{ id: 70, userId: 5 }],
    orders: [],
    purchases: [],
    ledger: [],
    reports: [],
    wallets: new Map([[5, 500]]),
    ops: [],
    failOnce: {},
    nextOrderId: 800,
    nextReportId: 900,
  };
}

function memoryStore(mem: Memory): StaffReportStore {
  return {
    async getAssessment(id) {
      return mem.assessments.get(id.toString()) ?? null;
    },
    async findPurchaseByOrderId(orderId) {
      const row = mem.purchases.find((p) => p.orderId === orderId);
      return row ? { assessmentId: row.assessmentId } : null;
    },
    async createPurchase(input) {
      mem.ops.push(`link:${input.orderId}`);
      if (mem.purchases.some((p) => p.orderId === input.orderId)) return "exists";
      mem.purchases.push(input);
      return "created";
    },
    async fillAssessmentOrderId(assessmentId, orderId) {
      const row = mem.assessments.get(assessmentId.toString());
      if (row && row.quantemoOrderId == null) row.quantemoOrderId = orderId;
    },
    async getBuyerByUuid(uuid) {
      return mem.buyers.find((b) => b.uuid === uuid) ?? null;
    },
    async getProductBySku(sku) {
      return mem.products.find((p) => p.sku === sku) ?? null;
    },
    async familyMemberBelongsTo(profileId, buyerId) {
      return mem.family.some((f) => f.id === profileId && f.userId === buyerId);
    },
    async findOrdersByKeyPrefix(prefix) {
      return mem.orders.filter((o) => (o.idempotencyKey ?? "").startsWith(prefix));
    },
    async findOrderByKey(key) {
      return mem.orders.find((o) => o.idempotencyKey === key) ?? null;
    },
    async insertPendingOrder(input: StaffPendingOrderInsert) {
      mem.ops.push(`order:${input.idempotencyKey}:referrer=${input.referrerId}`);
      if (mem.orders.some((o) => o.idempotencyKey === input.idempotencyKey)) {
        const err = new Error("duplicate key value violates unique constraint") as Error & { code: string };
        err.code = "23505";
        throw err;
      }
      const order: StaffReportOrder = {
        id: mem.nextOrderId++,
        buyerId: input.buyerId,
        productId: input.productId,
        status: "pending",
        amountRm: input.amountRm,
        referrerId: input.referrerId,
        idempotencyKey: input.idempotencyKey,
        subjectProfileId: input.subjectProfileId,
      };
      mem.orders.push(order);
      return order;
    },
    async getOrder(id) {
      return mem.orders.find((o) => o.id === id) ?? null;
    },
    async setOrderSubject(orderId, subjectProfileId) {
      const order = mem.orders.find((o) => o.id === orderId);
      if (order) order.subjectProfileId = subjectProfileId;
    },
    async getDcWalletId(userId) {
      const id = mem.wallets.get(userId);
      if (!id) throw new Error("wallet missing");
      return id;
    },
    async findLedgerByKey(key) {
      return mem.ledger.some((row) => row.idempotencyKey === key);
    },
    async insertLedgerIgnoreDuplicate(row) {
      if (row.entryType === "admin_grant" && mem.failOnce.grant) {
        mem.failOnce.grant = false;
        throw new Error("simulated grant failure");
      }
      if (row.entryType === "report_purchase" && mem.failOnce.debit) {
        mem.failOnce.debit = false;
        throw new Error("simulated debit failure");
      }
      mem.ops.push(`ledger:${row.idempotencyKey}:${row.amount}`);
      if (mem.ledger.some((existing) => existing.idempotencyKey === row.idempotencyKey)) return;
      mem.ledger.push(row);
    },
    async markOrderPaid(orderId) {
      mem.ops.push(`paid:${orderId}`);
      if (mem.failOnce.markPaid) {
        mem.failOnce.markPaid = false;
        throw new Error("simulated pay failure");
      }
      const order = mem.orders.find((o) => o.id === orderId);
      if (order) order.status = "paid";
    },
    async findReportByOrderId(orderId) {
      const row = mem.reports.find((r) => r.orderId === orderId);
      return row ? { id: row.id } : null;
    },
    async insertPlaceholderReport(row) {
      mem.ops.push(`report:${row.orderId}:subject=${row.subjectProfileId}`);
      if (mem.failOnce.report) {
        mem.failOnce.report = false;
        throw new Error("simulated report failure");
      }
      const created = { ...row, id: mem.nextReportId++ };
      mem.reports.push(created);
      return { id: created.id };
    },
    async setReportSubject(reportId, subjectProfileId) {
      const row = mem.reports.find((r) => r.id === reportId);
      if (row) row.subjectProfileId = subjectProfileId;
    },
  };
}

describe("recordStaffReport", () => {
  it("refuses an unlinked client and writes nothing", async () => {
    const mem = makeMemory({ linked: false });
    const result = await recordStaffReport(memoryStore(mem), {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_A,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 422);
      assert.equal(result.error, UNLINKED_CLIENT_MESSAGE);
    }
    assert.equal(mem.orders.length, 0);
    assert.equal(mem.ledger.length, 0);
    assert.equal(mem.purchases.length, 0);
  });

  it("saves the order with no referrer even when the buyer has one", async () => {
    const mem = makeMemory({ referrerId: 99 });
    const result = await recordStaffReport(memoryStore(mem), {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_A,
    });
    assert.equal(result.ok, true);
    assert.equal(mem.orders.length, 1);
    assert.equal(mem.orders[0]?.referrerId, null);
    assert.equal(mem.orders[0]?.amountRm, 199);
    assert.equal(mem.orders[0]?.status, "paid");
    if (result.ok) assert.equal(result.priceRm, 199);
  });

  it("charges the account holder and files a family-member report under that profile", async () => {
    const mem = makeMemory({ family: true });
    const result = await recordStaffReport(memoryStore(mem), {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_A,
    });
    assert.equal(result.ok, true);
    assert.equal(mem.orders[0]?.buyerId, 5);
    assert.equal(mem.orders[0]?.subjectProfileId, 77);
    assert.equal(mem.reports[0]?.userId, 5);
    assert.equal(mem.reports[0]?.subjectProfileId, 77);
    assert.equal(mem.ledger[0]?.walletId, 500);
  });

  it("links the order to the round before marking it paid", async () => {
    const mem = makeMemory();
    const result = await recordStaffReport(memoryStore(mem), {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_A,
    });
    assert.equal(result.ok, true);
    const linkAt = mem.ops.findIndex((op) => op.startsWith("link:"));
    const paidAt = mem.ops.findIndex((op) => op.startsWith("paid:"));
    assert.ok(linkAt >= 0 && paidAt >= 0 && linkAt < paidAt);
    assert.equal(mem.purchases.length, 1);
    assert.equal(mem.purchases[0]?.assessmentId, 10n);
  });

  it("does not create a second order or a second credit on a double click", async () => {
    const mem = makeMemory();
    const store = memoryStore(mem);
    const input = { assessmentId: "10", sku: "EMOWAVE-CAREER", requestId: REQUEST_A };
    const first = await recordStaffReport(store, input);
    const second = await recordStaffReport(store, input);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (first.ok && second.ok) {
      assert.equal(first.orderId, second.orderId);
      assert.equal(second.alreadyRecorded, true);
    }
    assert.equal(mem.orders.length, 1);
    assert.equal(mem.ledger.filter((row) => row.entryType === "admin_grant").length, 1);
    assert.equal(mem.ledger.filter((row) => row.entryType === "report_purchase").length, 1);
    assert.equal(mem.purchases.length, 1);
    assert.equal(mem.reports.length, 1);
    assert.equal(mem.orders[0]?.idempotencyKey, staffOrderIdempotencyKey("10", 44, REQUEST_A));
    assert.equal(mem.ledger[0]?.idempotencyKey, staffCreditIdempotencyKey(mem.orders[0]!.id));
    assert.equal(mem.ledger[1]?.idempotencyKey, staffDebitIdempotencyKey(mem.orders[0]!.id));
  });

  it("resumes after a failed grant without doubling the order or the credit", async () => {
    const mem = makeMemory();
    mem.failOnce.grant = true;
    const store = memoryStore(mem);
    const first = await recordStaffReport(store, {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_A,
    });
    assert.equal(first.ok, false);
    assert.equal(mem.orders.length, 1);
    assert.equal(mem.orders[0]?.status, "pending");
    assert.equal(mem.purchases.length, 1);
    assert.equal(mem.ledger.length, 0);

    const retry = await recordStaffReport(store, {
      assessmentId: "10",
      sku: "EMOWAVE-CAREER",
      requestId: REQUEST_B,
    });
    assert.equal(retry.ok, true);
    if (retry.ok) assert.equal(retry.orderId, mem.orders[0]?.id);
    assert.equal(mem.orders.length, 1);
    assert.equal(mem.ledger.filter((row) => row.idempotencyKey === staffCreditIdempotencyKey(mem.orders[0]!.id)).length, 1);
    assert.equal(mem.orders[0]?.status, "paid");
    assert.equal(mem.reports.length, 1);
  });

  it("grants and debits the product's full market price so the balance is unchanged", async () => {
    const mem = makeMemory();
    await recordStaffReport(memoryStore(mem), {
      assessmentId: "10",
      sku: "EMOWAVE-FULL",
      requestId: REQUEST_A,
    });
    const grant = mem.ledger.find((row) => row.entryType === "admin_grant");
    const debit = mem.ledger.find((row) => row.entryType === "report_purchase");
    assert.equal(grant?.amount, 149);
    assert.equal(debit?.amount, -149);
    assert.equal(grant?.entryType, "admin_grant");
  });
});
