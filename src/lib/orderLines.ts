export type LineAction = "standard" | "more" | "less" | "dont";

/** Quantidade final do pedido (mesma regra do banco). */
export function finalQty(standard: number, action: LineAction, delta: number): number {
  switch (action) {
    case "standard": return standard;
    case "more": return standard + Math.max(0, delta);
    case "less": return Math.max(0, standard - Math.max(0, delta));
    case "dont": return 0;
  }
}

/** Preço digitado: vazio = sem preço; aceita vírgula. Inválido = undefined. */
export function parsePrice(text: string): number | null | undefined {
  const s = text.trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) return undefined;
  return Number(s);
}

/** Total estimado: só as linhas com preço. */
export function orderTotal(lines: { final_qty: number; unit_price: string | null }[]): number {
  return lines.reduce((sum, l) => sum + (l.unit_price !== null && l.unit_price !== "" ? l.final_qty * Number(l.unit_price) : 0), 0);
}
