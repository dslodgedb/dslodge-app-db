import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link , useSearchParams } from "react-router-dom";
import { Check, Keyboard, Pencil } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { errorKey } from "@/lib/errors";
import { checkSteps } from "@/lib/processSteps";
import { useRefresh } from "@/lib/useRefresh";
import { useServerNow } from "@/lib/useRulerTicks";
import { keyToResult, nextResidentIndex, sheetProgress, slotInstant, type CheckResult, type SheetRow } from "@/lib/presence";
import { roomLabel } from "@/lib/rooms";
import { civilDay, formatNamedDate, formatTime, operationalDay, parseDay } from "@/lib/time";
import { residentName, staffName } from "@/lib/types";
import { useStaffList } from "@/lib/useStaffList";
import { AnticipateDialog } from "@/components/AnticipateDialog";
import { Dialog } from "@/components/Dialog";
import { DateTimeInput } from "@/components/DateTimeInput";
import { CheckInViews, useCheckInView, type CheckInView } from "@/components/CheckInViews";
import { LodgeTabs } from "@/components/LodgeTabs";
import { Seen } from "./Seen";
import { useLodgeState } from "@/lib/activeLodge";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { StepRuler, type StepState } from "@/components/StepRuler";
import { useToast } from "@/components/Toast";
import { DateInput } from "@/components/DateInput";

export type Run = {
  id: string;
  slot: string;
  status: "pending" | "launched";
  sheet_number: string;
  checked_at: string;
  performed_by: string;
  entered_by: string;
  performed_reported_by_entrant: boolean;
};

// Colunas visíveis a toda a equipe (os horários de digitação ficam só para a gestão).
const RUN_COLUMNS = "id, slot, status, sheet_number, checked_at, performed_by, entered_by, performed_reported_by_entrant";

const RESULT_LABEL: Record<CheckResult, MessageKey> = { seen: "sheet.seen", not_seen: "sheet.notSeen", absent: "sheet.absent" };

const STEP_LABEL: Record<StepState, MessageKey> = {
  done: "sheet.launched", current: "sheet.pending", late: "sheet.late", next: "home.nextStep", upcoming: "sheet.upcoming", unknown: "sheet.notOpened",
};

/** Régua dos Check-Ins. Tem relógio próprio: a folha não é redesenhada a cada minuto enquanto alguém digita. */
function CheckRuler({ slots, runs, day, value, onChange, nameOf }: { slots: string[]; runs: Run[]; day: string; value: string | null; onChange: (slot: string) => void; nameOf: (id: string | null) => string }) {
  const { t, locale } = useI18n();
  const now = useServerNow();
  const steps = checkSteps(slots, runs, day, now).map((s) => ({
    key: s.key, state: s.state, kicker: t("today.check"), label: s.key, stateLabel: t(STEP_LABEL[s.state]),
    hint: s.at ? `${formatTime(s.at, locale)} · ${nameOf(s.by)}` : s.state === "late" || s.state === "current" ? t("sheet.notEntered") : s.state === "done" ? undefined : t("sheet.notDue"),
  }));
  return <StepRuler cards label={t("sheet.title")} steps={steps} value={value ?? undefined} onChange={onChange} />;
}

/** A folha pode ser aberta a partir de 1 hora antes. Acompanha o relógio, como a régua. */
function WhenDue({ day, slot, early, children }: { day: string; slot: string; early: ReactNode; children: ReactNode }) {
  const now = useServerNow();
  return <>{slotInstant(day, slot).getTime() <= now.getTime() + 60 * 60_000 ? children : early}</>;
}

/** Mantém o objeto anterior quando nada mudou, para a releitura periódica não redesenhar a tela. */
const keepIfSame = <T,>(next: T) => (prev: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);

