// R22 · Preços pagos e histórico: compra confirmada pelo chefe, preço efetivo por embalagem, último preço,
// revisões, reembolsos e a base (rascunhos de importação / jobs de IA) já pronta para uma IA futura.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, station: Actor;
let milk: string, bread: string;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  await db.asSuperuser();
  milk = (await db.one<{ id: string }>("select id from public.shop_items where name = 'Milk'")).id;
  bread = (await db.one<{ id: string }>("select id from public.shop_items where name = 'Bread'")).id;
});
afterEach(async () => { await db.close(); });

type Line = { item_id: string | null; description: string; pack_label?: string | null; quantity: number; gross_cents: number; discount_cents?: number; list_price_cents?: number | null };
type Payload = Record<string, unknown> & { lines: Line[] };
let n = 0;
function payload(extra: Record<string, unknown> = {}, lines?: Line[]): Payload {
  return {
    supplier_code: "TSC", external_ref: `REF-${++n}`, purchased_on: "2026-12-10", source_type: "manual", confirmation_basis: "buyer_attestation",
    lines: lines ?? [{ item_id: milk, description: "Milk", pack_label: "6 x 1L", quantity: 3, gross_cents: 1200, discount_cents: 150, list_price_cents: 400 }],
    ...extra,
  } as Payload;
}
async function record(p: Payload, as: Actor = admin) {
  await db.as(as);
  return (await db.one<{ r: { id: string; duplicate: boolean } }>("select public.record_shop_purchase($1::jsonb, null) as r", [JSON.stringify(p)])).r;
}
async function su<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) { await db.asSuperuser(); return db.one<T>(sql, params); }
async function rows<T extends Record<string, unknown>>(sql: string, params: unknown[] = []) { await db.asSuperuser(); return (await db.query<T>(sql, params)).rows; }

describe("record_shop_purchase", () => {
  it("grava compra e linhas; líquido = bruto − desconto e preço efetivo = líquido / embalagens", async () => {
    const { id, duplicate } = await record(payload());
    expect(duplicate).toBe(false);
    const l = await su<{ net_cents: number; quantity: number; unit: string }>("select net_cents, quantity, (net_cents::numeric / quantity)::text as unit from public.shop_purchase_lines where purchase_id = $1", [id]);
    expect(l.net_cents).toBe(1050);
    expect(l.quantity).toBe(3);
    expect(Number(l.unit)).toBe(350);
  });

  it("só a gestão grava e lê; estação e sessão só com senha são recusadas", async () => {
    await db.as(station);
    expect(await db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(payload())])).toMatch(/not_authorised/);
    const pwd = await db.createStaff("manager", "Só senha");
    await db.as({ ...pwd, session: "password" });
    expect(await db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(payload())])).toMatch(/not_authorised/);
    await record(payload());
    await db.as(station);
    expect((await db.query("select * from public.shop_purchases")).rows).toHaveLength(0);
    expect((await db.query("select * from public.shop_price_history")).rows).toHaveLength(0);
  });

  it("repetir a mesma referência não duplica compra nem linhas (idempotente)", async () => {
    const p = payload({ external_ref: "TESCO-123" });
    const a = await record(p);
    const b = await record(p);
    expect(b.id).toBe(a.id);
    expect(b.duplicate).toBe(true);
    expect((await su<{ c: number }>("select count(*)::int c from public.shop_purchases")).c).toBe(1);
    expect((await su<{ c: number }>("select count(*)::int c from public.shop_purchase_lines")).c).toBe(1);
  });

  it("recusa linhas inválidas, data futura, lista vazia e item inexistente", async () => {
    await db.as(admin);
    const bad = async (p: Payload, re: RegExp) => db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(p)]).then((m) => expect(m).toMatch(re));
    await bad(payload({}, []), /invalid_purchase/);
    await bad(payload({}, [{ item_id: milk, description: "Milk", quantity: 0, gross_cents: 100 }]), /invalid_purchase/);
    await bad(payload({}, [{ item_id: milk, description: "Milk", quantity: 1, gross_cents: 100, discount_cents: 101 }]), /invalid_purchase/);
    await bad(payload({}, [{ item_id: milk, description: "Milk", quantity: 1, gross_cents: -1 }]), /invalid_purchase/);
    await bad(payload({ purchased_on: "2999-01-01" }), /invalid_date/);
    await bad(payload({}, [{ item_id: "00000000-0000-0000-0000-000000000000", description: "X", quantity: 1, gross_cents: 100 }]), /item_not_found/);
  });

  it("total do documento precisa fechar: linhas líquidas − desconto geral + frete + taxas", async () => {
    await db.as(admin);
    const lines: Line[] = [{ item_id: milk, description: "Milk", quantity: 2, gross_cents: 800 }, { item_id: bread, description: "Bread", quantity: 1, gross_cents: 200 }];
    expect(await db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(payload({ document_total_cents: 1000, delivery_fee_cents: 350 }, lines))])).toMatch(/total_mismatch/);
    const ok = await record(payload({ document_total_cents: 1000 + 350 + 50 - 100, delivery_fee_cents: 350, service_fee_cents: 50, order_discount_unallocated_cents: 100 }, lines));
    expect(ok.duplicate).toBe(false);
  });

  it("desconto geral não alocado marca as linhas com a base própria (não mistura com preço totalmente alocado)", async () => {
    const a = await record(payload({ order_discount_unallocated_cents: 100 }));
    const b = await record(payload());
    const la = await su<{ price_basis: string }>("select price_basis from public.shop_purchase_lines where purchase_id = $1", [a.id]);
    const lb = await su<{ price_basis: string }>("select price_basis from public.shop_purchase_lines where purchase_id = $1", [b.id]);
    expect(la.price_basis).toBe("line_net_excluding_order_discount");
    expect(lb.price_basis).toBe("fully_allocated");
  });

  it("produto substituto/fora da lista entra com a descrição histórica e sem item", async () => {
    const r = await record(payload({}, [{ item_id: null, description: "Brand X milk (substitute)", quantity: 2, gross_cents: 500 }]));
    expect(r.id).toBeTruthy();
    const h = await rows("select * from public.shop_last_paid");
    expect(h).toHaveLength(0);
  });

  it("arredondamento: €10,00 por 3 embalagens continua €10,00 no total; o preço por embalagem é 333,33… centavos", async () => {
    const r = await record(payload({}, [{ item_id: milk, description: "Milk", quantity: 3, gross_cents: 1000 }]));
    const t = await su<{ net: number; unit: string }>("select sum(net_cents)::int net, (sum(net_cents)::numeric / sum(quantity))::numeric(14,6)::text unit from public.shop_purchase_lines where purchase_id = $1", [r.id]);
    expect(t.net).toBe(1000);
    expect(t.unit).toBe("333.333333");
  });
});

