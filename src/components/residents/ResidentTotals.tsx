import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BedDouble, OctagonAlert, Users } from "lucide-react";
import { useI18n } from "@/i18n";
import type { residentTotals, WarningFilter } from "@/lib/residentsList";

/** Totais da casa escolhida. Os grupos se sobrepõem, então nunca são somados. */
export function ResidentTotals({ totals, filter, onFilter, loading }: { totals: ReturnType<typeof residentTotals>; filter: WarningFilter; onFilter: (f: WarningFilter) => void; loading: boolean }) {
  const { t } = useI18n();
  const body = (icon: ReactNode, n: number | null, label: string) => (
    <>
      <span className="res-total-icon" aria-hidden="true">{icon}</span>
      {n === null ? <span className="res-total-na">{loading ? "…" : t("residents.unavailable")}</span> : <strong className="res-total-n">{n}</strong>}{" "}
      <span className="res-total-label">{label}</span>
    </>
  );
  const button = (f: WarningFilter, icon: ReactNode, n: number | null, label: string, tone = "") => (
    <button type="button" className={`res-total${tone}${filter === f && f ? " is-on" : ""}`} aria-pressed={filter === f} disabled={n === null} onClick={() => onFilter(f && filter === f ? "" : f)}>
      {body(icon, n, label)}
    </button>
  );
  return (
    <div className="res-totals" role="group" aria-label={t("residents.totals")}>
      {button("", <Users size={20} />, totals.current, t("residents.totalCurrent"))}
      <Link className="res-total" to="/beds">{body(<BedDouble size={20} />, totals.free, t("residents.totalFree"))}</Link>
      {button("any", <AlertTriangle size={20} />, totals.withWarnings, t("residents.totalWarnings"), " is-warn")}
      {button("final", <OctagonAlert size={20} />, totals.final, t("residents.totalFinal"), " is-final")}
    </div>
  );
}
