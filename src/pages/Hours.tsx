import { LoadFailed } from "@/components/LoadFailed";
import { Link } from "react-router-dom";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { toCsv } from "@/lib/csv";
import { confirmedMinutes, hoursByRole, hoursTotal, shiftTimes } from "@/lib/hoursTotals";
import { minutesLabel, periodRange, shiftPeriod, type PeriodKind } from "@/lib/management";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Tabs } from "@/components/Tabs";
import type { MessageKey } from "@/i18n";
import { addDays, dublinWallTimeToDate, formatCivilDate, formatDateTime, fromDublinInputValue, operationalDay, toDublinInputValue } from "@/lib/time";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { DateInput } from "@/components/DateInput";
import { DayTimeInput } from "@/components/DateTimeInput";

type Row = { staff_id: string; full_name: string; role: string; planned_minutes: number; effective_minutes: number };
const SOURCE_LABEL = { post: "hours.post", manual: "hours.manual", roster: "hours.roster", cover: "hours.cover", cancelled: "hours.cancelled" } as const;
type LogItem = { source: "post" | "manual" | "roster" | "cover" | "cancelled"; id: string; lodge_id: string | null; function: string | null; starts_at: string; ends_at: string | null; note: string | null };

export function monthRange(month: string): { from: Date; to: Date } {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: dublinWallTimeToDate(first, "07:00"), to: dublinWallTimeToDate(next, "07:00") };
}

