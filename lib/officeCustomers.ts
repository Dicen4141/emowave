import { randomBytes } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { parseCustomerInput, type ParsedCustomer } from "@/lib/quantemoSignupFields";
import { aliasLoginCandidates, placeholderLoginEmail } from "@/lib/officeLoginEmail";
import {
  REFERRER_ROLES,
  normalizeReferrerRole,
  referrerCountryLabel,
  referrerDisplayName,
  sortReferrers,
  type QuantemoReferrer,
} from "@/lib/quantemoReferrers";

/**
 * Only the Quantemo tables this module writes. An untyped createClient()
 * infers `never` for insert payloads (see lib/quantemoDelivery.ts). This is
 * not the full public.users schema — just the columns createProfile sets.
 */
type QuantemoDb = {
  public: {
    Tables: {
      users: {
        Row: {
          id: number;
          uuid: string;
          email: string;
          first_name: string | null;
          last_name: string | null;
          role: string | null;
          is_super_admin: boolean | null;
          is_active: boolean | null;
          referral_code: string;
          country: string | null;
        };
        Insert: {
          uuid: string;
          first_name: string;
          last_name: string;
          email: string;
          password_hash: string;
          date_of_birth?: string | null;
          gender?: string | null;
          referral_code: string;
          referred_by_code?: string | null;
          referrer_id?: number | null;
          upline_id?: number | null;
          whatsapp_contact?: string | null;
          ic_number?: string | null;
          country?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      wallets: {
        Row: { id: number; user_id: number; kind: string };
        Insert: { user_id: number; kind: "RM" | "DC" | "DP" };
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      fn_resolve_upline: {
        Args: { p_referred_by_code: string | null };
        Returns: number | null;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

/**
 * Create a Quantemo customer the way the storefront does, minus the email OTP.
 *
 * DigitAI's /api/auth/signup (Dicen4141/digitai backend/src/routes/auth.ts)
 * calls the public signUp(), which leaves the auth user unconfirmed and stashes
 * the profile in user_metadata. The public.users row is inserted only after
 * /api/auth/verify-otp, by createProfile() in backend/src/services/users.ts.
 * Checkout needs that row. This repeats createProfile's insert, but confirms
 * the auth user up front (email_confirm: true) so staff can sign in at
 * quantemo.ai immediately. It does not call signUp(), so the public OTP step
 * is untouched and no verification email is sent.
 *
 * The marker that this account was opened here lives in app_metadata, not
 * user_metadata. user_metadata is editable by the signed-in customer, so a
 * flag there could be cleared and the account would vanish from the list.
 * app_metadata is only writable with the service-role key. It is not used to
 * grant any access — role is deliberately left unset, and public.users.role
 * stays the column default "free".
 *
 * Server-only. The service-role key never reaches the browser.
 */

const PASSWORD_HASH_SENTINEL = "supabase_auth";
const WALLET_KINDS = ["RM", "DC", "DP"] as const;

/** Set on auth app_metadata for every account this form creates. */
export const OFFICE_FLAG = "created_by_office";

export type LoginEmailKind = "entered" | "alias" | "placeholder";

export type CreatedCustomer = {
  id: string;
  /** The unique address this account signs in with. */
  email: string;
  /** What staff typed, or empty when the field was left blank. */
  contactEmail: string;
  loginEmailKind: LoginEmailKind;
  firstName: string;
  lastName: string;
  /** Shown once, to the staff member who just created the account. Not stored. */
  password: string;
  loginUrl: string;
  referralCode: string;
  /** The code that was accepted, or null when No referrer was chosen. */
  referredByCode: string | null;
  /** Display name of the chosen referrer, or null when No referrer was chosen. */
  referredByName: string | null;
  role: "free";
  createdAt: string;
  createdBy: string;
  warning?: string;
};

export type OfficeCustomerSummary = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  createdAt: string;
  createdBy: string | null;
};

type Fail = { ok: false; status: number; error: string };

function loginUrl(): string {
  return process.env.QUANTEMO_APP_URL || "https://quantemo.ai";
}

function authConfig(): { baseUrl: string; serviceKey: string } | null {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.QUANTEMO_SUPABASE_SERVICE_KEY;
  if (!baseUrl || !serviceKey) return null;
  return { baseUrl, serviceKey };
}

function authHeaders(serviceKey: string): HeadersInit {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
}

let cachedDb: ReturnType<typeof createClient<QuantemoDb>> | null = null;
function db() {
  if (cachedDb) return cachedDb;
  const cfg = authConfig();
  if (!cfg) throw new Error("Quantemo is not configured on this server.");
  cachedDb = createClient<QuantemoDb>(cfg.baseUrl, cfg.serviceKey, { auth: { persistSession: false } });
  return cachedDb;
}

function asId(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

type AuthErrorBody = { message: string; code: string };

async function readAuthError(res: Response): Promise<AuthErrorBody> {
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { msg?: string; message?: string; error?: string; error_code?: string; code?: string | number };
    return {
      message: body.msg || body.message || body.error || text || `Auth request failed (${res.status}).`,
      code: String(body.error_code || body.code || ""),
    };
  } catch {
    return { message: text || `Auth request failed (${res.status}).`, code: "" };
  }
}

function alreadyRegistered(status: number, message: string, code: string): boolean {
  const hay = `${code} ${message}`.toLowerCase();
  return status === 409 || status === 422 || hay.includes("already") || hay.includes("email_exists") || hay.includes("duplicate");
}

type AuthUserRecord = {
  id: string;
  email?: string | null;
  created_at?: string;
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
};

async function getAuthUser(id: string): Promise<AuthUserRecord | null> {
  const cfg = authConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.baseUrl}/auth/v1/admin/users/${id}`, { headers: authHeaders(cfg.serviceKey) });
  if (res.status === 404) return null;
  if (!res.ok) {
    console.error("Quantemo auth lookup failed:", res.status, await res.text());
    return null;
  }
  return (await res.json()) as AuthUserRecord;
}

async function deleteAuthUser(id: string): Promise<boolean> {
  const cfg = authConfig();
  if (!cfg) return false;
  const res = await fetch(`${cfg.baseUrl}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: authHeaders(cfg.serviceKey),
  });
  if (res.ok || res.status === 404) return true;
  console.error("Rolling back Quantemo auth user failed:", id, res.status, await res.text());
  return false;
}

/**
 * Raw REST rather than supabase-js auth.admin.createUser(). That SDK helper
 * throws an opaque AuthRetryableFetchError against this project; a plain fetch
 * to the same endpoint works (see scripts/create-admin.mjs).
 */
async function createAuthUser(
  input: ParsedCustomer,
  loginEmail: string,
  loginEmailKind: LoginEmailKind,
  staffEmail: string,
  referredByCode: string | null,
): Promise<{ ok: true; user: AuthUserRecord } | Fail> {
  const cfg = authConfig();
  if (!cfg) return { ok: false, status: 503, error: "Quantemo is not configured on this server." };

  const createdAt = new Date().toISOString();
  const res = await fetch(`${cfg.baseUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: authHeaders(cfg.serviceKey),
    body: JSON.stringify({
      email: loginEmail,
      password: input.password,
      email_confirm: true,
      // Same shape createProfile reads back out of user_metadata after the OTP.
      user_metadata: {
        first_name: input.firstName,
        last_name: input.lastName,
        referred_by_code: referredByCode,
        whatsapp_contact: input.whatsappE164,
        ic_number: null,
        date_of_birth: input.dob,
        gender: input.gender,
        country: input.country,
        [OFFICE_FLAG]: true,
        office_contact_email: input.email || null,
        office_login_email_kind: loginEmailKind,
      },
      // No `role` key. EmoWave admin is app_metadata.role; leaving it unset
      // means this person is not staff. The office marker is tracking only.
      // Contact email lives here too: user_metadata is editable by the
      // signed-in customer, app_metadata is not.
      app_metadata: {
        [OFFICE_FLAG]: true,
        created_by_office_staff: staffEmail,
        created_by_office_at: createdAt,
        office_contact_email: input.email || null,
        office_login_email_kind: loginEmailKind,
      },
    }),
  });

  if (!res.ok) {
    const err = await readAuthError(res);
    const hay = `${err.code} ${err.message}`.toLowerCase();
    if (hay.includes("password")) return { ok: false, status: 400, error: err.message };
    if (alreadyRegistered(res.status, err.message, err.code)) {
      return {
        ok: false,
        status: 409,
        error:
          "This email is already registered on Quantemo. If they started signing up and never entered the verification code, that unfinished login is still holding the address — it has to be removed before a new account can be created.",
      };
    }
    console.error("Quantemo createUser failed:", res.status, err.code, err.message);
    return { ok: false, status: 502, error: "Quantemo could not create the login. Nothing was saved." };
  }

  const body = (await res.json()) as AuthUserRecord & { user?: AuthUserRecord };
  const createdUser = body.id ? body : body.user;
  if (!createdUser?.id) {
    console.error("Quantemo createUser returned no user id");
    return { ok: false, status: 502, error: "Quantemo could not create the login. Nothing was saved." };
  }

  // Read it back. email_confirm: true should stamp email_confirmed_at; without
  // that stamp the storefront shows the OTP step, which is the opposite of
  // what this form is for. The read also confirms app_metadata.role was not
  // set — that key is EmoWave staff access, and this account must not have it.
  const fresh = await getAuthUser(createdUser.id);
  const user = fresh ?? createdUser;
  if (!user.email_confirmed_at) {
    await deleteAuthUser(createdUser.id);
    return {
      ok: false,
      status: 502,
      error: "Quantemo created the login without confirming the email, so it was removed. Nothing was saved.",
    };
  }

  const role = user.app_metadata?.role;
  if (role === "admin" || role === "superadmin") {
    await deleteAuthUser(createdUser.id);
    return { ok: false, status: 502, error: "The new login came back with an admin role, so it was removed." };
  }

  return { ok: true, user };
}

type ProfileRow = { id: number; uuid: string; role: string | null; is_super_admin: boolean | null; referral_code: string };

async function generateReferralCode(firstName: string): Promise<string> {
  const admin = db();
  const prefix = firstName.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "USER";
  for (let attempt = 0; attempt < 6; attempt++) {
    const suffix = randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    const code = `${prefix}${suffix}`.slice(0, 20);
    const { data, error } = await admin.from("users").select("id").eq("referral_code", code).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return code;
  }
  throw new Error("Could not generate a unique referral code.");
}

type ReferrerRow = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  country: string | null;
  is_active: boolean | null;
  referral_code: string | null;
};

const REFERRER_PAGE = 1000;

function toReferrer(row: ReferrerRow): QuantemoReferrer | null {
  const role = normalizeReferrerRole(row.role);
  if (!role) return null;
  if (row.is_active === false) return null;
  if (!row.referral_code) return null;
  return {
    id: row.id,
    name: referrerDisplayName(row.first_name, row.last_name, row.id),
    role,
    country: referrerCountryLabel(row.country),
  };
}

/**
 * Coaches, masters and grandmasters the office can pick as a referrer.
 * Referral codes stay on the server — the form only receives id, name, role
 * and country. Inactive rows and rows with no code are left out, because
 * picking them could not be applied the way a typed code is applied today.
 *
 * public.users.role is the enum user_role. ILIKE / LIKE are not defined on
 * that type (`operator does not exist: user_role ~~* unknown`), so the list
 * uses an exact `.in("role", …)` match. Every matching account is included;
 * this query does not drop test-style names or ids.
 */
export async function listQuantemoReferrers(): Promise<{ referrers: QuantemoReferrer[] } | Fail> {
  if (!authConfig()) return { ok: false, status: 503, error: "Quantemo is not configured on this server." };

  const admin = db();
  const rows: ReferrerRow[] = [];
  for (let from = 0; ; from += REFERRER_PAGE) {
    const { data, error } = await admin
      .from("users")
      .select("id, first_name, last_name, role, country, is_active, referral_code")
      .in("role", [...REFERRER_ROLES])
      .range(from, from + REFERRER_PAGE - 1);
    if (error) {
      console.error("Quantemo referrer list failed:", error.message);
      return { ok: false, status: 502, error: "Quantemo could not load the referrer list." };
    }
    const page = (data ?? []) as ReferrerRow[];
    rows.push(...page);
    if (page.length < REFERRER_PAGE) break;
  }

  return { referrers: sortReferrers(rows.map(toReferrer).filter((row): row is QuantemoReferrer => row !== null)) };
}

/**
 * Look up the chosen person's referral code on the server. The browser only
 * sends their Quantemo user id. A missing id is the same as leaving the old
 * referral-code field blank.
 */
async function resolveReferrer(
  referrerId: number | null,
): Promise<{ uplineId: number | null; referredByCode: string | null; referredByName: string | null } | Fail> {
  if (!referrerId) {
    const blank = await resolveUpline(null);
    if ("ok" in blank) return blank;
    return { ...blank, referredByName: null };
  }

  const { data, error } = await db()
    .from("users")
    .select("id, first_name, last_name, role, country, is_active, referral_code")
    .eq("id", referrerId)
    .maybeSingle();
  if (error) {
    console.error("Referrer lookup failed:", error.message);
    return { ok: false, status: 502, error: "Quantemo could not check that referrer. Nothing was saved." };
  }
  const row = data as ReferrerRow | null;
  if (!row) {
    return { ok: false, status: 400, error: "That referrer is not on the list. Choose someone else, or No referrer." };
  }
  const referrer = toReferrer(row);
  if (!referrer) {
    return {
      ok: false,
      status: 400,
      error: "That person cannot be a referrer. Choose a coach, master or grandmaster, or No referrer.",
    };
  }

  const upline = await resolveUpline(row.referral_code);
  if ("ok" in upline) return upline;
  return { ...upline, referredByName: referrer.name };
}

/**
 * A typed referral code must match a real, active member. Public signup is
 * looser — fn_resolve_upline silently substitutes the least-loaded coach when
 * the code is wrong — but an office typo would then be saved as someone else's
 * downline with no signal that it happened. Blank still uses that function,
 * which is the storefront's behaviour when the field is left empty.
 */
async function resolveUpline(code: string | null): Promise<{ uplineId: number | null; referredByCode: string | null } | Fail> {
  const admin = db();
  if (!code) {
    const { data, error } = await admin.rpc("fn_resolve_upline", { p_referred_by_code: null });
    if (error) {
      console.error("fn_resolve_upline failed:", error.message);
      return { ok: false, status: 502, error: "Quantemo could not assign an upline. Nothing was saved." };
    }
    return { uplineId: asId(data), referredByCode: null };
  }

  // ilike is case-insensitive, which is what we want, but it also treats
  // % and _ as wildcards. A code of "_" would otherwise match every member.
  const pattern = code.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
  const { data, error } = await admin.from("users").select("id, referral_code, is_active").ilike("referral_code", pattern).limit(2);
  if (error) {
    console.error("Referral lookup failed:", error.message);
    return { ok: false, status: 502, error: "Quantemo could not check that referral code. Nothing was saved." };
  }
  const rows = data ?? [];
  if (rows.length === 0) {
    return { ok: false, status: 400, error: "That referral code does not match any member. Leave it blank to assign the usual coach." };
  }
  if (rows.length > 1) {
    return { ok: false, status: 400, error: "That referral code matches more than one member. Check the spelling." };
  }
  if (rows[0].is_active === false) {
    return { ok: false, status: 400, error: "That referral code belongs to an inactive member. Leave it blank to assign the usual coach." };
  }
  return { uplineId: rows[0].id, referredByCode: rows[0].referral_code };
}

async function existingProfile(email: string): Promise<{ id: number; uuid: string } | null> {
  const { data, error } = await db().from("users").select("id, uuid").eq("email", email).maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

async function loginEmailTaken(email: string): Promise<boolean> {
  return (await existingProfile(email)) !== null;
}

/**
 * Pick the unique address this new account will sign in with.
 *
 * A new unused contact email is used as-is. A reused address becomes a
 * +tag alias so the agent still receives mail, and each customer still
 * gets their own Quantemo login. A blank contact email becomes a unique
 * non-deliverable placeholder. Existing accounts are never rewritten.
 */
async function allocateLoginEmail(
  input: ParsedCustomer,
  reserved: Set<string> = new Set(),
): Promise<{ loginEmail: string; kind: LoginEmailKind } | Fail> {
  const taken = async (email: string) => reserved.has(email) || (await loginEmailTaken(email));

  if (!input.email) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const loginEmail = placeholderLoginEmail(randomBytes(6).toString("hex"));
      if (!(await taken(loginEmail))) return { loginEmail, kind: "placeholder" };
    }
    return { ok: false, status: 502, error: "Could not generate a unique placeholder login email. Nothing was saved." };
  }

  if (!(await taken(input.email))) {
    return { loginEmail: input.email, kind: "entered" };
  }

  for (const candidate of aliasLoginCandidates(input.email, input.firstName, input.lastName)) {
    if (!(await taken(candidate))) return { loginEmail: candidate, kind: "alias" };
  }
  return {
    ok: false,
    status: 409,
    error: "That email is already registered, and a unique login alias could not be created. Try a different contact email.",
  };
}

async function deleteProfile(profileId: number): Promise<void> {
  const admin = db();
  // wallets.user_id does not cascade, so it has to go first or the users
  // delete is rejected. user_family_members does cascade.
  const { error: walletError } = await admin.from("wallets").delete().eq("user_id", profileId);
  if (walletError) console.error("Wallet cleanup failed:", walletError.message);
  const { error } = await admin.from("users").delete().eq("id", profileId);
  if (error) throw new Error(error.message);
}

const PROFILE_INSERT_FAILED =
  "The Quantemo profile could not be saved, so the login that was just created was removed. Nothing was kept.";

async function rollbackAuth(authId: string, email: string): Promise<Fail> {
  const removed = await deleteAuthUser(authId);
  if (removed) return { ok: false, status: 502, error: PROFILE_INSERT_FAILED };
  console.error("Orphan Quantemo auth user left behind after a failed profile insert:", authId, email);
  return {
    ok: false,
    status: 502,
    error: `The profile for ${email} was not saved, and the login could not be removed automatically. Delete that login in Supabase Auth before trying this email again, or the next attempt will say it is already registered.`,
  };
}

export async function createOfficeCustomer(staffEmail: string, raw: unknown): Promise<{ ok: true; customer: CreatedCustomer } | Fail> {
  const parsed = parseCustomerInput(raw);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const input = parsed.value;

  if (!authConfig()) return { ok: false, status: 503, error: "Quantemo is not configured on this server." };

  const reserved = new Set<string>();
  let loginEmail = "";
  let loginEmailKind: LoginEmailKind = "entered";
  let created: { ok: true; user: AuthUserRecord } | Fail | null = null;

  const upline = await resolveReferrer(input.referrerId);
  if ("ok" in upline) return upline;

  let ownCode: string;
  try {
    ownCode = await generateReferralCode(input.firstName);
  } catch (err) {
    console.error("Referral code generation failed:", err);
    return { ok: false, status: 502, error: "Quantemo could not assign a referral code. Nothing was saved." };
  }

  // Auth can still hold an address that public.users does not, for example
  // an unfinished signup. Leave that existing login alone and try the next
  // unique alias or placeholder instead of taking the address over.
  for (let attempt = 0; attempt < 8; attempt++) {
    let allocated: { loginEmail: string; kind: LoginEmailKind } | Fail;
    try {
      allocated = await allocateLoginEmail(input, reserved);
    } catch (err) {
      console.error("Quantemo profile lookup failed:", err);
      return { ok: false, status: 502, error: "Quantemo could not be reached. Nothing was saved." };
    }
    if ("ok" in allocated) return allocated;

    loginEmail = allocated.loginEmail;
    loginEmailKind = allocated.kind;
    created = await createAuthUser(input, loginEmail, loginEmailKind, staffEmail, upline.referredByCode);
    if (created.ok) break;
    if (created.status !== 409) return created;
    reserved.add(loginEmail);
  }
  if (!created?.ok) {
    return {
      ok: false,
      status: 409,
      error: "Could not create a unique login email for this customer. Try a different contact email, or leave it blank.",
    };
  }

  // The chosen referrer's code is stored only after the server has looked it
  // up from their user id. createProfile writes the same columns; role, is_super_admin
  // and is_active are left to their defaults (free / false / true) so this can
  // never insert an admin.
  const { data, error } = await db()
    .from("users")
    .insert({
      uuid: created.user.id,
      first_name: input.firstName,
      last_name: input.lastName,
      email: loginEmail,
      password_hash: PASSWORD_HASH_SENTINEL,
      date_of_birth: input.dob,
      gender: input.gender,
      referral_code: ownCode,
      referred_by_code: upline.referredByCode,
      referrer_id: upline.uplineId,
      upline_id: upline.uplineId,
      whatsapp_contact: input.whatsappE164,
      ic_number: null,
      country: input.country,
    })
    .select("id, uuid, role, is_super_admin, referral_code")
    .single();

  if (error || !data) {
    console.error("Quantemo profile insert failed:", error?.message);
    const duplicate = error?.code === "23505" || (error?.message ?? "").toLowerCase().includes("duplicate");
    const rolled = await rollbackAuth(created.user.id, loginEmail);
    if (duplicate && rolled.ok === false && rolled.error === PROFILE_INSERT_FAILED) {
      return { ok: false, status: 409, error: "This login email is already registered on Quantemo." };
    }
    return rolled;
  }

  const row = data as ProfileRow;
  if (row.role !== "free" || row.is_super_admin === true) {
    console.error("New Quantemo profile was not a free customer:", row.role, row.is_super_admin);
    let removedProfile = false;
    try {
      await deleteProfile(row.id);
      removedProfile = true;
    } catch (err) {
      console.error("Could not remove a non-customer profile:", err);
    }
    const removedAuth = await deleteAuthUser(created.user.id);
    if (!removedProfile || !removedAuth) {
      return {
        ok: false,
        status: 502,
        error: `The new account for ${loginEmail} was not an ordinary customer, and it could not be fully removed. Delete it in Supabase before using this email again.`,
      };
    }
    return { ok: false, status: 502, error: "The new profile was not an ordinary customer, so it was removed." };
  }

  // Same three wallets createProfile seeds. A failure here is logged and
  // reported, not rolled back: the profile row is what checkout needs, and
  // createProfile treats the wallets the same way.
  let warning: string | undefined;
  const { error: walletError } = await db()
    .from("wallets")
    .upsert(
      WALLET_KINDS.map((kind) => ({ user_id: row.id, kind })),
      { onConflict: "user_id,kind", ignoreDuplicates: true },
    );
  if (walletError) {
    console.error("Wallet creation failed for user", row.id, walletError.message);
    warning = "The account was created, but its wallets (RM / DC / DP) could not be seeded. Checkout may still work; the wallet rows can be added later.";
  }

  invalidateOfficeCustomerCache();

  return {
    ok: true,
    customer: {
      id: created.user.id,
      email: loginEmail,
      contactEmail: input.email,
      loginEmailKind,
      firstName: input.firstName,
      lastName: input.lastName,
      password: input.password,
      loginUrl: loginUrl(),
      referralCode: row.referral_code,
      referredByCode: upline.referredByCode,
      referredByName: upline.referredByName,
      role: "free",
      createdAt: created.user.created_at ?? new Date().toISOString(),
      createdBy: staffEmail,
      warning,
    },
  };
}

type ListedAuthUser = AuthUserRecord;

let listCache: { at: number; customers: OfficeCustomerSummary[] } | null = null;
const LIST_CACHE_MS = 15_000;

export function invalidateOfficeCustomerCache(): void {
  listCache = null;
}

/**
 * Accounts this form has created, newest first.
 *
 * The admin list-users endpoint on this project returns 500 for any page
 * larger than one row (and for its email filter). Fetching per_page=1 does
 * not trip it — the same workaround as scripts/create-admin.mjs. There are
 * only a few dozen auth users, so a short parallel scan is enough; this is
 * not a general user directory.
 */
async function scanAuthUsers(): Promise<ListedAuthUser[]> {
  const cfg = authConfig();
  if (!cfg) return [];
  const found: ListedAuthUser[] = [];
  const batchSize = 8;
  const cap = 500;
  let page = 1;

  while (page <= cap) {
    const pages = Array.from({ length: batchSize }, (_, i) => page + i);
    const results = await Promise.all(
      pages.map(async (n) => {
        const res = await fetch(`${cfg.baseUrl}/auth/v1/admin/users?page=${n}&per_page=1`, {
          headers: authHeaders(cfg.serviceKey),
        });
        if (!res.ok) return { kind: "skip" as const };
        const body = (await res.json()) as { users?: ListedAuthUser[] };
        const user = body.users?.[0];
        if (!user) return { kind: "end" as const };
        return { kind: "user" as const, user };
      }),
    );

    let ended = false;
    for (const result of results) {
      if (result.kind === "end") {
        ended = true;
        break;
      }
      if (result.kind === "user") found.push(result.user);
    }
    if (ended) break;
    page += batchSize;
  }
  return found;
}

function summaryFromAuthUser(user: ListedAuthUser): OfficeCustomerSummary | null {
  if (user.app_metadata?.[OFFICE_FLAG] !== true || !user.email) return null;
  const meta = user.user_metadata ?? {};
  const staff = user.app_metadata?.created_by_office_staff;
  return {
    id: user.id,
    email: user.email,
    firstName: typeof meta.first_name === "string" ? meta.first_name : "",
    lastName: typeof meta.last_name === "string" ? meta.last_name : "",
    createdAt: (typeof user.app_metadata?.created_by_office_at === "string" && user.app_metadata.created_by_office_at) || user.created_at || "",
    createdBy: typeof staff === "string" ? staff : null,
  };
}

export async function listOfficeCustomers(): Promise<{ customers: OfficeCustomerSummary[]; warning?: string }> {
  if (!authConfig()) return { customers: [], warning: "Quantemo is not configured on this server." };
  if (listCache && Date.now() - listCache.at < LIST_CACHE_MS) return { customers: listCache.customers };

  try {
    const users = await scanAuthUsers();
    const customers = users
      .map(summaryFromAuthUser)
      .filter((row): row is OfficeCustomerSummary => row !== null)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 20);
    listCache = { at: Date.now(), customers };
    return { customers };
  } catch (err) {
    console.error("Office customer list failed:", err);
    return { customers: [], warning: "The list of office-created accounts could not be loaded." };
  }
}
