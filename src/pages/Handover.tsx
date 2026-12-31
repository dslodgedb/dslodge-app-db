import { LoadFailed } from "@/components/LoadFailed";
import { csv, type FilterDef } from "@/lib/filters";
import { useUrlFilters } from "@/lib/useUrlFilters";
import { COLUMNS, FILLER_ROLES, groupRounds, useHandoverTags, type Entry, type Mention } from "@/components/handover/entries";
import { Composer } from "@/components/handover/Composer";
import { EditEntry, storedMentions } from "@/components/handover/EditEntry";
import { EntryTimeline } from "@/components/handover/EntryTimeline";
import { EntrySearch } from "@/components/handover/EntrySearch";
import { RoundStrip } from "@/components/handover/RoundStrip";
import { ShiftStrip } from "@/components/handover/ShiftStrip";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { addDays, civilDay, civilDayBounds, formatCivilDate, formatShortDate, operationalDay } from "@/lib/time";
import { useServerNow } from "@/lib/useRulerTicks";
import { residentName, staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useOccupancy } from "@/lib/useOccupancy";
import { useStaffList, useStaffNames } from "@/lib/useStaffList";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { MaintenanceDialog } from "@/components/MaintenanceDialog";
import { Skeleton } from "@/components/Skeleton";
import { normalizeReportCode, REPORT_CODE_RE } from "@/lib/reportCode";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { WarningDialog } from "@/components/WarningDialog";

