import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { REPORT_SLUG_BY_SKU, isEmoWaveSku, reportSlugForSku } from "./reportSlug.ts";

describe("reportSlugForSku", () => {
  it("fulfils EMOWAVE-FULL as the multi-page full report", () => {
    assert.equal(REPORT_SLUG_BY_SKU["EMOWAVE-FULL"], "full");
    assert.equal(reportSlugForSku("EMOWAVE-FULL"), "full");
    assert.equal(reportSlugForSku("  emowave-full  "), "full");
    assert.notEqual(reportSlugForSku("EMOWAVE-FULL"), "overview");
  });

  it("maps EMOWAVE-LITE-TH to the same report as EMOWAVE-OVERVIEW", () => {
    assert.equal(REPORT_SLUG_BY_SKU["EMOWAVE-LITE-TH"], REPORT_SLUG_BY_SKU["EMOWAVE-OVERVIEW"]);
    assert.equal(reportSlugForSku("EMOWAVE-LITE-TH"), "overview");
    assert.equal(reportSlugForSku("emowave-lite-th"), reportSlugForSku("EMOWAVE-OVERVIEW"));
  });

  it("keeps the rest of the catalogue, and still falls back to overview", () => {
    assert.equal(reportSlugForSku("EMOWAVE-FWM"), "fwm");
    assert.equal(reportSlugForSku("EMOWAVE-CAREER"), "career");
    assert.equal(reportSlugForSku("EMOWAVE-RELATIONSHIP"), "relationship");
    assert.equal(reportSlugForSku("EM-001"), "overview");
    assert.equal(reportSlugForSku("UNKNOWN-SKU"), "overview");
    assert.equal(reportSlugForSku(null), "overview");
  });

  it("still treats both new SKUs as EmoWave products", () => {
    assert.equal(isEmoWaveSku("EMOWAVE-FULL"), true);
    assert.equal(isEmoWaveSku("EMOWAVE-LITE-TH"), true);
    assert.equal(isEmoWaveSku("EMOPILL"), false);
  });
});
