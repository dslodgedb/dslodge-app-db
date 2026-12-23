import { describe, expect, it } from "vitest";
import { effectiveUnitCents, weightedAverageCents, variationPct, seriesKey, lastPaid, reconcile, parseEuroToCents, formatCents, validateDraft, type PricePoint } from "./priceMath";

const pt = (o: Partial<PricePoint>): PricePoint => ({ itemId: "i", packLabel: "1kg", supplierCode: "TSC", currency: "EUR", priceBasis: "line_net", purchasedOn: "2026-12-01", quantity: 1, netCents: 100, createdAt: "2026-12-01T10:00:00Z", ...o });

describe("priceMath", () => {
  it("preço efetivo = (bruto − desconto) / qtd, sem arredondar", () => {
    expect(effectiveUnitCents(1000, 0, 3)).toBeCloseTo(333.3333, 3);
    expect(effectiveUnitCents(1000, 200, 4)).toBe(200);
    expect(effectiveUnitCents(100, 0, 0)).toBeNull();
  });
  it("média ponderada = Σ líquido / Σ quantidade", () => {
    expect(weightedAverageCents([pt({ quantity: 1, netCents: 100 }), pt({ quantity: 3, netCents: 600 })])).toBe(175);
    expect(weightedAverageCents([])).toBeNull();
  });
  it("variação = (atual/anterior − 1) × 100; N/A sem anterior", () => {
    expect(variationPct(110, 100)).toBeCloseTo(10);
    expect(variationPct(90, 100)).toBeCloseTo(-10);
    expect(variationPct(100, null)).toBeNull();
    expect(variationPct(100, 0)).toBeNull();
  });
  it("séries não misturam embalagem, moeda, base ou fornecedor", () => {
    expect(seriesKey(pt({}))).not.toBe(seriesKey(pt({ packLabel: "500g" })));
    expect(seriesKey(pt({}))).not.toBe(seriesKey(pt({ currency: "GBP" })));
    expect(seriesKey(pt({}))).not.toBe(seriesKey(pt({ priceBasis: "line_net_excluding_order_discount" })));
    expect(seriesKey(pt({}))).toBe(seriesKey(pt({ purchasedOn: "2026-12-09" })));
  });
  it("último pago segue a data da compra, não a ordem de importação", () => {
    const r = lastPaid([pt({ purchasedOn: "2026-12-10", netCents: 300, createdAt: "2026-12-10T08:00:00Z" }), pt({ purchasedOn: "2026-12-12", netCents: 400, createdAt: "2026-12-01T08:00:00Z" })]);
    expect(r?.netCents).toBe(400);
    expect(r?.sameDay).toBe(1);
  });
  it("empate no mesmo dia é sinalizado", () => {
    const r = lastPaid([pt({ netCents: 100 }), pt({ netCents: 200, createdAt: "2026-12-01T11:00:00Z" })]);
    expect(r?.sameDay).toBe(2);
    expect(r?.netCents).toBe(200);
  });
  it("conciliação: linhas + taxas − desconto do pedido = total", () => {
    expect(reconcile({ linesNet: 1000, delivery: 350, service: 0, orderDiscount: 0, documentTotal: 1350 })).toEqual({ ok: true, diff: 0 });
    expect(reconcile({ linesNet: 1000, delivery: 350, service: 0, orderDiscount: 0, documentTotal: 1000 })).toEqual({ ok: false, diff: 350 });
    expect(reconcile({ linesNet: 1000, delivery: 0, service: 0, orderDiscount: 0, documentTotal: null })).toEqual({ ok: true, diff: 0 });
  });
  it("converte e formata euros em centavos", () => {
    expect(parseEuroToCents("1,25")).toBe(125);
    expect(parseEuroToCents("1.25")).toBe(125);
    expect(parseEuroToCents("€ 3")).toBe(300);
    expect(parseEuroToCents("abc")).toBeNull();
    expect(parseEuroToCents("-1")).toBeNull();
    expect(formatCents(1234)).toMatch(/12[.,]34/);
  });
  it("valida o rascunho (mesmo formato para digitação e IA futura)", () => {
    const ok = { supplier_code: "TSC", purchased_on: "2026-12-01", lines: [{ description: "Milk", pack_label: "2L", quantity: 2, gross_cents: 300 }] };
    expect(validateDraft(ok)).toEqual([]);
    expect(validateDraft({ ...ok, lines: [] })).toContain("lines_required");
    expect(validateDraft({ ...ok, purchased_on: "x" })).toContain("invalid_date");
    expect(validateDraft({ ...ok, lines: [{ description: "", quantity: 0, gross_cents: -1 }] })).toEqual(expect.arrayContaining(["line_description", "line_quantity", "line_amount"]));
  });
});
