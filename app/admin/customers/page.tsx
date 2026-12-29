"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  GENDER_LABEL,
  GENDERS,
  generateCustomerPassword,
  listCountries,
  parseCustomerInput,
  type Gender,
} from "@/lib/quantemoSignupFields";
import {
  referrerClosedLabel,
  referrerMeta,
  type QuantemoReferrer,
} from "@/lib/quantemoReferrers";

type Created = {
  id: string;
  email: string;
  contactEmail: string;
  loginEmailKind: "entered" | "alias" | "placeholder";
  firstName: string;
  lastName: string;
  password: string;
  loginUrl: string;
  referralCode: string;
  referredByCode: string | null;
  referredByName: string | null;
  role: "free";
  createdAt: string;
  createdBy: string;
  warning?: string;
};

type Listed = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  createdAt: string;
  createdBy: string | null;
};

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  dob: "",
  gender: "" as Gender | "",
  country: "",
  whatsapp: "",
  referrerId: "",
};

function ReferrerSelect({
  value,
  referrers,
  disabled,
  loading,
  onChange,
}: {
  value: string;
  referrers: QuantemoReferrer[];
  disabled: boolean;
  loading: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = referrers.find((row) => String(row.id) === value) ?? null;
  const closedLabel = loading ? "Loading referrers…" : referrerClosedLabel(selected);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(id: string) {
    onChange(id);
    setOpen(false);
  }

  return (
    <div className={`referrer-select${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="referrer-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled || loading}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{closedLabel}</span>
      </button>
      {open && (
        <ul className="referrer-select-list" id={listId} role="listbox" aria-label="Referred by">
          <li role="presentation">
            <button
              type="button"
              role="option"
              aria-selected={value === ""}
              className={`referrer-select-option${value === "" ? " is-selected" : ""}`}
              onClick={() => choose("")}
            >
              <span>No referrer</span>
              <span className="referrer-select-meta">Quantemo assigns the usual upline</span>
            </button>
          </li>
          {referrers.map((referrer) => {
            const id = String(referrer.id);
            const selectedOption = value === id;
            return (
              <li key={referrer.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedOption}
                  className={`referrer-select-option${selectedOption ? " is-selected" : ""}`}
                  onClick={() => choose(id)}
                >
                  <span>{referrer.name}</span>
                  <span className="referrer-select-meta">{referrerMeta(referrer)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function AddCustomerPage() {
  const [form, setForm] = useState(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [countries, setCountries] = useState<{ code: string; name: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState<"email" | "password" | null>(null);
  // Filled after mount so the server render and the first client render agree.
  const [today, setToday] = useState("");

  const [recent, setRecent] = useState<Listed[]>([]);
  const [listWarning, setListWarning] = useState("");
  const [listLoading, setListLoading] = useState(true);

  const [referrers, setReferrers] = useState<QuantemoReferrer[]>([]);
  const [referrersLoading, setReferrersLoading] = useState(true);
  const [referrersWarning, setReferrersWarning] = useState("");

  // Country names come from Intl, whose default locale differs between the
  // server render and the browser. Filling the list after mount keeps the
  // two renders identical.
  useEffect(() => {
    setCountries(listCountries());
    setToday(new Date().toISOString().slice(0, 10));
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/quantemo-customers")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Could not load recent accounts.");
        return data as { customers?: Listed[]; warning?: string };
      })
      .then((data) => {
        if (!active) return;
        setRecent(data.customers ?? []);
        setListWarning(data.warning ?? "");
      })
      .catch((err: Error) => {
        if (active) setListWarning(err.message);
      })
      .finally(() => {
        if (active) setListLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/quantemo-referrers")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Could not load referrers.");
        return data as { referrers?: QuantemoReferrer[] };
      })
      .then((data) => {
        if (!active) return;
        setReferrers(data.referrers ?? []);
        setReferrersWarning("");
      })
      .catch((err: Error) => {
        if (active) setReferrersWarning(err.message);
      })
      .finally(() => {
        if (active) setReferrersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function update(key: keyof typeof EMPTY, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function copy(which: "email" | "password", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
    } catch {
      setCopied(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const parsed = parseCustomerInput(form);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/quantemo-customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          password: form.password,
          dob: form.dob,
          gender: form.gender,
          country: form.country,
          whatsapp: form.whatsapp,
          referrerId: form.referrerId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not create the account.");
        return;
      }
      const customer = data.customer as Created;
      setCreated(customer);
      setCopied(null);
      setForm(EMPTY);
      setShowPassword(false);
      setRecent((rows) => [
        {
          id: customer.id,
          email: customer.email,
          firstName: customer.firstName,
          lastName: customer.lastName,
          createdAt: customer.createdAt,
          createdBy: customer.createdBy,
        },
        ...rows.filter((row) => row.id !== customer.id),
      ]);
    } catch {
      setError("Could not reach the server. Nothing was saved.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container">
      <h1>Add customer</h1>
      <p className="subtitle">
        Opens a normal Quantemo customer account — already email-verified — so you can sign in as them at quantemo.ai and
        place an order. Public sign-up on the storefront still asks for the verification code. This does not make the
        person an admin.
      </p>

      {created && (
        <div className="card banner-ok" role="status">
          <h2>Account ready</h2>
          <p className="doc-meta" style={{ marginBottom: 0 }}>
            {created.firstName} {created.lastName} can sign in at{" "}
            <a href={created.loginUrl} target="_blank" rel="noreferrer">
              {created.loginUrl.replace(/^https?:\/\//, "")}
            </a>{" "}
            with the email and password below. No verification code. The password is shown only this once.
          </p>
          <div className="confirm-grid">
            <span className="label">Login email</span>
            <code>{created.email}</code>
            <button type="button" className="btn-secondary" onClick={() => copy("email", created.email)}>
              {copied === "email" ? "Copied" : "Copy"}
            </button>
            <span className="label">Password</span>
            <code>{created.password}</code>
            <button type="button" className="btn-secondary" onClick={() => copy("password", created.password)}>
              {copied === "password" ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="field-hint" style={{ marginTop: 12 }}>
            Sign in with the login email above, not a different contact address.
            {created.loginEmailKind === "alias"
              ? ` The contact email ${created.contactEmail} was already registered, so this unique login was created. On Gmail and similar providers, mail to the +address still arrives in the original inbox.`
              : created.loginEmailKind === "placeholder"
                ? " No contact email was entered, so this unique placeholder login was created. Copy it now — it is the address used to sign in."
                : ""}
          </p>
          <p className="field-hint" style={{ marginTop: 12 }}>
            Customer role is free, not admin.
            {created.referredByName
              ? ` Referred by ${created.referredByName}. Their own code is ${created.referralCode}.`
              : ` No referrer was chosen, so Quantemo assigned the usual upline. Their own code is ${created.referralCode}.`}
          </p>
          {created.warning && <p className="error">{created.warning}</p>}
          <button type="button" className="btn-secondary" style={{ marginTop: 12 }} onClick={() => setCreated(null)}>
            Add another
          </button>
        </div>
      )}

      <form className="card" onSubmit={handleSubmit} autoComplete="off" aria-busy={submitting}>
        <div className="form-grid">
          <label className="stack-field">
            First name
            <input
              value={form.firstName}
              onChange={(e) => update("firstName", e.target.value)}
              required
              maxLength={80}
              autoComplete="off"
              disabled={submitting}
            />
          </label>
          <label className="stack-field">
            Last name
            <input
              value={form.lastName}
              onChange={(e) => update("lastName", e.target.value)}
              required
              maxLength={80}
              autoComplete="off"
              disabled={submitting}
            />
          </label>
          <label className="stack-field span-2">
            Email <span className="field-opt">optional</span>
            <input
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={submitting}
            />
            <span className="field-hint">
              Leave blank to create a unique placeholder login. If this email is already used, a unique login such as
              agent+clientname@gmail.com is created so this customer still gets their own account. The Account ready
              screen shows the actual login email.
            </span>
          </label>
          <label className="stack-field span-2">
            Password
            <span className="password-row">
              <input
                type={showPassword ? "text" : "password"}
                value={form.password}
                onChange={(e) => update("password", e.target.value)}
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                spellCheck={false}
                disabled={submitting}
              />
              <button type="button" className="btn-secondary" onClick={() => setShowPassword((v) => !v)} disabled={submitting}>
                {showPassword ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={submitting}
                onClick={() => {
                  update("password", generateCustomerPassword(form.email));
                  setShowPassword(true);
                }}
              >
                Generate
              </button>
            </span>
            <span className="field-hint">At least 8 characters, with an uppercase letter, a lowercase letter, and a number.</span>
          </label>
          <label className="stack-field">
            Date of birth
            <input
              type="date"
              value={form.dob}
              max={today || undefined}
              onChange={(e) => update("dob", e.target.value)}
              required
              disabled={submitting}
            />
          </label>
          <label className="stack-field">
            Gender
            <select value={form.gender} onChange={(e) => update("gender", e.target.value)} required disabled={submitting}>
              <option value="">Select</option>
              {GENDERS.map((gender) => (
                <option key={gender} value={gender}>
                  {GENDER_LABEL[gender]}
                </option>
              ))}
            </select>
          </label>
          <label className="stack-field">
            Country <span className="field-opt">optional</span>
            <select value={form.country} onChange={(e) => update("country", e.target.value)} disabled={submitting}>
              <option value="">Select</option>
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </select>
            <span className="field-hint">Needed when the WhatsApp number is written the local way (012…).</span>
          </label>
          <label className="stack-field">
            WhatsApp
            <input
              type="tel"
              value={form.whatsapp}
              onChange={(e) => update("whatsapp", e.target.value)}
              required
              placeholder="012-345 6789 or +60 12 345 6789"
              autoComplete="off"
              disabled={submitting}
            />
          </label>
          <div className="stack-field span-2">
            Referred by <span className="field-opt">optional</span>
            <ReferrerSelect
              value={form.referrerId}
              referrers={referrers}
              disabled={submitting}
              loading={referrersLoading}
              onChange={(id) => update("referrerId", id)}
            />
            <span className="field-hint">
              Choose the coach, master or grandmaster this customer belongs to, or &quot;No referrer&quot;.
            </span>
            {referrersWarning && (
              <span className="error" role="alert">
                {referrersWarning} You can still create the customer with No referrer.
              </span>
            )}
          </div>
        </div>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" disabled={submitting} style={{ marginTop: 16 }}>
          {submitting ? "Creating…" : "Create customer"}
        </button>
      </form>

      <div className="section-title">Added from this form</div>
      {listLoading && <p className="empty">Loading…</p>}
      {listWarning && <p className="error">{listWarning}</p>}
      {!listLoading && recent.length === 0 && !listWarning && (
        <p className="empty">No accounts have been added from this form yet.</p>
      )}
      {recent.map((row) => (
        <div className="card" key={row.id}>
          <p className="doc-name">
            {[row.firstName, row.lastName].filter(Boolean).join(" ") || row.email}
          </p>
          <p className="doc-meta" style={{ marginBottom: 0 }}>
            {row.email}
            {row.createdAt ? ` · ${new Date(row.createdAt).toLocaleString()}` : ""}
            {row.createdBy ? ` · by ${row.createdBy}` : ""}
          </p>
        </div>
      ))}
    </div>
  );
}
