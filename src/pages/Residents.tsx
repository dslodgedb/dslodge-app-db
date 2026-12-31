import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ArrowDown, ArrowUp, Search, SlidersHorizontal } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useActiveLodge } from "@/lib/activeLodge";
import { useI18n } from "@/i18n";
import { fetchAllPages } from "@/lib/paging";
import { supabase } from "@/lib/supabase";
import { roomLabel } from "@/lib/rooms";
import { filterResidents, plain, residentTotals, type WarningFilter, type WarningMap } from "@/lib/residentsList";
import { FORMER_SORT, LIVING_SORT, nextSort, sortResidents, type Sort, type SortKey } from "@/lib/residentsSort";
import { peekResidentsView, saveResidentsView, takeResidentsView } from "@/lib/residentsView";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { residentName } from "@/lib/types";
import { groupByRoom, useOccupancy } from "@/lib/useOccupancy";
import { Notice } from "@/components/Notice";
import { FormerTable, type FormerRow } from "@/components/residents/FormerTable";
import { LivingTable } from "@/components/residents/LivingTable";
import { ReadmitDialog } from "@/components/residents/ReadmitDialog";
import { ResidentTotals } from "@/components/residents/ResidentTotals";
import { AdmitDialog } from "@/components/AdmitDialog";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";

type Former = {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  pass_id: string | null;
  stays: { status: string; ended_at: string | null; lodge_id: string; beds: { label: string } | null }[];
  livesElsewhere: boolean;
};

const PERSON = [["first", "residents.firstName"], ["last", "residents.lastName"], ["dob", "residents.dateOfBirth"], ["pass", "residents.passId"]] as const;
const ORDERS = {
  current: [["bed", "residents.bed"], ...PERSON, ["since", "residents.residentSince"]],
  former: [["exit", "residents.lastExit"], ...PERSON],
} as const;

function personValue(r: { first_name: string | null; last_name: string | null; date_of_birth: string | null; pass_id: string | null }, key: SortKey): string | null {
  if (key === "first") return residentName(r);
  if (key === "last") return r.last_name && `${r.last_name} ${r.first_name ?? ""}`;
  return key === "dob" ? r.date_of_birth : r.pass_id;
}

