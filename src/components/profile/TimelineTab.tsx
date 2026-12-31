import { useMemo, useState } from "react";
import { ArrowRightLeft, FileText, LogIn, LogOut, TriangleAlert } from "lucide-react";
import { useI18n } from "@/i18n";
import { buildTimeline, type TimelineItem } from "@/lib/stayHistory";
import { formatNamedDate, formatTime } from "@/lib/time";
import { ReportCodeLink } from "@/components/ReportCodeLink";
import { WARNING_LABEL } from "@/components/WarningDialog";
import { EarlierEntries, Failed, Loading } from "./LoadState";
import type { HandoverState, Loaded, ProfileWarning, StayEpisode } from "./types";

const ICON = { handover: FileText, warning: TriangleAlert, admitted: LogIn, bed: ArrowRightLeft, ended: LogOut };

export function TimelineList({ items }: { items: TimelineItem[] }) {
  const { t, locale } = useI18n();
  return (
    <ol className="profile-events">
      {items.map((x) => {
        const Icon = ICON[x.type];
        const title =
          x.type === "handover" ? t("handover.title")
          : x.type === "warning" ? t(x.warningType ? WARNING_LABEL[x.warningType] : "warnings.t_warning")
          : t(x.type === "admitted" ? "profile.admittedTo" : x.type === "bed" ? "profile.movedTo" : "profile.leftBed", { bed: x.bed ?? "" });
        return (
          <li key={x.key} className={`profile-event is-dated is-${x.type}${x.voided ? " is-voided" : ""}`}>
            <div className="profile-when"><time dateTime={x.at}>{formatNamedDate(x.at)}</time><span>{formatTime(x.at, locale)}</span></div>
            <div>
              <p className="profile-event-head"><Icon size={16} aria-hidden="true" /><strong>{title}</strong> <ReportCodeLink code={x.code} /></p>
              {x.text && <p className="profile-event-text">{x.text}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

type Show = "" | "handover" | "warning" | "stay";
/** `recent`: só os primeiros eventos, sem filtro nem páginas (Overview). */
export function TimelineTab({ handover, warnings, episodes, onRetryWarnings, recent }: { handover: HandoverState; warnings: Loaded<ProfileWarning>; episodes: StayEpisode[]; onRetryWarnings: () => void; recent?: number }) {
  const { t } = useI18n();
  const [show, setShow] = useState<Show>("");
  const items = useMemo(
    () => buildTimeline({ entries: handover.list ?? [], warnings: warnings ?? [], episodes, hasMore: handover.hasMore }),
    [handover.list, handover.hasMore, warnings, episodes],
  );
  if (warnings === null) return <Failed text={t("profile.warningsFailed")} onRetry={onRetryWarnings} />;
  if (!handover.list) return handover.failed ? <Failed text={t("profile.handoverFailed")} onRetry={handover.load} /> : <Loading />;
  if (!warnings) return <Loading />;
  const shown = items.filter((x) => !show || (show === "stay" ? x.type !== "handover" && x.type !== "warning" : x.type === show));
  if (recent) return <TimelineList items={items.slice(0, recent)} />;
  return (
    <>
      <label className="res-filter"><span>{t("profile.show")}</span>
        <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
          <option value="">{t("app.all")}</option>
          <option value="handover">{t("handover.title")}</option>
          <option value="warning">{t("warnings.title")}</option>
          <option value="stay">{t("profile.showStay")}</option>
        </select>
      </label>
      {shown.length ? <TimelineList items={shown} /> : <p className="muted">{t("profile.timelineEmpty")}</p>}
      <EarlierEntries handover={handover} />
    </>
  );
}
