import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Ban } from "lucide-react";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { formatCivilDate } from "@/lib/time";
import { effectiveUnitCents, formatCents, lastPaid, parseEuroToCents, reconcile, seriesKey, validateDraft, variationPct, weightedAverageCents, type PricePoint } from "@/lib/priceMath";

type Item = { id: string; name: string; category: string };
type Row = { line_id: string; purchase_id: string; purchased_on: string; supplier_code: string; currency: string; item_id: string | null; description: string; pack_label: string | null; price_basis: string; quantity: number; net_cents: number; created_at: string; external_ref: string | null };
type Purchase = { id: string; purchased_on: string; external_ref: string | null; status: string; revision: number; confirmation_basis: string; document_total_cents: number | null };

const toPoint = (r: Row): PricePoint => ({ itemId: r.item_id, packLabel: r.pack_label ?? "", supplierCode: r.supplier_code, currency: r.currency, priceBasis: r.price_basis, purchasedOn: r.purchased_on, quantity: r.quantity, netCents: r.net_cents, createdAt: r.created_at });

/** Preços pagos (não estimativas): só compras confirmadas entram na série. */
export function PriceHistory() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState(false);
  const [voiding, setVoiding] = useState<Purchase | null>(null);

  const load = useCallback(async () => {
    const [it, h, p] = await Promise.all([
      supabase.from("shop_items").select("id, name, category").eq("active", true).order("sort_order"),
      supabase.from("shop_price_history").select("line_id, purchase_id, purchased_on, supplier_code, currency, item_id, description, pack_label, price_basis, quantity, net_cents, created_at, external_ref").order("purchased_on").limit(5000),
      supabase.from("shop_purchases").select("id, purchased_on, external_ref, status, revision, confirmation_basis, document_total_cents").order("purchased_on", { ascending: false }).limit(50),
    ]);
    setItems((it.data ?? []) as Item[]);
    setRows((h.data ?? []) as Row[]);
    setPurchases((p.data ?? []) as Purchase[]);
  }, []);
  useEffect(() => void load(), [load]);

  const series = useMemo(() => {
    const m = new Map<string, { key: string; name: string; pack: string; points: PricePoint[] }>();
    const names = new Map(items.map((i) => [i.id, i.name]));
    for (const r of rows ?? []) {
      const p = toPoint(r);
      const k = seriesKey(p);
      if (!m.has(k)) m.set(k, { key: k, name: (r.item_id && names.get(r.item_id)) || r.description, pack: r.pack_label ?? "", points: [] });
      m.get(k)!.points.push(p);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, items]);

  const shown = series.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const current = series.find((s) => s.key === selected) ?? shown[0];

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("priceHistory.eyebrow")}</span>
          <h1>{t("priceHistory.title")}</h1>
          <p className="hint">{t("priceHistory.hint")}</p>
        </div>
        <button className="primary" onClick={() => setRecording(true)}><Plus size={16} aria-hidden="true" /> {t("priceHistory.record")}</button>
      </header>

      {rows === null ? <Skeleton rows={6} label={t("app.loading")} /> : series.length === 0 ? (
        <p className="empty">{t("priceHistory.empty")}</p>
      ) : (
        <>
          <div style={{ maxWidth: "24rem" }}><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("priceHistory.search")} aria-label={t("priceHistory.search")} /></div>
          <table className="table table-stack">
            <thead><tr><th>{t("priceHistory.product")}</th><th>{t("priceHistory.pack")}</th><th>{t("priceHistory.lastPaid")}</th><th>{t("priceHistory.average")}</th><th>{t("priceHistory.change")}</th><th>{t("priceHistory.purchases")}</th></tr></thead>
            <tbody>
              {shown.map((s) => {
                const lp = lastPaid(s.points);
                const byDay = [...s.points].sort((a, b) => a.purchasedOn.localeCompare(b.purchasedOn));
                const prev = byDay.length > 1 ? byDay[byDay.length - 2] : null;
                const ch = lp && prev ? variationPct(lp.unitCents, prev.netCents / prev.quantity) : null;
                const avg = weightedAverageCents(s.points);
                return (
                  <tr key={s.key} aria-selected={current?.key === s.key} onClick={() => setSelected(s.key)} style={{ cursor: "pointer" }}>
                    <td data-label={t("priceHistory.product")}>{s.name}</td>
                    <td data-label={t("priceHistory.pack")}>{s.pack || "–"}</td>
                    <td data-label={t("priceHistory.lastPaid")}>{lp ? formatCents(lp.unitCents) : "–"}{lp && lp.sameDay > 1 && <small> ({t("priceHistory.sameDay")})</small>}</td>
                    <td data-label={t("priceHistory.average")}>{avg == null ? "–" : formatCents(avg)}</td>
                    <td data-label={t("priceHistory.change")}>{ch == null ? t("priceHistory.na") : `${ch > 0 ? "+" : ""}${ch.toFixed(1)}%`}</td>
                    <td data-label={t("priceHistory.purchases")}>{s.points.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {current && <Detail name={current.name} pack={current.pack} points={current.points} />}
        </>
      )}

      <h2>{t("priceHistory.recent")}</h2>
      <ul className="plain-list" style={{ listStyle: "none", padding: 0, maxWidth: "40rem" }}>
        {purchases.map((p) => (
          <li key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <span>{formatCivilDate(p.purchased_on, locale)} · {p.external_ref ?? "–"} · r{p.revision}{p.status === "voided" ? ` · ${t("priceHistory.voided")}` : ""}</span>
            {p.status === "confirmed" && <button className="ghost" onClick={() => setVoiding(p)}><Ban size={14} aria-hidden="true" /> {t("priceHistory.void")}</button>}
          </li>
        ))}
      </ul>

      {recording && <RecordDialog items={items} onClose={() => setRecording(false)} onDone={() => { setRecording(false); toast.success(t("priceHistory.saved")); void load(); }} />}
      {voiding && <VoidDialog purchase={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); void load(); }} />}
    </section>
  );
}