/** Folha do dia (s.5): repete a folha de papel; uma célula por check; lançar exige todos marcados. */
function SheetView({ onView }: { onView: (v: CheckInView) => void }) {
  const { t, locale } = useI18n();
  const { canWriteLodge, serverOffsetMs, lodges } = useAuth();
  const staffList = useStaffList();
  const [lodgeId, setLodgeId] = useLodgeState();
  const [params] = useSearchParams();
  const [day, setDay] = useState(() => parseDay(params.get("day") ?? "") ?? operationalDay(new Date(Date.now() + serverOffsetMs)));
  const [slots, setSlots] = useState<string[]>([]);
  const [slot, setSlot] = useState<string | null>(() => params.get("slot"));
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [anticipate, setAnticipate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const toast = useToast();
  const tableRef = useRef<HTMLDivElement>(null);

  const canWrite = canWriteLodge(lodgeId);
  const run = runs?.find((r) => r.slot === slot) ?? null;
  const progress = useMemo(() => sheetProgress(rows), [rows]);

  const beginRuns = useLatestRequest();
  const beginSheet = useLatestRequest();
  const loadRuns = useCallback(async () => {
    const isLatest = beginRuns();
    const [{ data: slotData, error: slotError }, { data: runData, error: runError }] = await Promise.all([
      supabase.rpc("check_slots", { p_lodge: lodgeId, p_day: day }),
      supabase.from("room_check_runs").select(RUN_COLUMNS).eq("lodge_id", lodgeId).eq("operational_day", day),
    ]);
    if (!isLatest()) return;
    setLoadFailed(!!(slotError || runError));
    if (slotError || runError) return;
    const list = (slotData ?? []) as string[];
    setSlots(keepIfSame(list));
    setRuns(keepIfSame<Run[] | null>((runData ?? []) as Run[]));
    setSlot((current) => (current && list.includes(current) ? current : (list.find((s) => slotInstant(day, s).getTime() <= Date.now() + serverOffsetMs) ?? list[0] ?? null)));
  }, [lodgeId, day, serverOffsetMs, beginRuns]);

  const loadSheet = useCallback(async (runId: string) => {
    const isLatest = beginSheet();
    setSheetLoading(true);
    const { data, error: e } = await supabase.rpc("room_check_sheet", { p_run: runId });
    if (!isLatest()) return;
    setSheetLoading(false);
    if (e) return setError(t(errorKey(e)));
    const list = (data ?? []) as SheetRow[];
    setRows(list);
    setSelected((s) => (list[s]?.stay_id ? s : Math.max(0, list.findIndex((r) => r.stay_id))));
  }, [t, beginSheet]);

  useEffect(() => {
    setRuns(null);
    setRows([]);
    setError(null);
  }, [loadRuns]);
  useRefresh(loadRuns);

  // Depois de gravar, relê a casa e o dia que estão na tela agora, não os de quando o botão foi tocado.
  const reload = useRef(loadRuns);
  reload.current = loadRuns;

  // Relê a folha quando troca de folha, de estado ou de hora real (a hora decide quem está nela); a releitura periódica não mexe nas marcações.
  const runId = run?.id, runStatus = run?.status, runAt = run?.checked_at;
  useEffect(() => { setRows([]); setEditingTime(false); }, [runId]);
  useEffect(() => {
    if (runId) void loadSheet(runId);
    else beginSheet(); // descarta a resposta de uma folha que já saiu da tela
  }, [runId, runStatus, runAt, loadSheet, beginSheet]);

  async function start() {
    if (!slot) return;
    setBusy(true);
    const { error: e } = await supabase.rpc("open_room_check", { p_lodge: lodgeId, p_day: day, p_slot: slot });
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    await reload.current();
  }

  async function mark(index: number, result: CheckResult | "clear") {
    const row = rows[index];
    if (!run || !row?.stay_id || !canWrite) return;
    if (result === "absent" && !row.absence_id) return setError(t("errors.noActiveAbsence"));
    const previous = row.result;
    setError(null);
    setRows((list) => list.map((r, i) => (i === index ? { ...r, result: result === "clear" ? null : result } : r)));
    const { data, error: e } =
      result === "clear"
        ? await supabase.rpc("clear_mark", { p_run: run.id, p_stay: row.stay_id })
        : await supabase.rpc("mark_resident", { p_run: run.id, p_stay: row.stay_id, p_result: result });
    if (e) {
      setRows((list) => list.map((r, i) => (i === index ? { ...r, result: previous } : r)));
      return setError(t(errorKey(e)));
    }
    const info = data as { absence_active?: boolean; absence_id?: string } | null;
    if (info?.absence_active && info.absence_id) setAnticipate(info.absence_id);
  }

  // Pelo teclado, a linha escolhida fica sempre à vista; abrir a tela ou tocar numa linha não rola nada.
  const byKey = useRef(false);
  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    const list = tableRef.current;
    list?.parentElement?.scrollIntoView?.({ block: "nearest" }); // o quadro inteiro, com o rodapé
    list?.querySelector("tr.row-selected")?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  function nextUnmarked() {
    const i = rows.findIndex((r) => r.stay_id && !r.result);
    if (i < 0) return;
    tableRef.current?.focus({ preventScroll: true });
    if (i === selected) tableRef.current?.querySelector("tr.row-selected")?.scrollIntoView?.({ block: "nearest" });
    else { byKey.current = true; setSelected(i); }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      byKey.current = true;
      setSelected((s) => nextResidentIndex(rows, s, e.key === "ArrowDown" ? 1 : -1));
      return;
    }
    const result = keyToResult(e.key);
    if (!result) return;
    e.preventDefault();
    void mark(selected, result);
    if (result === "clear") return;
    byKey.current = true;
    setSelected((s) => nextResidentIndex(rows, s, 1));
  }

  async function launch() {
    if (!run) return;
    setBusy(true);
    const { data, error: e } = await supabase.rpc("launch_room_check", { p_run: run.id });
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    if ((data as { status: string }).status === "already_launched") toast.info(t("sheet.alreadyLaunched"));
    else toast.success(t("sheet.launchedOk"));
    await reload.current();
  }

  async function updateDetails(checkedAt: Date | null, performedBy: string | null) {
    if (!run) return;
    const { error: e } = await supabase.rpc("set_room_check_details", {
      p_run: run.id,
      p_checked_at: checkedAt ? checkedAt.toISOString() : null,
      p_performed_by: performedBy,
    });
    if (e) return setError(t(errorKey(e)));
    await reload.current();
  }

  const nameOf = (id: string | null) => staffName(staffList.find((s) => s.id === id)) || "—";
  const lodge = lodges.find((l) => l.id === lodgeId);

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("sheet.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      <div className="toolbar">
        <CheckInViews view="sheet" onChange={onView} />
        <label className="inline">
          {t("sheet.day")}
          <DateInput value={day} onChange={(v) => v && setDay(v)} />
        </label>
        <Link className="button-link" to={`/sheet/print?lodge=${lodgeId}&day=${day}`} target="_blank">
          {t("sheet.print")}
        </Link>
        <Link className="button-link" to="/no-shows">{t("sheet.toNoShows")}</Link>
      </div>

      {loadFailed && <p className="warn-text small-text" role="status">{t("home.rulerFailed")}</p>}
      {runs ? (
        <CheckRuler slots={slots} runs={runs} day={day} value={slot} onChange={setSlot} nameOf={nameOf} />
      ) : !loadFailed && <div className="card"><Skeleton rows={3} label={t("app.loading")} /></div>}

      <Notice kind="error">{error}</Notice>

      {runs && !run && slot && (
        <div className="card empty-state">
          <span className="eyebrow">{lodge?.name} · {formatNamedDate(day)}</span>
          <h2 className="display-sm">{t("sheet.check", { slot })} · {t("sheet.notOpened")}</h2>
          <WhenDue day={day} slot={slot} early={<p>{t("sheet.notYet")}</p>}>
            {canWrite ? (
              <>
                <p className="hint">{t("sheet.keyboardHint")}</p>
                <button className="primary" disabled={busy} onClick={() => void start()}>
                  {t("sheet.start")}
                </button>
              </>
            ) : (
              <p className="muted">{t("sheet.readOnly")}</p>
            )}
          </WhenDue>
        </div>
      )}

      {run && (
        <>
          <div className="rc-strip card">
            <strong className="rc-count" aria-label={t("sheet.progress", { marked: progress.marked, total: progress.total })}>{progress.marked}<span className="muted"> / {progress.total}</span></strong>
            <div className="meter" aria-hidden="true"><span style={{ width: `${progress.total ? (progress.marked / progress.total) * 100 : 0}%` }} /></div>
            <div className="rc-tally">
              <span><i className="dot-seen" />{rows.filter((r) => r.result === "seen").length} {t("sheet.seen")}</span>
              <span><i className="dot-not_seen" />{rows.filter((r) => r.result === "not_seen").length} {t("sheet.notSeen")}</span>
              <span><i className="dot-absent" />{rows.filter((r) => r.result === "absent").length} {t("sheet.absent")}</span>
            </div>
            <div className="rc-actions">
              {canWrite && progress.marked < progress.total && <button type="button" onClick={nextUnmarked}>{t("sheet.nextUnmarked")}</button>}
              <button type="button" className="rc-keys-button" onClick={() => setKeysOpen(true)}><Keyboard size={16} aria-hidden="true" />{t("sheet.keyboardTitle")}</button>
            </div>
          </div>
          <div className="card sheet-header">
            <div className="sheet-id">
              <span className="sheet-number">{t("sheet.sheetNumber", { n: run.sheet_number })}</span>
              <span className="muted">
                {lodge?.name} · {formatNamedDate(day)} · {run.status === "launched" ? <span className="ok-text">{t("sheet.launched")}</span> : <span className="warn-text">{t("sheet.pending")}</span>}
              </span>
            </div>
            <span className="muted">{t("sheet.plannedAt", { time: run.slot })}</span>
            <div className="sheet-real">
              <span className="muted">{t("sheet.checkedAt")}</span>
              {editingTime ? (
                <DateTimeInput aria-label={t("sheet.checkedAt")} value={new Date(run.checked_at)} onChange={(d) => d && void updateDetails(d, null)} />
              ) : (
                <>
                  <strong>{formatTime(run.checked_at, locale)}</strong>
                  {civilDay(new Date(run.checked_at)) !== day && <span className="muted">{formatNamedDate(run.checked_at)}</span>}
                </>
              )}
              {canWrite && (
                <button type="button" className="ghost icon-button" aria-label={editingTime ? t("app.close") : t("sheet.changeRealTime")} title={editingTime ? t("app.close") : t("sheet.changeRealTime")} onClick={() => setEditingTime((e) => !e)}>
                  {editingTime ? <Check size={16} aria-hidden="true" /> : <Pencil size={16} aria-hidden="true" />}
                </button>
              )}
            </div>
            <label className="inline">
              {t("sheet.performedBy")}
              <select aria-label={t("sheet.performedBy")} value={run.performed_by} disabled={!canWrite} onChange={(e) => void updateDetails(null, e.target.value)}>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>{staffName(s)}</option>
                ))}
              </select>
            </label>
            {run.performed_reported_by_entrant && <small className="muted">{t("sheet.reportedBy", { name: nameOf(run.entered_by) })}</small>}
          </div>
          {keysOpen && (
            <Dialog title={t("sheet.keyboardTitle")} onClose={() => setKeysOpen(false)}>
              <ul className="rc-keys">
                <li><kbd>↑</kbd><kbd>↓</kbd> <span>{t("sheet.keyMove")}</span></li>
                <li><kbd>V</kbd> <span>{t("sheet.seen")}</span></li>
                <li><kbd>N</kbd> <span>{t("sheet.notSeen")}</span></li>
                <li><kbd>A</kbd> <span>{t("sheet.absent")}</span></li>
                <li><kbd>Del</kbd> <span>{t("sheet.keyClear")}</span></li>
              </ul>
            </Dialog>
          )}

          {sheetLoading && rows.length === 0 && <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>}
          <div className="sheet-frame">
          <div ref={tableRef} tabIndex={0} className="sheet-table-wrap" onKeyDown={onKeyDown} aria-label={t("sheet.title")}>
            <table className="table sheet-table">
              <thead>
                <tr>
                  <th>{t("sheet.room")}</th>
                  <th>{t("sheet.bed")}</th>
                  <th>{t("sheet.resident")}</th>
                  <th>{t("sheet.dob")}</th>
                  <th>{t("sheet.result")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <Fragment key={r.bed_id}>
                  {(i === 0 || rows[i - 1].room_id !== r.room_id) && (
                    <tr className="room-sep" aria-hidden="true"><td colSpan={5}>{roomLabel(t, r.room_kind, r.room_code)}</td></tr>
                  )}
                  <tr className={i === selected && r.stay_id ? "row-selected" : ""} onClick={() => r.stay_id && setSelected(i)}>
                    <td className="room-cell">{roomLabel(t, r.room_kind, r.room_code)}</td>
                    <td>{r.bed_label}</td>
                    <td>
                      {r.stay_id ? (
                        <>
                          {residentName(r)}
                          {r.final_warning && <span className="tag tag-danger fw-tag">FW</span>}
                          {r.absence_id && <span className="tag">{t("sheet.absenceTag")}</span>}
                        </>
                      ) : (
                        <em className="muted">{t("sheet.freeBed")}</em>
                      )}
                    </td>
                    <td className="sheet-dob">{formatNamedDate(r.date_of_birth)}</td>
                    <td>
                      {r.stay_id && (
                        <div className="result-buttons" role="group">
                          {(["seen", "not_seen", "absent"] as CheckResult[]).map((res) => (
                            <button
                              key={res}
                              type="button"
                              className={`small result-${res}${r.result === res ? " selected" : ""}`}
                              aria-pressed={r.result === res}
                              disabled={!canWrite || (res === "absent" && !r.absence_id)}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(i);
                                void mark(i, res);
                              }}
                            >
                              {t(RESULT_LABEL[res])}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sheet-footer">
            <span className="progress-text">{t("sheet.progress", { marked: progress.marked, total: progress.total })}</span>
            {canWrite && run.status === "pending" && (
              <button className="primary" disabled={busy || !progress.complete} onClick={() => void launch()}>
                {t("sheet.launch")}
              </button>
            )}
            {canWrite && run.status === "pending" && !progress.complete && <small className="muted">{t("sheet.markAll")}</small>}
          </div>
          </div>
        </>
      )}

      {anticipate && (
        <AnticipateDialog
          absenceId={anticipate}
          onClose={() => {
            setAnticipate(null);
            if (run) void loadSheet(run.id);
          }}
        />
      )}
    </section>
  );
}

/** Check-In List: aba Check-In (folha de checks) e aba Seen (Day/Night), na mesma tela. */
export function DailySheet() {
  const [view, setView] = useCheckInView();
  const { t } = useI18n();
  const [lodgeId, setLodgeId] = useLodgeState();
  if (view === "seen") {
    return (
      <section className="page">
        <header className="page-header">
          <h1>{t("sheet.title")}</h1>
          <LodgeTabs value={lodgeId} onChange={setLodgeId} />
        </header>
        <div className="toolbar"><CheckInViews view={view} onChange={setView} /></div>
        <Seen embedded />
      </section>
    );
  }
  return <SheetView onView={setView} />;
}
