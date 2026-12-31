import { useHandoverDraft, type DraftContent } from "@/lib/useHandoverDraft";
import { useOnline } from "@/lib/useOnline";
import { LoadFailed } from "@/components/LoadFailed";
import { StaffPicker } from "@/components/StaffPicker";
import { FilterBar } from "@/components/FilterBar";
import { csv, type FilterDef } from "@/lib/filters";
import { useUrlFilters } from "@/lib/useUrlFilters";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { hasMention, keptTargets, type MentionKind, type MentionRow, type MentionTarget, type PickedMention } from "@/lib/mentions";
import { isLateFact } from "@/lib/occurrences";
import { slotInstant } from "@/lib/presence";
import { addDays, civilDay, civilDayBounds, formatCivilDate, formatTime, operationalDay } from "@/lib/time";
import { dayTone } from "@/lib/handoverDay";
import { residentName, staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useOccupancy } from "@/lib/useOccupancy";
import { useStaffList, useStaffNames } from "@/lib/useStaffList";
import { onDutyFor, useOnDuty } from "@/lib/useOnDuty";
import { DateTimeField } from "@/components/DateTimeField";
import { DateTimeInput } from "@/components/DateTimeInput";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { MaintenanceDialog } from "@/components/MaintenanceDialog";
import { MentionChips } from "@/components/MentionChips";
import { MentionTextarea } from "@/components/MentionTextarea";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { ReportCodeLink } from "@/components/ReportCodeLink";
import { normalizeReportCode, REPORT_CODE_RE } from "@/lib/reportCode";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { WarningDialog } from "@/components/WarningDialog";

export type Entry = {
  id: string;
  lodge_id: string;
  kind: "note" | "round" | "maintenance" | "warning" | "laundry" | "shift" | "bed_cancel" | "bed_blacklist" | "bed_out" | "out_withdrawn" | "fw_deactivated" | "fridge_alert";
  report_code?: string | null;
  body: string;
  occurred_at: string;
  operational_day: string;
  round_slot: string | null;
  author_id: string;
  filled_by: string | null;
  late_reason: string | null;
  status: "active" | "voided";
  void_reason: string | null;
  version: number;
};
type Mention = MentionRow & { entry_id: string; residents?: { first_name: string; last_name: string } | null };
type Filter = "all" | "note" | "round" | "maintenance" | "warning" | "laundry";

/** Reports que podem ser editados ou anulados (os que têm código); Welfare Check, turno e lavanderia não. */
const CORRECTABLE = new Set<Entry["kind"]>(["note", "maintenance", "warning", "bed_cancel", "bed_blacklist", "bed_out", "out_withdrawn", "fw_deactivated", "fridge_alert"]);
const COLUMNS = "id, lodge_id, kind, body, occurred_at, operational_day, round_slot, author_id, filled_by, late_reason, status, void_reason, version";
const KIND_LABEL: Record<Entry["kind"], MessageKey> = {
  note: "handover.filterNotes",
  round: "handover.filterRounds",
  maintenance: "handover.filterMaintenance",
  warning: "handover.filterWarnings",
  laundry: "handover.filterLaundry",
  shift: "handover.shiftTag",
  bed_cancel: "report.cancelled",
  bed_blacklist: "report.blacklisted",
  bed_out: "report.outDone",
  out_withdrawn: "report.outWithdrawn",
  fw_deactivated: "report.fwDeactivated",
  fridge_alert: "report.fridgeOut",
};

/** Agrupa linhas de ronda seguidas numa só (s.6: o Handover não fica poluído). */
/** Entradas da Check-In List (12h, 18h, 22h) vs. Welfare Check (de 2 em 2 horas): o texto que o banco grava diferencia. */
export const isCheckIn = (e: Pick<Entry, "body">) => e.body.startsWith("Check-In");

export function groupRounds(entries: Entry[]): Array<Entry | { kind: "round-group"; id: string; entries: Entry[] }> {
  const out: Array<Entry | { kind: "round-group"; id: string; entries: Entry[] }> = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (e.kind === "round" && e.status === "active") {
      if (last && last.kind === "round-group" && isCheckIn(last.entries[0]) === isCheckIn(e)) last.entries.push(e);
      else out.push({ kind: "round-group", id: `g-${e.id}`, entries: [e] });
    } else out.push(e);
  }
  return out;
}