function Detail({ name, pack, points }: { name: string; pack: string; points: PricePoint[] }) {
  const { t, locale } = useI18n();
  const sorted = [...points].sort((a, b) => a.purchasedOn.localeCompare(b.purchasedOn));
  const vals = sorted.map((p) => p.netCents / p.quantity);
  const max = Math.max(...vals), min = Math.min(...vals);
  const W = 560, H = 140, pad = 8;
  const x = (i: number) => (vals.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (vals.length - 1));
  const y = (v: number) => (max === min ? H / 2 : H - pad - ((v - min) / (max - min)) * (H - 2 * pad));
  return (
    <div className="card">
      <h2>{name}{pack ? ` · ${pack}` : ""}</h2>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("priceHistory.chartLabel", { name })} style={{ width: "100%", height: "auto" }}>
        <polyline fill="none" stroke="var(--accent, currentColor)" strokeWidth="2" points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
        {vals.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="var(--accent, currentColor)" />)}
      </svg>
      <table className="table">
        <thead><tr><th>{t("priceHistory.date")}</th><th>{t("priceHistory.qty")}</th><th>{t("priceHistory.paid")}</th><th>{t("priceHistory.unit")}</th></tr></thead>
        <tbody>{[...sorted].reverse().map((p, i) => <tr key={i}><td>{formatCivilDate(p.purchasedOn, locale)}</td><td>{p.quantity}</td><td>{formatCents(p.netCents)}</td><td>{formatCents(p.netCents / p.quantity)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

type DraftRow = { item_id: string; description: string; pack: string; qty: string; gross: string; discount: string };
const emptyRow = (): DraftRow => ({ item_id: "", description: "", pack: "", qty: "1", gross: "", discount: "" });

function RecordDialog({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [date, setDate] = useState("");
  const [ref, setRef] = useState("");
  const [basis, setBasis] = useState<"buyer_attestation" | "final_document">("buyer_attestation");
  const [delivery, setDelivery] = useState("");
  const [total, setTotal] = useState("");
  const [rows, setRows] = useState<DraftRow[]>([emptyRow()]);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<DraftRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const lines = rows.map((r) => ({
    item_id: r.item_id || null, description: r.description || items.find((i) => i.id === r.item_id)?.name || "", pack_label: r.pack || undefined,
    quantity: Number(r.qty), gross_cents: parseEuroToCents(r.gross) ?? -1, discount_cents: r.discount ? parseEuroToCents(r.discount) ?? 0 : 0,
  }));
  const problems = validateDraft({ supplier_code: "TSC", purchased_on: date, lines });
  const linesNet = lines.reduce((a, l) => a + Math.max(0, l.gross_cents) - l.discount_cents, 0);
  const totalCents = total ? parseEuroToCents(total) : null;
  const rec = reconcile({ linesNet, delivery: parseEuroToCents(delivery) ?? 0, service: 0, orderDiscount: 0, documentTotal: totalCents });

  async function submit() {
    setError(null);
    const { error: e } = await supabase.rpc("record_shop_purchase", {
      p_payload: { supplier_code: "TSC", purchased_on: date, external_ref: ref, source_type: "manual", confirmation_basis: basis, delivery_fee_cents: parseEuroToCents(delivery) ?? 0, document_total_cents: totalCents, lines },
      p_import: null,
    });
    if (e) return setError(t(errorKey(e)));
    onDone();
  }

  return (
    <Dialog wide title={t("priceHistory.record")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" disabled={problems.length > 0 || !rec.ok} onClick={() => void submit()}>{t("priceHistory.confirm")}</button></>}>
      <div className="form">
        <div className="form-grid">
          <label>{t("priceHistory.date")}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus /></label>
          <label>{t("priceHistory.reference")}<input value={ref} onChange={(e) => setRef(e.target.value)} /></label>
          <label>{t("priceHistory.basis")}
            <select value={basis} onChange={(e) => setBasis(e.target.value as typeof basis)}>
              <option value="buyer_attestation">{t("priceHistory.bAttest")}</option>
              <option value="final_document">{t("priceHistory.bDoc")}</option>
            </select>
          </label>
        </div>
        {rows.map((r, i) => (
          <div className="form-grid" key={i}>
            <label>{t("priceHistory.product")}
              <select value={r.item_id} onChange={(e) => set(i, { item_id: e.target.value })}>
                <option value="">{t("priceHistory.other")}</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
            </label>
            {!r.item_id && <label>{t("priceHistory.description")}<input value={r.description} onChange={(e) => set(i, { description: e.target.value })} /></label>}
            <label>{t("priceHistory.pack")}<input value={r.pack} onChange={(e) => set(i, { pack: e.target.value })} /></label>
            <label>{t("priceHistory.qty")}<input inputMode="numeric" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></label>
            <label>{t("priceHistory.gross")}<input inputMode="decimal" value={r.gross} onChange={(e) => set(i, { gross: e.target.value })} /></label>
            <label>{t("priceHistory.discount")}<input inputMode="decimal" value={r.discount} onChange={(e) => set(i, { discount: e.target.value })} /></label>
            {Number(r.qty) > 0 && parseEuroToCents(r.gross) != null && <small>{formatCents(effectiveUnitCents(parseEuroToCents(r.gross)!, parseEuroToCents(r.discount) ?? 0, Number(r.qty)) ?? 0)} {t("priceHistory.perPack")}</small>}
          </div>
        ))}
        <button type="button" className="ghost" onClick={() => setRows((rs) => [...rs, emptyRow()])}><Plus size={14} aria-hidden="true" /> {t("priceHistory.addLine")}</button>
        <div className="form-grid">
          <label>{t("priceHistory.deliveryFee")}<input inputMode="decimal" value={delivery} onChange={(e) => setDelivery(e.target.value)} /></label>
          <label>{t("priceHistory.docTotal")}<input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
        </div>
        {!rec.ok && <Notice kind="error">{t("errors.totalMismatch")}</Notice>}
        <Notice kind="error">{error}</Notice>
      </div>
    </Dialog>
  );
}

function VoidDialog({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    const { error: e } = await supabase.rpc("void_shop_purchase", { p_id: purchase.id, p_reason: reason });
    if (e) return setError(t(errorKey(e)));
    onDone();
  }
  return (
    <Dialog title={t("priceHistory.void")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" disabled={!reason.trim()} onClick={() => void submit()}>{t("priceHistory.void")}</button></>}>
      <div className="form">
        <p className="hint">{t("priceHistory.voidHint")}</p>
        <label>{t("purchases.reason")}<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></label>
        <Notice kind="error">{error}</Notice>
      </div>
    </Dialog>
  );
}