/** Horas (s.14): planejadas (Rota) × efetivas (Assumir Posto + lançamentos da gestão). Sem folha de pagamento. */
export function Hours() {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const toast = useToast();
  const latest = useLatestRequest();
  const [kind, setKind] = useState<Exclude<PeriodKind, "custom">>("month");
  const [anchor, setAnchor] = useState(() => operationalDay(new Date()));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [logFailed, setLogFailed] = useState(false);
  const [log, setLog] = useState<LogItem[] | null>(null);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [review, setReview] = useState<ReviewRow[] | null>(null);
  const days = useMemo(() => periodRange(kind, anchor), [kind, anchor]);
  const range = useMemo(() => ({ from: dublinWallTimeToDate(days.from, "07:00"), to: dublinWallTimeToDate(days.to, "07:00") }), [days]);

  const load = useCallback(async () => {
    const isLatest = latest();
    setRows(null);
    setFailed(false);
    const { data, error } = await supabase.rpc("staff_hours", { p_from: range.from.toISOString(), p_to: range.to.toISOString() });
    if (!isLatest()) return;
    if (error) return setFailed(true);
    setRows((data ?? []) as Row[]);
  }, [range, latest]);

  const loadLog = useCallback(async (staffId: string) => {
    setLog(null);
    setLogFailed(false);
    const { data, error } = await supabase.rpc("staff_work_log", { p_staff: staffId, p_from: range.from.toISOString(), p_to: range.to.toISOString() });
    if (error) return setLogFailed(true);
    setLog((data ?? []) as LogItem[]);
  }, [range]);

  useEffect(() => {
    void load();
    setOpen(null);
  }, [load]);

  function toggle(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    void loadLog(id);
  }

  async function refresh() {
    toast.success(t("hours.saved"));
    setEditing(null);
    await load();
    if (open) await loadLog(open);
  }

  function newEntry(staffId: string) {
    const day = addDays(operationalDay(new Date()), -1);
    setEditing({
      title: t("hours.addInterval"), start: `${day}T07:00`, end: `${day}T19:00`, lodge: lodges[0]?.id ?? null,
      text: { label: t("hours.note"), value: "", required: false },
      save: (v) => supabase.rpc("add_work_interval", { p_staff: staffId, p_lodge: v.lodge, p_start: v.start, p_end: v.end, p_note: v.text }),
    });
  }

  function editItem(staffId: string, l: LogItem) {
    const base = { start: toDublinInputValue(new Date(l.starts_at)), end: l.ends_at ? toDublinInputValue(new Date(l.ends_at)) : "" };
    if (l.source === "post") {
      return setEditing({
        ...base, title: t("hours.adjustTitle"), text: { label: t("hours.reason"), value: "", required: true },
        save: (v) => supabase.rpc("adjust_work_interval", { p_post: l.id, p_start: v.start, p_end: v.end, p_reason: v.text }),
      });
    }
    if (l.source === "manual") {
      return setEditing({
        ...base, title: t("hours.editHours"), lodge: l.lodge_id ?? lodges[0]?.id ?? null, text: { label: t("hours.note"), value: l.note ?? "", required: false },
        save: (v) => supabase.rpc("update_work_interval", { p_id: l.id, p_lodge: v.lodge, p_start: v.start, p_end: v.end, p_note: v.text }),
        remove: () => supabase.rpc("delete_work_interval", { p_id: l.id }),
      });
    }
    setEditing({
      ...base, title: t("hours.editHours"),
      save: (v) => supabase.rpc("save_rota_shift", { p_id: l.id, p_staff: staffId, p_lodge: l.lodge_id, p_function: l.function, p_start: v.start, p_end: v.end }),
    });
  }

  function exportCsv() {
    const hm = (m: number) => `${m < 0 ? "-" : ""}${Math.floor(Math.abs(m) / 60)}:${String(Math.abs(m) % 60).padStart(2, "0")}`;
    const label = `${formatCivilDate(days.from, locale)} → ${formatCivilDate(addDays(days.to, -1), locale)}`;
    const body = (rows ?? []).map((r) => [r.full_name, t(`users.roles.${r.role}` as never), hm(r.planned_minutes), hm(r.effective_minutes), hm(r.effective_minutes - r.planned_minutes)]);
    const all = hoursTotal(rows ?? []);
    const byRole = hoursByRole(rows ?? []).map((r) => [t(`users.roles.${r.role}` as never), String(r.people), hm(r.planned), hm(r.effective), hm(r.difference)]);
    const blob = new Blob([toCsv([
      ["Name", "Profile", "Planned", "Worked", "Difference"], ...body,
      ["TOTAL", all.people === 1 ? t("hours.person") : t("hours.people", { n: all.people }), hm(all.planned), hm(all.effective), hm(all.difference)], [],
      ["Total by profile", "People", "Planned", "Worked", "Difference"], ...byRole, [],
      ["Period", label],
    ], { bom: true })], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hours-${days.from}_${addDays(days.to, -1)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const total = hoursTotal(rows ?? []);
  // O banco só devolve os turnos dos últimos 60 dias: fora disso a soma ficaria incompleta e parecendo certa.
  const covered = range.from.getTime() > Date.now() - 60 * DAY_MS;
  const confirmed = review && covered ? confirmedMinutes(review, range.from, range.to) : null;
  const confirmedLabel = (n: number | undefined) => (confirmed ? minutesLabel(n ?? 0) : "—");
  const lodgeShort = (id: string | null) => lodges.find((l) => l.id === id)?.short_name ?? "";

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("hours.eyebrow")}</span>
          <h1>{t("hours.title")}</h1>
        </div>
      </header>
      <div className="toolbar no-print hours-bar">
        <Tabs label={t("hours.period")} value={kind} onChange={(v) => setKind(v as Exclude<PeriodKind, "custom">)}
          items={(["day", "week", "fortnight", "month"] as const).map((k) => ({ value: k, label: t(`reports.p_${k}` as MessageKey) }))} />
        <span className="inline">
          <button type="button" className="icon-btn" aria-label={t("hours.prevPeriod")} onClick={() => setAnchor(shiftPeriod(kind, anchor, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
          <button type="button" className="icon-btn" aria-label={t("hours.nextPeriod")} onClick={() => setAnchor(shiftPeriod(kind, anchor, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
        </span>
        <label className="inline">{t("reports.reference")}<DateInput value={anchor} onChange={(v) => v && setAnchor(v)} /></label>
        <span className="muted" role="status">{formatCivilDate(days.from, locale)} → {formatCivilDate(addDays(days.to, -1), locale)}</span>
        <button type="button" className="small" onClick={exportCsv} disabled={!rows || rows.length === 0}>{t("audit.exportCsv")}</button>
      </div>
      <ShiftReview onConfirmed={() => void load()} onLoaded={setReview} />
      {failed ? <LoadFailed onRetry={() => load()} /> : rows === null ? (
        <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>
      ) : (
        <table className="table table-cards hours-table">
          <thead>
            <tr><th>{t("users.name")}</th><th className="num">{t("hours.planned")}</th><th className="num">{t("hours.effective")}</th><th className="num" title={covered ? undefined : t("hours.confirmedOld")}>{t("hours.confirmed")}</th><th className="num">{t("hours.difference")}</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const diff = r.effective_minutes - r.planned_minutes;
              return [
                <tr key={r.staff_id}>
                  <td className="cell-main"><strong>{r.full_name}</strong> <span className="muted">· {t(`users.roles.${r.role}` as never)}</span></td>
                  <td className="num" data-label={t("hours.planned")}>{minutesLabel(r.planned_minutes)}</td>
                  <td className="num" data-label={t("hours.effective")}>{minutesLabel(r.effective_minutes)}</td>
                  <td className="num" data-label={t("hours.confirmed")}>{confirmedLabel(confirmed?.get(r.staff_id))}</td>
                  <td data-label={t("hours.difference")} className={`num ${diff < 0 ? "is-neg" : diff > 0 ? "is-pos" : ""}`}>{diff > 0 ? "+" : ""}{minutesLabel(diff)}</td>
                  <td><div className="actions">
                    <button className="small" aria-expanded={open === r.staff_id} onClick={() => toggle(r.staff_id)}>{t("hours.log")}</button>
                    <button className="small" onClick={() => newEntry(r.staff_id)}>+ {t("hours.addInterval")}</button>
                  </div></td>
                </tr>,
                open === r.staff_id && (
                  <tr key={`${r.staff_id}-log`} className="row-detail">
                    <td colSpan={6}>
                      {logFailed ? <LoadFailed onRetry={() => loadLog(r.staff_id)} /> : log === null ? <Skeleton rows={2} label={t("app.loading")} /> : log.length === 0 ? <span className="muted">{t("reports.noDetails")}</span> : (
                        <ul className="log-list">
                          {log.map((l) => (
                            <li key={l.id}>
                              <span className="tag tag-kind">{t(SOURCE_LABEL[l.source])}</span>
                              <span>{formatDateTime(l.starts_at, locale)} → {l.ends_at ? formatDateTime(l.ends_at, locale) : t("hours.open")}</span>
                              <span className="muted">{lodgeShort(l.lodge_id)}{l.function && ` · ${l.function}`}{l.note && ` · ${l.note}`}</span>
                              {l.source !== "cancelled" && <button className="small" onClick={() => editItem(r.staff_id, l)}>{t(l.source === "post" ? "hours.adjust" : "app.edit")}</button>}
                              {(l.source === "roster" || l.source === "cover") && <Link className="small" to="/rota">{t("hours.editInRoster")}</Link>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="hours-total">
                <td className="cell-main"><strong>{t("hours.total")}</strong> <span className="muted">· {total.people === 1 ? t("hours.person") : t("hours.people", { n: total.people })}</span></td>
                <td className="num" data-label={t("hours.planned")}>{minutesLabel(total.planned)}</td>
                <td className="num" data-label={t("hours.effective")}>{minutesLabel(total.effective)}</td>
                <td className="num" data-label={t("hours.confirmed")}>{confirmedLabel(confirmed ? rows.reduce((n, r) => n + (confirmed.get(r.staff_id) ?? 0), 0) : 0)}</td>
                <td className="num" data-label={t("hours.difference")}>{total.difference > 0 ? "+" : ""}{minutesLabel(total.difference)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {editing && <IntervalDialog target={editing} onClose={() => setEditing(null)} onDone={() => void refresh()} />}
    </section>
  );
}

type Rpc = PromiseLike<{ error: { message: string } | null }>;
type IntervalValues = { start: string; end: string; lodge: string | null; text: string };
type EditTarget = {
  title: string; start: string; end: string; hint?: string;
  /** Presente quando a casa pode ser escolhida. */
  lodge?: string | null;
  text?: { label: string; value: string; required: boolean };
  save: (v: IntervalValues) => Rpc;
  remove?: () => Rpc;
};
const DAY_MS = 24 * 3_600_000;

/** Início e fim de um intervalo de trabalho: turno do Handover, turno do Roster, horas extras ou Assumir Posto antigo. */
function IntervalDialog({ target, onClose, onDone }: { target: EditTarget; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const [start, setStart] = useState(target.start);
  const [end, setEnd] = useState(target.end);
  const [lodge, setLodge] = useState(target.lodge ?? "");
  const [text, setText] = useState(target.text?.value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const s = fromDublinInputValue(start);
  const e = fromDublinInputValue(end);
  const validPeriod = !!s && !!e && e > s && e.getTime() - s.getTime() <= DAY_MS;

  async function run(action: () => Rpc) {
    setBusy(true);
    setError(null);
    const { error: err } = await action();
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }
  function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!s || !e || !validPeriod) return;
    void run(() => target.save({ start: s.toISOString(), end: e.toISOString(), lodge: lodge || null, text }));
  }

  return (
    <Dialog
      title={target.title}
      onClose={onClose}
      footer={
        <>
          {target.remove && (
            <button type="button" className="danger-outline" style={{ marginRight: "auto" }} disabled={busy}
              onClick={() => (deleting ? void run(target.remove!) : setDeleting(true))}>
              {t(deleting ? "hours.confirmDelete" : "hours.deleteEntry")}
            </button>
          )}
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="interval-form" className="primary" disabled={busy || !validPeriod || (target.text?.required && !text.trim())}>{t("app.save")}</button>
        </>
      }
    >
      <form id="interval-form" className="form" onSubmit={submit}>
        {target.hint && <p className="hint">{target.hint}</p>}
        <div className="form-grid">
          <label>{t("rota.start")}<DayTimeInput required value={start} onChange={setStart} /></label>
          <label>{t("rota.end")}<DayTimeInput required value={end} onChange={setEnd} /></label>
          {target.lodge !== undefined && (
            <label>Lodge<select value={lodge} onChange={(ev) => setLodge(ev.target.value)}>{lodges.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          )}
        </div>
        {!validPeriod && <p className="hint">{t("hours.invalidPeriod")}</p>}
        {target.text && (
          <label>
            {target.text.label} {!target.text.required && <small>({t("app.optional")})</small>}
            <input value={text} onChange={(ev) => setText(ev.target.value)} required={target.text.required} />
          </label>
        )}
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}

export type ReviewRow = {
  shift_id: string; lodge_id: string; staff_id: string; full_name: string; opened_at: string; closed_at: string;
  rota_shift_id: string | null; rota_starts_at: string | null; rota_ends_at: string | null; mismatch: boolean;
  hours_status: "pending" | "confirmed"; confirmed_start: string | null; confirmed_end: string | null;
};

/**
 * Revisão 25/11: cada turno fechado no Handover (abertura → encerramento) aparece ao lado do previsto no Roster.
 * Quem bate com o Roster pode ser confirmado em lote; diferenças pedem a decisão do Manager.
 */
export function ShiftReview({ onConfirmed, onLoaded }: { onConfirmed: () => void; onLoaded?: (rows: ReviewRow[] | null) => void }) {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const toast = useToast();
  const [all, setAll] = useState<ReviewRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const rows = all.filter((r) => r.hours_status === "pending");
  const confirmed = all.filter((r) => r.hours_status === "confirmed");
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("shift_hours_review");
    setFailed(!!error);
    onLoaded?.(error ? null : ((data ?? []) as ReviewRow[]));
    if (error) return;
    setAll((data ?? []) as ReviewRow[]);
  }, [onLoaded]);
  useEffect(() => void load(), [load]);

  async function confirm(r: ReviewRow, useRoster: boolean) {
    const { error } = await supabase.rpc("confirm_shift_hours", {
      p_shift: r.shift_id,
      p_start: useRoster ? r.rota_starts_at : r.opened_at,
      p_end: useRoster ? r.rota_ends_at : r.closed_at,
    });
    if (error) return toast.error(t(errorKey(error)));
    await load();
    onConfirmed();
  }
  async function confirmMatching() {
    for (const r of rows.filter((x) => !x.mismatch)) await confirm(r, false);
    toast.success(t("hours.saved"));
  }

  function edit(r: ReviewRow) {
    const c = shiftTimes(r);
    setEditing({
      title: t("hours.editHours"), hint: `${r.full_name} · ${lodges.find((l) => l.id === r.lodge_id)?.short_name ?? ""}`,
      start: toDublinInputValue(new Date(c.start)), end: toDublinInputValue(new Date(c.end)),
      save: (v) => supabase.rpc("confirm_shift_hours", { p_shift: r.shift_id, p_start: v.start, p_end: v.end }),
    });
  }
  async function saved() {
    setEditing(null);
    toast.success(t("hours.saved"));
    await load();
    onConfirmed();
  }

  if (failed) return <LoadFailed text={t("hours.reviewFailed")} onRetry={() => load()} />;
  if (all.length === 0) return null;
  const span = (a: string | null, b: string | null) => (a && b ? `${formatDateTime(a, locale)} → ${formatDateTime(b, locale).slice(-5)}` : t("hours.notOnRoster"));
  const matching = rows.filter((r) => !r.mismatch).length;
  return (
    <>
    {rows.length > 0 && <section className="card review-card">
      <div className="review-head">
        <div>
          <h2 className="section-title">{t("hours.toConfirm", { n: rows.length })}</h2>
          <p className="hint">{t("hours.toConfirmHint")}</p>
        </div>
        {matching > 0 && <button className="primary" onClick={() => void confirmMatching()}>{t("hours.confirmMatching", { n: matching })}</button>}
      </div>
      <div className="table-scroll"><table className="table hours-table review-table">
        <thead><tr><th>{t("users.name")}</th><th>Lodge</th><th>{t("hours.rosterPlanned")}</th><th>{t("hours.handoverActual")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.shift_id} className={r.mismatch ? "row-warn" : ""}>
              <td><strong>{r.full_name}</strong>{r.mismatch && <span className="tag tag-warn">{t("hours.mismatch")}</span>}</td>
              <td className="nowrap">{lodges.find((l) => l.id === r.lodge_id)?.short_name}</td>
              <td className="nowrap" data-label={t("hours.rosterPlanned")}>{span(r.rota_starts_at, r.rota_ends_at)}</td>
              <td className="nowrap" data-label={t("hours.handoverActual")}>{span(r.opened_at, r.closed_at)}</td>
              <td><div className="actions">
                <button className="small" onClick={() => void confirm(r, false)}>{t("hours.confirmActual")}</button>
                <button className="small" onClick={() => edit(r)}>{t("hours.editHours")}</button>
                {r.rota_starts_at && <button className="small" onClick={() => void confirm(r, true)}>{t("hours.useRoster")}</button>}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>}
    {confirmed.length > 0 && (
      <details className="card review-card">
        <summary className="hours-confirmed">{t("hours.confirmedShifts", { n: confirmed.length })}</summary>
        <div className="table-scroll"><table className="table hours-table review-table">
          <thead><tr><th>{t("users.name")}</th><th>Lodge</th><th>{t("hours.handoverActual")}</th><th>{t("hours.confirmedHours")}</th><th /></tr></thead>
          <tbody>
            {confirmed.map((r) => (
              <tr key={r.shift_id}>
                <td><strong>{r.full_name}</strong></td>
                <td className="nowrap">{lodges.find((l) => l.id === r.lodge_id)?.short_name}</td>
                <td className="nowrap" data-label={t("hours.handoverActual")}>{span(r.opened_at, r.closed_at)}</td>
                <td className="nowrap" data-label={t("hours.confirmedHours")}>{span(shiftTimes(r).start, shiftTimes(r).end)}</td>
                <td><div className="actions"><button className="small" onClick={() => edit(r)}>{t("hours.editHours")}</button></div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </details>
    )}
    {editing && <IntervalDialog target={editing} onClose={() => setEditing(null)} onDone={() => void saved()} />}
    </>
  );
}