describe("histórico e último preço", () => {
  it("último preço pago segue a data efetiva da compra, não a ordem de importação", async () => {
    await record(payload({ purchased_on: "2026-12-10" }, [{ item_id: milk, description: "Milk", pack_label: "6 x 1L", quantity: 1, gross_cents: 450 }]));
    await record(payload({ purchased_on: "2026-11-01" }, [{ item_id: milk, description: "Milk", pack_label: "6 x 1L", quantity: 1, gross_cents: 300 }]));
    const last = await su<{ unit_cents: string; purchased_on: string }>("select (net_cents::numeric / quantity)::text unit_cents, purchased_on::text from public.shop_last_paid where item_id = $1", [milk]);
    expect(Number(last.unit_cents)).toBe(450);
    expect(last.purchased_on).toBe("2026-12-10");
  });

  it("embalagem diferente é outra série (6x1L e 12x1L não se misturam)", async () => {
    await record(payload({}, [{ item_id: milk, description: "Milk", pack_label: "6 x 1L", quantity: 1, gross_cents: 450 }]));
    await record(payload({}, [{ item_id: milk, description: "Milk", pack_label: "12 x 1L", quantity: 1, gross_cents: 800 }]));
    const series = await rows("select pack_label from public.shop_last_paid where item_id = $1 order by pack_label", [milk]);
    expect(series).toHaveLength(2);
  });

  it("empate no mesmo dia sem hora conhecida é sinalizado, sem inventar ordem", async () => {
    await record(payload({ purchased_on: "2026-12-10" }));
    await record(payload({ purchased_on: "2026-12-10" }));
    const last = await su<{ same_day_purchases: number }>("select same_day_purchases from public.shop_last_paid where item_id = $1", [milk]);
    expect(last.same_day_purchases).toBe(2);
  });
});

