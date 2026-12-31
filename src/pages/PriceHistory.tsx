import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Ban, Trash2 } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { formatCivilDate } from "@/lib/time";
import { effectiveUnitCents, formatCents, lastPaid, parseEuroToCents, seriesKey, variationPct, weightedAverageCents, type PricePoint } from "@/lib/priceMath";
import { draftHash, draftToForm, emptyForm, emptyRow, formToPayload, parseReceiptDraft, type CapturedDraft, type FormRow, type PurchaseForm } from "@/lib/receiptDraft";
import { DateInput } from "@/components/DateInput";

type Item = { id: string; name: string; category: string; tesco_url: string | null };
type Import = { id: string; status: string; draft: unknown; created_at: string };
/** Compra em edição: digitada (importId null) ou vinda de um rascunho. */
type Editing = { draft: CapturedDraft | null; importId: string | null };

const WARNING: Record<string, MessageKey> = { quantity_unclear: "priceHistory.wQuantity", price_unclear: "priceHistory.wPrice", discount_seen: "priceHistory.wDiscount", substitute: "priceHistory.wSubstitute", unavailable: "priceHistory.wUnavailable" };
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
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<Editing | null>(null);
  const [drafts, setDrafts] = useState<{ id: string; created_at: string; draft: CapturedDraft }[]>([]);
  const [voiding, setVoiding] = useState<Purchase | null>(null);

  const load = useCallback(async () => {
    const [it, h, p, im] = await Promise.all([
      supabase.from("shop_items").select("id, name, category, tesco_url").eq("active", true).order("sort_order"),
      supabase.from("shop_price_history").select("line_id, purchase_id, purchased_on, supplier_code, currency, item_id, description, pack_label, price_basis, quantity, net_cents, created_at, external_ref").order("purchased_on").limit(5000),
      supabase.from("shop_purchases").select("id, purchased_on, external_ref, status, revision, confirmation_basis, document_total_cents").order("purchased_on", { ascending: false }).limit(50),
      supabase.from("receipt_imports").select("id, status, draft, created_at").in("status", ["draft_ready", "needs_review"]).order("created_at", { ascending: false }).limit(20),
    ]);
    const error = it.error || h.error || p.error || im.error;
    setFailed(!!error);
    if (error) return;
    setItems((it.data ?? []) as Item[]);
    setRows((h.data ?? []) as Row[]);
    setPurchases((p.data ?? []) as Purchase[]);
    setDrafts(((im.data ?? []) as Import[]).flatMap((i) => { const draft = parseReceiptDraft(i.draft); return draft ? [{ id: i.id, created_at: i.created_at, draft }] : []; }));
  }, []);
  useEffect(() => void load(), [load]);

  // Rascunho vindo da extensão do navegador (src/extension/tesco). Só vira compra se a pessoa confirmar.
  const receive = useRef<(id: string, draft: CapturedDraft) => Promise<void>>();
  receive.current = async (id, draft) => {
    const { data, error } = await supabase.rpc("save_receipt_import", { p_supplier: "TSC", p_hash: await draftHash(draft), p_source: "tesco_page", p_file_ref: null, p_draft: draft });
    if (error) return toast.error(t(errorKey(error)));
    window.postMessage({ type: "dslodge:receipt-ack", id }, window.location.origin);
    const { data: found } = await supabase.from("receipt_imports").select("id, status").eq("id", data as string).limit(1);
    const status = (found as { status: string }[] | null)?.[0]?.status;
    if (status === "confirmed") return toast.info(t("priceHistory.already"));
    // Um rascunho descartado não reabre: a compra segue sem vínculo com ele.
    setRecording({ draft, importId: status === "rejected" ? null : (data as string) });
    void load();
  };
  const ready = rows !== null;
  useEffect(() => {
    if (!ready) return; // o catálogo precisa estar carregado para casar os produtos
    const seen = new Set<string>();
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin || e.data?.type !== "dslodge:receipt-draft") return;
      const id: unknown = e.data.id, draft = parseReceiptDraft(e.data.draft);
      if (typeof id !== "string" || !draft || seen.has(id)) return;
      seen.add(id);
      void receive.current?.(id, draft);
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "dslodge:receipt-request" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [ready]);

  async function discard(id: string) {
    const { error } = await supabase.rpc("discard_receipt_import", { p_id: id });
    if (error) return toast.error(t(errorKey(error)));
    void load();
  }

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
        <button className="primary" onClick={() => setRecording({ draft: null, importId: null })}><Plus size={16} aria-hidden="true" /> {t("priceHistory.record")}</button>
      </header>

      {drafts.length > 0 && (
        <div className="card">
          <h2>{t("priceHistory.toReview")}</h2>
          <p className="hint">{t("priceHistory.toReviewHint")}</p>
          <ul className="plain-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {drafts.map((d) => (
              <li key={d.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px 16px", padding: "8px 0", borderTop: "1px solid var(--line)" }}>
                <span>{d.draft.purchased_on ? formatCivilDate(d.draft.purchased_on, locale) : t("priceHistory.noDate")} · {d.draft.external_ref ?? t("priceHistory.notRecorded")} · {t("priceHistory.nProducts", { n: d.draft.lines.length })}</span>
                <span style={{ display: "flex", gap: 8 }}>
                  <button className="ghost" onClick={() => void discard(d.id)}>{t("priceHistory.discard")}</button>
                  <button className="primary" onClick={() => setRecording({ draft: d.draft, importId: d.id })}>{t("priceHistory.review")}</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {failed && <LoadFailed onRetry={() => load()} />}
      {rows === null ? !failed && <Skeleton rows={6} label={t("app.loading")} /> : series.length === 0 ? (
        <p className="empty">{t("priceHistory.empty")}</p>
      ) : (
        <>
          <div style={{ maxWidth: "24rem" }}><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("priceHistory.search")} aria-label={t("priceHistory.search")} /></div>
          <table className="table table-stack price-table">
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
                    <td data-label={t("priceHistory.product")}><button type="button" className="link-button person-link" aria-pressed={current?.key === s.key}>{s.name}</button></td>
                    <td data-label={t("priceHistory.pack")}>{s.pack || t("priceHistory.notRecorded")}</td>
                    <td data-label={t("priceHistory.lastPaid")}>{lp ? formatCents(lp.unitCents) : t("priceHistory.notRecorded")}{lp && lp.sameDay > 1 && <small> ({t("priceHistory.sameDay")})</small>}</td>
                    <td data-label={t("priceHistory.average")}>{avg == null ? t("priceHistory.notRecorded") : formatCents(avg)}</td>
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
            <span>{formatCivilDate(p.purchased_on, locale)} · {p.external_ref ?? t("priceHistory.notRecorded")} · r{p.revision}{p.status === "voided" ? ` · ${t("priceHistory.voided")}` : ""}</span>
            {p.status === "confirmed" && <button className="ghost" onClick={() => setVoiding(p)}><Ban size={14} aria-hidden="true" /> {t("priceHistory.void")}</button>}
          </li>
        ))}
      </ul>

      {recording && <RecordDialog key={recording.importId ?? "new"} items={items} editing={recording} onClose={() => setRecording(null)} onDone={(duplicate) => { setRecording(null); if (duplicate) toast.info(t("priceHistory.already")); else toast.success(t("priceHistory.saved")); void load(); }} />}
      {voiding && <VoidDialog purchase={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); void load(); }} />}
    </section>
  );
}

