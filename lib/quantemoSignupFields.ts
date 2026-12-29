/**
 * The fields Quantemo's storefront signup collects, and the checks it runs
 * before it will create an account.
 *
 * Mirrored from Dicen4141/digitai (frontend/src/components/auth/AuthPage.tsx,
 * frontend/src/countries.ts, frontend/src/password.ts, backend/src/services/password.ts,
 * backend/src/routes/auth.ts) so an account opened by the office is held to the
 * same rules as one opened on quantemo.ai. Public signup is not modified —
 * this module only validates; it never talks to Supabase.
 *
 * Kept free of server-only imports so the admin form can show the same error
 * the API will return, before the request is sent.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export const GENDERS = ["male", "female", "other", "prefer_not_say"] as const;
export type Gender = (typeof GENDERS)[number];

export const GENDER_LABEL: Record<Gender, string> = {
  male: "Male",
  female: "Female",
  other: "Other",
  prefer_not_say: "Prefer not to say",
};

/** bcrypt ignores anything past 72 bytes, so a longer password is a false sense of security. */
const COMMON = new Set([
  "password",
  "password1",
  "password123",
  "passw0rd",
  "password1!",
  "qwerty123",
  "qwertyuiop",
  "12345678",
  "123456789",
  "1234567890",
  "abc12345",
  "iloveyou",
  "letmein1",
  "welcome1",
  "admin123",
  "adminadmin",
  "changeme",
  "trustno1",
  "monkey123",
  "dragon123",
  "football1",
  "sunshine1",
  "princess1",
]);

/**
 * Same composition rules as Quantemo. Returns a message to show, or null when
 * the password is acceptable. `email` is checked because a password built out
 * of the address it protects is the first guess after the common list.
 */
export function checkCustomerPassword(password: string, email?: string | null): string | null {
  if (typeof password !== "string" || !password) return "Enter a password.";
  if (password.length > PASSWORD_MAX) return `Password must be ${PASSWORD_MAX} characters or fewer.`;

  const missing: string[] = [];
  if (password.length < PASSWORD_MIN) missing.push(`at least ${PASSWORD_MIN} characters`);
  if (!/[a-z]/.test(password)) missing.push("a lowercase letter");
  if (!/[A-Z]/.test(password)) missing.push("an uppercase letter");
  if (!/\d/.test(password)) missing.push("a number");
  if (missing.length) {
    const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
    return `Password needs ${list}.`;
  }

  if (COMMON.has(password.toLowerCase())) {
    return "That password is too common. Pick something only you would think of.";
  }

  const local = (email ?? "").split("@")[0]?.toLowerCase().trim() ?? "";
  if (local.length >= 3 && password.toLowerCase().includes(local)) {
    return "Password must not contain the email address.";
  }
  return null;
}

