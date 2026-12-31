import { useI18n } from "@/i18n";
import { houseNumbers } from "@/lib/useHouseStats";
import type { LodgeStats } from "../HomeDashboard";

/** Números de hoje de uma casa, iguais lado a lado para comparar. */
export function HouseCard({ stats: s, name }: { stats: LodgeStats; name: string }) {
  const { t } = useI18n();
  const { residents, free } = houseNumbers(s);
  const rows: [string, string | number][] = [
    [t("home.residents"), residents], [t("home.available"), free], [t("home.seenToday"), `${s.seen_today}/${residents}`],
    [t("home.awayShort"), s.absences_now], [t("home.checks"), `${s.checks_done}/${s.checks_total}`], [t("home.rounds"), s.rounds_done],
  ];
  return (
    <article className="card house-card" aria-label={name}>
      <header>
        <h3>{name}</h3>
      </header>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </article>
  );
}