function Detail({ name, pack, points }: { name: string; pack: string; points: PricePoint[] }) {
  const { t, locale } = useI18n();
  const sorted = [...points].sort((a, b) => a.purchasedOn.localeCompare(b.purchasedOn));
  const vals = sorted.map((p) => p.netCents / p.quantity);
  const max = Math.max(...vals), min = Math.min(...vals);
  // Desenho em percentagem: o gráfico estica com a tela e mantém 220 px de altura.
  const x = (i: number) => (vals.length === 1 ? 50 : 2 + (i * 96) / (vals.length - 1));
  const y = (v: number) => (max === min ? 50 : 96 - ((v - min) / (max - min)) * 92);
  const days = [...new Set([sorted[0].purchasedOn, sorted[sorted.length - 1].purchasedOn])];
  return (
    <div className="card">
      <h2>{name}{pack ? ` · ${pack}` : ""}</h2>
      <div className="price-chart">
        <div className="chart-scale" aria-hidden="true">{[...new Set([max, min])].map((v) => <span key={v}>{formatCents(v)}</span>)}</div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={t("priceHistory.chartLabel", { name })}>
          {[4, 50, 96].map((g) => <path key={g} className="grid" d={`M0 ${g}H100`} />)}
          <polyline points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
          {vals.map((v, i) => <path key={i} className="dot" d={`M${x(i)} ${y(v)}h0`} />)}
        </svg>
        <div className="chart-days" aria-hidden="true">{days.map((d) => <span key={d}>{formatCivilDate(d, locale)}</span>)}</div>
      </div>
      <table className="table">
        <thead><tr><th>{t("priceHistory.date")}</th><th>{t("priceHistory.qty")}</th><th>{t("priceHistory.paid")}</th><th>{t("priceHistory.unit")}</th></tr></thead>
        <tbody>{[...sorted].reverse().map((p, i) => <tr key={i}><td>{formatCivilDate(p.purchasedOn, locale)}</td><td>{p.quantity}</td><td>{formatCents(p.netCents)}</td><td>{formatCents(p.netCents / p.quantity)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function RecordDialog({ items, editing, onClose, onDone }: { items: Item[]; editing: Editing; onClose: () => void; onDone: (duplicate: boolean) => void }) {
  const { t } = useI18n();
  const [f, setF] = useState<PurchaseForm>(() => (editing.draft ? draftToForm(editing.draft, items) : emptyForm()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (patch: Partial<PurchaseForm>) => setF((x) => ({ ...x, ...patch }));
  const set = (i: number, patch: Partial<FormRow>) => setF((x) => ({ ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const { ok, balanced, payload } = formToPayload(f, items);

  async function submit() {
    setError(null);
    setBusy(true);
    const { data, error: e } = await supabase.rpc("record_shop_purchase", { p_payload: payload, p_import: editing.importId });
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    onDone(Boolean((data as { duplicate?: boolean } | null)?.duplicate));
  }

  return (
    <Dialog wide title={t(editing.draft ? "priceHistory.reviewTitle" : "priceHistory.record")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" disabled={!ok || busy} onClick={() => void submit()}>{t("priceHistory.confirm")}</button></>}>
      <div className="form">
        {editing.draft && <p className="hint">{t("priceHistory.reviewHint")}</p>}
        <div className="form-grid">
          <label>{t("priceHistory.date")}<DateInput value={f.date} onChange={(v) => put({ date: v })} autoFocus /></label>
          <label>{t("priceHistory.reference")}<input value={f.ref} onChange={(e) => put({ ref: e.target.value })} /></label>
          <label>{t("priceHistory.basis")}
            <select value={f.basis} onChange={(e) => put({ basis: e.target.value as PurchaseForm["basis"] })}>
              <option value="buyer_attestation">{t("priceHistory.bAttest")}</option>
              <option value="final_document">{t("priceHistory.bDoc")}</option>
            </select>
          </label>
        </div>
        {f.rows.map((r, i) => {
          const gross = parseEuroToCents(r.gross);
          const notes = (r.warnings ?? []).filter((w) => WARNING[w] && !(w === "price_unclear" && r.gross) && !(w === "quantity_unclear" && r.qty));
          return (
            <div key={i} style={{ display: "grid", gap: 8, paddingBottom: 12, borderBottom: "1px solid var(--line)" }}>
              <div className="form-grid">
                <label>{t("priceHistory.product")}
                  <select value={r.item_id} onChange={(e) => set(i, { item_id: e.target.value })}>
                    <option value="">{t("priceHistory.other")}</option>
                    {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                  </select>
                </label>
                {(!r.item_id || editing.draft) && <label>{t("priceHistory.description")}<input value={r.description} onChange={(e) => set(i, { description: e.target.value })} /></label>}
                <label>{t("priceHistory.pack")}<input value={r.pack} onChange={(e) => set(i, { pack: e.target.value })} /></label>
                <label>{t("priceHistory.qty")}<input inputMode="numeric" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></label>
                <label>{t("priceHistory.gross")}<input inputMode="decimal" value={r.gross} onChange={(e) => set(i, { gross: e.target.value })} /></label>
                <label>{t("priceHistory.discount")}<input inputMode="decimal" value={r.discount} onChange={(e) => set(i, { discount: e.target.value })} /></label>
              </div>
              {notes.map((w) => <small key={w}>{t(WARNING[w])}{w === "price_unclear" && r.seen?.length ? ` ${t("priceHistory.seen", { list: r.seen.map((c) => formatCents(c)).join(", ") })}` : ""}</small>)}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <small>{Number(r.qty) > 0 && gross != null && `${formatCents(effectiveUnitCents(gross, parseEuroToCents(r.discount) ?? 0, Number(r.qty)) ?? 0)} ${t("priceHistory.perPack")}`}</small>
                {f.rows.length > 1 && <button type="button" className="ghost" onClick={() => put({ rows: f.rows.filter((_, j) => j !== i) })}><Trash2 size={14} aria-hidden="true" /> {t("priceHistory.removeLine")}</button>}
              </div>
            </div>
          );
        })}
        <button type="button" className="ghost" onClick={() => put({ rows: [...f.rows, emptyRow()] })}><Plus size={14} aria-hidden="true" /> {t("priceHistory.addLine")}</button>
        <div className="form-grid">
          <label>{t("priceHistory.deliveryFee")}<input inputMode="decimal" value={f.delivery} onChange={(e) => put({ delivery: e.target.value })} /></label>
          <label>{t("priceHistory.serviceFee")}<input inputMode="decimal" value={f.service} onChange={(e) => put({ service: e.target.value })} /></label>
          <label>{t("priceHistory.orderDiscount")}<input inputMode="decimal" value={f.orderDiscount} onChange={(e) => put({ orderDiscount: e.target.value })} /></label>
          <label>{t("priceHistory.docTotal")}<input inputMode="decimal" value={f.total} onChange={(e) => put({ total: e.target.value })} /></label>
        </div>
        {f.estimated && <label className="check"><input type="checkbox" checked={f.finalChecked} onChange={(e) => put({ finalChecked: e.target.checked })} /> {t("priceHistory.finalCheck")}</label>}
        {!balanced && <Notice kind="error">{t("errors.totalMismatch")}</Notice>}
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
