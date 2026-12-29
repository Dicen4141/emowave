import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isQuantemoTestAccount,
  isSuccessfullyRegisteredQuantemoUser,
  isVisibleWorkspaceAssessment,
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

  it("hides the owner's explicit developer and placeholder ids, including Dixon Lai on tutuxiao999", () => {
    assert.equal(isQuantemoTestAccount({ id: 31, firstName: "Tutu", lastName: "Xiao", email: "tutuxiao666@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ id: 81, firstName: "shenmo", lastName: "666", email: "shenmo666666@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ id: 32, firstName: "Dixon", lastName: "Lai", email: "tutuxiao999@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ firstName: "tutuxiao777", lastName: null, email: "admin111@gmail.com" }), true);
    assert.equal(isQuantemoTestAccount({ id: 16, firstName: "Dixon", lastName: "Lai", email: "admin111@gmail.com" }), false);
    assert.equal(isQuantemoTestAccount({ id: 34, firstName: "Dixon", lastName: "Lai", email: "lawbot1331@gmail.com" }), false);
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

  it("does not duplicate a client already linked by Quantemo uuid", () => {
    assert.equal(pendingQuantemoClients([macson], [{ quantemoUuid: macson.uuid, emails: [] }]).length, 0);
  });

  it("still offers the customer when another client only shares the email", () => {
    assert.equal(
      pendingQuantemoClients([macson], [{ quantemoUuid: null, emails: ["Khor1404@gmail.com"] }]).length,
      1,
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

const LIVE_DIRECTORY: QuantemoDirectoryUser[] = [
  { id: 13, uuid: "u13", email: "admintest_1783578818@example.com", firstName: "Admin", lastName: "Tester", isActive: true },
  { id: 16, uuid: "u16", email: "admin111@gmail.com", firstName: "Dixon", lastName: "Lai", isActive: true },
  { id: 17, uuid: "u17", email: "test111@gmail.com", firstName: "test", lastName: "test", isActive: true },
  { id: 28, uuid: "u28", email: "tutuxiao888@gmail.com", firstName: "tutuxiao888", lastName: "tutuxiao888", isActive: true },
  { id: 31, uuid: "u31", email: "tutuxiao666@gmail.com", firstName: "Tutu", lastName: "Xiao", isActive: true },
  { id: 32, uuid: "u32", email: "tutuxiao999@gmail.com", firstName: "Dixon", lastName: "Lai", isActive: true },
  { id: 34, uuid: "u34", email: "lawbot1331@gmail.com", firstName: "Dixon", lastName: "Lai", isActive: true },
  { id: 35, uuid: "u35", email: "tutuxiao777@gmail.com", firstName: "tutuxiao777", lastName: "tutuxiao777", isActive: true },
  { id: 37, uuid: "u37", email: "free@gmail.com", firstName: "free", lastName: "free", isActive: true },
  { id: 81, uuid: "u81", email: "shenmo666666@gmail.com", firstName: "shenmo", lastName: "666", isActive: true },
  { id: 88, uuid: "u88", email: "jac@jac.com", firstName: "Jac", lastName: "Jac", isActive: true },
  { id: 96, uuid: "u96", email: "dicen4141@gmail.com", firstName: "Dicen", lastName: "413", isActive: true },
  { id: 97, uuid: "u97", email: "dicksonlai1267@gmail.com", firstName: "Dr.", lastName: "Dicen Lai", isActive: true },
  { id: 98, uuid: "u98", email: "abc@abc.com", firstName: "Edm", lastName: "Edm", isActive: true },
  { id: 100, uuid: "u100", email: "mahsongkhuen@gmail.com", firstName: "song", lastName: "khuen", isActive: true },
  { id: 101, uuid: "u101", email: "dicen1414@gmail.com", firstName: "Dicen", lastName: "Lai", isActive: true },
  { id: 102, uuid: "u102", email: "aneen3131@gmail.com", firstName: "Aneen", lastName: "Foo", isActive: true },
  { id: 115, uuid: "u115", email: "aneen8282@gmail.com", firstName: "Aneen", lastName: "Foo", isActive: true },
  { id: 116, uuid: "u116", email: "testt1975@gmail.com", firstName: "Test", lastName: "T1975", isActive: true },
  { id: 119, uuid: "u119", email: "cytronboyz@gmail.com", firstName: "Nitchapon", lastName: "Paiboon", isActive: true },
  { id: 120, uuid: "u120", email: "Ffionak5@gmail.com", firstName: "Fiona", lastName: "Kirubi", isActive: true },
  { id: 121, uuid: "u121", email: "khor1404@gmail.com", firstName: "MacSon", lastName: "Khor", isActive: true },
  { id: 122, uuid: "u122", email: "Moneymamasclub01@gmail.com", firstName: "MoneyMamasClub", lastName: "MMC", isActive: true },
  { id: 125, uuid: "u125", email: "pp.phichamon@gmail.com", firstName: "Phichamon", lastName: "Konsombat", isActive: true },
  { id: 126, uuid: "u126", email: "fatimanyk@gmail.com", firstName: "Fatima", lastName: "Kharicha", isActive: true },
];

describe("owner keep list", () => {
  it("keeps the approved Quantemo clients and hides the rest of this fixture", () => {
    const kept = pendingQuantemoClients(LIVE_DIRECTORY, [])
      .map((row) => row.name)
      .sort((a, b) => a.localeCompare(b));
    assert.deepEqual(kept, [
      "Aneen Foo",
      "Aneen Foo",
      "Dicen 413",
      "Dicen Lai",
      "Dixon Lai",
      "Dixon Lai",
      "Dr. Dicen Lai",
      "Fatima Kharicha",
      "Fiona Kirubi",
      "MacSon Khor",
      "MoneyMamasClub MMC",
      "Nitchapon Paiboon",
      "Phichamon Konsombat",
      "song khuen",
    ]);
  });

  it("hides an EmoWave row linked to a hidden Quantemo uuid or email", () => {
    assert.equal(
      isVisibleWorkspaceAssessment(
        { quantemoUuid: "u28", customerEmail: "tutuxiao888@gmail.com", customerId: "tutuxiao888 tutuxiao888" },
        LIVE_DIRECTORY,
      ),
      false,
    );
    assert.equal(
      isVisibleWorkspaceAssessment(
        { quantemoUuid: "u16", customerEmail: "admin111@gmail.com", customerId: "Dixon Lai" },
        LIVE_DIRECTORY,
      ),
      true,
    );
    assert.equal(
      isVisibleWorkspaceAssessment({ customerId: "Jane Real", customerEmail: "jane@company.com" }, LIVE_DIRECTORY),
      true,
    );
    assert.equal(
      isVisibleWorkspaceAssessment(
        { quantemoUuid: "u16", customerEmail: "admin111@gmail.com", customerId: "tutuxiao777" },
        LIVE_DIRECTORY,
      ),
      false,
    );
    assert.equal(
      isVisibleWorkspaceAssessment(
        { customerId: "Jane Real", customerEmail: "testt1975@gmail.com" },
        LIVE_DIRECTORY,
      ),
      true,
    );
    assert.equal(
      isVisibleWorkspaceAssessment(
        { quantemoUuid: "u28", customerEmail: "tutuxiao888@gmail.com", customerId: "Jane Real" },
        LIVE_DIRECTORY,
      ),
      true,
    );
  });
});
