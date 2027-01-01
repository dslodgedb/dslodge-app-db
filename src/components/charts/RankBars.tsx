import type { RankChart } from "@/lib/reportModel";

/** Comparação por nome: a barra dá o tamanho, o número fica sempre escrito. */
export function RankBars({ chart }: { chart: RankChart }) {
  const max = Math.max(1, ...chart.items.map((i) => i.value));
  return (
    <ul className="rank-bars">
      {chart.items.map((i) => (
        <li key={i.label}>
          <span className="rank-label">{i.label}</span>
          <span className="rank-value">{i.text}</span>
          <span className="rank-bar" aria-hidden="true"><span className={`bg-${i.tone}`} style={{ width: `${(Math.max(0, i.value) / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
