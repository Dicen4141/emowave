import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkCustomerPassword,
  checkWhatsapp,
  generateCustomerPassword,
  parseCustomerInput,
  validDob,
} from "./quantemoSignupFields.ts";

const NOW = new Date("2026-06-15T00:00:00Z");

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Office",
    lastName: "Test",
    email: "customer@example.com",
    password: "CorrectHorse2",
    dob: "1990-04-02",
    gender: "female",
    country: "MY",
    whatsapp: "012-345 6789",
    referrerId: "",
    ...overrides,
  };
}

describe("checkCustomerPassword", () => {
  it("requires length, case, and a number", () => {
    assert.match(checkCustomerPassword("short") ?? "", /at least 8/);
    assert.match(checkCustomerPassword("longpassword") ?? "", /uppercase/);
    assert.equal(checkCustomerPassword("CorrectHorse2"), null);
  });

  it("rejects the common list and passwords built from the email", () => {
    assert.match(checkCustomerPassword("Password1") ?? "", /too common/);
    assert.match(checkCustomerPassword("AdaBanana1", "ada@example.com") ?? "", /email/);
  });
});

describe("generateCustomerPassword", () => {
  it("produces a password the policy accepts", () => {
    for (let i = 0; i < 20; i++) {
      const password = generateCustomerPassword("ada@example.com");
      assert.equal(checkCustomerPassword(password, "ada@example.com"), null);
    }
  });
});

describe("validDob", () => {
  it("accepts a real date in range and rejects the rest", () => {
    assert.equal(validDob("1990-04-02", NOW), "1990-04-02");
    assert.equal(validDob("2026-06-15", NOW), null);
    assert.equal(validDob("1900-01-01", NOW), null);
    assert.equal(validDob("1990-02-31", NOW), null);
    assert.equal(validDob("02-04-1990", NOW), null);
  });
});

describe("checkWhatsapp", () => {
  it("normalises the same three shapes the storefront does", () => {
    assert.deepEqual(checkWhatsapp("+60 12-345 6789", "MY"), { ok: true, e164: "60123456789" });
    assert.deepEqual(checkWhatsapp("012-345 6789", "MY"), { ok: true, e164: "60123456789" });
    assert.deepEqual(checkWhatsapp("12-345 6789", "MY"), { ok: true, e164: "60123456789" });
  });

  it("refuses a national number with no country, and a number that is the wrong length", () => {
    assert.equal(checkWhatsapp("012-345 6789", "").ok, false);
    assert.equal(checkWhatsapp("+123", "MY").ok, false);
  });
});

describe("parseCustomerInput", () => {
  it("accepts a complete storefront signup", () => {
    const parsed = parseCustomerInput(validBody());
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.email, "customer@example.com");
    assert.equal(parsed.value.whatsappE164, "60123456789");
    assert.equal(parsed.value.country, "MY");
    assert.equal(parsed.value.referrerId, null);
  });

  it("accepts a referrer id and ignores a referral code from the browser", () => {
    const parsed = parseCustomerInput(validBody({ referrerId: "42", referralCode: "TH-COACH-0421" }));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.referrerId, 42);
  });

  it("rejects a referrer id that is not a positive integer", () => {
    const parsed = parseCustomerInput(validBody({ referrerId: "coach" }));
    assert.equal(parsed.ok, false);
  });

  it("rejects a weak password and an unknown referral is left to the server", () => {
    const weak = parseCustomerInput(validBody({ password: "password" }));
    assert.equal(weak.ok, false);
  });

  it("rejects a missing date of birth", () => {
    const parsed = parseCustomerInput(validBody({ dob: "" }));
    assert.equal(parsed.ok, false);
  });

  it("accepts a blank email and still generates a password", () => {
    const parsed = parseCustomerInput(validBody({ email: "" }));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.email, "");
    const password = generateCustomerPassword("");
    assert.equal(checkCustomerPassword(password, ""), null);
  });

  it("rejects a non-empty email that is not an address", () => {
    const parsed = parseCustomerInput(validBody({ email: "not-an-email" }));
    assert.equal(parsed.ok, false);
  });
});
