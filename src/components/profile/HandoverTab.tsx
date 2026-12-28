import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { formatDateTime } from "@/lib/time";
import type { MentionRow } from "@/lib/mentions";
import { supabase } from "@/lib/supabase";
import { MentionChips } from "@/components/MentionChips";
import { ReportCodeLink } from "@/components/ReportCodeLink";
import { EarlierEntries, Failed, Loading } from "./LoadState";
import type { HandoverState } from "./types";

/** Todos os registros do residente, inteiros, do mais recente ao mais antigo. */
export function HandoverTab({ handover, houseName }: { handover: HandoverState; houseName?: (id: string) => string }) {
  const { t, locale } = useI18n();
  const places = usePlaceMentions(handover.list);
  if (!handover.list) return handover.failed ? <Failed text={t("profile.handoverFailed")} onRetry={handover.load} /> : <Loading />;
  if (handover.list.length === 0) return <p className="muted">{t("profile.handoverEmpty")}</p>;
  return (
    <>
      <ol className="profile-events">
        {handover.list.map((e) => (
          <li key={e.id} className={`profile-event${e.status === "voided" ? " is-voided" : ""}`}>
            <div>
              <p className="profile-event-head"><time>{formatDateTime(e.occurred_at, locale)}</time> <ReportCodeLink code={e.report_code} />{houseName && <span className="muted">{houseName(e.lodge_id)}</span>}</p>
              <p className="profile-event-text">{e.body}</p>
              <MentionChips mentions={places.filter((m) => m.entry_id === e.id)} nameOf={() => ""} />
            </div>
          </li>
        ))}
      </ol>
      <EarlierEntries handover={handover} />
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
      .then((res) => { if (live) setRows(res.flatMap(({ data }) => (data ?? []) as PlaceMention[]).filter((m) => m.label !== null)); });
    return () => { live = false; };
  }, [ids]);
  return rows;
}
