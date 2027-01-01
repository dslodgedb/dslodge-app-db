import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { useI18n } from "@/i18n";
import { layoutTimeChart } from "@/lib/chartGeometry";
import type { TimeChart } from "@/lib/reportModel";
import { useWidth } from "./useWidth";

const HEIGHT = 232, TOP = 10, BOTTOM = 28, LEFT = 36, RIGHT = 8;

/** Coluna com a ponta arredondada e a base reta. */
function columnPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Linha ou colunas por dia (ou semana): passar o dedo, o rato ou as setas lê todos os valores do ponto. */
export function TimeChartPlot({ chart }: { chart: TimeChart }) {
  const { t, locale } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const plotWidth = Math.max(60, width - LEFT - RIGHT), last = chart.x.length - 1;
  const g = layoutTimeChart(chart, { x: LEFT, y: TOP, w: plotWidth, h: HEIGHT - TOP - BOTTOM }, 44);
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const active = at === null ? null : Math.min(at, last);

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT;
    setAt(Math.max(0, Math.min(last, Math.floor((x / plotWidth) * chart.x.length))));
  };
  const key = (e: KeyboardEvent) => {
    const next = e.key === "ArrowRight" ? (active === null ? 0 : Math.min(last, active + 1)) : e.key === "ArrowLeft" ? (active === null ? last : Math.max(0, active - 1))
      : e.key === "Home" ? 0 : e.key === "End" ? last : e.key === "Escape" ? null : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setAt(next);
  };

  return (
    <div className="chart-plot" ref={ref}>
      <svg width={width} height={HEIGHT} role="img" tabIndex={0} aria-label={t("reports.chartHint", { title: chart.title })}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {g.ticks.map((k) => (
          <g key={k.value}>
            <line className="chart-gridline" x1={LEFT} x2={LEFT + plotWidth} y1={k.y} y2={k.y} />
            <text className="chart-axis" x={LEFT - 8} y={k.y + 4} textAnchor="end">{fmt(k.value)}</text>
          </g>
        ))}
        {g.labels.map((i) => <text key={i} className="chart-axis" x={g.centers[i]} y={HEIGHT - 8} textAnchor="middle">{chart.x[i].short}</text>)}
        {active !== null && <line className="chart-cross" x1={g.centers[active]} x2={g.centers[active]} y1={TOP} y2={g.bottom} />}
        {g.columns.map((c) => <path key={`${c.series}-${c.index}`} className={`chart-col fill-${chart.series[c.series].tone}`} d={columnPath(c.x, c.y, c.w, c.h)} />)}
        {g.lines.map((pts, i) => <polyline key={chart.series[i].name} className={`chart-line stroke-${chart.series[i].tone}`} points={pts.map((p) => p.join(",")).join(" ")} />)}
        {active !== null && g.lines.map((pts, i) => <circle key={chart.series[i].name} className={`chart-dot fill-${chart.series[i].tone}`} cx={pts[active][0]} cy={pts[active][1]} r={5} />)}
      </svg>
      <div className={`chart-tip${active === null ? " is-off" : ""}`} role="status"
        style={active === null ? undefined : g.centers[active] > width / 2 ? { right: width - g.centers[active] + 12 } : { left: g.centers[active] + 12 }}>
        {active !== null && (
          <>
            <span className="chart-tip-day">{chart.x[active].full}</span>
            {chart.series.map((s) => (
              <span key={s.name} className="chart-tip-row"><i className={`chart-key bg-${s.tone}`} aria-hidden="true" /><strong>{fmt(s.values[active])}</strong><span>{s.name}</span></span>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
