/**
 * Client-dropdown helpers for EmoSpace.
 *
 * Kept free of server-only imports so the node:test file can load this
 * directly. Listing Quantemo rows and writing EmoWave records live in
 * lib/quantemoRegistered.ts and lib/adoptQuantemoClient.ts.
 */

export const QUANTEMO_OPTION_PREFIX = "quantemo:";

export type QuantemoDirectoryUser = {
  id: number;
  uuid: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  isActive: boolean;
};

export type WorkspaceAssessmentIdentity = {
  quantemoUuid?: string | null;
  customerEmail?: string | null;
  customerId?: string | null;
};

/**
 * Quantemo profiles the owner asked to keep out of EmoSpace even when the
 * generic test-name filter would miss them. 32 is "Dixon Lai" on the
 * tutuxiao999 mailbox — a developer duplicate of the owner's real Dixon
 * Lai accounts (16 admin111, 34 lawbot1331), not one of those accounts.
 */
export const HIDDEN_QUANTEMO_USER_IDS = new Set([28, 31, 32, 35, 81, 88, 98]);

export type ExistingWorkspaceClient = {
  quantemoUuid: string | null;
  emails: string[];
};

export type PendingQuantemoClient = {
  uuid: string;
  name: string;
  email: string;
};

const TEST_NAME_TOKEN = /^(test|testing)\d*$/i;
const TEST_EMAIL_LOCAL = /^(test|testing)/i;
const DEVELOPER_TUTUXIAO = /^tutuxiao/i;
const PLACEHOLDER_FREE_EMAIL = /^free\d*$/i;
const TEST_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.net", "suahi.com", "ezimb.com", "gamil.com"]);

export function quantemoOptionValue(uuid: string): string {
  return `${QUANTEMO_OPTION_PREFIX}${uuid}`;
}

export function parseQuantemoOptionValue(value: string): string | null {
  if (!value.startsWith(QUANTEMO_OPTION_PREFIX)) return null;
  const uuid = value.slice(QUANTEMO_OPTION_PREFIX.length).trim();
  return uuid || null;
}

export function quantemoDisplayName(firstName: string | null | undefined, lastName: string | null | undefined, fallback: string): string {
  const name = [firstName, lastName]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");
  return name || fallback;
}

function nameTokens(firstName: string | null | undefined, lastName: string | null | undefined): string[] {
  return [firstName, lastName]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);
}

function emailParts(email: string): { local: string; domain: string } {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return { local: trimmed, domain: "" };
  return { local: trimmed.slice(0, at), domain: trimmed.slice(at + 1) };
}

/**
 * Test accounts on Quantemo are leftover signup and QA rows, not people
 * staff should open in EmoSpace. Hide a directory row when any of these
 * match:
 *
 * 1. A name part is "test" / "testing", or those words followed only by
 *    digits ("Test T1975", "test2 test2", "testing111").
 * 2. First and last name are the same token ("free free", "Jac Jac",
 *    "tutuxiao888 tutuxiao888"). Real customers in this directory do not
 *    register with identical first and last names.
 * 3. The email local-part starts with "test"/"testing", or is "free"
 *    followed only by digits ("free@…", "free222@…").
 * 4. The email domain is example.com/org/net, or a throwaway/typo domain
 *    that only appears on leftover test rows here: suahi.com, ezimb.com,
 *    gamil.com.
 * 5. The full name is "Admin Tester".
 * 6. The Quantemo user id is on the owner's explicit hide list
 *    (developer / placeholder rows such as Tutu Xiao, shenmo 666,
 *    Jac Jac, Edm Edm, and the tutuxiao accounts including 32).
 * 7. A name part or email local-part starts with "tutuxiao".
 *
 * Real customers stay visible even when the mailbox looks informal
 * (MacSon Khor, Dixon Lai on admin111@…). The same rule is applied to
 * EmoWave client rows, matched by linked Quantemo uuid or email.
 */
