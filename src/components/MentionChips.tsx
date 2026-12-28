import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import type { MentionRow } from "@/lib/mentions";
import { reportHref } from "@/lib/reportCode";

/** Vínculos de um registro do Handover: @ abre o residente, # o Bed map no lugar, ! o report original. */
export function MentionChips({ mentions, nameOf }: { mentions: MentionRow[]; nameOf: (id: string) => string }) {
  const { t } = useI18n();
  if (mentions.length === 0) return null;
  return (
    <div className="mention-chips">
      {mentions.map((m) => {
        if (m.resident_id) return <Link key={m.resident_id} className="chip" to={`/residents/${m.resident_id}`}>@{nameOf(m.resident_id)}</Link>;
        if (m.staff_id) return <span key={m.staff_id} className="chip">@{nameOf(m.staff_id)}</span>;
        const label = m.label ?? "";
        if (m.room_id) return <Link key={m.room_id} className="chip mention-place" to={`/beds?room=${m.room_id}`} aria-label={label}>#{label}</Link>;
        if (m.bed_id) return <Link key={m.bed_id} className="chip mention-place" to={`/beds?bed=${m.bed_id}`} aria-label={t("handover.mentionBed", { label })}>#{label}</Link>;
        return <Link key={m.ref_entry_id} className="chip mention-report" to={reportHref(label)} aria-label={t("handover.mentionReport", { label })}>!{label}</Link>;
      })}
    </div>
  );
}
