import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aliasLoginCandidates,
  aliasTagFromName,
  isPlaceholderLoginEmail,
  isPlausibleEmail,
  placeholderLoginEmail,
  splitEmail,
} from "./officeLoginEmail.ts";
import { isQuantemoTestAccount, isSuccessfullyRegisteredQuantemoUser } from "./workspaceClients.ts";

describe("splitEmail", () => {
  it("separates a plain address and an already-tagged address", () => {
    assert.deepEqual(splitEmail("Agent@Gmail.com"), {
      local: "agent",
      domain: "gmail.com",
      baseLocal: "agent",
      tag: null,
    });
    assert.deepEqual(splitEmail("agent+oldtag@gmail.com"), {
      local: "agent+oldtag",
      domain: "gmail.com",
      baseLocal: "agent",
      tag: "oldtag",
    });
  });
});

describe("aliasLoginCandidates", () => {
  it("builds a +tag from the customer name", () => {
    assert.equal(aliasTagFromName("Jane", "Doe"), "janedoe");
    assert.deepEqual(aliasLoginCandidates("agent@gmail.com", "Jane", "Doe").slice(0, 3), [
      "agent+janedoe@gmail.com",
      "agent+janedoe2@gmail.com",
      "agent+janedoe3@gmail.com",
    ]);
  });

  it("rebuilds from the base local part when the entered address is already tagged", () => {
    assert.equal(aliasLoginCandidates("agent+oldtag@gmail.com", "Jane", "Doe")[0], "agent+janedoe@gmail.com");
  });
});

describe("placeholderLoginEmail", () => {
  it("builds a unique non-deliverable login that Auth can accept", () => {
    const email = placeholderLoginEmail("Ab12Cd");
    assert.equal(email, "office-ab12cd@noreply.invalid");
    assert.equal(isPlausibleEmail(email), true);
    assert.equal(isPlaceholderLoginEmail(email), true);
  });
});

describe("generated office logins in EmoSpace", () => {
  it("keeps +tag and placeholder accounts visible in the client dropdown", () => {
    const alias = {
      uuid: "11111111-1111-1111-1111-111111111111",
      email: "agent+janedoe@gmail.com",
      firstName: "Jane",
      lastName: "Doe",
      isActive: true,
    };
    const placeholder = {
      uuid: "22222222-2222-2222-2222-222222222222",
      email: "office-ab12cd@noreply.invalid",
      firstName: "Jane",
      lastName: "Doe",
      isActive: true,
    };
    assert.equal(isSuccessfullyRegisteredQuantemoUser(alias), true);
    assert.equal(isSuccessfullyRegisteredQuantemoUser(placeholder), true);
    assert.equal(isQuantemoTestAccount(alias), false);
    assert.equal(isQuantemoTestAccount(placeholder), false);
  });
});
