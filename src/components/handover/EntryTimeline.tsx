import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { dayTone } from "@/lib/handoverDay";
import { civilDay, formatCivilDate, formatTime } from "@/lib/time";
import { MentionText } from "../MentionText";
import { ReportCodeLink } from "../ReportCodeLink";
import { CORRECTABLE, isCheckIn, KIND_LABEL, type Entry, type groupRounds, type HandoverTag, type Mention } from "./entries";

export type EntryLinks = {
  mentions: Mention[];
  tags: HandoverTag[];
  entryTags: { entry_id: string; tag_id: string }[];
  coAuthors: { entry_id: string; staff_id: string; position: number }[];
  codes: Map<string, string>;
  warnLinks: Map<string, { type: string; name: string }[]>;
  attention: Map<string, { kind: "fridge" | "warning"; reading_id?: string }>;
};

/** Os registros do Handover, do mais novo ao mais antigo, com um separador por data. */
export function EntryTimeline({ items, mentions, tags, entryTags, coAuthors, codes, warnLinks, attention, highlight, canWrite, nameOf, mentionName, onEdit, onHandle }: EntryLinks & {
  items: ReturnType<typeof groupRounds>;
  highlight: string | null;
  canWrite: boolean;
  nameOf: (id: string) => string;
  mentionName: (id: string) => string;
  onEdit: (entry: Entry, mode: "edit" | "void") => void;
  onHandle: (readingId: string) => void;
}) {
  const { t, locale } = useI18n();
  const { isManagement, canWriteLodge } = useAuth();
  return (
    <ol className="timeline has-date">
      {items.map((item, idx) => {
        const at = item.kind === "round-group" ? item.entries[item.entries.length - 1].occurred_at : item.occurred_at;
        const date = civilDay(new Date(at));
        const prev = items[idx - 1];
        const prevDate = prev ? civilDay(new Date(prev.kind === "round-group" ? prev.entries[prev.entries.length - 1].occurred_at : prev.occurred_at)) : null;
        const tone = dayTone(date);
        const sep = date !== prevDate ? (
          <li key={`sep-${idx}-${date}`} className={`timeline-date-sep tone-${tone}`} aria-label={formatCivilDate(date, locale)}>{formatCivilDate(date, locale)}</li>
        ) : null;
        const dateCol = <span className={`timeline-date tone-${tone}`} title={formatCivilDate(date, locale)}>{formatCivilDate(date, locale).slice(0, 5)}</span>;
        return [sep, item.kind === "round-group" ? (
          <li key={item.id} className="timeline-item is-round">
            <div className="timeline-when">{dateCol}<span className="timeline-time">{formatTime(item.entries[item.entries.length - 1].occurred_at, locale)}</span></div>
            <div className="timeline-body">
              <span className="muted small-text">
                {t(isCheckIn(item.entries[0]) ? "handover.checkInDone" : "handover.roundDone")} · {t(isCheckIn(item.entries[0]) ? "handover.checkInsGrouped" : "handover.roundsGrouped", { n: item.entries.length })} ·{" "}
                {item.entries.map((e) => `${e.round_slot} (${t("handover.roundActual", { time: formatTime(e.occurred_at, locale) })}, ${nameOf(e.filled_by ?? e.author_id)})`).reverse().join(" · ")}
              </span>
            </div>
          </li>
        ) : (
          <li key={item.id} id={`entry-${item.id}`} className={`timeline-item kind-${item.kind}${item.status === "voided" ? " is-voided" : ""}${attention.has(item.id) ? " is-attention" : ""}${highlight === item.id ? " is-highlighted" : ""}`}>
            <div className="timeline-when">{dateCol}<span className="timeline-time">{formatTime(item.occurred_at, locale)}</span></div>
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
              <MentionText body={item.body} mentions={mentions.filter((m) => m.entry_id === item.id)} nameOf={mentionName} voided={item.status === "voided"} />
              {entryTags.some((x) => x.entry_id === item.id) && (
                <div className="mention-chips">
                  {entryTags.filter((x) => x.entry_id === item.id).map((x) => {
                    const g = tags.find((y) => y.id === x.tag_id);
                    return g ? <span key={x.tag_id} className={`tag tag-c-${g.color}`}>{g.label}</span> : null;
                  })}
                </div>
              )}
              {attention.get(item.id)?.kind === "fridge" && canWrite && (
                <div className="timeline-actions">
                  <button className="small ghost" onClick={() => onHandle(attention.get(item.id)!.reading_id!)}>{t("report.markHandled")}</button>
                </div>
              )}
              {item.status === "voided" && <p className="small-text muted">{t("handover.voidedReason", { reason: item.void_reason ?? "" })}</p>}
              {item.status === "active" && CORRECTABLE.has(item.kind) && (isManagement || canWriteLodge(item.lodge_id)) && (
                <div className="timeline-actions">
                  <button className="small ghost" onClick={() => onEdit(item, "edit")}>{t("handover.edit")}</button>
                  <button className="small ghost" onClick={() => onEdit(item, "void")}>{t("handover.void")}</button>
                </div>
              )}
            </div>
          </li>
        )];
      })}
    </ol>
  );
}
