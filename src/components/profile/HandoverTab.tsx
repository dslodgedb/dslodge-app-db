import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { matchesText, type FilterDef, type FilterValues } from "@/lib/filters";
import { civilDay, formatNamedDate, formatTime } from "@/lib/time";
import type { MentionRow } from "@/lib/mentions";
import { reportHref } from "@/lib/reportCode";
import { supabase } from "@/lib/supabase";
import { FilterBar } from "@/components/FilterBar";
import { KIND_LABEL } from "@/components/handover/entries";
import { MentionText } from "@/components/MentionText";
import { ReportCodeLink } from "@/components/ReportCodeLink";
import { EarlierEntries, Failed, Loading } from "./LoadState";
import type { HandoverState, ProfileEntry, StayEpisode } from "./types";

const TYPE: Record<string, MessageKey> = { ...KIND_LABEL, note: "profile.typeNote", warning: "warnings.t_warning" };

/** O registro é da estadia se foi na casa de uma das camas, entre a entrada e a saída (dias inteiros). */
function inStay(e: ProfileEntry, stay: StayEpisode) {
  const day = (iso: string) => civilDay(new Date(iso));
  const at = day(e.occurred_at);
  return stay.beds.some((b) => b.lodge_id === e.lodge_id && at >= day(b.admitted_at) && (!b.ended_at || at <= day(b.ended_at)));
}

/** Todos os registros do residente, inteiros, do mais recente ao mais antigo. Com busca ou filtro, lê também as páginas que faltam. */
export function HandoverTab({ handover, episodes, houseName }: { handover: HandoverState; episodes: StayEpisode[]; houseName: (id: string) => string }) {
  const { t, locale } = useI18n();
  const places = usePlaceMentions(handover.list);
  const [values, setValues] = useState<FilterValues>({});
  const [stayId, setStayId] = useState("");
  const defs: FilterDef[] = useMemo(() => [
    { key: "q", label: t("profile.searchHandover"), type: "search" },
    { key: "kind", label: t("filters.type"), type: "select", options: Object.entries(TYPE).map(([value, label]) => ({ value, label: t(label) })) },
    { key: "from", label: t("filters.from"), type: "date" },
    { key: "to", label: t("filters.to"), type: "date" },
  ], [t]);
  const { list, hasMore, busy, failed, load } = handover;
  const filtering = !!stayId || Object.values(values).some(Boolean);
  useEffect(() => {
    if (filtering && list && hasMore && !busy && !failed) load();
  }, [filtering, list, hasMore, busy, failed, load]);

  if (!list) return failed ? <Failed text={t("profile.handoverFailed")} onRetry={load} /> : <Loading />;
  if (list.length === 0) return <p className="muted">{t("profile.handoverEmpty")}</p>;
  const stay = episodes.find((e) => e.id === stayId);
  const shown = !filtering ? list : list.filter((e) => {
    const day = civilDay(new Date(e.occurred_at));
    return (!stay || inStay(e, stay)) && (!values.kind || e.kind === values.kind) && (!values.from || day >= values.from) && (!values.to || day <= values.to)
      && matchesText([e.body, e.report_code], values.q ?? "");
  });
  const houses = new Set(list.map((e) => e.lodge_id)).size > 1;
  return (
    <>
      <div className="profile-panel-head">
        <h2>{t("handover.title")}</h2>
        <FilterBar defs={defs} values={values} moreLabel={t("handover.filter")} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))} onClear={() => { setValues({}); setStayId(""); }}
          extra={episodes.length > 0 && (
            <select aria-label={t("profile.stay")} value={stayId} onChange={(e) => setStayId(e.target.value)}>
              <option value="">{t("profile.allStays")}</option>
              {episodes.map((e) => <option key={e.id} value={e.id}>{t("profile.stayOption", { house: houseName(e.beds[0].lodge_id), from: formatNamedDate(e.since), to: e.endedAt ? formatNamedDate(e.endedAt) : t("profile.today") })}</option>)}
            </select>
          )} />
      </div>
      <ol className="profile-events">
        {shown.map((e) => (
          <li key={e.id} className={`profile-event is-dated kind-${e.kind}${e.status === "voided" ? " is-voided" : ""}`}>
            <div className="profile-when"><time dateTime={e.occurred_at}>{formatNamedDate(e.occurred_at)}</time><span>{formatTime(e.occurred_at, locale)}</span></div>
            <div>
              <p className="profile-event-head"><span className="tag tag-kind">{t(TYPE[e.kind] ?? "handover.title")}</span><ReportCodeLink code={e.report_code} />{houses && <span className="muted">{houseName(e.lodge_id)}</span>}</p>
              <MentionText body={e.body} mentions={places.filter((m) => m.entry_id === e.id)} nameOf={() => ""} voided={e.status === "voided"} />
            </div>
            {e.report_code && <Link className="profile-open" to={reportHref(e.report_code)} aria-label={`${t("profile.openEntry")} ${e.report_code}`}>{t("profile.openEntry")} <ArrowRight size={16} aria-hidden="true" /></Link>}
          </li>
        ))}
      </ol>
      {!filtering ? <EarlierEntries handover={handover} />
        : failed ? <Failed text={t("profile.searchIncomplete")} onRetry={load} />
        : hasMore ? <p className="muted" role="status">{t("profile.searchingEarlier")}</p>
        : shown.length === 0 && <p className="muted" role="status">{t("profile.noMatch")}</p>}
    </>
  );
}

type PlaceMention = MentionRow & { entry_id: string };
/** Vínculos de quarto, cama e report destes registros. São um extra: se não carregarem, o texto continua inteiro. */
function usePlaceMentions(list: HandoverState["list"]): PlaceMention[] {
  const [rows, setRows] = useState<PlaceMention[]>([]);
  const ids = (list ?? []).map((e) => e.id).join(",");
  useEffect(() => {
    if (!ids) return setRows([]);
    let live = true;
    // De 50 em 50 (uma página), para o endereço da consulta não crescer sem limite.
    const all = ids.split(",");
    const pages = Array.from({ length: Math.ceil(all.length / 50) }, (_, i) => all.slice(i * 50, i * 50 + 50));
    void Promise.all(pages.map((page) => supabase.from("handover_mentions").select("entry_id, resident_id, staff_id, room_id, bed_id, ref_entry_id, label").in("entry_id", page).order("id")))
      .then((res) => { if (live) setRows(res.flatMap(({ data }) => (data ?? []) as PlaceMention[]).filter((m, i, all) => m.label !== null && all.findIndex((x) => x.entry_id === m.entry_id && x.label === m.label && x.room_id === m.room_id && x.bed_id === m.bed_id && x.ref_entry_id === m.ref_entry_id) === i)); });
    return () => { live = false; };
  }, [ids]);
  return rows;
}