export function isQuantemoTestAccount(user: {
  id?: number | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): boolean {
  if (typeof user.id === "number" && HIDDEN_QUANTEMO_USER_IDS.has(user.id)) return true;
  const tokens = nameTokens(user.firstName, user.lastName);
  const fullName = tokens.join(" ").trim();
  if (fullName.toLowerCase() === "admin tester") return true;
  if (tokens.some((token) => TEST_NAME_TOKEN.test(token) || DEVELOPER_TUTUXIAO.test(token))) return true;
  if (tokens.length >= 2 && tokens[0].toLowerCase() === tokens[1].toLowerCase()) {
    return true;
  }

  const email = typeof user.email === "string" ? user.email : "";
  if (!email.trim()) return tokens.some((token) => DEVELOPER_TUTUXIAO.test(token));
  const { local, domain } = emailParts(email);
  if (TEST_EMAIL_LOCAL.test(local) || PLACEHOLDER_FREE_EMAIL.test(local) || DEVELOPER_TUTUXIAO.test(local)) return true;
  if (TEST_EMAIL_DOMAINS.has(domain)) return true;
  return false;
}

export function isSuccessfullyRegisteredQuantemoUser(user: {
  uuid?: string | null;
  email?: string | null;
  isActive?: boolean | null;
}): boolean {
  // Quantemo inserts public.users only after the signup OTP (or the office
  // form, which confirms email up front). A profile row is therefore the
  // store's own "this person finished registering" signal. Auth users who
  // never entered the code have no profile and never reach this list.
  if (!user.uuid || !user.email?.trim()) return false;
  if (user.isActive === false) return false;
  return true;
}

function normalizeEmail(email: string | null | undefined): string | null {
  const value = (email ?? "").trim().toLowerCase();
  return value || null;
}

function normalizeUuid(uuid: string | null | undefined): string | null {
  const value = (uuid ?? "").trim().toLowerCase();
  return value || null;
}

/**
 * Quantemo customers who finished registering, are not test accounts, and
 * are not already an EmoWave client. Matching is by linked Quantemo uuid
 * only. Email is a contact address and may be shared across clients, so
 * hiding a Quantemo customer because some other client used that mailbox
 * would drop the real person from the dropdown.
 */
export function pendingQuantemoClients(
  directory: QuantemoDirectoryUser[],
  existing: ExistingWorkspaceClient[],
): PendingQuantemoClient[] {
  const linkedUuids = new Set<string>();
  for (const client of existing) {
    const uuid = normalizeUuid(client.quantemoUuid);
    if (uuid) linkedUuids.add(uuid);
  }

  const pending: PendingQuantemoClient[] = [];
  const seen = new Set<string>();
  for (const user of directory) {
    if (!isSuccessfullyRegisteredQuantemoUser(user)) continue;
    if (isQuantemoTestAccount(user)) continue;
    const uuid = normalizeUuid(user.uuid);
    const email = normalizeEmail(user.email);
    if (!uuid || !email) continue;
    if (linkedUuids.has(uuid) || seen.has(uuid)) continue;
    seen.add(uuid);
    pending.push({
      uuid: user.uuid,
      name: quantemoDisplayName(user.firstName, user.lastName, user.email),
      email: user.email.trim(),
    });
  }

  return pending.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

function directoryMatch(
  directory: QuantemoDirectoryUser[],
  identity: { quantemoUuid?: string | null },
): QuantemoDirectoryUser | null {
  const uuid = normalizeUuid(identity.quantemoUuid);
  if (!uuid) return null;
  return directory.find((user) => normalizeUuid(user.uuid) === uuid) ?? null;
}

/**
 * Whether an EmoWave client/round should stay in the EmoSpace dropdown.
 * A linked Quantemo uuid is judged by that Quantemo profile. Email is not
 * used: a real client may carry an agent's mailbox, including one that
 * looks like a test address, and that must not hide the client.
 * An unlinked row is judged by its own name, so a later hand-added real
 * client still appears and a leftover test row does not.
 */
export function isVisibleWorkspaceAssessment(
  assessment: WorkspaceAssessmentIdentity,
  directory: QuantemoDirectoryUser[],
): boolean {
  const name = (assessment.customerId ?? "").trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const rowLooksLikeTest = isQuantemoTestAccount({
    firstName: parts[0] ?? null,
    lastName: parts.length > 1 ? parts.slice(1).join(" ") : null,
  });
  if (rowLooksLikeTest) return false;

  const match = directoryMatch(directory, {
    quantemoUuid: assessment.quantemoUuid,
  });
  if (match && (!isSuccessfullyRegisteredQuantemoUser(match) || isQuantemoTestAccount(match))) {
    // A real client may be linked to an agent's Quantemo account so the
    // report can be delivered there. Hide the row only when it is that
    // Quantemo person, not when it merely shares the account.
    const quantemoName = quantemoDisplayName(match.firstName, match.lastName, match.email).trim().toLowerCase();
    if (!name || name.toLowerCase() === quantemoName) return false;
  }

  return true;
}
