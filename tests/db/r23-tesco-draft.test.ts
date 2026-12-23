// R23 · Contrato extensão → app → banco: o que o formulário monta a partir do rascunho é aceito como está.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";
import { draftHash, draftToForm, formToPayload, parseReceiptDraft } from "../../src/lib/receiptDraft";

let db: Db; let admin: Actor, station: Actor;
let items: { id: string; name: string; tesco_url: string | null }[];
beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  await db.asSuperuser();
  items = (await db.query<{ id: string; name: string; tesco_url: string | null }>("select id, name, tesco_url from public.shop_items where tesco_url ~ '/products/' order by sort_order limit 2")).rows;
});
afterEach(async () => { await db.close(); });

const draftFor = () => parseReceiptDraft({
  schema: 1, source_type: "tesco_page", supplier_code: "TSC", currency: "EUR", external_ref: "TESTE-900001", purchased_on: "2026-12-15", delivery_fee_cents: 500, service_fee_cents: null, document_total_cents: 1430, estimated: false, warnings: [],
  lines: [
    { product_id: /products\/(\d+)/.exec(items[0].tesco_url!)![1], description: "Produto fictício A", pack_label: "2L", quantity: 3, gross_cents: 750, seen_cents: [], warnings: [] },
    { product_id: "999999999", description: "Produto fora do catálogo", pack_label: null, quantity: 1, gross_cents: 180, seen_cents: [], warnings: [] },
  ],
})!;
const save = "select public.save_receipt_import('TSC', $1, 'tesco_page', null, $2::jsonb) as id";

describe("rascunho do Tesco até o histórico", () => {
  it("salva uma vez, não conta no histórico até confirmar e liga a compra ao rascunho", async () => {
    const draft = draftFor(), hash = await draftHash(draft);
    await db.as(admin);
    const { id } = await db.one<{ id: string }>(save, [hash, JSON.stringify(draft)]);
    expect((await db.one<{ id: string }>(save, [hash, JSON.stringify(draft)])).id).toBe(id);
    const hist = "select item_id, net_cents, quantity from public.shop_price_history where external_ref = 'TESTE-900001' order by net_cents desc";
    expect((await db.query(hist)).rows).toEqual([]);
    const { ok, payload } = formToPayload(draftToForm(draft, items), items);
    expect(ok).toBe(true);
    const rec = "select public.record_shop_purchase($1::jsonb, $2) as r";
    expect((await db.one<{ r: { duplicate: boolean } }>(rec, [JSON.stringify(payload), id])).r.duplicate).toBe(false);
    expect((await db.one<{ r: { duplicate: boolean } }>(rec, [JSON.stringify(payload), id])).r.duplicate).toBe(true);
    expect((await db.query(hist)).rows).toMatchObject([{ item_id: items[0].id, net_cents: 750, quantity: 3 }, { item_id: null, net_cents: 180, quantity: 1 }]);
    expect(await db.one("select status, source_type, purchase_id is not null as linked from public.receipt_imports where id = $1", [id])).toEqual({ status: "confirmed", source_type: "tesco_page", linked: true });
  });
  it("conta da casa não salva nem lê rascunhos", async () => {
    const draft = draftFor();
    await db.as(station);
    expect(String(await db.error(save, ["h", JSON.stringify(draft)]))).toContain("not_authorised");
    expect((await db.query("select id from public.receipt_imports")).rows).toEqual([]);
  });
});