/** A password that already satisfies checkCustomerPassword, for the Generate button. */
export function generateCustomerPassword(email?: string | null): string {
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const extra = "!@#$%&*?";
  const all = lower + upper + digits + extra;
  const pick = (set: string, n: number) => set[n % set.length];

  for (let attempt = 0; attempt < 8; attempt++) {
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    const chars = [
      pick(lower, bytes[0]),
      pick(upper, bytes[1]),
      pick(digits, bytes[2]),
      pick(extra, bytes[3]),
      ...Array.from(bytes.slice(4, 16), (b) => pick(all, b)),
    ];
    for (let i = chars.length - 1; i > 0; i--) {
      const j = bytes[i] % (i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const password = chars.join("");
    if (!checkCustomerPassword(password, email)) return password;
  }
  throw new Error("Could not generate a password.");
}

/**
 * ISO date of birth, same window Quantemo uses: a real calendar date, not in
 * the future, implying an age from 1 to 120. Returns the date unchanged, or
 * null when it should be rejected.
 */
export function validDob(dob: string | null | undefined, now: Date = new Date()): string | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [year, month, day] = dob.split("-").map((part) => Number(part));
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;

  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age >= 1 && age <= 120 ? dob : null;
}

/**
 * International dialling code per country (ISO 3166-1 alpha-2, no "+").
 * The same map the storefront uses to turn "012-345 6789" into 60123456789.
 */
export const COUNTRY_DIAL: Record<string, string> = {
  MY: "60", SG: "65", ID: "62", TH: "66", PH: "63", VN: "84", BN: "673",
  KH: "855", LA: "856", MM: "95", TL: "670",
  US: "1", CA: "1", MX: "52",
  GB: "44", IE: "353", FR: "33", DE: "49", ES: "34", PT: "351", IT: "39",
  NL: "31", BE: "32", LU: "352", AT: "43", FI: "358", GR: "30", CY: "357",
  MT: "356", SK: "421", SI: "386", EE: "372", LV: "371", LT: "370", HR: "385",
  CH: "41", SE: "46", NO: "47", DK: "45", PL: "48", CZ: "420", HU: "36",
  RO: "40", BG: "359", RS: "381", UA: "380", RU: "7", TR: "90", IS: "354",
  CN: "86", HK: "852", TW: "886", MO: "853", JP: "81", KR: "82", MN: "976",
  IN: "91", PK: "92", BD: "880", LK: "94", NP: "977", BT: "975", MV: "960",
  AF: "93",
  AE: "971", SA: "966", QA: "974", KW: "965", BH: "973", OM: "968", JO: "962",
  LB: "961", IL: "972", IQ: "964", IR: "98", YE: "967", SY: "963",
  EG: "20", MA: "212", DZ: "213", TN: "216", LY: "218",
  ZA: "27", NG: "234", KE: "254", GH: "233", TZ: "255", UG: "256", ET: "251",
  RW: "250", ZM: "260", ZW: "263", AO: "244", MZ: "258", BW: "267", NA: "264",
  MU: "230", SN: "221", CI: "225", CM: "237",
  AU: "61", NZ: "64", FJ: "679", PG: "675",
  BR: "55", AR: "54", CL: "56", CO: "57", PE: "51", VE: "58", UY: "598",
  PY: "595", BO: "591", EC: "593", CR: "506", PA: "507", GT: "502", DO: "1",
  JM: "1", TT: "1",
  KZ: "7", UZ: "998", AZ: "994", GE: "995", AM: "374",
};

export function listCountries(locale?: string): { code: string; name: string }[] {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: "region" });
  } catch {
    names = null;
  }
  return Object.keys(COUNTRY_DIAL)
    .map((code) => ({ code, name: names?.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

export type WhatsappCheck =
  | { ok: true; e164: string }
  | { ok: false; reason: "empty" | "country" | "length" };

const MIN_DIGITS = 8;
const MAX_DIGITS = 15;

/**
 * Turn whatever was typed into the digits-only international number Quantemo
 * stores (no leading "+"). Same three shapes as the storefront: already
 * international, a national number with a trunk 0, or a bare local number.
 */
export function checkWhatsapp(input: string, country?: string | null): WhatsappCheck {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: false, reason: "empty" };

  const international = raw.startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "empty" };

  if (!international) {
    const dial = country ? COUNTRY_DIAL[country.toUpperCase()] : undefined;
    if (digits.startsWith("0")) {
      if (!dial) return { ok: false, reason: "country" };
      digits = dial + digits.replace(/^0+/, "");
    } else if (dial && !digits.startsWith(dial)) {
      digits = dial + digits;
    }
  }

  if (digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) return { ok: false, reason: "length" };
  return { ok: true, e164: digits };
}

export function whatsappError(reason: "empty" | "country" | "length"): string {
  if (reason === "country") {
    return "Pick a country, or type the WhatsApp number with its country code (e.g. +60 12 345 6789).";
  }
  if (reason === "length") return "That WhatsApp number doesn't look the right length.";
  return "Enter a WhatsApp number, e.g. 012-345 6789 or +60 12 345 6789.";
}

export type ParsedCustomer = {
  /** Contact email as typed. Empty when staff left the field blank. */
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  whatsappE164: string;
  dob: string;
  gender: Gender;
  country: string | null;
  /** Quantemo users.id of the chosen coach/master/grandmaster, or null for "No referrer". */
  referrerId: number | null;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Empty / missing means "No referrer". Anything else must be a positive integer id. */
function parseReferrerId(value: unknown): { ok: true; id: number | null } | { ok: false; error: string } {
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

/**
 * One gate for the form and the API. The first problem wins, in the same
 * order the storefront checks: required profile fields, then the password,
 * then the phone number.
 *
 * A referral code from the browser is ignored. The office form submits the
 * referrer's Quantemo user id; the server looks up that person's code.
 */
export function parseCustomerInput(raw: unknown): { ok: true; value: ParsedCustomer } | { ok: false; error: string } {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const firstName = asString(body.firstName ?? body.first_name);
  const lastName = asString(body.lastName ?? body.last_name);
  const email = asString(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const dob = asString(body.dob ?? body.date_of_birth);
  const gender = asString(body.gender);
  const countryRaw = asString(body.country).toUpperCase();
  const referrer = parseReferrerId(body.referrerId ?? body.referrer_id);
  const whatsapp = asString(body.whatsapp ?? body.whatsapp_contact);

  if (!firstName || firstName.length > 80) return { ok: false, error: "Enter a first name (80 characters or fewer)." };
  if (!lastName || lastName.length > 80) return { ok: false, error: "Enter a last name (80 characters or fewer)." };
  // Office Add customer only. Public signup still requires an email on
  // Quantemo's own form. Blank is allowed here; a non-empty value must
  // still be a real address.
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
    return { ok: false, error: "Enter a valid email address, or leave it blank." };
  }
  if (!validDob(dob)) return { ok: false, error: "Enter a real date of birth. Quantemo accepts ages from 1 to 120." };
  if (!GENDERS.includes(gender as Gender)) return { ok: false, error: "Choose a gender." };
  if (countryRaw && !COUNTRY_DIAL[countryRaw]) return { ok: false, error: "Choose a country from the list." };
  if (!referrer.ok) return referrer;

  const passwordError = checkCustomerPassword(password, email);
  if (passwordError) return { ok: false, error: passwordError };

  const phone = checkWhatsapp(whatsapp, countryRaw || null);
  if (!phone.ok) return { ok: false, error: whatsappError(phone.reason) };

  return {
    ok: true,
    value: {
      email,
      password,
      firstName,
      lastName,
      whatsappE164: phone.e164,
      dob,
      gender: gender as Gender,
      country: countryRaw || null,
      referrerId: referrer.id,
    },
  };
}
