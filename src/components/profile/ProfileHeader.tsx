import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "@/i18n";
import { residentName } from "@/lib/types";
import { RowMenu, type RowMenuItem } from "@/components/residents/RowMenu";
import type { Resident, Stay } from "./types";

export function ProfileHeader({ resident, open, finalWarning, finalOnRecord, fromFormer, menu, onChangeBed, onReadmit }: {
  resident: Resident; open: Stay | null; finalWarning: boolean; finalOnRecord: boolean; fromFormer: boolean; menu: RowMenuItem[];
  /** Ausentes quando a conta não pode ou não se aplica. */
  onChangeBed?: () => void; onReadmit?: () => void;
}) {
  const { t } = useI18n();
  return (
    <header className="page-header profile-header">
      <div>
        <Link to="/residents" state={{ restore: true }} className="muted profile-back"><ArrowLeft size={16} aria-hidden="true" /> {t(fromFormer ? "profile.backFormer" : "profile.backResidents")}</Link>
        <div className="profile-title">
          <h1>{residentName(resident)}</h1>
          <span className="tag">{t(!open ? "residents.statusPast" : open.status === "out_pending" ? "residents.stayOutPending" : "residents.stayActive")}</span>
          {open && <span className="room-highlight">{open.bed_label}</span>}
          {finalWarning && <span className="tag tag-danger fw-tag">{t("warnings.t_final_warning")}</span>}
          {!finalWarning && finalOnRecord && <span className="tag tag-danger fw-tag">{t("residents.finalOnRecord")}</span>}
        </div>
        <p className="hint">{t("residents.viewLogged")}</p>
      </div>
      <div className="profile-actions">
        {onChangeBed && <button type="button" onClick={onChangeBed}>{t("residents.transfer")}</button>}
        {onReadmit && <button type="button" className="primary" onClick={onReadmit}>{t("residents.readmit")}</button>}
        {menu.length > 0 && <RowMenu label={t("residents.moreFor", { name: residentName(resident) })} text={t("profile.moreActions")} items={menu} />}
      </div>
    </header>
  );
}
