import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/i18n";
import { reportHref } from "@/lib/reportCode";
import { supabase } from "@/lib/supabase";
import { formatTime } from "@/lib/time";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useRefresh } from "@/lib/useRefresh";
import { Skeleton } from "../Skeleton";

type Row = { id: string; report_code: string | null; body: string; occurred_at: string };

/** Os cinco últimos registros ativos do Handover da casa. */
export function RecentEntries({ lodgeId }: { lodgeId: string }) {
  const { t, locale } = useI18n();
  const latest = useLatestRequest();
  const [state, setState] = useState<{ lodgeId: string; rows: Row[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    const isLatest = latest();
    void (async () => {
      const { data, error } = await supabase.from("handover_entries").select("id, report_code, body, occurred_at").eq("lodge_id", lodgeId).eq("status", "active").order("occurred_at", { ascending: false }).limit(5);
      if (error) throw error;
      if (isLatest()) { setState({ lodgeId, rows: (data ?? []) as Row[] }); setFailed(false); }
    })().catch(() => { if (isLatest()) setFailed(true); });
  }, [lodgeId, latest]);
  useRefresh(load);
  const rows = state?.lodgeId === lodgeId ? state.rows : null;
  return (
    <section className="card home-card recent-entries">
      <h2>{t("home.recentEntries")}</h2>
      {failed && <p className="warn-text small-text" role="status">{t("home.recentFailed")}</p>}
      {!rows ? !failed && <Skeleton rows={4} label={t("app.loading")} /> : rows.length === 0 ? !failed && <p className="muted">{t("home.noEntries")}</p> : (
        <ol className="recent-list">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={r.report_code ? reportHref(r.report_code) : "/handover"}>
                <time dateTime={r.occurred_at}>{formatTime(r.occurred_at, locale)}</time>{" "}
                <span className="recent-text">{r.report_code && <><span className="recent-code">{r.report_code}</span>{" "}</>}{r.body}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      <Link className="home-link" to="/handover">{t("home.viewHandover")}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  );
}
