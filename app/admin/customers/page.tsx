"use client";

import { useEffect, useState } from "react";
import {
  GENDER_LABEL,
  GENDERS,
  generateCustomerPassword,
  listCountries,
  parseCustomerInput,
  type Gender,
} from "@/lib/quantemoSignupFields";

type Created = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  loginUrl: string;
  referralCode: string;
  referredByCode: string | null;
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
  referralCode: "",
};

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
        body: JSON.stringify(form),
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
            <span className="label">Email</span>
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
            Customer role is free, not admin.
            {created.referredByCode
              ? ` Referral ${created.referredByCode} was applied. Their own code is ${created.referralCode}.`
              : ` No referral code was entered, so Quantemo assigned the usual upline. Their own code is ${created.referralCode}.`}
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
            Email
            <input
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              required
              autoComplete="off"
              spellCheck={false}
              disabled={submitting}
            />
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
          <label className="stack-field span-2">
            Referral code <span className="field-opt">optional</span>
            <input
              value={form.referralCode}
              onChange={(e) => update("referralCode", e.target.value)}
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              disabled={submitting}
            />
            <span className="field-hint">
              Leave blank and Quantemo assigns the usual coach. A code that doesn&apos;t match a member is rejected, so a
              typo isn&apos;t saved as someone else&apos;s downline.
            </span>
          </label>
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
