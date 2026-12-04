import { useI18n } from "@/i18n";
import { blacklistDate, type BlacklistRow } from "@/lib/blacklist";
import { ReportCodeLink } from "./ReportCodeLink";

/** Alerta vermelho: o residente está no Blacklist (não pode voltar até a data). Só avisa; quem admite decide. */
export function BlacklistAlert({ rows }: { rows: BlacklistRow[] }) {
  const { t, locale } = useI18n();
  const row = rows[0];
  if (!row) return null;
  return (
    <div className="notice notice-error blacklist-alert" role="alert">
      <p>
        <strong>{t("blacklist.title")}</strong> — {t("blacklist.until", { date: blacklistDate(row.valid_until, locale) })} {t("blacklist.report")} <ReportCodeLink code={row.report_code} />
      </p>
      {row.reason && <p className="small-text">{t("blacklist.reason", { reason: row.reason })}</p>}
    </div>
  );
}