export function Handover() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, serverOffsetMs } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const staffNames = useStaffNames();
  const [lodgeId, setLodgeId] = useLodgeState();
  const { beds } = useOccupancy(lodgeId);
  // R20: o Handover vai de 00:00 a 23:59 (data civil de Dublin). Rondas e Check-Ins continuam no dia operacional.
  const [day, setDay] = useState(() => civilDay(new Date(Date.now() + serverOffsetMs)));
  const [doneSlots, setDoneSlots] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [slotsFailed, setSlotsFailed] = useState(false);
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [mentionsError, setMentionsError] = useState<string | null>(null);
  const [roundSlots, setRoundSlots] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"maintenance" | "warning" | null>(null);
  const [editing, setEditing] = useState<{ entry: Entry; mode: "edit" | "void" } | null>(null);
  // Por casa: ao trocar, o turno da outra não vale aqui (undefined = ainda não se sabe).
  const [shiftBy, setShiftBy] = useState<Record<string, string | null>>({});
  const [params, setParams] = useSearchParams();
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [warnLinks, setWarnLinks] = useState<Map<string, { type: string; name: string }[]>>(new Map());
  const [attention, setAttention] = useState<Map<string, { kind: "fridge" | "warning"; reading_id?: string }>>(new Map());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [lookup, setLookup] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [handling, setHandling] = useState<{ reading_id: string } | null>(null);
  const [handledNote, setHandledNote] = useState("");
  const [entryTags, setEntryTags] = useState<{ entry_id: string; tag_id: string }[]>([]);
  const [coAuthors, setCoAuthors] = useState<{ entry_id: string; staff_id: string; position: number }[]>([]);
  const allTags = useHandoverTags(false);
  const fillerList = useMemo(() => staffList.filter((x) => FILLER_ROLES.includes(x.role)), [staffList]);
  const filterDefs: FilterDef[] = useMemo(() => [
    { key: "q", label: t("filters.search"), type: "search" },
    { key: "tags", label: t("filters.tags"), type: "multi", primary: true, options: allTags.map((g) => ({ value: g.id, label: g.label })) },
    { key: "staff", label: t("filters.author"), type: "select", options: fillerList.map((x) => ({ value: x.id, label: staffName(x) })) },
    { key: "resident", label: t("filters.resident"), type: "select", options: beds.filter((b) => b.resident_id).map((b) => ({ value: b.resident_id!, label: residentName(b) })) },
    { key: "fn", label: t("filters.function"), type: "select", options: [{ value: "office", label: t("handover.officeShift") }, { value: "float", label: t("handover.floatShift") }] },
    { key: "from", label: t("filters.from"), type: "date" },
    { key: "to", label: t("filters.to"), type: "date" },
    { key: "voided", label: t("filters.includeVoided"), type: "select", options: [{ value: "1", label: t("filters.includeVoided") }] },
  ], [t, allTags, fillerList, beds]);
  const { values: fv, set: setFilters, clear: clearFilters } = useUrlFilters(filterDefs);
  // Qualquer filtro além das abas procura em vários dias (padrão: últimos 30 dias até o dia escolhido).
  const searching = Object.keys(fv).length > 0;
  const fvKey = JSON.stringify(fv);
  const canWrite = canWriteLodge(lodgeId);
  const begin = useLatestRequest();
  const today = civilDay(new Date(Date.now() + serverOffsetMs));
  const opToday = operationalDay(new Date(Date.now() + serverOffsetMs));

  const load = useCallback(async () => {
    const isLatest = begin();
    setEntries(null);
    setFailed(false);
    let data: unknown[] | null, listError: unknown;
    if (searching) {
      const to = fv.to || fv.from || day;
      const from = fv.from || addDays(to, -29);
      ({ data, error: listError } = await supabase.rpc("search_handover", {
        p_lodge: lodgeId, p_from: from, p_to: to < from ? from : to, p_q: fv.q || null,
        p_tags: csv(fv.tags), p_staff: fv.staff || null, p_resident: fv.resident || null,
        p_function: fv.fn || null, p_include_voided: fv.voided === "1", p_limit: 100,
      }));
    } else {
      const { start, end } = civilDayBounds(day);
      ({ data, error: listError } = await supabase
        .from("handover_entries")
        .select(COLUMNS)
        .eq("lodge_id", lodgeId)
        .gte("occurred_at", start.toISOString())
        .lt("occurred_at", end.toISOString())
        .order("occurred_at", { ascending: false }));
    }
    if (listError) return isLatest() ? setFailed(true) : undefined;
    const list = (data ?? []) as Entry[];
    const ids = list.map((e) => e.id);
    // Rondas do dia operacional atual (podem ter sido feitas antes da meia-noite, fora da lista do dia civil).
    const { data: rounds, error: roundsError } = await supabase.from("handover_entries").select("round_slot, kind, operational_day").eq("lodge_id", lodgeId).eq("kind", "round").eq("operational_day", opToday);
    if (isLatest() && !roundsError) setDoneSlots(((rounds ?? []) as { round_slot: string | null; kind: string; operational_day: string }[]).filter((r) => r.kind === "round" && r.operational_day === opToday && r.round_slot).map((r) => r.round_slot!));
    const [{ data: m, error: mErr }, { data: et, error: etError }, { data: co, error: coError }] = list.length
      ? await Promise.all([
          supabase.from("handover_mentions").select("entry_id, resident_id, staff_id, room_id, bed_id, ref_entry_id, label, residents(first_name, last_name)").in("entry_id", ids).order("id"),
          supabase.from("handover_entry_tags").select("entry_id, tag_id").in("entry_id", ids),
          supabase.from("handover_entry_staff").select("entry_id, staff_id, position").in("entry_id", ids).order("position"),
        ])
      : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    const [{ data: cd, error: cdError }, { data: att, error: attError }, { data: wl, error: wlError }] = await Promise.all([
      ids.length ? supabase.from("handover_entries").select("id, report_code").in("id", ids) : Promise.resolve({ data: [], error: null }),
      supabase.rpc("attention_items", { p_lodge: lodgeId }),
      ids.length ? supabase.from("warnings").select("id, handover_entry_id, type, residents(first_name, last_name)").in("handover_entry_id", ids) : Promise.resolve({ data: [], error: null }),
    ]);
    if (!isLatest()) return;
    // A lista aparece, mas com o aviso: faltou parte (rondas feitas, nomes, etiquetas ou códigos).
    setFailed(!!(roundsError || mErr || etError || coError || cdError || attError || wlError));
    const wm = new Map<string, { type: string; name: string }[]>();
    for (const w of ((wl ?? []) as unknown) as { handover_entry_id: string | null; type: string; residents: { first_name: string; last_name: string } | null }[]) {
      if (!w.handover_entry_id) continue;
      wm.set(w.handover_entry_id, [...(wm.get(w.handover_entry_id) ?? []), { type: w.type, name: w.residents ? residentName(w.residents) : "" }]);
    }
    setWarnLinks(wm);
    setCodes(new Map(((cd ?? []) as { id: string; report_code: string | null }[]).filter((r) => r.report_code).map((r) => [r.id, r.report_code!])));
    const a = (att ?? {}) as { fridge_alerts?: { entry_id: string; reading_id: string }[]; unconfirmed_warnings?: { entry_id: string }[] };
    const am = new Map<string, { kind: "fridge" | "warning"; reading_id?: string }>();
    for (const f of a.fridge_alerts ?? []) am.set(f.entry_id, { kind: "fridge", reading_id: f.reading_id });
    for (const w of a.unconfirmed_warnings ?? []) am.set(w.entry_id, { kind: "warning" });
    setAttention(am);
    setEntries(list);
    setMentions((m ?? []) as unknown as Mention[]);
    setMentionsError(mErr ? errorKey(mErr) : null);
    setEntryTags((et ?? []) as { entry_id: string; tag_id: string }[]);
    setCoAuthors((co ?? []) as { entry_id: string; staff_id: string; position: number }[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lodgeId, day, opToday, begin, fvKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const codeParam = params.get("code");
  const openCode = useCallback(async (raw: string) => {
    const code = normalizeReportCode(raw);
    setLookupError(null);
    if (!REPORT_CODE_RE.test(code)) return setLookupError(t("report.lookupNotFound"));
    const { data } = await supabase.rpc("report_by_code", { p_code: code });
    const r = data as { entry_id: string; lodge_id: string; operational_day: string } | null;
    if (!r) return setLookupError(t("report.lookupNotFound"));
    setFilters({});
    setFilter("all"); // o report pode ser de outro tipo que a aba escolhida
    setLodgeId(r.lodge_id);
    // O Handover é por data civil: usa a hora real do report (um report de madrugada tem outro dia que o operacional).
    const { data: ent } = await supabase.from("handover_entries").select("occurred_at").eq("id", r.entry_id).limit(1);
    const at = ((ent ?? []) as { occurred_at: string }[])[0]?.occurred_at;
    setDay(at ? civilDay(new Date(at)) : r.operational_day);
    setHighlight(r.entry_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  useEffect(() => {
    if (!codeParam) return;
    void openCode(codeParam);
    const next = new URLSearchParams(params);
    next.delete("code");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeParam]);
  useEffect(() => {
    if (!highlight || entries === null) return;
    document.getElementById(`entry-${highlight}`)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [highlight, entries]);

  async function markHandled() {
    if (!handling) return;
    const { error } = await supabase.rpc("handle_fridge_alert", { p_reading: handling.reading_id, p_note: handledNote });
    if (error) return toast.error(t(errorKey(error)));
    setHandling(null);
    setHandledNote("");
    void load();
  }

  const onFloatChange = useCallback(() => void load(), [load]);
  const onShiftChange = useCallback((id: string | null) => {
    setShiftBy((s) => ({ ...s, [lodgeId]: id }));
    void load();
  }, [load, lodgeId]);

  const loadSlots = useCallback(async () => {
    const { data, error } = await supabase.rpc("round_slots");
    setSlotsFailed(!!error);
    if (!error) setRoundSlots(((data ?? []) as string[]).slice().sort((a, b) => Number(a < "07:00") - Number(b < "07:00") || a.localeCompare(b)));
  }, []);
  useEffect(() => void loadSlots(), [loadSlots]);

  // Quem já saiu não está nas camas: o nome vem junto com a menção.
  const residentNames = useMemo(() => new Map([
    ...mentions.filter((m) => m.resident_id && m.residents).map((m) => [m.resident_id!, residentName(m.residents!)] as const),
    ...beds.filter((b) => b.resident_id).map((b) => [b.resident_id!, residentName(b)] as const),
  ]), [beds, mentions]);
  const nameOf = (id: string) => staffNames.get(id) || "—";

  const mentionName = (id: string) => residentNames.get(id) ?? (staffNames.get(id) || "…");

  const visible = useMemo(() => {
    const list = (entries ?? []).filter((e) => (filter === "all" || e.kind === filter || (filter === "warning" && warnLinks.has(e.id))));
    return filter === "all" ? groupRounds(list) : list;
  }, [entries, filter, warnLinks]);

  const doneRounds = new Set(doneSlots);

  async function roundDone(slot: string) {
    const { data, error } = await supabase.rpc("room_check_done", { p_lodge: lodgeId, p_day: opToday, p_slot: slot });
    if (error) return toast.error(t(errorKey(error)));
    void data;
    toast.success(t("handover.roundRecorded"));
    await load();
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("handover.eyebrow")}</span>
          <h1>{t("handover.title")}</h1>
        </div>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      {/* Rondas de 2 em 2 horas — um clique gera "Welfare Check Done" */}
      {day === today && roundSlots.length > 0 && (
        <div className="rounds-strip" aria-label={t("handover.rounds")}>
          <span className="eyebrow">{t("handover.rounds")}</span>
          <div className="rounds-list">
            {roundSlots.map((slot) => {
              const due = slotInstant(opToday, slot).getTime() <= Date.now() + serverOffsetMs + 60 * 60_000; // até 60 min antes (Beta)
              const done = doneRounds.has(slot);
              const forgotten = !done && slotInstant(opToday, slot).getTime() + 30 * 60_000 <= Date.now() + serverOffsetMs;
              return (
                <button
                  key={slot}
                  type="button"
                  className={`round-chip${done ? " is-done" : ""}${forgotten ? " is-late" : ""}`}
                  disabled={done || !due || !canWrite}
                  title={forgotten ? t("handover.roundPending") : undefined}
                  onClick={() => void roundDone(slot)}
                >
                  {slot}
                  {done && <span aria-hidden="true"> ✓</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {canWrite && day === today && <ShiftBar lodgeId={lodgeId} onChange={onShiftChange} />}
      {canWrite && day === today && <ShiftBar fn="float" lodgeId={lodgeId} onChange={onFloatChange} />}

      {/* Em outro dia fica escondido, não desmontado: abrir um report antigo não perde o que estava sendo escrito. */}
      {canWrite && (
        <div hidden={day !== today}><Composer
          key={lodgeId}
          lodgeId={lodgeId}
          shiftStaff={shiftBy[lodgeId]}
          residents={beds}
          onPosted={(code) => {
            toast.success(code ? `${t("handover.posted")} ${code}` : t("handover.posted"));
            void load();
          }}
          onMaintenance={() => setDialog("maintenance")}
          onWarning={() => setDialog("warning")}
        /></div>
      )}

      <div className="toolbar">
        <form className="report-lookup" onSubmit={(e) => { e.preventDefault(); if (lookup.trim()) void openCode(lookup); }}>
          <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="AMS261128001" aria-label={t("report.lookup")} autoCapitalize="characters" spellCheck={false} />
          <button type="submit" className="small">{t("report.lookupGo")}</button>
          {lookupError && <span className="small-text muted" role="alert">{lookupError}</span>}
        </form>
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label={t("handover.date")} />
        <Tabs
          size="sm"
          label={t("handover.title")}
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          items={[
            { value: "all", label: t("handover.filterAll") },
            { value: "note", label: t("handover.filterNotes") },
            { value: "round", label: t("handover.filterRounds") },
            { value: "maintenance", label: t("handover.filterMaintenance") },
            { value: "warning", label: t("handover.filterWarnings") },
            { value: "laundry", label: t("handover.filterLaundry") },
          ]}
        />
      </div>
      <FilterBar defs={filterDefs} values={fv} onChange={setFilters} onClear={clearFilters} count={searching && entries ? entries.length : undefined} />

      {(failed || slotsFailed) && <LoadFailed onRetry={() => { if (failed) void load(); if (slotsFailed) void loadSlots(); }} />}
      {entries === null ? !failed && (
        <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>
      ) : visible.length === 0 ? (
        <div className="card empty-state">
          <span className="eyebrow">{formatCivilDate(day, locale)}</span>
          <p className="muted">{t("handover.empty")}</p>
        </div>
      ) : (
        <ol className="timeline has-date">
          {visible.map((item, idx) => {
            const at = item.kind === "round-group" ? item.entries[item.entries.length - 1].occurred_at : item.occurred_at;
            const date = civilDay(new Date(at));
            const prev = visible[idx - 1];
            const prevDate = prev ? civilDay(new Date(prev.kind === "round-group" ? prev.entries[prev.entries.length - 1].occurred_at : prev.occurred_at)) : null;
            const tone = dayTone(date);
            const sep = date !== prevDate ? (
              <li key={`sep-${idx}-${date}`} className={`timeline-date-sep tone-${tone}`} aria-label={formatCivilDate(date, locale)}>{formatCivilDate(date, locale)}</li>
            ) : null;
            const dateCol = <span className={`timeline-date tone-${tone}`} title={formatCivilDate(date, locale)}>{formatCivilDate(date, locale).slice(0, 5)}</span>;
            return [sep, item.kind === "round-group" ? (
              <li key={item.id} className="timeline-item is-round">
                {dateCol}
                <span className="timeline-time">{formatTime(item.entries[item.entries.length - 1].occurred_at, locale)}</span>
                <div className="timeline-body">
                  <span className="muted small-text">
                    {t(isCheckIn(item.entries[0]) ? "handover.checkInDone" : "handover.roundDone")} · {t(isCheckIn(item.entries[0]) ? "handover.checkInsGrouped" : "handover.roundsGrouped", { n: item.entries.length })} ·{" "}
                    {item.entries.map((e) => `${e.round_slot} (${t("handover.roundActual", { time: formatTime(e.occurred_at, locale) })}, ${nameOf(e.filled_by ?? e.author_id)})`).reverse().join(" · ")}
                  </span>
                </div>
              </li>
            ) : (
              <li key={item.id} id={`entry-${item.id}`} className={`timeline-item kind-${item.kind}${item.status === "voided" ? " is-voided" : ""}${attention.has(item.id) ? " is-attention" : ""}${highlight === item.id ? " is-highlighted" : ""}`}>
                {dateCol}
                <span className="timeline-time">{formatTime(item.occurred_at, locale)}</span>
                <div className="timeline-body">
                  <div className="timeline-meta">
                    <strong>{nameOf(item.filled_by ?? item.author_id)}</strong>
                    {coAuthors.some((c) => c.entry_id === item.id) && (
                      <span className="muted">{t("handover.withAuthors", { names: coAuthors.filter((c) => c.entry_id === item.id).map((c) => nameOf(c.staff_id)).join(", ") })}</span>
                    )}
                    {item.kind !== "note" && KIND_LABEL[item.kind] && <span className="tag tag-kind">{t(KIND_LABEL[item.kind])}</span>}
                    {(item.report_code ?? codes.get(item.id)) && <ReportCodeLink code={(item.report_code ?? codes.get(item.id))!} />}
                    {(warnLinks.get(item.id) ?? []).map((w, i) => <span key={`w${i}`} className="tag tag-danger">{t(w.type === "final_warning" ? "warnings.t_final_warning" : "warnings.t_warning")} · {w.name}</span>)}
                    {attention.get(item.id)?.kind === "warning" && <span className="tag tag-danger">{t("report.unconfirmed")}</span>}
                    {attention.get(item.id)?.kind === "fridge" && <span className="tag tag-danger">{t("report.attention")}</span>}
                    {item.late_reason && (
                      <span className="tag">{t("handover.lateTag", { reason: t(`handover.reasons.${item.late_reason}` as MessageKey) })}</span>
                    )}
                  </div>
                  <p className="timeline-text">{item.body}</p>
                  {entryTags.some((x) => x.entry_id === item.id) && (
                    <div className="mention-chips">
                      {entryTags.filter((x) => x.entry_id === item.id).map((x) => {
                        const g = allTags.find((y) => y.id === x.tag_id);
                        return g ? <span key={x.tag_id} className={`tag tag-c-${g.color}`}>{g.label}</span> : null;
                      })}
                    </div>
                  )}
                  <MentionChips mentions={mentions.filter((m) => m.entry_id === item.id)} nameOf={mentionName} />
                  {attention.get(item.id)?.kind === "fridge" && canWrite && (
                    <div className="timeline-actions">
                      <button className="small ghost" onClick={() => setHandling({ reading_id: attention.get(item.id)!.reading_id! })}>{t("report.markHandled")}</button>
                    </div>
                  )}
                  {item.status === "voided" && <p className="small-text muted">{t("handover.voidedReason", { reason: item.void_reason ?? "" })}</p>}
                  {item.status === "active" && CORRECTABLE.has(item.kind) && (isManagement || canWriteLodge(item.lodge_id)) && (
                    <div className="timeline-actions">
                      <button className="small ghost" onClick={() => setEditing({ entry: item, mode: "edit" })}>{t("handover.edit")}</button>
                      <button className="small ghost" onClick={() => setEditing({ entry: item, mode: "void" })}>{t("handover.void")}</button>
                    </div>
                  )}
                </div>
              </li>
            )];
          })}
        </ol>
      )}

      {handling && (
        <Dialog
          title={t("report.markHandled")}
          onClose={() => setHandling(null)}
          footer={
            <>
              <DialogCancel>{t("app.cancel")}</DialogCancel>
              <button className="primary" disabled={!handledNote.trim()} onClick={() => void markHandled()}>{t("report.handled")}</button>
            </>
          }
        >
          <label className="form">
            {t("report.handledNote")}
            <textarea rows={3} value={handledNote} onChange={(e) => setHandledNote(e.target.value)} autoFocus />
          </label>
        </Dialog>
      )}
      {dialog === "maintenance" && (
        <MaintenanceDialog
          lodgeId={lodgeId}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast.success(t("maintenance.created"));
            void load();
          }}
        />
      )}
      {dialog === "warning" && (
        <WarningDialog
          residents={beds}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast.success(t("warnings.recorded"));
            void load();
          }}
        />
      )}
      {editing && (
        <EditEntry
          entry={editing.entry}
          mode={editing.mode}
          beds={beds}
          mentions={editing.mode === "edit" ? storedMentions(editing.entry.body, mentions.filter((m) => m.entry_id === editing.entry.id), mentionName) : []}
          mentionsError={mentionsError}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            toast.success(t("residents.saved"));
            void load();
          }}
        />
      )}
    </section>
  );
}

/**
 * Menções já gravadas, como o editor precisa. Rótulo null = o texto nunca teve "@nome" (Warning, manutenção, pessoa que
 * mudou de nome ou saiu da lista): não dá para saber se foi tirada, então o vínculo fica.
 */
function storedMentions(body: string, rows: Mention[], nameOf: (id: string) => string): Stored[] {
  return rows.map((m) => {
    const kind: MentionKind = m.resident_id || m.staff_id ? "@" : m.ref_entry_id ? "!" : "#";
    const label = m.label ?? nameOf((m.resident_id ?? m.staff_id)!);
    const target = (m.resident_id ? { resident_id: m.resident_id } : m.staff_id ? { staff_id: m.staff_id } : m.room_id ? { room_id: m.room_id }
      : m.bed_id ? { bed_id: m.bed_id } : { ref_entry_id: m.ref_entry_id }) as MentionTarget;
    return { kind, label: hasMention(body, kind, label) ? label : null, target };
  });
}
type Stored = Omit<PickedMention, "label"> & { label: string | null };

const FILLER_ROLES = ["porter", "manager", "owner", "developer"];

export type TagColor = "red" | "amber" | "blue" | "green" | "violet" | "grey";
export const TAG_COLORS: TagColor[] = ["red", "amber", "blue", "green", "violet", "grey"];
export type HandoverTag = { id: string; code: string; label: string; color: TagColor; sort_order: number; visible: boolean; notify_default: boolean };

/** Tags do Handover (revisão 3). onlyVisible = as que o Admin deixou aparecer. */
export function useHandoverTags(onlyVisible: boolean): HandoverTag[] {
  const [tags, setTags] = useState<HandoverTag[]>([]);
  useEffect(() => {
    void supabase.from("handover_tags").select("id, code, label, color, sort_order, visible, notify_default").order("sort_order")
      .then(({ data }) => setTags(((data ?? []) as HandoverTag[]).filter((g) => !onlyVisible || g.visible)));
  }, [onlyVisible]);
  return tags;
}

type OpenShift = { id: string; staff_id: string; opened_at: string };

/** Turno do Livro Ata (revisão 25/11): abertura com quem assume, encerramento passando o serviço. */
function ShiftBar({ lodgeId, onChange, fn = "office" }: { lodgeId: string; onChange: (staffId: string | null) => void; fn?: "office" | "float" }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const staffList = useStaffList();
  const { posts } = useOnDuty();
  const [shift, setShift] = useState<OpenShift | null | undefined>(undefined);
  const [who, setWho] = useState("");
  const [closing, setClosing] = useState(false);
  const [handTo, setHandTo] = useState("");
  // Revisão 5: horário real de início e de término (padrão: agora).
  const [startAt, setStartAt] = useState<Date | null>(() => new Date());
  const [endAt, setEndAt] = useState<Date | null>(() => new Date());
  const [note, setNote] = useState("");
  const fillers = staffList.filter((s) => FILLER_ROLES.includes(s.role));
  const rostered = (fn === "float" ? posts.find((p) => p.function === "float") : onDutyFor(posts, lodgeId))?.staff_id ?? "";
  const nameOf = (id: string) => staffName(staffList.find((s) => s.id === id)) || "—";

  const load = useCallback(async () => {
    // Office: um por casa. Float: um só, para as duas casas.
    const q = supabase.from("handover_shifts").select("id, staff_id, opened_at").eq("function", fn).is("closed_at", null);
    const { data } = await (fn === "float" ? q : q.eq("lodge_id", lodgeId)).limit(1);
    const open = ((data ?? []) as OpenShift[])[0] ?? null;
    setShift(open);
    onChange(open?.staff_id ?? null);
  }, [lodgeId, onChange, fn]);
  useEffect(() => void load(), [load]);

  async function open() {
    setStartAt((d) => d ?? new Date());
    const { error } = await supabase.rpc("open_handover_shift", { p_lodge: lodgeId, p_staff: who || rostered, p_function: fn, p_at: (startAt ?? new Date()).toISOString() });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t("handover.shiftOpened"));
    setStartAt(new Date());
    void load();
  }
  async function close() {
    if (!shift) return;
    const { error } = await supabase.rpc("close_handover_shift", { p_shift: shift.id, p_handed_to: handTo || null, p_note: note, p_at: (endAt ?? new Date()).toISOString() });
    if (error) return toast.error(t(errorKey(error)));
    setClosing(false);
    setNote("");
    setHandTo("");
    toast.success(handTo ? t("handover.shiftHandedOver", { name: nameOf(handTo) }) : t("handover.shiftClosed"));
    void load();
  }

  if (shift === undefined) return null;
  return (
    <div className={`shift-bar${shift ? " is-open" : ""}${fn === "float" ? " is-float" : ""}`} aria-label={fn === "float" ? t("handover.floatShift") : t("handover.officeShift")}>
      <span className="shift-fn mono">{fn === "float" ? "Float" : "Office"}</span>
      {shift ? (
        <>
          <span className="shift-dot" aria-hidden="true" />
          <span><strong>{t(fn === "float" ? "handover.floatShiftOf" : "handover.shiftOf", { name: nameOf(shift.staff_id) })}</strong> <span className="mono muted">{t("today.since", { time: formatTime(shift.opened_at, locale) })}</span></span>
          <button className={fn === "float" ? "" : "primary"} onClick={() => { setEndAt(new Date()); setClosing(true); }}>{fn === "float" ? t("handover.closeFloat") : t("handover.closeShift")}</button>
        </>
      ) : (
        <>
          <span><strong>{fn === "float" ? t("handover.noFloatShift") : t("handover.noShift")}</strong> <span className="muted">{fn === "float" ? t("handover.noFloatShiftHint") : t("handover.noShiftHint")}</span></span>
          <label className="inline">
            {t("handover.takingOver")}
            <select value={who || rostered} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t("handover.chooseWhoTakesOver")}</option>
              {fillers.map((s) => <option key={s.id} value={s.id}>{staffName(s)}{s.id === rostered ? ` · ${t("handover.onRoster")}` : ""}</option>)}
            </select>
          </label>
          <label className="inline">
            {t("handover.startedAt")}
            <DateTimeInput value={startAt} onChange={setStartAt} required />
          </label>
          <button className={fn === "float" ? "" : "primary"} disabled={!(who || rostered) || !startAt} onClick={() => void open()}>{fn === "float" ? t("handover.openFloat") : t("handover.openShift")}</button>
        </>
      )}
      {closing && shift && (
        <Dialog
          title={fn === "float" ? t("handover.closeFloat") : t("handover.closeShift")}
          onClose={() => setClosing(false)}
          footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" onClick={() => void close()}>{handTo ? t("handover.handOver") : t("handover.closeOnly")}</button></>}
        >
          <div className="form">
            <p className="muted">{t("handover.closeHint", { name: nameOf(shift.staff_id) })}</p>
            <label>
              {t("handover.handTo")}
              <select value={handTo} onChange={(e) => setHandTo(e.target.value)} autoFocus>
                <option value="">{t("handover.nobodyYet")}</option>
                {fillers.filter((s) => s.id !== shift.staff_id).map((s) => <option key={s.id} value={s.id}>{staffName(s)}</option>)}
              </select>
            </label>
            <label>
              {handTo ? t("handover.handOverAt") : t("handover.endedAt")}
              <DateTimeInput value={endAt} onChange={setEndAt} required />
            </label>
            <label>{t("handover.closeNote")} <small>({t("app.optional")})</small><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Composer({
  lodgeId,
  shiftStaff,
  residents,
  onPosted,
  onMaintenance,
  onWarning,
}: {
  lodgeId: string;
  shiftStaff?: string | null;
  residents: ReturnType<typeof useOccupancy>["beds"];
  onPosted: (code: string | null) => void;
  onMaintenance: () => void;
  onWarning: () => void;
}) {
  const { t } = useI18n();
  const { staff: me, isManagement, isStation, serverOffsetMs } = useAuth();
  const staffList = useStaffList();
  const { posts } = useOnDuty();
  const online = useOnline();
  // Beta: quem está preenchendo — começa com a pessoa escalada no Roster; dá para trocar.
  // Quem está no turno aberto vem primeiro; sem turno aberto, a pessoa escalada no Roster.
  const rostered = shiftStaff ?? onDutyFor(posts, lodgeId)?.staff_id ?? "";
  const [filledBy, setFilledBy] = useState<string | null>(null);
  const fillers = staffList.filter((s) => FILLER_ROLES.includes(s.role));
  const chosenFiller = filledBy ?? rostered;
  const [coAuthorIds, setCoAuthorIds] = useState<string[]>([]);
  const [body, setBody] = useState("");
  const [occurredAt, setOccurredAt] = useState<Date | null>(() => new Date());
  const [timeChosen, setTimeChosen] = useState(false); // hora escolhida pela pessoa; senão, é a de agora
  const [reason, setReason] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);
  const tags = useHandoverTags(true);
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<"draft" | "offered" | null>(null);

  const fill = (d: DraftContent | null) => {
    setBody(d?.body ?? "");
    setPicked(d?.picked ?? []);
    setChosenTags(d?.tags ?? []);
    setCoAuthorIds(d?.coAuthors ?? []);
    setFilledBy(d?.filledBy ?? null);
    setOccurredAt(d?.occurredAt ? new Date(d.occurredAt) : new Date());
    setTimeChosen(!!d?.occurredAt);
    setReason(d?.reason ?? "");
  };
  const draft = useHandoverDraft({
    account: me?.id ?? "", lodgeId, shift: shiftStaff, fill, keepAuthor: setFilledBy,
    content: {
      body, picked, tags: chosenTags, coAuthors: coAuthorIds, reason,
      // Sem turno aberto, guarda a pessoa que a tela mostrava como autora.
      filledBy: filledBy ?? (shiftStaff ? null : body.trim() ? rostered || null : null),
      occurredAt: timeChosen && occurredAt ? occurredAt.toISOString() : null,
    },
  });

  useEffect(() => {
    void supabase.rpc("param_value", { p_key: "handover.late_reasons" }).then(({ data }) => setReasons((data ?? []) as string[]));
  }, []);

  const now = new Date(Date.now() + serverOffsetMs);
  const late = !!occurredAt && isLateFact(occurredAt, now) && !isManagement;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    const sent = draft.send(filledBy);
    const { data: noteId, error: err } = await supabase.rpc("add_handover_note", {
      p_lodge: lodgeId,
      p_body: body,
      p_occurred_at: occurredAt ? occurredAt.toISOString() : null,
      p_mentions: keptTargets(picked, body), // só as que continuam no texto
      p_late_reason: late ? reason || null : null,
      p_filled_by: chosenFiller || null,
      p_tags: chosenTags,
      // Só envia colegas quando há (compatível com a assinatura anterior durante a atualização).
      ...(chosenFiller && coAuthorIds.length ? { p_co_authors: coAuthorIds } : {}),
    });
    setBusy(false);
    sent(!err);
    if (err) return setError(t(errorKey(err)));
    let code: string | null = null;
    if (typeof noteId === "string") {
      const { data: row } = await supabase.from("handover_entries").select("report_code").eq("id", noteId).maybeSingle();
      code = (row as { report_code?: string | null } | null)?.report_code ?? null;
    }
    onPosted(code);
  }

  return (
    <form className="composer" onSubmit={submit}>
      {!online && <Notice kind="info">{t(draft.status === "blocked" ? "handover.offlineNoDraft" : "handover.offlineDraft")}</Notice>}
      {draft.offered.length > 0 && (
        <Notice kind="info">{t("handover.otherDraft")}{" "}
          <button type="button" className="small" onClick={draft.restore}>{t("handover.restore")}</button>{" "}
          <button type="button" className="ghost small" onClick={() => setDiscarding("offered")}>{t("handover.discard")}</button>
        </Notice>
      )}
      <MentionTextarea value={body} onChange={setBody} picked={picked} onPicked={setPicked} lodgeId={lodgeId} beds={residents} staff={staffList}
        label={t("handover.narrative")} placeholder={t("handover.compose")} describedBy="compose-hint" />
      <p id="compose-hint" className="hint">{t("legal.freeTextHint")}</p>
      {tags.length > 0 && (
        <div className="phrase-chips tag-chips" role="group" aria-label={t("handover.tags")}>
          {tags.map((g) => {
            const on = chosenTags.includes(g.id);
            return (
              <button key={g.id} type="button" className={`chip tag-c-${g.color}${on ? " is-on" : ""}`} aria-pressed={on}
                onClick={() => setChosenTags((x) => (on ? x.filter((y) => y !== g.id) : [...x, g.id]))}>
                {g.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="composer-bar">
        <StaffPicker
          people={fillers.map((p) => ({ id: p.id, name: staffName(p) }))}
          author={filledBy}
          defaultId={rostered}
          hintKey={shiftStaff ? "handover.onShift" : "handover.notStartedHint"}
          coAuthors={chosenFiller ? coAuthorIds : []}
          onAuthor={setFilledBy}
          onCoAuthors={setCoAuthorIds}
          required={isStation}
        />
        <DateTimeField label="handover.occurredAt" value={occurredAt} onChange={(d) => { setOccurredAt(d); setTimeChosen(d !== null); }} />
        {late && (
          <label className="field">
            <span>{t("handover.lateReason")}</span>
            <select required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="" />
              {reasons.map((r) => (
                <option key={r} value={r}>{t(`handover.reasons.${r}` as MessageKey)}</option>
              ))}
            </select>
          </label>
        )}
        <div className="composer-actions">
          {draft.status === "saved" && <span className="hint" role="status">{t("handover.draftSaved")}</span>}
          {body.trim() && <button type="button" className="ghost" disabled={busy} onClick={() => setDiscarding("draft")}>{t("handover.discardDraft")}</button>}
          <button type="button" className="ghost" onClick={onMaintenance}>{t("handover.createMaintenance")}</button>
          <button type="button" className="ghost" onClick={onWarning}>{t("handover.recordWarning")}</button>
          <button type="submit" className="primary" disabled={busy || !body.trim() || (late && !reason) || (isStation && !chosenFiller)}>{t("handover.post")}</button>
        </div>
      </div>
      {late && <p className="hint warn-text">{t("handover.lateHint")}</p>}
      <Notice kind="error">{error}</Notice>
      {discarding && (
        <Dialog title={t("handover.discardDraft")} onClose={() => setDiscarding(null)}
          footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="button" className="danger" onClick={() => { if (discarding === "draft") draft.discard(); else draft.drop(); setDiscarding(null); }}>{t("handover.discard")}</button></>}>
          <p>{t("handover.discardDraftBody")}</p>
        </Dialog>
      )}
    </form>
  );
}

function EditEntry({ entry, mode, mentions, mentionsError, beds, onClose, onDone }: { entry: Entry; mode: "edit" | "void"; mentions: Stored[]; mentionsError: string | null; beds: ReturnType<typeof useOccupancy>["beds"]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const staffList = useStaffList();
  const [text, setText] = useState(mode === "edit" ? entry.body : "");
  // Lidas uma vez: uma releitura da tela não muda o que está sendo editado.
  const [stored] = useState(mentions);
  const [unread] = useState(mentionsError); // os vínculos gravados não carregaram
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const kept = keptTargets([...stored, ...picked], text);
    // Sem saber os gravados, null deixa todos como estão; juntar um novo apagaria os antigos.
    if (unread && kept.length) return setError(t(unread as Parameters<typeof t>[0]));
    const { error: err } =
      mode === "edit"
        ? await supabase.rpc("correct_handover_note", { p_id: entry.id, p_body: text, p_mentions: unread ? null : kept })
        : await supabase.rpc("void_handover_note", { p_id: entry.id, p_reason: text });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={mode === "edit" ? t("handover.edit") : t("handover.void")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className={mode === "void" ? "danger" : "primary"} disabled={!text.trim()} onClick={() => void save()}>
            {mode === "edit" ? t("app.save") : t("handover.void")}
          </button>
        </>
      }
    >
      {mode === "edit" ? (
        <div className="form mention-edit">
          <span aria-hidden="true">{t("handover.title")}</span>
          <MentionTextarea value={text} onChange={setText} picked={picked} onPicked={setPicked} lodgeId={entry.lodge_id} beds={beds} staff={staffList}
            label={t("handover.title")} rows={4} autoFocus excludeEntry={entry.id} />
        </div>
      ) : (
        <label className="form">
          {t("handover.voidReason")}
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
      )}
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
