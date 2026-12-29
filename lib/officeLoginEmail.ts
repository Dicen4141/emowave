/**
 * Login-email helpers for the office Add customer form.
 *
 * Quantemo and Supabase Auth still require a unique email on every account.
 * Staff may leave the contact email blank or reuse an agent's address, so
 * this module builds a unique login address without changing public signup.
 *
 * Kept free of server-only imports so the node:test file can load it.
 */

export const PLACEHOLDER_LOGIN_DOMAIN = "noreply.invalid";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCAL_MAX = 64;

export type EmailParts = {
  local: string;
  domain: string;
  baseLocal: string;
  tag: string | null;
};

export function isPlausibleEmail(email: string): boolean {
  return EMAIL_RE.test(email) && email.length <= 254;
}

export function splitEmail(email: string): EmailParts | null {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!local || !domain) return null;
  const plus = local.indexOf("+");
  if (plus <= 0) return { local, domain, baseLocal: local, tag: null };
  const baseLocal = local.slice(0, plus);
  const tag = local.slice(plus + 1) || null;
  return { local, domain, baseLocal, tag };
}

export function aliasTagFromName(firstName: string, lastName: string): string {
  const tag = `${firstName}${lastName}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
  return tag || "client";
}

function clipLocal(local: string): string {
  return local.slice(0, LOCAL_MAX);
}

/**
 * Candidate +tag logins for a reused address, in the order they should be
 * tried. An already-tagged address is reduced to its base local part so
 * agent+old@gmail.com becomes agent+janedoe@gmail.com rather than a second
 * plus, which many providers reject.
 */
export function aliasLoginCandidates(
  enteredEmail: string,
  firstName: string,
  lastName: string,
  limit = 25,
): string[] {
  const parts = splitEmail(enteredEmail);
  if (!parts) return [];
  const tag = aliasTagFromName(firstName, lastName);
  const seen = new Set<string>();
  const candidates: string[] = [];

  const push = (suffix: string) => {
    const local = clipLocal(`${parts.baseLocal}+${suffix}`);
    const email = `${local}@${parts.domain}`;
    if (!isPlausibleEmail(email) || seen.has(email) || email === enteredEmail.trim().toLowerCase()) return;
    seen.add(email);
    candidates.push(email);
  };

  push(tag);
  for (let n = 2; n <= limit; n++) push(`${tag}${n}`);
  return candidates;
}

export function placeholderLoginEmail(unique: string): string {
  const token = unique.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "account";
  return `office-${token}@${PLACEHOLDER_LOGIN_DOMAIN}`;
}

export function isPlaceholderLoginEmail(email: string): boolean {
  const parts = splitEmail(email);
  return Boolean(parts && parts.domain === PLACEHOLDER_LOGIN_DOMAIN && parts.local.startsWith("office-"));
}
