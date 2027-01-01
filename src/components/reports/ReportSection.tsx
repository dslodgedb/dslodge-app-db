import type { Section } from "@/lib/reportModel";
import { ChartCard } from "@/components/charts/ChartCard";
import { useI18n } from "@/i18n";

type Open = (metrics: string[], title: string) => void;

/** Uma aba do relatório: números principais, gráficos e tabelas. Número com registros abre a lista. */
export function ReportSection({ section, onOpen }: { section: Section; onOpen: Open }) {
  const { t } = useI18n();
  return (
    <div className="report-section">
      {section.kpis.length > 0 && (
        <dl className={`card kpi-strip kpi-${section.kpis.length}`}>
          {section.kpis.map((k) => (
            <div key={k.key} className="kpi">
              <dt>{k.label}</dt>
              <dd className="kpi-value">
                {k.metrics.length > 0 ? <button type="button" className="metric-link" aria-label={`${k.label}: ${k.value}`} onClick={() => onOpen(k.metrics, k.label)}>{k.value}</button> : k.value}
              </dd>
              {k.note && <dd className="kpi-note">{k.note}</dd>}
              {k.delta && <dd className={`kpi-delta is-${k.delta.tone}`}>{k.delta.text}</dd>}
              {k.split && <dd className="kpi-note">{k.split}</dd>}
            </div>
          ))}
        </dl>
      )}
      {section.notes?.map((n) => <p key={n} className="report-note">{n}</p>)}
      <div className="report-panels">
        {section.charts.map((c) => <ChartCard key={c.key} chart={c} />)}
        {section.tables.map((table) => (
          <article key={table.key} className="card report-table-card">
            <h2>{table.title}</h2>
            <table className="report-table">
              <thead><tr><th scope="col"><span className="sr-only">{t("reports.metric")}</span></th>{table.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">{r.label}</th>
                    {r.cells.map((cell, i) => (
                      <td key={table.columns[i]}>
                        {i === 0 && r.metric ? <button type="button" className="metric-link" aria-label={`${r.label}: ${cell}`} onClick={() => onOpen([r.metric!], `${table.title} · ${r.label}`)}>{cell}</button> : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
      </div>
    </div>
  );
}