export function Handover() {
  const { t, locale } = useI18n();
  const { canWriteLodge, serverOffsetMs } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const staffNames = useStaffNames();
  const [lodgeId, setLodgeId] = useLodgeState();
  const { beds } = useOccupancy(lodgeId);
  // R20: o Handover vai de 00:00 a 23:59 (data civil de Dublin). Rondas e Check-Ins continuam no dia operacional.
  const [day, setDay] = useState(() => civilDay(new Date(Date.now() + serverOffsetMs)));
  const [doneSlots, setDoneSlots] = useState<string[]>([]);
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
  const [view, setView] = useState<"entries" | "new">(() => (params.get("new") ? "new" : "entries"));
  const [unsaved, setUnsaved] = useState(false); // em tela estreita o editor pode estar escondido
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [warnLinks, setWarnLinks] = useState<Map<string, { type: string; name: string }[]>>(new Map());
  const [attention, setAttention] = useState<Map<string, { kind: "fridge" | "warning"; reading_id?: string }>>(new Map());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [handling, setHandling] = useState<{ reading_id: string } | null>(null);
  const [handledNote, setHandledNote] = useState("");
  const [entryTags, setEntryTags] = useState<{ entry_id: string; tag_id: string }[]>([]);
  const [coAuthors, setCoAuthors] = useState<{ entry_id: string; staff_id: string; position: number }[]>([]);
  const allTags = useHandoverTags(false);
  const fillerList = useMemo(() => staffList.filter((x) => FILLER_ROLES.includes(x.role)), [staffList]);
  const filterDefs: FilterDef[] = useMemo(() => [
    { key: "q", label: t("handover.search"), type: "search" },
    { key: "kind", label: t("filters.type"), type: "select", options: [
      { value: "note", label: t("handover.filterNotes") }, { value: "round", label: t("handover.filterRounds") }, { value: "maintenance", label: t("handover.filterMaintenance") },
      { value: "warning", label: t("handover.filterWarnings") }, { value: "laundry", label: t("handover.filterLaundry") }, { value: "task", label: t("handover.filterTasks") }] },
    { key: "tags", label: t("filters.tags"), type: "multi", options: allTags.map((g) => ({ value: g.id, label: g.label })) },
    { key: "staff", label: t("filters.author"), type: "select", options: fillerList.map((x) => ({ value: x.id, label: staffName(x) })) },
    { key: "resident", label: t("filters.resident"), type: "select", options: beds.filter((b) => b.resident_id).map((b) => ({ value: b.resident_id!, label: residentName(b) })) },
    { key: "fn", label: t("filters.function"), type: "select", options: [{ value: "office", label: t("handover.officeShift") }, { value: "float", label: t("handover.floatShift") }] },
    { key: "from", label: t("filters.from"), type: "date" },
    { key: "to", label: t("filters.to"), type: "date" },
    { key: "voided", label: t("filters.includeVoided"), type: "select", options: [{ value: "1", label: t("filters.includeVoided") }] },
  ], [t, allTags, fillerList, beds]);
  const { values: fv, set: setFilters, clear: clearFilters } = useUrlFilters(filterDefs);
  const filter = fv.kind ?? "all";
  // Qualquer filtro além do tipo procura em vários dias (padrão: últimos 30 dias até o dia escolhido).
  const searching = Object.keys(fv).some((k) => k !== "kind");
  // Sozinho, o tipo é filtrado na tela; com outro filtro vai ao servidor, que só devolve 100 registros.
  // Warning fica na tela: pode estar ligado a uma nota.
  const kinds = searching && filter !== "all" && filter !== "warning" ? [filter] : null;
  const fvKey = JSON.stringify({ ...fv, kind: kinds });
  const clearNow = useRef(clearFilters); // a URL pode mudar enquanto o report é procurado
  clearNow.current = clearFilters;
  const canWrite = canWriteLodge(lodgeId);
  const begin = useLatestRequest();
  const now = useServerNow();
  const today = civilDay(now);
  const opToday = operationalDay(now);
  // À meia-noite, quem estava em hoje continua em hoje (senão o editor sumiria por ser "outro dia").
  const lastToday = useRef(today);
  useEffect(() => {
    if (lastToday.current === today) return;
    const before = lastToday.current;
    lastToday.current = today;
    setDay((d) => (d === before ? today : d));
  }, [today]);
  const writing = canWrite && day === today;

  const load = useCallback(async () => {
    const isLatest = begin();
    setEntries(null);
    setFailed(false);
    let data: unknown[] | null, listError: unknown;
    if (searching) {
      const to = fv.to || fv.from || day;
      const from = fv.from || addDays(to, -29);
      ({ data, error: listError } = await supabase.rpc("search_handover", {
        p_lodge: lodgeId, p_from: from, p_to: to < from ? from : to, p_q: fv.q || null, p_kinds: kinds,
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
    clearNow.current(); // o report pode ficar fora do que está filtrado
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

  const shortDay = (d: string) => formatShortDate(new Date(`${d}T12:00:00Z`), locale).replace(/ \d{4}$/, "");

  return (
    <section className="page handover-page">
      <header className="page-title">
        <div>
          <h1>{t("handover.titleDay", { date: shortDay(day) })}</h1>
          {day === today && <p className="shift-meta">{t("handover.operationalDay", { date: shortDay(opToday) })}</p>}
        </div>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      {canWrite && day === today && <ShiftStrip lodgeId={lodgeId} onOffice={onShiftChange} onFloat={onFloatChange} />}
      {day === today && roundSlots.length > 0 && <RoundStrip slots={roundSlots} done={doneRounds} day={opToday} now={now} canWrite={canWrite} onDone={(slot) => void roundDone(slot)} />}

      <div className={`handover-cols${writing ? "" : " is-single"}`} data-view={writing ? view : "entries"}>
        {writing && (
          <div className="handover-switch">
            <Tabs label={t("handover.title")} value={view} onChange={(v) => setView(v as "entries" | "new")} items={[{ value: "entries", label: t("handover.entries") }, { value: "new", label: t(unsaved ? "handover.newEntryUnsaved" : "handover.newEntry") }]} />
          </div>
        )}
        <section className="card handover-entries">
          <h2>{t("handover.recentEntries")}</h2>
          <EntrySearch defs={filterDefs} values={fv} onChange={(patch) => { setLookupError(null); setFilters(patch); }} onClear={() => { setLookupError(null); clearFilters(); }} count={searching && entries ? (filter === "all" ? entries : visible).length : undefined}
            day={day} onDay={(d) => { setLookupError(null); setDay(d); }} onCode={(code) => void openCode(code)} codeError={lookupError} />

      {(failed || slotsFailed) && <LoadFailed onRetry={() => { if (failed) void load(); if (slotsFailed) void loadSlots(); }} />}
      {entries === null ? !failed && (
        <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>
      ) : visible.length === 0 ? (
        <div className="card empty-state">
          <span className="eyebrow">{formatCivilDate(day, locale)}</span>
          <p className="muted">{t("handover.empty")}</p>
        </div>
      ) : (
        <EntryTimeline items={visible} mentions={mentions} tags={allTags} entryTags={entryTags} coAuthors={coAuthors} codes={codes} warnLinks={warnLinks} attention={attention} highlight={highlight}
          canWrite={canWrite} nameOf={nameOf} mentionName={mentionName} onEdit={(entry, mode) => setEditing({ entry, mode })} onHandle={(reading_id) => setHandling({ reading_id })} />
      )}

        </section>
        {/* Em outro dia fica escondido, não desmontado: abrir um report antigo não perde o que estava sendo escrito. */}
        {canWrite && (
          <div className="handover-editor" hidden={!writing}><Composer
            key={lodgeId}
            lodgeId={lodgeId}
            shiftStaff={shiftBy[lodgeId]}
            residents={beds}
            onUnsaved={setUnsaved}
            onPosted={(code) => {
              toast.success(code ? `${t("handover.posted")} ${code}` : t("handover.posted"));
              void load();
            }}
            onMaintenance={() => setDialog("maintenance")}
            onWarning={() => setDialog("warning")}
          /></div>
        )}
      </div>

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
