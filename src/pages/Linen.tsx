import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Printer } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { formatCivilDate, formatDateTime } from "@/lib/time";
import { residentName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useLodgeState } from "@/lib/activeLodge";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

export const LINEN_ITEMS = ["towel", "sheet", "pillowcase", "blanket"] as const;
export type LinenItem = (typeof LINEN_ITEMS)[number];
export type Counts = Record<LinenItem, number>;
export type LinenRow = {
  linen_bed_id: string; bed_id: string; bed_label: string; room_kind: "room" | "apartment"; room_code: string; room_sort: number; bed_number: number;
  resident_id: string | null; first_name: string | null; last_name: string | null; marks: Partial<Record<LinenItem, { by: string; at: string }>>;
};
type LinenSummary = { status: "open" | "closed"; opening: Counts; distributed: Counts; received: Counts; sent: Counts; variance: Counts; stock: Counts };
type WeekItem = { id: string; week_start: string; status: "open" | "closed"; closed_by_name: string | null; closed_at: string | null };
export const ITEM_LABEL: Record<LinenItem, MessageKey> = { towel: "linen.towel", sheet: "linen.sheet", pillowcase: "linen.pillowcase", blanket: "linen.blanket" };

/** Linen Control: folha semanal de troca de enxoval. Item marcado = entregue; em branco = não entregue (sem motivo). */
export function Linen() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, staff } = useAuth();
  const toast = useToast();
  const [lodgeId, setLodgeId] = useLodgeState();
  const [weekId, setWeekId] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<WeekItem[]>([]);
  const [rows, setRows] = useState<LinenRow[] | null>(null);
  const [summary, setSummary] = useState<LinenSummary | null>(null);
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [closing, setClosing] = useState(false);
  const [lit, setLit] = useState<{ bed: string; item: LinenItem } | null>(null); // linha e coluna da marca em foco
  const begin = useLatestRequest();
  const canWrite = canWriteLodge(lodgeId);
  const closed = summary?.status === "closed";

  const loadWeeks = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("linen_weeks_list", { p_lodge: lodgeId });
    if (e) return null;
    setWeeks((data ?? []) as WeekItem[]);
    return (data ?? []) as WeekItem[];
  }, [lodgeId]);

  // Ao trocar de casa: quem pode lançar abre (ou reabre) a semana vigente; quem só lê vê a mais recente.
  useEffect(() => {
    if (!lodgeId) return;
    const isLatest = begin();
    setWeekId(null); setWeeks([]); // a semana da outra casa não serve aqui
    setRows(null); setSummary(null); setError(null); setFailed(false);
    void (async () => {
      let id: string | null = null;
      if (canWrite) {
        const { data, error: e } = await supabase.rpc("open_linen_week", { p_lodge: lodgeId });
        if (!isLatest()) return;
        if (e) setError(t(errorKey(e))); else id = data as string;
      }
      const list = await loadWeeks();
      if (!isLatest()) return;
      if (!list) return setFailed(true);
      setWeekId(id ?? list[0]?.id ?? null);
      if (!id && !list[0]) setRows([]);
    })();
  }, [lodgeId, canWrite, begin, loadWeeks, attempt, t]);

  const loadSheet = useCallback(async () => {
    if (!weekId) return;
    const isLatest = begin();
    setFailed(false);
    const [{ data: sheet, error: e1 }, { data: sum, error: e2 }] = await Promise.all([
      supabase.rpc("linen_sheet", { p_week: weekId }),
      supabase.rpc("linen_summary", { p_week: weekId }),
    ]);
    if (!isLatest()) return;
    if (e1 || e2) { setRows(null); return setFailed(true); }
    setRows((sheet ?? []) as LinenRow[]);
    setSummary(sum as LinenSummary);
  }, [weekId, begin]);
  useEffect(() => { void loadSheet(); }, [loadSheet]);

  const refreshSummary = useCallback(async () => {
    if (!weekId) return;
    const { data } = await supabase.rpc("linen_summary", { p_week: weekId });
    if (data) setSummary(data as LinenSummary);
  }, [weekId]);

  async function toggle(row: LinenRow, item: LinenItem) {
    const done = !row.marks[item];
    setError(null);
    const { error: e } = await supabase.rpc("mark_linen", { p_linen_bed: row.linen_bed_id, p_item: item, p_done: done });
    if (e) return setError(t(errorKey(e)));
    setRows((cur) => (cur ?? []).map((r) => {
      if (r.linen_bed_id !== row.linen_bed_id) return r;
      const marks = { ...r.marks };
      if (done) marks[item] = { by: staff?.display_name || staff?.full_name || "", at: new Date().toISOString() }; else delete marks[item];
      return { ...r, marks };
    }));
    void refreshSummary();
  }

  const shown = useMemo(() => {
    const q = term.trim().toLowerCase();
    if (!q) return rows ?? [];
    return (rows ?? []).filter((r) => r.bed_label.toLowerCase().includes(q) || `${r.first_name ?? ""} ${r.last_name ?? ""}`.toLowerCase().includes(q));
  }, [rows, term]);

  const week = weeks.find((w) => w.id === weekId);
  const printHref = `/linen/print?lodge=${lodgeId}&week=${weekId ?? ""}`;
  const tip = (m?: { by: string; at: string }) => (m ? t("linen.markedBy", { name: m.by, when: formatDateTime(m.at, locale) }) : undefined);

  return (
    <section className="page linen-page">
      <header className="page-header">
        <div>
          <h1>{t("linen.title")}</h1>
          <p className="hint">{t("linen.intro")}</p>
        </div>
      </header>
      <div className="toolbar no-print">
        <LodgeTabs value={lodgeId} onChange={(id) => setLodgeId(id)} />
        {weeks.length > 0 && (
          <label className="inline-field">{t("linen.week")}
            <select value={weekId ?? ""} onChange={(e) => setWeekId(e.target.value)}>
              {weeks.map((w) => <option key={w.id} value={w.id}>{formatCivilDate(w.week_start, locale)}{w.status === "closed" ? ` · ${t("linen.closed")}` : ""}</option>)}
            </select>
          </label>
        )}
        {summary && <span className={`tag ${closed ? "" : "tag-ok"}`}>{closed ? t("linen.closed") : t("linen.open")}</span>}
        <input type="search" placeholder={t("linen.search")} aria-label={t("linen.search")} value={term} onChange={(e) => setTerm(e.target.value)} />
        {weekId && <Link className="button-link" to={printHref} target="_blank"><Printer size={16} aria-hidden="true" /> {t("linen.print")}</Link>}
        {isManagement && weekId && !closed && <button type="button" className="primary" onClick={() => setClosing(true)}>{t("linen.closeWeek")}</button>}
        {isManagement && weekId && closed && (
          <button type="button" onClick={async () => {
            const { error: e } = await supabase.rpc("reopen_linen_week", { p_week: weekId });
            if (e) return setError(t(errorKey(e)));
            await Promise.all([loadSheet(), loadWeeks()]);
          }}>{t("linen.reopen")}</button>
        )}
      </div>
      {closed && week?.closed_by_name && <Notice kind="info">{t("linen.closedBy", { name: week.closed_by_name, when: week.closed_at ? formatDateTime(week.closed_at, locale) : "" })}</Notice>}
      <Notice kind="error">{error}</Notice>

      {failed ? <LoadFailed onRetry={() => { if (weekId) void loadSheet(); else setAttempt((n) => n + 1); }} /> : rows === null ? (
        <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>
      ) : rows.length === 0 ? (
        <p className="muted">{t("linen.empty")}</p>
      ) : (
        <div className="table-wrap linen-wrap" tabIndex={0} role="region" aria-label={t("linen.title")}>
          <table className="table linen-table">
            <thead>
              <tr>
                <th className="linen-fixed">{t("linen.bed")}</th>
                <th className="linen-fixed">{t("linen.resident")}</th>
                {LINEN_ITEMS.map((i) => <th key={i} className={`linen-item${lit?.item === i ? " is-lit" : ""}`}>{t(ITEM_LABEL[i])}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.linen_bed_id} className={lit?.bed === r.linen_bed_id ? "row-lit" : undefined}>
                  <td className="room-cell linen-fixed">{r.bed_label}</td>
                  <td className="linen-fixed">{r.resident_id ? residentName({ first_name: r.first_name ?? "", last_name: r.last_name ?? "" }) : <em className="muted">{t("linen.emptyBed")}</em>}</td>
                  {LINEN_ITEMS.map((i) => (
                    <td key={i} className={`linen-item${lit?.item === i ? " is-lit" : ""}`}>
                      <label className="linen-target"><input type="checkbox" className="linen-box" checked={!!r.marks[i]} disabled={!canWrite || closed}
                        aria-label={`${r.bed_label} ${t(ITEM_LABEL[i])}`} title={tip(r.marks[i])} onFocus={() => setLit({ bed: r.linen_bed_id, item: i })} onBlur={() => setLit(null)} onChange={() => void toggle(r, i)} /></label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {summary && weekId && <Totals key={`${weekId}-${JSON.stringify(summary.received)}-${JSON.stringify(summary.sent)}-${JSON.stringify(summary.opening)}`}
        weekId={weekId} summary={summary} canWrite={canWrite}
        onSaved={() => { toast.success(t("linen.saved")); void refreshSummary(); }} onError={(m) => setError(m)} />}

      {closing && weekId && (
        <Dialog
          title={t("linen.closeWeek")}
          onClose={() => setClosing(false)}
          footer={
            <>
              <DialogCancel>{t("app.cancel")}</DialogCancel>
              <button className="primary" onClick={async () => {
                const { error: e } = await supabase.rpc("close_linen_week", { p_week: weekId });
                setClosing(false);
                if (e) return setError(t(errorKey(e)));
                toast.success(t("linen.closedOk"));
                await Promise.all([loadSheet(), loadWeeks()]);
              }}>{t("linen.closeWeek")}</button>
            </>
          }
        >
          <p>{t("linen.closeBody")}</p>
        </Dialog>
      )}
    </section>
  );
}

function Totals({ weekId, summary, canWrite, onSaved, onError }: {
  weekId: string; summary: LinenSummary; canWrite: boolean; onSaved: () => void; onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [received, setReceived] = useState<Counts>(summary.received);
  const [sent, setSent] = useState<Counts>(summary.sent);
  const [busy, setBusy] = useState(false);
  const closed = summary.status === "closed";
  const edit = canWrite && !closed;
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  async function save() {
    setBusy(true);
    const res = await supabase.rpc("save_linen_totals", { p_week: weekId, p_received: received, p_sent: sent });
    setBusy(false);
    if (res.error) return onError(t(errorKey(res.error)));
    onSaved();
  }
  const field = (state: Counts, set: (c: Counts) => void, item: LinenItem, label: string, enabled: boolean) => (
    <input type="number" min={0} inputMode="numeric" className="linen-count" value={state[item]} disabled={!enabled}
      aria-label={`${label} ${t(ITEM_LABEL[item])}`} onChange={(e) => set({ ...state, [item]: num(e.target.value) })} />
  );
  return (
    <section className="card linen-totals">
      <h2>{t("linen.totals")}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t("linen.item")}</th><th>{t("linen.distributed")}</th><th>{t("linen.received")}</th><th>{t("linen.sent")}</th>
            </tr>
          </thead>
          <tbody>
            {LINEN_ITEMS.map((i) => (
              <tr key={i}>
                <td>{t(ITEM_LABEL[i])}</td>
                <td data-label={t("linen.distributed")}>{summary.distributed[i]}</td>
                <td data-label={t("linen.received")}>{edit ? field(received, setReceived, i, t("linen.received"), true) : summary.received[i]}</td>
                <td data-label={t("linen.sent")}>{edit ? field(sent, setSent, i, t("linen.sent"), true) : summary.sent[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <button type="button" className="primary" disabled={busy} onClick={() => void save()}>{t("linen.saveTotals")}</button>}
    </section>
  );
}
