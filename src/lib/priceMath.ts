/** Matemática de preços pagos: tudo em centavos inteiros; nunca arredonda antes de agregar. */

export interface PricePoint {
  itemId: string | null;
  packLabel: string;
  supplierCode: string;
  currency: string;
  priceBasis: string;
  purchasedOn: string; // YYYY-MM-DD
  quantity: number;
  netCents: number;
  createdAt: string;
}

export function effectiveUnitCents(grossCents: number, discountCents: number, quantity: number): number | null {
  if (!(quantity > 0)) return null;
  return (grossCents - discountCents) / quantity;
}

export function weightedAverageCents(points: Pick<PricePoint, "quantity" | "netCents">[]): number | null {
  const q = points.reduce((a, p) => a + p.quantity, 0);
  if (!(q > 0)) return null;
  return points.reduce((a, p) => a + p.netCents, 0) / q;
}

export function variationPct(current: number, previous: number | null): number | null {
  if (previous == null || previous === 0) return null;
  return (current / previous - 1) * 100;
}

export function seriesKey(p: PricePoint): string {
  return [p.itemId ?? "", p.packLabel, p.supplierCode, p.currency, p.priceBasis].join("|");
}

export function lastPaid(points: PricePoint[]): { netCents: number; quantity: number; unitCents: number; purchasedOn: string; sameDay: number } | null {
  if (!points.length) return null;
  const sorted = [...points].sort((a, b) => (a.purchasedOn === b.purchasedOn ? b.createdAt.localeCompare(a.createdAt) : b.purchasedOn.localeCompare(a.purchasedOn)));
  const top = sorted[0];
  return { netCents: top.netCents, quantity: top.quantity, unitCents: top.netCents / top.quantity, purchasedOn: top.purchasedOn, sameDay: sorted.filter((p) => p.purchasedOn === top.purchasedOn).length };
}

export function reconcile(a: { linesNet: number; delivery: number; service: number; orderDiscount: number; documentTotal: number | null }): { ok: boolean; diff: number } {
  if (a.documentTotal == null) return { ok: true, diff: 0 };
  const expected = a.linesNet + a.delivery + a.service - a.orderDiscount;
  const diff = expected - a.documentTotal;
  return { ok: diff === 0, diff };
}

export function parseEuroToCents(input: string): number | null {
  const s = input.replace(/[€\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}

export function formatCents(cents: number, currency = "EUR"): string {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(cents / 100);
}

export interface DraftLine { item_id?: string | null; description: string; pack_label?: string; quantity: number; gross_cents: number; discount_cents?: number }
export interface ReceiptDraft { supplier_code: string; purchased_on: string; external_ref?: string; lines: DraftLine[] }

/** Contrato único do rascunho: usado pela digitação manual hoje e pela extração por IA no futuro. */
export function validateDraft(d: { supplier_code?: string; purchased_on?: string; lines?: Partial<DraftLine>[] }): string[] {
  const errs: string[] = [];
  if (!d.supplier_code) errs.push("supplier_required");
  if (!d.purchased_on || !/^\d{4}-\d{2}-\d{2}$/.test(d.purchased_on) || Number.isNaN(Date.parse(d.purchased_on))) errs.push("invalid_date");
  if (!d.lines?.length) errs.push("lines_required");
  for (const l of d.lines ?? []) {
    if (!l.description?.trim()) errs.push("line_description");
    if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1 || (l.quantity as number) > 9999) errs.push("line_quantity");
    if (!Number.isInteger(l.gross_cents) || (l.gross_cents as number) < 0) errs.push("line_amount");
  }
  return [...new Set(errs)];
}
