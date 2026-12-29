"use client";

import { useEffect, useState } from "react";
import { UNLINKED_CLIENT_MESSAGE, formatRmPrice } from "@/lib/staffReportCatalog";

type EmowaveBuyerSummary = {
  buyerId: number;
  buyerName: string;
  buyerEmail: string | null;
  totalOrders: number;
  latestOrderAt: string;
  pendingOrderIds: number[];
  importedAssessmentIds: string[];
};

type Round = {
  id: string;
  name: string;
  factCount: number;
  reportCount: number;
  age: number | null;
  createdAt: string;
  sources: string[];
};

type ClientRow = {
  id: string;
  quantemoUuid: string | null;
  linked: boolean;
  name: string;
  email: string | null;
  rounds: Round[];
};

type Filter = "all" | "unlinked" | "empty";

type StaffProduct = {
  sku: string;
  label: string;
  name: string;
  priceRm: number;
  available: boolean;
};

type RecordTarget = {
  client: ClientRow;
  round: Round;
};

export default function ClientsPage() {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const [buyers, setBuyers] = useState<EmowaveBuyerSummary[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState("");
  const [importingBuyerId, setImportingBuyerId] = useState<number | null>(null);

  const [recordTarget, setRecordTarget] = useState<RecordTarget | null>(null);
  const [products, setProducts] = useState<StaffProduct[]>([]);
  const [productsError, setProductsError] = useState("");
  const [productsLoading, setProductsLoading] = useState(false);
  const [pickedSku, setPickedSku] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordError, setRecordError] = useState("");
  const [recordOk, setRecordOk] = useState("");
  const [requestId, setRequestId] = useState("");

  function loadClients() {
    fetch("/api/clients")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load clients (HTTP ${res.status}).`);
        return res.json();
      })
      .then((data) => setClients(data.clients ?? []))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load clients."))
      .finally(() => setLoading(false));
  }

  function loadOrders() {
    setOrdersLoading(true);
    fetch("/api/quantemo-orders")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load Quantemo orders (HTTP ${res.status}).`);
        return res.json();
      })
      .then((data) => setBuyers(data.buyers ?? []))
      .catch((err) => setOrdersError(err instanceof Error ? err.message : "Failed to load Quantemo orders."))
      .finally(() => setOrdersLoading(false));
  }

  useEffect(() => {
    loadClients();
    loadOrders();
  }, []);

  // One buyer can have several pending purchases at once (e.g. bought 5
  // times before ever being imported) — import each in turn rather than
  // needing a separate bulk-import API route.
  async function handleImport(buyer: EmowaveBuyerSummary) {
    setImportingBuyerId(buyer.buyerId);
    try {
      for (const orderId of buyer.pendingOrderIds) {
        const res = await fetch(`/api/quantemo-orders/${orderId}/import`, { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `Import failed for order #${orderId}.`);
      }
      loadOrders();
      loadClients();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setImportingBuyerId(null);
    }
  }

  // "Empty" means every round has zero facts — that's the signature of the
  // records left behind when a PDF's name couldn't be read and the upload
  // fell back to the filename, so it's worth being able to isolate them.
  const isEmpty = (c: ClientRow) => c.rounds.every((r) => r.factCount === 0);

  const shown = clients.filter((c) => {
    if (filter === "unlinked" && c.linked) return false;
    if (filter === "empty" && !isEmpty(c)) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || (c.email ?? "").toLowerCase().includes(q);
  });

  const linkedCount = clients.filter((c) => c.linked).length;
  const picked = products.find((p) => p.sku === pickedSku) ?? null;

  function openRecord(client: ClientRow, round: Round) {
    if (!client.linked) return;
    setRecordTarget({ client, round });
    setPickedSku("");
    setConfirming(false);
    setRecording(false);
    setRecordError("");
    setRecordOk("");
    setRequestId(crypto.randomUUID());
    setProductsLoading(true);
    setProductsError("");
    fetch("/api/staff-reports")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `Could not load report prices (HTTP ${res.status}).`);
        return data;
      })
      .then((data) => setProducts(data.products ?? []))
      .catch((err) => setProductsError(err instanceof Error ? err.message : "Could not load report prices."))
      .finally(() => setProductsLoading(false));
  }

  function closeRecord() {
    if (recording) return;
    setRecordTarget(null);
    setConfirming(false);
    setRecordError("");
  }

  async function submitRecord() {
    if (!recordTarget || !picked || recording) return;
    setRecording(true);
    setRecordError("");
    try {
      const res = await fetch("/api/staff-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assessmentId: recordTarget.round.id,
          sku: picked.sku,
          requestId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Recording the report failed.");
      setRecordOk(
        data.alreadyRecorded
          ? `${picked.label} is already recorded for ${recordTarget.client.name} at ${formatRmPrice(picked.priceRm)}.`
          : `${picked.label} recorded for ${recordTarget.client.name} at ${formatRmPrice(picked.priceRm)}. Send to Quantemo can now deliver it.`,
      );
      setConfirming(false);
      loadOrders();
      loadClients();
    } catch (err) {
      setRecordError(err instanceof Error ? err.message : "Recording the report failed.");
    } finally {
      setRecording(false);
    }
  }

  return (
    <div className="container wide">
      <h1>Clients</h1>
      <p className="subtitle" style={{ marginBottom: 18 }}>
        Everyone on file, with the rounds and reports belonging to each. A client links to their Quantemo account when that
        account is known — unlinked ones still work, but their repeat purchases can&apos;t be recognised as the same person.
      </p>

      <div className="card">
        <p className="doc-name" style={{ marginBottom: 4 }}>
          Recent Quantemo purchases
        </p>
        <p className="doc-meta" style={{ marginBottom: 14 }}>
          Paid orders for any EmoWave report, straight from Quantemo. This updates automatically once EmoWave is deployed
          with a public URL (Quantemo can then notify it directly) — until then, click Add to pull one in manually.
        </p>

        {ordersLoading && <p className="empty">Loading…</p>}
        {!ordersLoading && ordersError && <p className="error">⚠ {ordersError}</p>}
        {!ordersLoading && !ordersError && buyers.length === 0 && <p className="empty">No paid EmoWave orders yet.</p>}

        {!ordersLoading &&
          !ordersError &&
          buyers.map((b) => (
            <div className="round-row" key={b.buyerId}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="round-title">{b.buyerName}</div>
                <div className="round-meta">
                  {b.totalOrders} purchase{b.totalOrders === 1 ? "" : "s"} · latest {new Date(b.latestOrderAt).toLocaleDateString()}
                  {b.buyerEmail && ` · ${b.buyerEmail}`}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {b.importedAssessmentIds.length > 0 && (
                  <a className="tag tag-ok" href={`/admin/workspace?id=${b.importedAssessmentIds[0]}`}>
                    ✓ {b.importedAssessmentIds.length} in EmoSpace
                  </a>
                )}
                {b.pendingOrderIds.length > 0 && (
                  <button className="btn-secondary round-open" onClick={() => handleImport(b)} disabled={importingBuyerId === b.buyerId}>
                    {importingBuyerId === b.buyerId
                      ? "Adding…"
                      : `+ Add${b.pendingOrderIds.length > 1 ? ` ${b.pendingOrderIds.length}` : ""} to EmoSpace`}
                  </button>
                )}
              </div>
            </div>
          ))}
      </div>

      <div className="card">
        <div className="client-toolbar">
          <input
            type="search"
            placeholder="Search name or email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search clients"
          />
          <div className="filter-chips">
            {(
              [
                ["all", `All (${clients.length})`],
                ["unlinked", `Not linked (${clients.length - linkedCount})`],
                ["empty", `No data (${clients.filter(isEmpty).length})`],
              ] as [Filter, string][]
            ).map(([value, label]) => (
              <button key={value} className="gen-option" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && <p className="empty">Loading…</p>}
      {error && <p className="error">⚠ {error}</p>}
      {!loading && !error && shown.length === 0 && <p className="empty">No clients match.</p>}

      {shown.map((c) => (
        <div className="card client-card" key={c.id}>
          <div className="client-head">
            <div style={{ minWidth: 0 }}>
              <p className="doc-name" style={{ marginBottom: 2 }}>
                {c.name}
              </p>
              <p className="doc-meta" style={{ marginBottom: 0 }}>
                {c.linked ? (
                  <span className="tag tag-ok">✓ linked</span>
                ) : (
                  <span className="tag tag-warn">not linked</span>
                )}{" "}
                {c.email ?? "no email on file"} · {c.rounds.length} {c.rounds.length === 1 ? "round" : "rounds"}
              </p>
            </div>
          </div>

          {c.rounds.map((r, i) => (
            <div className="round-row" key={r.id}>
              <div className="round-no">{c.rounds.length - i}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="round-title">
                  #{r.id} — {r.name}
                </div>
                <div className="round-meta">
                  {r.factCount} facts
                  {r.age !== null && ` · age ${r.age}`}
                  {r.reportCount > 0 && ` · ${r.reportCount} stored report${r.reportCount === 1 ? "" : "s"}`}
                  {" · "}
                  {new Date(r.createdAt).toLocaleDateString()}
                </div>
                <div className="round-sources">
                  {r.sources.length > 0 ? (
                    r.sources.map((s) => (
                      <span className="tag" key={s}>
                        {s}
                      </span>
                    ))
                  ) : (
                    <span className="tag tag-warn">no sources</span>
                  )}
                </div>
              </div>
              <div className="round-actions">
                {c.linked ? (
                  <button className="btn-secondary round-open" type="button" onClick={() => openRecord(c, r)}>
                    Record report
                  </button>
                ) : (
                  <button
                    className="btn-secondary round-open"
                    type="button"
                    disabled
                    title={UNLINKED_CLIENT_MESSAGE}
                  >
                    Record report
                  </button>
                )}
                <a className="btn-secondary round-open" href={`/admin/workspace?id=${r.id}`}>
                  Open
                </a>
              </div>
            </div>
          ))}
          {!c.linked && c.rounds.length > 0 && (
            <p className="doc-meta" style={{ marginTop: 8, marginBottom: 0 }}>
              {UNLINKED_CLIENT_MESSAGE}
            </p>
          )}
        </div>
      ))}

      {recordTarget && (
        <div className="modal-overlay" onClick={closeRecord} role="presentation">
          <div
            onClick={(e) => e.stopPropagation()}
            className="card modal modal-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-report-title"
          >
            <div className="modal-head">
              <h3 id="record-report-title">{confirming ? "Confirm this report" : "Record report"}</h3>
            </div>
            {!confirming && (
              <>
                <p className="confirm-body">
                  Record a report for {recordTarget.client.name} on round #{recordTarget.round.id}. The order is
                  charged at the full Quantemo price, then paid from credits added for this recording, so the
                  client&apos;s balance stays the same.
                </p>
                {productsLoading && <p className="empty">Loading prices…</p>}
                {productsError && <p className="error">⚠ {productsError}</p>}
                {!productsLoading && !productsError && (
                  <div className="record-report-types">
                    {products.map((p) => (
                      <button
                        key={p.sku}
                        type="button"
                        className="gen-option"
                        aria-pressed={pickedSku === p.sku}
                        disabled={!p.available}
                        onClick={() => setPickedSku(p.sku)}
                      >
                        {p.label} · {p.available ? formatRmPrice(p.priceRm) : "unavailable"}
                      </button>
                    ))}
                  </div>
                )}
                {recordError && (
                  <p className="error" role="alert">
                    ⚠ {recordError}
                  </p>
                )}
                {recordOk && <p className="doc-meta">{recordOk}</p>}
                <div className="modal-actions">
                  <button className="btn-secondary" type="button" onClick={closeRecord}>
                    {recordOk ? "Close" : "Cancel"}
                  </button>
                  {!recordOk && (
                    <button type="button" disabled={!picked?.available} onClick={() => setConfirming(true)}>
                      Continue
                    </button>
                  )}
                </div>
              </>
            )}
            {confirming && picked && (
              <>
                <p className="confirm-body">
                  Record {picked.label} for {recordTarget.client.name} at {formatRmPrice(picked.priceRm)}?
                </p>
                <p className="confirm-body">
                  Quantemo will show this as a paid order at the full price. The client&apos;s credit balance ends
                  the same as before.
                </p>
                {recordError && (
                  <p className="error" role="alert">
                    ⚠ {recordError}
                  </p>
                )}
                <div className="modal-actions">
                  <button className="btn-secondary" type="button" disabled={recording} onClick={() => setConfirming(false)}>
                    Back
                  </button>
                  <button type="button" disabled={recording} onClick={() => void submitRecord()}>
                    {recording ? "Recording…" : "Record report"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
