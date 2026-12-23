import { parseEuroToCents, reconcile, validateDraft } from "@/lib/priceMath";

/** Rascunho de compra lido por uma máquina (hoje a extensão, no futuro a IA). null = não deu para afirmar. */
export interface CapturedLine { product_id: string | null; description: string; pack_label: string | null; quantity: number | null; gross_cents: number | null; seen_cents: number[]; warnings: string[] }
export interface CapturedDraft {
  schema: 1; source_type: "tesco_page"; supplier_code: "TSC"; currency: "EUR"; external_ref: string | null; purchased_on: string | null;
  delivery_fee_cents: number | null; service_fee_cents: number | null; document_total_cents: number | null; estimated: boolean; warnings: string[]; lines: CapturedLine[];
}
export interface FormRow { item_id: string; description: string; pack: string; qty: string; gross: string; discount: string; warnings?: string[]; seen?: number[] }
export interface PurchaseForm { date: string; ref: string; basis: "buyer_attestation" | "final_document"; delivery: string; service: string; orderDiscount: string; total: string; estimated: boolean; finalChecked: boolean; source: "manual" | "tesco_page"; rows: FormRow[] }
type CatalogItem = { id: string; name: string; tesco_url?: string | null };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const cents = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 100_000_000 ? (x as number) : null);
const text = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const codes = (x: unknown) => (Array.isArray(x) ? x.filter((w): w is string => typeof w === "string" && /^[a-z_]{1,40}$/.test(w)).slice(0, 10) : []);
function civil(x: unknown): string | null {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return null;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x ? x : null;
}

/** Dados de fora: só passam os campos conhecidos, com tipo e limite certos. */
export function parseReceiptDraft(x: unknown): CapturedDraft | null {
  if (!isObj(x) || x.schema !== 1 || x.source_type !== "tesco_page" || x.supplier_code !== "TSC" || x.currency !== "EUR") return null;
  if (!Array.isArray(x.lines) || x.lines.length === 0 || x.lines.length > 300) return null;
  const lines: CapturedLine[] = [];
  for (const l of x.lines as unknown[]) {
    if (!isObj(l) || typeof l.description !== "string") return null;
    const q = l.quantity;
    lines.push({
      product_id: typeof l.product_id === "string" && /^\d{5,12}$/.test(l.product_id) ? l.product_id : null,
      description: l.description.trim().slice(0, 200), pack_label: text(l.pack_label, 40),
      quantity: Number.isInteger(q) && (q as number) >= 1 && (q as number) <= 9999 ? (q as number) : null,
      gross_cents: cents(l.gross_cents), seen_cents: (Array.isArray(l.seen_cents) ? l.seen_cents : []).map(cents).filter((c): c is number => c !== null).slice(0, 10), warnings: codes(l.warnings),
    });
  }
  return {
    schema: 1, source_type: "tesco_page", supplier_code: "TSC", currency: "EUR", external_ref: text(x.external_ref, 60), purchased_on: civil(x.purchased_on),
    delivery_fee_cents: cents(x.delivery_fee_cents), service_fee_cents: cents(x.service_fee_cents), document_total_cents: cents(x.document_total_cents),
    estimated: x.estimated === true, warnings: codes(x.warnings), lines,
  };
}

export function productIdOf(url: string | null | undefined): string | null {
  return /\/products\/(\d{5,12})(?:[/?#]|$)/.exec(url ?? "")?.[1] ?? null;
}

/** Impressão digital do conteúdo (parseReceiptDraft já fixa a ordem das chaves). */
export async function draftHash(d: CapturedDraft): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(d)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const emptyRow = (): FormRow => ({ item_id: "", description: "", pack: "", qty: "1", gross: "", discount: "" });
export const emptyForm = (): PurchaseForm => ({ date: "", ref: "", basis: "buyer_attestation", delivery: "", service: "", orderDiscount: "", total: "", estimated: false, finalChecked: false, source: "manual", rows: [emptyRow()] });

const show = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
export function draftToForm(d: CapturedDraft, items: CatalogItem[]): PurchaseForm {
  const byProduct = new Map(items.flatMap((i) => { const p = productIdOf(i.tesco_url); return p ? [[p, i.id] as const] : []; }));
  return {
    ...emptyForm(), source: "tesco_page", date: d.purchased_on ?? "", ref: d.external_ref ?? "", delivery: show(d.delivery_fee_cents), service: show(d.service_fee_cents), total: show(d.document_total_cents), estimated: d.estimated,
    rows: d.lines.map((l) => ({ item_id: (l.product_id && byProduct.get(l.product_id)) || "", description: l.description, pack: l.pack_label ?? "", qty: l.quantity === null ? "" : String(l.quantity), gross: show(l.gross_cents), discount: "", warnings: l.warnings, seen: l.seen_cents })),
  };
}

/** Vazio = zero; texto inválido = null (bloqueia, nunca vira zero em silêncio). */
const money = (s: string) => (s.trim() === "" ? 0 : parseEuroToCents(s));

export function formToPayload(f: PurchaseForm, items: CatalogItem[]) {
  const lines = f.rows.map((r) => ({
    item_id: r.item_id || null, description: r.description.trim() || items.find((i) => i.id === r.item_id)?.name || "", pack_label: r.pack.trim() || undefined,
    quantity: Number(r.qty), gross_cents: parseEuroToCents(r.gross) ?? -1, discount_cents: money(r.discount) ?? -1,
  }));
  const delivery = money(f.delivery), service = money(f.service), orderDiscount = money(f.orderDiscount);
  const documentTotal = f.total.trim() === "" ? null : parseEuroToCents(f.total);
  const moneyOk = delivery !== null && service !== null && orderDiscount !== null && (documentTotal !== null || f.total.trim() === "") && lines.every((l) => l.discount_cents >= 0 && l.discount_cents <= l.gross_cents);
  const linesOk = validateDraft({ supplier_code: "TSC", purchased_on: f.date, lines }).length === 0;
  const linesNet = lines.reduce((a, l) => a + l.gross_cents - l.discount_cents, 0);
  // Só acusa diferença quando os números estão completos.
  const balanced = !moneyOk || !lines.every((l) => l.gross_cents >= 0) || reconcile({ linesNet, delivery: delivery ?? 0, service: service ?? 0, orderDiscount: orderDiscount ?? 0, documentTotal }).ok;
  return {
    ok: moneyOk && linesOk && balanced && (!f.estimated || f.finalChecked), balanced,
    payload: {
      supplier_code: "TSC", purchased_on: f.date, external_ref: f.ref.trim(), source_type: f.source, confirmation_basis: f.basis,
      delivery_fee_cents: delivery ?? 0, service_fee_cents: service ?? 0, order_discount_unallocated_cents: orderDiscount ?? 0, document_total_cents: documentTotal, lines,
    },
  };
}
