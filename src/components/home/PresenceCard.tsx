import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { pct, type LodgeStats } from "../HomeDashboard";
import { Skeleton } from "../Skeleton";

export function PresenceCard({ stats, failed }: { stats: LodgeStats | null; failed: boolean }) {
  const { t } = useI18n();
  const total = stats ? stats.present ?? stats.occupied : 0;
  const pending = stats ? Math.max(0, total - stats.seen_today) : 0;
  return (
    <section className="card home-card">
      <h2>{t("home.presence")}</h2>
      {failed && <p className="warn-text small-text" role="status">{t("home.statsFailed")}</p>}
      {stats ? (
        <>
          <p className="home-figure">{t("home.seenOf", { seen: stats.seen_today, total })}</p>
          <div className="stack" aria-hidden="true"><span className="stack-occ" style={{ width: `${pct(stats.seen_today, total)}%` }} /></div>
          <Link className="home-link" to="/sheet?view=seen">{pending > 0 ? t("home.presencePending", { n: pending }) : t("home.openSeen")}</Link>
          {pending === 0 && total > 0 && <p className="muted small-text">{t("home.allSeen")}</p>}
        </>
      ) : !failed && <Skeleton rows={2} label={t("app.loading")} />}
    </section>
  );
}
