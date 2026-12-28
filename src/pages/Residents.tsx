import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useActiveLodge } from "@/lib/activeLodge";
import { useI18n } from "@/i18n";
import { fetchAllPages } from "@/lib/paging";
import { supabase } from "@/lib/supabase";
import { roomLabel } from "@/lib/rooms";
import { formatCivilDate, formatDate } from "@/lib/time";
import { residentName } from "@/lib/types";
import { filterResidents, residentTotals, type WarningFilter, type WarningMap } from "@/lib/residentsList";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { groupByRoom, useOccupancy } from "@/lib/useOccupancy";
import { Notice } from "@/components/Notice";
import { LivingTable } from "@/components/residents/LivingTable";
import { ResidentTotals } from "@/components/residents/ResidentTotals";
import { AdmitDialog } from "@/components/AdmitDialog";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";

type Former = {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  pass_id: string | null;
  stays: { status: string; ended_at: string | null; lodge_id: string }[];
};

function matches(term: string, ...values: Array<string | null | undefined>) {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;
  return values.some((v) => v?.toLowerCase().includes(needle));
}

export function Residents() {
  const { t, locale } = useI18n();
  const { lodges, canWriteLodge } = useAuth();
  const navigate = useNavigate();
  const { beds, reload, loading, error } = useOccupancy();
  const { activeId } = useActiveLodge();
  // Abre na casa ativa (a do tema no topo); quem escolhe "All" ou outra casa mantém a escolha até trocar a casa ativa.
  const [picked, setPicked] = useState<{ forHouse: string; id: string } | null>(null);
  const lodgeFilter = picked && picked.forHouse === activeId ? picked.id : activeId;
  const setLodgeFilter = (id: string) => { setPicked({ forHouse: activeId, id }); setRoom(""); };
  const [status, setStatus] = useState<"current" | "past">("current");
  const lodgeName = (id: string) => lodges.find((l) => l.id === id)?.short_name ?? "";
  const [term, setTerm] = useState("");
  const [former, setFormer] = useState<Former[]>([]);
  const [admitting, setAdmitting] = useState(false);
  // Mesma regra do Bed map e do servidor: quem escreve numa casa pode admitir nela.
  const canAdmit = lodges.some((l) => canWriteLodge(l.id));

  useEffect(() => {
    if (status !== "past") return;
    let cancelled = false;
    void (async () => {
      const all = await fetchAllPages<Former>(async (from, to) => {
        const { data } = await supabase
          .from("residents")
          .select("id, first_name, last_name, date_of_birth, pass_id, stays(status, ended_at, lodge_id)")
          .order("last_name")
          .order("id")
          .range(from, to);
        return (data ?? []) as Former[];
      });
      if (!cancelled) setFormer(all.filter((r) => r.stays.length > 0 && r.stays.every((s) => s.status === "ended")));
    })();
    return () => { cancelled = true; };
  }, [status]);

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

  const [room, setRoom] = useState("");
  const [warningFilter, setWarningFilter] = useState<WarningFilter>("");
  // Falhou: o filtro de Warnings desliga em vez de esconder pessoas sem saber.
  const known = warnings ?? null;
  const activeFilter = known ? warningFilter : "";
  const rooms = useMemo(() => groupByRoom(beds.filter((b) => !lodgeFilter || b.lodge_id === lodgeFilter)), [beds, lodgeFilter]);
  const current = useMemo(() => filterResidents(beds, { lodge: lodgeFilter, term, room, warnings: activeFilter }, known), [beds, lodgeFilter, term, room, activeFilter, known]);
  const totals = useMemo(() => residentTotals(beds, lodgeFilter, known), [beds, lodgeFilter, known]);
  const filtering = !!(term.trim() || room || activeFilter);
  const clear = () => { setTerm(""); setRoom(""); setWarningFilter(""); };

  const past = useMemo(
    () =>
      former
        .filter((r) => !lodgeFilter || r.stays.some((s) => s.lodge_id === lodgeFilter))
        .filter((r) => matches(term, r.first_name, r.last_name, r.pass_id, `${r.first_name} ${r.last_name}`)),
    [former, lodgeFilter, term],
  );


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

      {status === "current" && !loading && !error && <ResidentTotals totals={totals} filter={activeFilter} onFilter={(f) => (f ? setWarningFilter(f) : clear())} />}

      <Tabs
        label={t("residents.filterStatus")}
        value={status}
        onChange={(v) => setStatus(v as "current" | "past")}
        items={[
          { value: "current", label: t("residents.statusCurrent") },
          { value: "past", label: t("residents.statusPast") },
        ]}
      />

      <div className="toolbar res-toolbar">
        <input type="search" placeholder={t("residents.searchPlaceholder")} aria-label={t("residents.searchPlaceholder")} value={term} onChange={(e) => setTerm(e.target.value)} />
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
            {filtering && <button type="button" className="ghost" onClick={clear}>{t("residents.clearFilters")}</button>}
            {filtering && <span className="muted small-text" role="status">{t("residents.shownOf", { n: current.length, total: totals.current })}</span>}
          </>
        )}
      </div>
      {status === "current" && warnings === null && (
        <Notice kind="warning">{t("residents.warningsFailed")} <button type="button" className="small" onClick={() => void loadWarnings()}>{t("app.retry")}</button></Notice>
      )}

      {loading ? (
        <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>
      ) : status === "current" ? (
        error ? (
          <Notice kind="error">{t("residents.loadFailed")} <button type="button" className="small" onClick={() => void reload()}>{t("app.retry")}</button></Notice>
        ) : (
          <LivingTable rows={current} warnings={warnings} houseName={lodgeFilter ? undefined : lodgeName} onOpen={(id, query = "") => navigate(`/residents/${id}${query}`)} />
        )
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>{t("residents.name")}</th>
              <th>{t("residents.dateOfBirth")}</th>
              <th>{t("residents.passId")}</th>
              <th>{t("residents.ended")}</th>
            </tr>
          </thead>
          <tbody>
            {past.map((r) => {
              const last = [...r.stays].sort((a, b) => (b.ended_at ?? "").localeCompare(a.ended_at ?? ""))[0];
              return (
                <tr key={r.id} className="clickable" onClick={() => navigate(`/residents/${r.id}`)}>
                  <td><Link to={`/residents/${r.id}`}>{residentName(r)}</Link></td>
                  <td>{formatCivilDate(r.date_of_birth, locale)}</td>
                  <td>{r.pass_id ?? ""}</td>
                  <td>{last?.ended_at ? `${formatDate(last.ended_at, locale)} · ${lodgeName(last.lodge_id)}` : ""}</td>
                </tr>
              );
            })}
            {past.length === 0 && (
              <tr><td colSpan={4} className="muted">{t("residents.empty")}</td></tr>
            )}
          </tbody>
        </table>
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
