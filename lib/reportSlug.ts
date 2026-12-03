/**
 * Quantemo sells one product per EmoWave report, so the product's SKU is what
 * says which report was bought. Anything unrecognised falls back to the
 * overview rather than refusing the purchase — a new SKU appearing in the
 * store shouldn't strand a paying customer; staff can still send the right
 * report by hand, and the unknown SKU shows up in EmoSpace.
 *
 * Kept free of server imports so the node:test file can load it directly.
 * quantemoOrders.ts re-exports these; call sites keep importing from there.
 */
export const REPORT_SLUG_BY_SKU: Record<string, string> = {
  "EMOWAVE-OVERVIEW": "overview",
  // Thai storefront SKU for the same one-page Lite report as EMOWAVE-OVERVIEW.
  "EMOWAVE-LITE-TH": "overview",
  "EMOWAVE-FWM": "fwm",
  "EMOWAVE-CAREER": "career",
  "EMOWAVE-RELATIONSHIP": "relationship",
  // Multi-page EmoWave Full. Listed explicitly because an unmapped SKU falls
  // back to the one-page overview, which is the wrong report for this purchase.
  "EMOWAVE-FULL": "full",
  // The original single product, kept live for the 14 orders placed before
  // the split. Those buyers paid for the one-page EmoWave report.
  "EM-001": "overview",
};

export function reportSlugForSku(sku: string | null): string {
  return (sku && REPORT_SLUG_BY_SKU[sku.trim().toUpperCase()]) || "overview";
}

/**
 * Whether a Quantemo product is one of EmoWave's report products.
 *
 * Keyed on SKU, deliberately NOT on the store's `collection` field. Both the
 * webhook and the pull-sync used to require collection === "EmoWave"; Quantemo
 * renamed that collection to "Report", and since a rename there needs no
 * deploy here, every EmoWave order silently stopped reaching EmoSpace while
 * looking like a normal paid sale in the store. Worse, the two paths failed
 * differently — the webhook refused each order one at a time, and the
 * lister matched no products at all and returned an empty list, so the Clients
 * page simply showed nothing rather than showing something wrong. A display
 * label was load-bearing, which it should never have been.
 *
 * SKU is the durable key: it is what REPORT_SLUG_BY_SKU already maps to a
 * report, so "a product we recognise" and "a product we can deliver" stay the
 * same question. The EMOWAVE- prefix admits a new report product added to the
 * store before it is added here; everything else in the catalogue (EMOPILL,
 * EBOOK-BRAINWAVE, SVC-*, DC-TOPUP) is still refused.
 *
 * Both call sites use this. If a third appears, it uses this too — the bug
 * above was two copies of one rule drifting out of step with the store.
 */
export function isEmoWaveSku(sku: string | null): boolean {
  const normalized = sku?.trim().toUpperCase() ?? "";
  return normalized in REPORT_SLUG_BY_SKU || normalized.startsWith("EMOWAVE-");
}
