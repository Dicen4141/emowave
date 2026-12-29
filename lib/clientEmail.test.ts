import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clientRoundName,
  isPlausibleClientEmail,
  normalizeClientEmail,
  pickUniqueOrNamedMatch,
} from "./clientEmail.ts";

describe("normalizeClientEmail", () => {
  it("treats blank and missing values as no email", () => {
    assert.equal(normalizeClientEmail(""), null);
    assert.equal(normalizeClientEmail("   "), null);
    assert.equal(normalizeClientEmail(null), null);
    assert.equal(normalizeClientEmail(undefined), null);
  });

  it("trims and lowercases a provided address", () => {
    assert.equal(normalizeClientEmail("  Agent@Example.COM "), "agent@example.com");
  });
});

describe("isPlausibleClientEmail", () => {
  it("accepts a normal address and rejects junk", () => {
    assert.equal(isPlausibleClientEmail("agent@example.com"), true);
    assert.equal(isPlausibleClientEmail("not-an-email"), false);
    assert.equal(isPlausibleClientEmail("a@b"), false);
  });
});

describe("pickUniqueOrNamedMatch", () => {
  const jane = { id: 1, name: "Jane Doe" };
  const ali = { id: 2, name: "Ali Rahman" };
  const janeAgain = { id: 3, name: "Jane Doe" };

  it("returns the only candidate even when the name differs", () => {
    assert.equal(pickUniqueOrNamedMatch([jane], (row) => row.name, "Someone Else")?.id, 1);
  });

  it("does not guess when several clients share an account and names collide or miss", () => {
    assert.equal(pickUniqueOrNamedMatch([jane, ali], (row) => row.name, "Pat Lee"), null);
    assert.equal(pickUniqueOrNamedMatch([jane, janeAgain], (row) => row.name, "Jane Doe"), null);
    assert.equal(pickUniqueOrNamedMatch([jane, ali], (row) => row.name, ""), null);
  });

  it("uses a unique name match when several clients share an account", () => {
    assert.equal(pickUniqueOrNamedMatch([jane, ali], (row) => row.name, "ali rahman")?.id, 2);
  });
});

describe("clientRoundName", () => {
  it("prefers the subject name on a family round", () => {
    assert.equal(clientRoundName({ subjectName: "Mrs Lai", customerId: "Buyer" }), "Mrs Lai");
    assert.equal(clientRoundName({ subjectName: null, customerId: "Jane Doe" }), "Jane Doe");
  });
});
