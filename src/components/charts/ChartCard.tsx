import { useI18n } from "@/i18n";
import type { Chart } from "@/lib/reportModel";
import { RankBars } from "./RankBars";
import { TimeChartPlot } from "./TimeChartPlot";

/** Um gráfico com título, legenda e os mesmos números em tabela. Sem registros, diz isso. */
export function ChartCard({ chart }: { chart: Chart }) {
  const { t, locale } = useI18n();
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  return (
    <article className={`card chart-card${chart.kind === "ranks" ? "" : " is-wide"}`}>
      <header className="chart-head">
        <h2>{chart.title}</h2>
        {!chart.empty && chart.kind !== "ranks" && chart.series.length > 1 && (
          <ul className="chart-legend" aria-label={t("reports.legend")}>
            {chart.series.map((s) => <li key={s.name}><i className={`chart-key${chart.kind === "line" ? "" : " is-box"} bg-${s.tone}`} aria-hidden="true" />{s.name}</li>)}
          </ul>
        )}
      </header>
      {chart.empty ? <p className="chart-empty">{t("reports.noRecords")}</p> : chart.kind === "ranks" ? <RankBars chart={chart} /> : (
        <>
          <TimeChartPlot chart={chart} />
          <details className="chart-data">
            <summary>{t("reports.asTable")}</summary>
            <div className="chart-data-scroll">
              <table>
                <thead><tr><th scope="col">{t("reports.day")}</th>{chart.series.map((s) => <th key={s.name} scope="col">{s.name}</th>)}</tr></thead>
                <tbody>{chart.x.map((x, i) => <tr key={x.full}><th scope="row">{x.full}</th>{chart.series.map((s) => <td key={s.name}>{fmt(s.values[i])}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </article>
  );
}
