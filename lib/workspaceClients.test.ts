import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isQuantemoTestAccount,
  isSuccessfullyRegisteredQuantemoUser,
  parseQuantemoOptionValue,
  pendingQuantemoClients,
  quantemoDisplayName,
  quantemoOptionValue,
  type QuantemoDirectoryUser,
} from "./workspaceClients.ts";

function user(overrides: Partial<QuantemoDirectoryUser> & Pick<QuantemoDirectoryUser, "id" | "uuid" | "email">): QuantemoDirectoryUser {
  return {
    firstName: "MacSon",
    lastName: "Khor",
    isActive: true,
    ...overrides,
  };
}

describe("isQuantemoTestAccount", () => {
  it("keeps a real registered customer such as MacSon Khor", () => {
    assert.equal(isQuantemoTestAccount({ firstName: "MacSon", lastName: "Khor", email: "khor1404@gmail.com" }), false);
    assert.equal(isQuantemoTestAccount({ firstName: "Dixon", lastName: "Lai", email: "admin111@gmail.com" }), false);
    assert.equal(isQuantemoTestAccount({ firstName: "Aneen", lastName: "Foo", email: "aneen8282@gmail.com" }), false);
  });

  it("hides names like Test …, free free, and numbered placeholders", () => {
    assert.equal(isQuantemoTestAccount({ firstName: "Test", lastName: "T1975", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "test", lastName: "test", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "testing111", lastName: "testing111", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "free", lastName: "free", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "coach", lastName: "coach", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "Jac", lastName: "Jac", email: "person@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "Admin", lastName: "Tester", email: "staff@gmail.com" }), true);
  });

  it("hides test emails and leftover throwaway domains", () => {
    assert.equal(isQuantemoTestAccount({ firstName: "MacSon", lastName: "Khor", email: "testt1975@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "Pat", lastName: "Lee", email: "free222@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "Pat", lastName: "Lee", email: "qa@example.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "gihosog196", lastName: "gihosog196", email: "gihosog196@suahi.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "test", lastName: "test", email: "test@gamil.com" }), true);
  });
});

describe("isSuccessfullyRegisteredQuantemoUser", () => {
  it("requires a profile uuid, an email, and an active row", () => {
    assert.equal(isSuccessfullyRegisteredQuantemoUser({ uuid: "abc", email: "a@b.c", isActive: true }), true);
    assert.equal(isSuccessfullyRegisteredQuantemoUser({ uuid: "abc", email: "a@b.c", isActive: false }), false);
    assert.equal(isSuccessfullyRegisteredQuantemoUser({ uuid: "", email: "a@b.c", isActive: true }), false);
    assert.equal(isSuccessfullyRegisteredQuantemoUser({ uuid: "abc", email: "  ", isActive: true }), false);
  });
});

describe("pendingQuantemoClients", () => {
  const macson = user({
    id: 121,
    uuid: "1dc23531-7fb7-4297-8030-35b5dc5f9477",
    email: "khor1404@gmail.com",
  });
  const tester = user({
    id: 17,
    uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    email: "test111@gmail.com",
    firstName: "test",
    lastName: "test",
  });

  it("lists a registered customer who is not yet an EmoWave client", () => {
    const pending = pendingQuantemoClients([macson, tester], []);
    assert.deepEqual(
      pending.map((row) => row.name),
      ["MacSon Khor"],
    );
    assert.equal(pending[0]?.uuid, macson.uuid);
  });

  it("does not duplicate a client already linked by Quantemo uuid or email", () => {
    assert.equal(pendingQuantemoClients([macson], [{ quantemoUuid: macson.uuid, emails: [] }]).length, 0);
    assert.equal(
      pendingQuantemoClients([macson], [{ quantemoUuid: null, emails: ["Khor1404@gmail.com"] }]).length,
      0,
    );
  });

  it("still offers the customer when existing clients are unlinked and use other emails", () => {
    const pending = pendingQuantemoClients([macson], [{ quantemoUuid: null, emails: ["other@example.com"] }]);
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.name, "MacSon Khor");
  });
});

describe("quantemo option values", () => {
  it("round-trips a uuid through the dropdown value", () => {
    const value = quantemoOptionValue("1dc23531-7fb7-4297-8030-35b5dc5f9477");
    assert.equal(parseQuantemoOptionValue(value), "1dc23531-7fb7-4297-8030-35b5dc5f9477");
    assert.equal(parseQuantemoOptionValue("42"), null);
  });

  it("falls back to email when Quantemo has no name", () => {
    assert.equal(quantemoDisplayName("  ", null, "khor1404@gmail.com"), "khor1404@gmail.com");
    assert.equal(quantemoDisplayName("MacSon", "Khor", "khor1404@gmail.com"), "MacSon Khor");
  });
});
