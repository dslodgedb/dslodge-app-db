import { useI18n } from "@/i18n";
import { formatCivilDate } from "@/lib/time";
import { residentName } from "@/lib/types";

export type PossibleFormerRow = {
  resident_id: string; first_name: string; last_name: string; date_of_birth: string | null; last_ended_at: string | null; last_house: string | null; blacklisted: boolean;
};

/** Mesmo nome de um ex-residente sem PASS ID. Só pergunta: quem diz se é a mesma pessoa é o Staff. */
export function PossibleFormer({ rows, onUse, onNone }: { rows: PossibleFormerRow[]; onUse: (row: PossibleFormerRow) => void; onNone: () => void }) {
  const { t, locale } = useI18n();
  const day = (value: string | null) => (value ? formatCivilDate(value.slice(0, 10), locale) : t("residents.notRecorded"));
  return (
    <div className="notice notice-warning former-alert" role="alert">
      <p><strong>{t("pass.possible")}</strong></p>
      <ul className="possible-former">
        {rows.map((r) => (
          <li key={r.resident_id}>
            <span>
              <strong>{residentName(r)}</strong> {r.blacklisted && <span className="tag tag-danger">{t("pass.onBlacklist")}</span>}
              <br />
              {t("pass.possibleDetails", { dob: day(r.date_of_birth), house: r.last_house ?? t("residents.notRecorded"), left: day(r.last_ended_at) })}
            </span>
            <button type="button" onClick={() => onUse(r)}>{t("pass.useRecord")}</button>
          </li>
        ))}
      </ul>
      <div className="row-actions"><button type="button" onClick={onNone}>{t("pass.notSame")}</button></div>
    </div>
  );
}
