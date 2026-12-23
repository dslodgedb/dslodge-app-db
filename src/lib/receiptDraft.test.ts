import { describe, expect, it } from "vitest";
import { draftHash, draftToForm, formToPayload, parseReceiptDraft, productIdOf, emptyForm } from "./receiptDraft";

const line = { product_id: "252227824", description: "Tesco Fresh Milk 2L", pack_label: "2L", quantity: 3, gross_cents: 750, seen_cents: [250, 750], warnings: [] };
const good = { schema: 1, source_type: "tesco_page", supplier_code: "TSC", currency: "EUR", external_ref: "123456789", purchased_on: "2026-12-15", delivery_fee_cents: 500, service_fee_cents: null, document_total_cents: 1250, estimated: false, warnings: [], lines: [line] };
const items = [{ id: "i1", name: "Milk", tesco_url: "https://www.tesco.ie/shop/en-IE/products/252227824" }];

describe("rascunho vindo da extensão", () => {
  it("aceita o formato certo e descarta campos desconhecidos", () => {
    const d = parseReceiptDraft({ ...good, address: "x", lines: [{ ...line, evil: 1 }] });
    expect(d).toEqual(good);
  });
  it("recusa formato, moeda, fornecedor ou versão diferentes e linhas inválidas", () => {
    for (const bad of [null, 1, "x", [], {}, { ...good, schema: 2 }, { ...good, currency: "GBP" }, { ...good, supplier_code: "XXX" }, { ...good, lines: [] }, { ...good, lines: Array(301).fill(line) }, { ...good, lines: [{ ...line, description: 5 }] }]) expect(parseReceiptDraft(bad)).toBeNull();
  });
  it("valor impossível vira 'desconhecido', nunca zero", () => {
    const d = parseReceiptDraft({ ...good, purchased_on: "2026-13-40", document_total_cents: -1, lines: [{ ...line, quantity: 0, gross_cents: 1.5 }] })!;
    expect(d).toMatchObject({ purchased_on: null, document_total_cents: null, lines: [{ quantity: null, gross_cents: null }] });
  });
  it("casa o produto só pelo id exato do link", () => {
    expect(productIdOf("https://www.tesco.ie/shop/en-IE/products/252227824?x=1")).toBe("252227824");
    expect(productIdOf("https://www.tesco.ie/shop/en-IE/search?query=milk")).toBeNull();
    expect(draftToForm(parseReceiptDraft(good)!, items).rows[0]).toMatchObject({ item_id: "i1", qty: "3", gross: "7.50", pack: "2L" });
    expect(draftToForm(parseReceiptDraft({ ...good, lines: [{ ...line, product_id: "25222782" }] })!, items).rows[0].item_id).toBe("");
  });
  it("campo desconhecido chega em branco e bloqueia a confirmação", () => {
    const f = draftToForm(parseReceiptDraft({ ...good, lines: [{ ...line, quantity: null, gross_cents: null }] })!, items);
    expect(f.rows[0]).toMatchObject({ qty: "", gross: "" });
    expect(formToPayload(f, items).ok).toBe(false);
  });
  it("hash estável: ordem das chaves não muda, conteúdo muda", async () => {
    const a = await draftHash(parseReceiptDraft(good)!);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await draftHash(parseReceiptDraft(Object.fromEntries(Object.entries(good).reverse()))!)).toBe(a);
    expect(await draftHash({ ...parseReceiptDraft(good)!, document_total_cents: 1 })).not.toBe(a);
  });
});

describe("formulário → payload", () => {
  const f = { ...emptyForm(), date: "2026-12-15", rows: [{ item_id: "i1", description: "", pack: "2L", qty: "3", gross: "7.50", discount: "" }] };
  it("soma taxas e desconto geral na conferência do total", () => {
    expect(formToPayload({ ...f, delivery: "5", service: "0.70", orderDiscount: "1.20", total: "12.00" }, items)).toMatchObject({ ok: true, balanced: true });
    expect(formToPayload({ ...f, delivery: "5", total: "12.00" }, items)).toMatchObject({ ok: false, balanced: false });
  });
  it("valor digitado errado bloqueia em vez de virar zero em silêncio", () => {
    for (const bad of [{ delivery: "abc" }, { total: "1.234" }, { service: "-1" }, { orderDiscount: "x" }]) expect(formToPayload({ ...f, ...bad }, items).ok, JSON.stringify(bad)).toBe(false);
    expect(formToPayload({ ...f, rows: [{ ...f.rows[0], discount: "abc" }] }, items).ok).toBe(false);
    expect(formToPayload({ ...f, rows: [{ ...f.rows[0], discount: "9.00" }] }, items).ok).toBe(false);
  });
  it("pedido estimado só confirma com a declaração explícita", () => {
    expect(formToPayload({ ...f, estimated: true }, items).ok).toBe(false);
    expect(formToPayload({ ...f, estimated: true, finalChecked: true }, items).ok).toBe(true);
  });
});
