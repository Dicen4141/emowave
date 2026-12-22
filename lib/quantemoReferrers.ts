/**
 * Display and filter helpers for the Add customer "Referred by" dropdown.
 *
 * Kept free of server-only imports so the admin form and the node:test file
 * can load this directly. The list itself is fetched from Quantemo on the
 * server; this module only shapes names, roles, and countries for staff.
 */

export const REFERRER_ROLES = ["coach", "master", "grandmaster"] as const;
export type ReferrerRole = (typeof REFERRER_ROLES)[number];

export const REFERRER_ROLE_LABEL: Record<ReferrerRole, string> = {
  coach: "Coach",
  master: "Master",
  grandmaster: "Grandmaster",
};

export type QuantemoReferrer = {
  id: number;
  name: string;
  role: ReferrerRole;
  /** Display name, or null when Quantemo has no country on the row. */
  country: string | null;
};

export function isReferrerRole(value: string | null | undefined): value is ReferrerRole {
  return REFERRER_ROLES.includes((value ?? "").trim().toLowerCase() as ReferrerRole);
}

export function normalizeReferrerRole(value: string | null | undefined): ReferrerRole | null {
  const role = (value ?? "").trim().toLowerCase();
  return isReferrerRole(role) ? role : null;
}

export function referrerDisplayName(firstName: string | null | undefined, lastName: string | null | undefined, id: number): string {
  const name = [firstName, lastName]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");
  return name || `Member ${id}`;
}

/**
 * Quantemo stores country as an ISO 3166-1 alpha-2 code from signup. A full
 * name already on the row is shown as-is. Missing or blank values are omitted
 * so duplicate names still list, just without a country.
 */
export function referrerCountryLabel(country: string | null | undefined): string | null {
  const raw = typeof country === "string" ? country.trim() : "";
  if (!raw) return null;
  if (/^[A-Za-z]{2}$/.test(raw)) {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(raw.toUpperCase()) ?? raw.toUpperCase();
    } catch {
      return raw.toUpperCase();
    }
  }
  return raw;
}

export function referrerMeta(referrer: Pick<QuantemoReferrer, "role" | "country">): string {
  const role = REFERRER_ROLE_LABEL[referrer.role];
  return referrer.country ? `${role} · ${referrer.country}` : role;
}

export function referrerClosedLabel(referrer: QuantemoReferrer | null): string {
  if (!referrer) return "No referrer";
  return `${referrer.name} · ${referrerMeta(referrer)}`;
}

export function sortReferrers(referrers: QuantemoReferrer[]): QuantemoReferrer[] {
  return [...referrers].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    if (byName !== 0) return byName;
    return a.id - b.id;
  });
}

/** Empty / missing means "No referrer". Anything else must be a positive integer id. */
export function parseReferrerId(value: unknown): { ok: true; id: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") return { ok: true, id: null };
  if (typeof value === "number") {
    if (Number.isInteger(value) && value > 0) return { ok: true, id: value };
    return { ok: false, error: "Choose a referrer from the list, or No referrer." };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return { ok: true, id: null };
    if (/^\d+$/.test(trimmed)) {
      const id = Number(trimmed);
      if (id > 0) return { ok: true, id };
    }
  }
  return { ok: false, error: "Choose a referrer from the list, or No referrer." };
}
