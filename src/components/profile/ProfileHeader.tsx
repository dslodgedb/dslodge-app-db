import { Link } from "react-router-dom";
import { ArrowLeft, Lock, Printer } from "lucide-react";
import { useI18n } from "@/i18n";
import { formatNamedDate } from "@/lib/time";
import { residentName } from "@/lib/types";
import { initials } from "@/components/StaffPicker";
import { RowMenu, type RowMenuItem } from "@/components/residents/RowMenu";
import type { Resident, Stay, StayEpisode } from "./types";

export function ProfileHeader({ resident, open, episode, houseName, finalWarning, finalOnRecord, fromFormer, menu, checkInSheetTo, onChangeBed, onReadmit }: {
  resident: Resident; open: Stay | null; finalWarning: boolean; finalOnRecord: boolean; fromFormer: boolean; menu: RowMenuItem[];
  /** A estadia atual ou, para quem já saiu, a última. */
  episode: StayEpisode | null; houseName: (id: string) => string;
  /** Ausentes quando a conta não pode ou não se aplica. */
  checkInSheetTo?: string; onChangeBed?: () => void; onReadmit?: () => void;
}) {
  const { t } = useI18n();
  const house = episode && houseName(episode.beds[0].lodge_id);
  return (
    <header className="profile-header">
      <Link to="/residents" state={{ restore: true }} className="profile-back"><ArrowLeft size={16} aria-hidden="true" /> {t(fromFormer ? "profile.backFormer" : "profile.backResidents")}</Link>
      <span className="profile-avatar" aria-hidden="true">{initials(residentName(resident))}</span>
      <div className="profile-id">
        <div className="profile-title">
          <h1>{residentName(resident)}</h1>
          <span className="tag">{t(!open ? "residents.statusPast" : open.status === "out_pending" ? "residents.stayOutPending" : "residents.stayActive")}</span>
          {open && <span className="room-highlight">{open.bed_label}</span>}
          {finalWarning && <span className="tag tag-danger fw-tag">{t("warnings.t_final_warning")}</span>}
          {!finalWarning && finalOnRecord && <span className="tag tag-danger fw-tag">{t("residents.finalOnRecord")}</span>}
        </div>
        {episode && house && (
          <p className="muted">{episode.current ? t("profile.houseSince", { house, date: formatNamedDate(episode.since) }) : t("profile.houseEnded", { house, date: formatNamedDate(episode.endedAt) })}</p>
        )}
      </div>
      <div className="profile-actions">
        {checkInSheetTo && <Link className="button-link" to={checkInSheetTo} target="_blank"><Printer size={16} aria-hidden="true" /> {t("checkin.print")}</Link>}
        {onChangeBed && <button type="button" onClick={onChangeBed}>{t("residents.transfer")}</button>}
        {onReadmit && <button type="button" className="primary" onClick={onReadmit}>{t("residents.readmit")}</button>}
        {menu.length > 0 && <RowMenu label={t("residents.moreFor", { name: residentName(resident) })} text={t("profile.moreActions")} items={menu} />}
      </div>
      <p className="hint profile-logged"><Lock size={14} aria-hidden="true" />{t("residents.viewLogged")}</p>
    </header>
  );
}