export function Residents() {
  const { t } = useI18n();
  const { lodges, canWriteLodge, staff } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const goingBack = useNavigationType() === "POP" || !!(location.state as { restore?: boolean } | null)?.restore;
  const staffId = staff?.id ?? "";
  // Voltando de um perfil, a lista reabre como estava; pelo menu, começa limpa.
  const [restored] = useState(() => (goingBack ? peekResidentsView(staffId) : null));
  useEffect(() => { takeResidentsView(staffId); }, [staffId]);
  const { beds, reload, loading, error } = useOccupancy();
  const { activeId } = useActiveLodge();
  // Abre na casa ativa (a do tema no topo); quem escolhe "All" ou outra casa mantém a escolha até trocar a casa ativa.
  const [picked, setPicked] = useState<{ forHouse: string; id: string } | null>(restored ? { forHouse: restored.house, id: restored.lodge } : null);
  const lodgeFilter = picked && picked.forHouse === activeId ? picked.id : activeId;
  const setLodgeFilter = (id: string) => { setPicked({ forHouse: activeId, id }); setRoom(""); };
  const [status, setStatus] = useState<"current" | "former">(restored?.tab ?? "current");
  const lodgeName = (id: string) => lodges.find((l) => l.id === id)?.short_name ?? "";
  const [term, setTerm] = useState(restored?.term ?? "");
  const [sort, setSort] = useState<Sort>(restored?.sort ?? LIVING_SORT);
  /** undefined enquanto carrega; null se falhou. */
  const [former, setFormer] = useState<Former[] | null | undefined>(undefined);
  const [formerKey, setFormerKey] = useState(0);
  const [readmitting, setReadmitting] = useState<FormerRow | null>(null);
  const [admitting, setAdmitting] = useState(false);
  // Mesma regra do Bed map e do servidor: quem escreve numa casa pode admitir nela.
  const canAdmit = lodges.some((l) => canWriteLodge(l.id));

  useEffect(() => {
    if (status !== "former") return;
    let cancelled = false;
    setFormer(undefined);
    // Quem saiu daqui e mora numa casa que esta conta não vê parece ex-residente, mas não pode ser readmitido.
    const elsewhere = supabase.rpc("residents_living_elsewhere").then(({ data, error: err }) => {
      if (err) throw err;
      return new Set((data ?? []) as string[]);
    });
    const people = fetchAllPages<Former>(async (from, to) => {
      const { data, error: err } = await supabase
        .from("residents")
        .select("id, first_name, last_name, date_of_birth, pass_id, stays(status, ended_at, lodge_id, beds(label))")
        .order("last_name")
        .order("id")
        .range(from, to);
      if (err) throw err;
      return (data ?? []) as unknown as Former[];
    });
    void Promise.all([people, elsewhere]).then(
      ([all, away]) => { if (!cancelled) setFormer(all.filter((r) => r.stays.length > 0 && r.stays.every((s) => s.status === "ended")).map((r) => ({ ...r, livesElsewhere: away.has(r.id) }))); },
      () => { if (!cancelled) setFormer(null); },
    );
    return () => { cancelled = true; };
  }, [status, formerKey]);

  const [warnings, setWarnings] = useState<WarningMap | undefined>(undefined);
  const beginWarnings = useLatestRequest();
  const loadWarnings = useCallback(async () => {
    const isLatest = beginWarnings();
    setWarnings(undefined);
    const { data, error: err } = await supabase.rpc("current_stay_warnings", { p_lodge: lodgeFilter || null });
    if (!isLatest()) return;
    setWarnings(err ? null : new Map(((data ?? []) as { stay_id: string; total: number; final_active: boolean }[]).map((w) => [w.stay_id, { total: w.total, final: w.final_active }])));
  }, [lodgeFilter, beginWarnings]);
  useEffect(() => { void loadWarnings(); }, [loadWarnings]);

  const [pickedRoom, setRoom] = useState(restored?.room ?? "");
  const [warningFilter, setWarningFilter] = useState<WarningFilter>(restored?.warnings ?? "");
  // Falhou: o filtro de Warnings desliga em vez de esconder pessoas sem saber.
  const known = warnings ?? null;
  const activeFilter = known ? warningFilter : "";
  const rooms = useMemo(() => groupByRoom(beds.filter((b) => !lodgeFilter || b.lodge_id === lodgeFilter)), [beds, lodgeFilter]);
  // O quarto de outra casa não vale depois de trocar a casa no topo.
  const room = rooms.some((r) => r.room_id === pickedRoom) ? pickedRoom : "";
  const current = useMemo(() => {
    const rows = filterResidents(beds, { lodge: lodgeFilter, term, room, warnings: activeFilter }, known);
    // As camas já chegam na ordem da casa.
    if (sort.key === "bed") return sort.dir === "asc" ? rows : [...rows].reverse();
    return sortResidents(rows, sort, (b, key) => (key === "since" ? b.resident_since ?? b.admitted_at : personValue(b, key)));
  }, [beds, lodgeFilter, term, room, activeFilter, known, sort]);
  const totals = useMemo(() => residentTotals(beds, lodgeFilter, known), [beds, lodgeFilter, known]);
  const filtering = !!(term.trim() || room || activeFilter);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const defaultSort = status === "former" ? FORMER_SORT : LIVING_SORT;
  const activeCount = (lodgeFilter !== activeId ? 1 : 0) + (sort.key !== defaultSort.key || sort.dir !== defaultSort.dir ? 1 : 0) + (status === "former" ? 0 : (room ? 1 : 0) + (activeFilter ? 1 : 0));
  const searchLabel = t(status === "former" ? "residents.searchFormer" : "residents.searchPlaceholder");
  const onSort = (key: SortKey) => setSort((s) => nextSort(s, key));
  const clear = () => { setTerm(""); setRoom(""); setWarningFilter(""); };

  const past = useMemo<FormerRow[]>(() => {
    const q = plain(term);
    const rows = (former ?? []).flatMap((r) => {
      const last = r.stays.filter((s) => !lodgeFilter || s.lodge_id === lodgeFilter).sort((a, b) => (b.ended_at ?? "").localeCompare(a.ended_at ?? ""))[0];
      if (!last || !(plain(`${r.first_name} ${r.last_name}`).includes(q) || plain(r.pass_id).includes(q))) return [];
      return [{ ...r, last: { ended_at: last.ended_at, lodge_id: last.lodge_id, bed: last.beds?.label ?? "" } }];
    });
    return sortResidents(rows, sort, (r, key) => (key === "exit" ? r.last.ended_at : personValue(r, key)));
  }, [former, lodgeFilter, term, sort]);

  function open(id: string, query: string) {
    saveResidentsView(staffId, { tab: status, house: activeId, lodge: lodgeFilter, term, room, warnings: warningFilter, sort, scroll: window.scrollY, focusId: id });
    navigate(`/residents/${id}${query}`, { state: { from: status } });
  }
  const ready = status === "former" ? former != null : !loading && (warnings !== undefined || !warningFilter);
  const placed = useRef(false);
  useEffect(() => {
    if (!restored || !ready || placed.current) return;
    placed.current = true;
    document.querySelector<HTMLElement>(`[data-resident="${restored.focusId}"]`)?.focus({ preventScroll: true });
    window.scrollTo(0, restored.scroll);
  }, [restored, ready]);

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("residents.title")}</h1>
        {canAdmit && (
          <button className="primary" onClick={() => setAdmitting(true)}>
            {t("residents.admit")}
          </button>
        )}
      </header>

      {status === "current" && !loading && !error && <ResidentTotals loading={warnings === undefined} totals={totals} filter={activeFilter} onFilter={(f) => (f ? setWarningFilter(f) : clear())} />}

      <div className="toolbar res-toolbar">
        <Tabs
          label={t("residents.filterStatus")}
          value={status}
          onChange={(v) => { setStatus(v as "current" | "former"); setSort(v === "former" ? FORMER_SORT : LIVING_SORT); }}
          items={[
            { value: "current", label: t("residents.statusCurrent") },
            { value: "former", label: t("residents.statusPast") },
          ]}
        />
        <label className="filter-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder={searchLabel} aria-label={searchLabel} value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        {/* No celular os filtros ficam atrás deste botão; no computador aparecem na mesma linha. */}
        <button type="button" className="filter-more res-more" aria-expanded={filtersOpen} aria-controls="res-filters" onClick={() => setFiltersOpen((o) => !o)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t("residents.filters")}{activeCount > 0 && ` (${activeCount})`}
        </button>
        <div id="res-filters" className={`res-filters${filtersOpen ? " is-open" : ""}`}>
          {lodges.length > 1 && (
            <label className="res-filter"><span>{t("residents.filterLodge")}</span>
              <select value={lodgeFilter} onChange={(e) => setLodgeFilter(e.target.value)}>
                <option value="">{t("app.all")}</option>
                {lodges.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}
          {status === "current" && (
            <>
              <label className="res-filter"><span>{t("residents.room")}</span>
                <select value={room} onChange={(e) => setRoom(e.target.value)}>
                  <option value="">{t("residents.allRooms")}</option>
                  {rooms.map((r) => <option key={r.room_id} value={r.room_id}>{roomLabel(t, r.room_kind, r.room_code)}{lodgeFilter ? "" : ` · ${lodgeName(r.lodge_id)}`}</option>)}
                </select>
              </label>
              <label className="res-filter"><span>{t("residents.warningsCol")}</span>
                <select value={activeFilter} disabled={!known} onChange={(e) => setWarningFilter(e.target.value as WarningFilter)}>
                  <option value="">{t("residents.allWarnings")}</option>
                  <option value="any">{t("residents.totalWarnings")}</option>
                  <option value="final">{t("residents.totalFinal")}</option>
                </select>
              </label>
            </>
          )}
          <div className="res-filter"><label htmlFor="res-order">{t("residents.order")}</label>
            <span className="res-order">
              <select id="res-order" value={sort.key} onChange={(e) => setSort(nextSort({ ...sort, key: "" as SortKey }, e.target.value as SortKey))}>
                {ORDERS[status].map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
              </select>
              <button type="button" aria-label={t(sort.dir === "asc" ? "residents.ascending" : "residents.descending")} title={t(sort.dir === "asc" ? "residents.ascending" : "residents.descending")} onClick={() => setSort(nextSort(sort, sort.key))}>
                {sort.dir === "asc" ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
              </button>
            </span>
          </div>
        </div>
        {status === "current" && filtering && (
          <div className="res-filtered">
            <span className="muted small-text" role="status">{t("residents.shownOf", { n: current.length, total: totals.current })}</span>
            <button type="button" className="ghost" onClick={clear}>{t("residents.clearFilters")}</button>
          </div>
        )}
      </div>
      {status === "current" && warnings === null && (
        <Notice kind="warning">{t("residents.warningsFailed")} <button type="button" className="small" onClick={() => void loadWarnings()}>{t("app.retry")}</button></Notice>
      )}

      {status === "current" && loading ? (
        <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>
      ) : status === "current" ? (
        error ? (
          <Notice kind="error">{t("residents.loadFailed")} <button type="button" className="small" onClick={() => void reload()}>{t("app.retry")}</button></Notice>
        ) : (
          <LivingTable sort={sort} onSort={onSort} rows={current} warnings={warnings} houseName={lodgeFilter ? undefined : lodgeName} onOpen={(id, query = "") => open(id, query)} />
        )
      ) : former === undefined ? (
        <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>
      ) : former === null ? (
        <Notice kind="error">{t("residents.loadFailed")} <button type="button" className="small" onClick={() => setFormerKey((k) => k + 1)}>{t("app.retry")}</button></Notice>
      ) : (
        <FormerTable sort={sort} onSort={onSort} rows={past} houseName={lodgeFilter ? undefined : lodgeName} onOpen={(id) => open(id, "?tab=handover")} onReadmit={canAdmit ? setReadmitting : undefined} />
      )}

      {readmitting && (
        <ReadmitDialog
          resident={readmitting}
          lastExit={readmitting.last.ended_at}
          onClose={() => setReadmitting(null)}
          onDone={() => {
            setReadmitting(null);
            toast.success(t("residents.readmitted"));
            setFormerKey((k) => k + 1);
            void reload();
          }}
        />
      )}
      {admitting && (
        <AdmitDialog
          onClose={() => setAdmitting(false)}
          onDone={(id) => {
            setAdmitting(false);
            void reload();
            if (id) navigate(`/residents/${id}`);
          }}
        />
      )}
    </section>
  );
}
