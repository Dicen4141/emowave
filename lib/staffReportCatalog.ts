/**
 * Staff "Record report" catalogue and retry keys.
 *
 * Kept free of server imports so the node:test file can load it directly.
 * Prices are never hardcoded here — they are read from Quantemo products.price_rm
 * at request time so a catalogue change in the Shop is what staff confirm.
 */

export const UNLINKED_CLIENT_MESSAGE = "Link this client to their Quantemo account first.";

/** The five EmoWave reports staff can record, in the order the plan lists them. */
export const STAFF_REPORT_PRODUCTS = [
  { sku: "EMOWAVE-OVERVIEW", label: "EmoWave Lite", slug: "overview" },
  { sku: "EMOWAVE-FULL", label: "EmoWave Full", slug: "full" },
  { sku: "EMOWAVE-CAREER", label: "Career", slug: "career" },
  { sku: "EMOWAVE-RELATIONSHIP", label: "Relationship", slug: "relationship" },
  { sku: "EMOWAVE-FWM", label: "Financial", slug: "fwm" },
] as const;

export type StaffReportSku = (typeof STAFF_REPORT_PRODUCTS)[number]["sku"];

export function isStaffReportSku(sku: string | null | undefined): sku is StaffReportSku {
  const normalized = sku?.trim().toUpperCase() ?? "";
  return STAFF_REPORT_PRODUCTS.some((p) => p.sku === normalized);
}

export function staffReportLabel(sku: string): string {
  const normalized = sku.trim().toUpperCase();
  return STAFF_REPORT_PRODUCTS.find((p) => p.sku === normalized)?.label ?? sku;
}

export function staffReportSlug(sku: string): string {
  const normalized = sku.trim().toUpperCase();
  return STAFF_REPORT_PRODUCTS.find((p) => p.sku === normalized)?.slug ?? "overview";
}

/** Prefix shared by every staff order for one round + product, used to resume a half-finished recording. */
export function staffOrderKeyPrefix(assessmentId: string, productId: number): string {
  return `emospace-staff-${assessmentId}-${productId}-`;
}

/**
 * Unique retry key for one confirmation. A double click reuses the same
 * requestId, so the unique orders.idempotency_key finds the first order
 * instead of inserting a second one.
 */
export function staffOrderIdempotencyKey(assessmentId: string, productId: number, requestId: string): string {
  return `${staffOrderKeyPrefix(assessmentId, productId)}${requestId}`;
}

/** Fixed grant key per order — a retry cannot add the credits twice. */
export function staffCreditIdempotencyKey(orderId: number): string {
  return `emospace-staff-${orderId}-credit`;
}

/** Same debit key a Shop purchase uses, so a retry cannot charge twice. */
export function staffDebitIdempotencyKey(orderId: number): string {
  return `dc-order-${orderId}`;
}

export function staffPaymentRef(orderId: number): string {
  return `emospace-staff-${orderId}`;
}

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isStaffRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID.test(value);
}

export function formatRmPrice(priceRm: number): string {
  const rounded = Number(priceRm.toFixed(2));
  return Number.isInteger(rounded) ? `RM ${rounded}` : `RM ${rounded.toFixed(2)}`;
}
