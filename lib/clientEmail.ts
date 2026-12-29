/**
 * Client contact email helpers.
 *
 * Email on an EmoWave client is a contact / report-recipient address, not
 * identity. Staff often enter an agent's mailbox for many different people,
 * so the same address can appear on several clients and a blank value is
 * allowed. Matching a client, order, or Quantemo account by email would
 * attach the wrong person's rounds or deliver a report to the wrong record.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeClientEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email || null;
}

export function isPlausibleClientEmail(email: string): boolean {
  return EMAIL_RE.test(email) && email.length <= 254;
}

function normalizeName(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Pick a client when several rows may share a Quantemo uuid.
 *
 * A single candidate is still that person — PDF names often differ from the
 * Quantemo profile. Two or more candidates means the uuid is a shared paying
 * account (for example an agent receiving reports for several clients), so
 * uuid alone is not enough: only a unique name match is used. Anything else
 * returns null so the caller can open a new record instead of guessing.
 */
export function pickUniqueOrNamedMatch<T>(
  candidates: T[],
  nameOf: (row: T) => string | null | undefined,
  expectedName: string | null | undefined,
): T | null {
  if (candidates.length === 1) return candidates[0] ?? null;
  if (candidates.length === 0) return null;
  const expected = normalizeName(expectedName);
  if (!expected) return null;
  const named = candidates.filter((row) => normalizeName(nameOf(row)) === expected);
  return named.length === 1 ? (named[0] ?? null) : null;
}

export function clientRoundName(round: { subjectName?: string | null; customerId?: string | null } | null | undefined): string {
  const subject = (round?.subjectName ?? "").trim();
  if (subject) return subject;
  return (round?.customerId ?? "").trim();
}