describe("anular, corrigir e reembolsar", () => {
  it("anular exige motivo, tira do histórico e libera a referência para um novo lançamento", async () => {
    const a = await record(payload({ external_ref: "R-1" }));
    await db.as(admin);
    expect(await db.error("select public.void_shop_purchase($1, ' ')", [a.id])).toMatch(/reason_required/);
    await db.query("select public.void_shop_purchase($1, 'Entered twice by mistake')", [a.id]);
    expect(await rows("select * from public.shop_price_history")).toHaveLength(0);
    const again = await record(payload({ external_ref: "R-1" }));
    expect(again.id).not.toBe(a.id);
    const old = await su<{ status: string; void_reason: string }>("select status, void_reason from public.shop_purchases where id = $1", [a.id]);
    expect(old.status).toBe("voided");
    expect(old.void_reason).toBe("Entered twice by mistake");
  });

  it("corrigir cria a revisão 2 ligada à anterior, preserva a original e só a vigente conta", async () => {
    const a = await record(payload({ external_ref: "R-2" }));
    await db.as(admin);
    const fixed = payload({ external_ref: "R-2" }, [{ item_id: milk, description: "Milk", pack_label: "6 x 1L", quantity: 3, gross_cents: 1500, discount_cents: 0 }]);
    const { c } = await db.one<{ c: { id: string } }>("select public.correct_shop_purchase($1, $2::jsonb, 'Typo in the total') as c", [a.id, JSON.stringify(fixed)]);
    const n2 = await su<{ revision: number; supersedes_id: string; status: string }>("select revision, supersedes_id, status from public.shop_purchases where id = $1", [c.id]);
    expect(n2.revision).toBe(2);
    expect(n2.supersedes_id).toBe(a.id);
    const orig = await su<{ status: string }>("select status from public.shop_purchases where id = $1", [a.id]);
    expect(orig.status).toBe("voided");
    const hist = await rows<{ net_cents: number }>("select net_cents from public.shop_price_history");
    expect(hist.map((h) => h.net_cents)).toEqual([1500]);
  });

  it("reembolso é lançamento à parte: não muda o preço pago e respeita o teto da linha", async () => {
    const a = await record(payload());
    const line = await su<{ id: string }>("select id from public.shop_purchase_lines where purchase_id = $1", [a.id]);
    await db.as(admin);
    const { r } = await db.one<{ r: string }>("select public.add_shop_refund($1, $2, 300, 1, 'One carton was damaged', '2026-12-11') as r", [a.id, line.id]);
    expect(r).toBeTruthy();
    expect(await db.error("select public.add_shop_refund($1, $2, 800, null, 'Too much', '2026-12-11')", [a.id, line.id])).toMatch(/refund_exceeds/);
    const unit = await su<{ u: string }>("select (net_cents::numeric / quantity)::text u from public.shop_price_history");
    expect(Number(unit.u)).toBe(350);
    const refunded = await su<{ s: number }>("select coalesce(sum(amount_cents), 0)::int s from public.shop_purchase_refunds where purchase_id = $1 and voided_at is null", [a.id]);
    expect(refunded.s).toBe(300);
    await db.as(admin);
    await db.query("select public.void_shop_refund($1, 'Entered on the wrong purchase')", [r]);
    expect((await su<{ s: number }>("select coalesce(sum(amount_cents), 0)::int s from public.shop_purchase_refunds where purchase_id = $1 and voided_at is null", [a.id])).s).toBe(0);
  });

  it("não corrige compra com reembolso ativo (anule o reembolso antes)", async () => {
    const a = await record(payload());
    await db.as(admin);
    await db.query("select public.add_shop_refund($1, null, 100, null, 'Goodwill', '2026-12-11')", [a.id]);
    expect(await db.error("select public.correct_shop_purchase($1, $2::jsonb, 'Fix')", [a.id, JSON.stringify(payload())])).toMatch(/refunds_exist/);
  });
});

describe("base para a IA (sem chamar nenhuma)", () => {
  it("rascunho de importação é idempotente pelo hash do documento e a confirmação o liga à compra", async () => {
    await db.as(admin);
    const draft = payload();
    const one = await db.one<{ i: string }>("select public.save_receipt_import('TSC', 'abc123', 'receipt_upload', null, $1::jsonb) as i", [JSON.stringify(draft)]);
    const two = await db.one<{ i: string }>("select public.save_receipt_import('TSC', 'abc123', 'receipt_upload', null, $1::jsonb) as i", [JSON.stringify(draft)]);
    expect(two.i).toBe(one.i);
    const rec = await db.one<{ r: { id: string } }>("select public.record_shop_purchase($1::jsonb, $2) as r", [JSON.stringify(draft), one.i]);
    const imp = await su<{ status: string; purchase_id: string }>("select status, purchase_id from public.receipt_imports where id = $1", [one.i]);
    expect(imp.status).toBe("confirmed");
    expect(imp.purchase_id).toBe(rec.r.id);
  });

  it("rascunho pode ser descartado e deixa de aparecer como pendente", async () => {
    await db.as(admin);
    const i = (await db.one<{ i: string }>("select public.save_receipt_import('TSC', 'h-2', 'manual', null, $1::jsonb) as i", [JSON.stringify(payload())])).i;
    await db.query("select public.discard_receipt_import($1)", [i]);
    expect((await su<{ status: string }>("select status from public.receipt_imports where id = $1", [i])).status).toBe("rejected");
  });

  it("ai_jobs existe, é privado da gestão e nada o usa ainda", async () => {
    await db.as(station);
    expect((await db.query("select * from public.ai_jobs")).rows).toHaveLength(0);
    await db.asSuperuser();
    await db.query("insert into public.ai_jobs (task, status) values ('receipt_extraction', 'queued')");
    await db.as(station);
    expect((await db.query("select * from public.ai_jobs")).rows).toHaveLength(0);
    await db.as(admin);
    expect((await db.query("select * from public.ai_jobs")).rows).toHaveLength(1);
  });
});
