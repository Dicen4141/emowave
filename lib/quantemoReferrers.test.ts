import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseReferrerId,
  referrerClosedLabel,
  referrerCountryLabel,
  referrerDisplayName,
  referrerMeta,
  sortReferrers,
  type QuantemoReferrer,
} from "./quantemoReferrers.ts";

describe("referrerDisplayName", () => {
  it("joins the stored first and last name", () => {
    assert.equal(referrerDisplayName("Somchai", "P.", 1), "Somchai P.");
    assert.equal(referrerDisplayName("Dicen", "Lai", 2), "Dicen Lai");
  });

  it("falls back when both name parts are missing", () => {
    assert.equal(referrerDisplayName("  ", null, 9), "Member 9");
  });
});

describe("referrerCountryLabel", () => {
  it("turns an ISO code into an English country name", () => {
    assert.equal(referrerCountryLabel("TH"), "Thailand");
    assert.equal(referrerCountryLabel("my"), "Malaysia");
  });

  it("omits a missing country and keeps a full name already stored", () => {
    assert.equal(referrerCountryLabel(null), null);
    assert.equal(referrerCountryLabel("  "), null);
    assert.equal(referrerCountryLabel("Thailand"), "Thailand");
  });
});

describe("referrer labels", () => {
  const somchai: QuantemoReferrer = { id: 4, name: "Somchai P.", role: "coach", country: "Thailand" };
  const noCountry: QuantemoReferrer = { id: 5, name: "Anong K.", role: "coach", country: null };

  it("shows role and country, and drops country when it is missing", () => {
    assert.equal(referrerMeta(somchai), "Coach · Thailand");
    assert.equal(referrerMeta(noCountry), "Coach");
    assert.equal(referrerClosedLabel(null), "No referrer");
    assert.equal(referrerClosedLabel(somchai), "Somchai P. · Coach · Thailand");
  });
});

describe("sortReferrers", () => {
  it("sorts by name, then id, without mutating the input", () => {
    const input: QuantemoReferrer[] = [
      { id: 3, name: "Wei Chen L.", role: "master", country: "Singapore" },
      { id: 1, name: "Anong K.", role: "coach", country: "Thailand" },
      { id: 2, name: "anong k.", role: "master", country: "Malaysia" },
    ];
    const sorted = sortReferrers(input);
    assert.deepEqual(
      sorted.map((row) => row.id),
      [1, 2, 3],
    );
    assert.equal(input[0].id, 3);
  });
});

describe("parseReferrerId", () => {
  it("treats blank as No referrer and accepts a positive id", () => {
    assert.deepEqual(parseReferrerId(""), { ok: true, id: null });
    assert.deepEqual(parseReferrerId(null), { ok: true, id: null });
    assert.deepEqual(parseReferrerId("17"), { ok: true, id: 17 });
    assert.deepEqual(parseReferrerId(17), { ok: true, id: 17 });
  });

  it("rejects a referral code or a non-id value", () => {
    assert.equal(parseReferrerId("TH-COACH-0421").ok, false);
    assert.equal(parseReferrerId(0).ok, false);
    assert.equal(parseReferrerId(-3).ok, false);
  });
});
