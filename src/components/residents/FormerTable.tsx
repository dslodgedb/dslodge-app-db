import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { formatNamedDate } from "@/lib/time";
import { residentName } from "@/lib/types";
import type { ReadmitResident } from "./ReadmitDialog";

export type FormerRow = ReadmitResident & { last: { ended_at: string | null; lodge_id: string; bed: string }; livesElsewhere: boolean };

export function FormerTable({ rows, houseName, onOpen, onReadmit }: {
  rows: FormerRow[];
  houseName?: (id: string) => string;
  onOpen: (residentId: string) => void;
  /** Ausente quando a conta não pode admitir em nenhuma casa. */
  onReadmit?: (r: FormerRow) => void;
}) {
  const { t } = useI18n();
  return (
    <table className="table table-cards res-table res-former">
      <thead>
        <tr>
          <th>{t("residents.name")}</th>
          <th>{t("residents.dateOfBirth")}</th>
          <th>{t("residents.passId")}</th>
          <th>{t("residents.lastBed")}</th>
          {houseName && <th>{t("residents.lodge")}</th>}
          <th>{t("residents.lastExit")}</th>
          {onReadmit && <th><span className="sr-only">{t("app.actions")}</span></th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="clickable" onClick={() => onOpen(r.id)}>
            <td className="cell-main">
              <Link to={`/residents/${r.id}?tab=handover`} data-resident={r.id} onClick={(e) => { if (e.metaKey || e.ctrlKey) e.stopPropagation(); else e.preventDefault(); }}>{residentName(r)}</Link>
            </td>
            <td data-label={t("residents.dateOfBirth")}>{formatNamedDate(r.date_of_birth) || <span className="muted">{t("residents.notRecorded")}</span>}</td>
            <td className="mono" data-label={t("residents.passId")}>{r.pass_id || "—"}</td>
            <td data-label={t("residents.lastBed")}>{r.last.bed || "—"}</td>
            {houseName && <td data-label={t("residents.lodge")}>{houseName(r.last.lodge_id)}</td>}
            <td data-label={t("residents.lastExit")}>{formatNamedDate(r.last.ended_at) || "—"}</td>
            {onReadmit && (
              <td className="res-readmit-cell">
                {r.livesElsewhere ? <span className="muted small-text">{t("residents.livesElsewhere")}</span> : <button type="button" className="small" onClick={(e) => { e.stopPropagation(); onReadmit(r); }} aria-label={t("residents.readmitName", { name: residentName(r) })}>{t("residents.readmit")}</button>}
              </td>
            )}
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("residents.empty")}</td></tr>}
      </tbody>
    </table>
  );
}
