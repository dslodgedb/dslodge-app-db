import type { ReactNode } from "react";
import { useI18n } from "@/i18n";
import { lengthOfStay } from "@/lib/stayHistory";
import { formatNamedDate } from "@/lib/time";
import type { Resident, StayEpisode } from "./types";

export function OverviewTab({ resident, stay, houseName, recent, onTimeline, onEdit, onExport }: {
  resident: Resident;
  /** A estadia atual ou, para quem já saiu, a última. */
  stay: StayEpisode | null;
  houseName: (id: string) => string;
  recent: ReactNode;
  onTimeline: () => void;
  onEdit?: () => void;
  onExport?: () => void;
}) {
  const { t } = useI18n();
  const row = (label: string, value: ReactNode) => <><dt>{label}</dt><dd>{value}</dd></>;
  const days = stay ? lengthOfStay(stay.since, stay.endedAt ?? new Date().toISOString()) : 0;
  return (
    <div className="profile-overview">
      <div className="profile-side">
        {stay && (
          <section className="card profile-stay">
            <h2>{t(stay.current ? "profile.currentStay" : "profile.lastStay")}</h2>
            <dl className="details">
              {row(t("residents.bed"), stay.beds[0].bed_label)}
              {row(t("residents.lodge"), houseName(stay.beds[0].lodge_id))}
              {row(t("residents.residentSince"), formatNamedDate(stay.since))}
              {stay.beds.length > 1 && row(t("residents.bedSince"), formatNamedDate(stay.bedSince))}
              {stay.endedAt && row(t("residents.lastExit"), formatNamedDate(stay.endedAt))}
              {row(t("profile.length"), days === 1 ? t("profile.oneDay") : t("profile.nDays", { n: days }))}
            </dl>
          </section>
        )}
        <section className="card">
          <h2>{t("profile.personal")}</h2>
          <dl className="details">
            {row(t("residents.dateOfBirth"), formatNamedDate(resident.date_of_birth) || t("residents.notRecorded"))}
            {row(t("residents.passId"), resident.pass_id || t("residents.notRecorded"))}
            {row(t("residents.notes"), <span className="pre">{resident.notes || "—"}</span>)}
          </dl>
          {(onEdit || onExport) && (
            <div className="button-row">
              {onEdit && <button type="button" onClick={onEdit}>{t("residents.editDetails")}</button>}
              {onExport && <button type="button" onClick={onExport}>{t("legal.export")}</button>}
            </div>
          )}
          {onExport && <p className="hint">{t("legal.exportHint")}</p>}
        </section>
      </div>
      <section className="card profile-recent">
        <div className="section-head"><h2>{t("profile.recent")}</h2><button type="button" className="small" onClick={onTimeline}>{t("profile.viewTimeline")}</button></div>
        {recent}
      </section>
    </div>
  );
}
