/** Código de report: AMS/CNL + AAMMDD (calendário de Dublin) + 3 dígitos (ordem do dia, por casa). */
export const REPORT_CODE_RE = /^[A-Z]{3}\d{9}$/;

export function normalizeReportCode(v: string): string {
  return v.trim().toUpperCase();
}

/** Link para o fato: o Handover resolve o dia e o destaque a partir do código. */
export function reportHref(code: string): string {
  return `/handover?code=${encodeURIComponent(normalizeReportCode(code))}`;
}

/** "AMS261128003" → { prefix: "AMS", date: "28/11/2026", seq: 3 } */
export function parseReportCode(code: string): { prefix: string; date: string; seq: number } | null {
  const c = normalizeReportCode(code);
  if (!REPORT_CODE_RE.test(c)) return null;
  return { prefix: c.slice(0, 3), date: `${c.slice(7, 9)}/${c.slice(5, 7)}/20${c.slice(3, 5)}`, seq: Number(c.slice(9)) };
}
