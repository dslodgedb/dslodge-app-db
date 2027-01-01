// Contas do desenho, iguais na tela e no PDF. Origem no canto superior esquerdo; y cresce para baixo.
import { niceTicks, type TimeChart } from "./reportModel";

export type Point = [number, number];
export type Column = { series: number; index: number; x: number; y: number; w: number; h: number };
export type Layout = { ticks: { value: number; y: number }[]; centers: number[]; labels: number[]; lines: Point[][]; columns: Column[]; bottom: number };

/** Posições de um gráfico no tempo dentro da área (x, y, w, h). `labelWidth` é o espaço de uma data no eixo. */
export function layoutTimeChart(chart: TimeChart, box: { x: number; y: number; w: number; h: number }, labelWidth: number): Layout {
  const ticks = niceTicks(Math.max(0, ...chart.series.flatMap((s) => s.values)));
  const top = ticks[ticks.length - 1], n = chart.x.length, bottom = box.y + box.h;
  const yOf = (v: number) => bottom - (v / top) * box.h;
  const slot = box.w / Math.max(n, 1);
  const centers = chart.x.map((_, i) => box.x + slot * (i + 0.5));
  const every = Math.max(1, Math.ceil(labelWidth / slot));
  const labels = chart.x.map((_, i) => i).filter((i) => i % every === 0);
  const k = chart.series.length, gap = slot > 12 ? 2 : 1;
  const w = Math.min(24, Math.max(1.5, (slot * 0.72 - gap * (k - 1)) / k));
  const left = (w * k + gap * (k - 1)) / 2;
  return {
    ticks: ticks.map((value) => ({ value, y: yOf(value) })), centers, labels, bottom,
    lines: chart.kind === "line" ? chart.series.map((s) => s.values.map((v, i): Point => [centers[i], yOf(v)])) : [],
    columns: chart.kind === "columns" ? chart.series.flatMap((s, si) => s.values.flatMap((v, i) =>
      v > 0 ? [{ series: si, index: i, x: centers[i] - left + si * (w + gap), y: yOf(v), w, h: bottom - yOf(v) }] : [])) : [],
  };
}
