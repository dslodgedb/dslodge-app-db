// Estresse do histórico de preços pagos: fuzz de cargas, propriedades contra o modelo em JS,
// operações aleatórias (registrar/anular/corrigir/reembolsar) e privacidade.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";
import { lastPaid, weightedAverageCents, type PricePoint } from "../../src/lib/priceMath";

let db: Db;
let admin: Actor;
let staff: Actor;
let station: Actor;
let items: string[] = [];

let seed = 20261222;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const sup = async <T extends Record<string, unknown>>(sql: string, p: unknown[] = []) => { await db.asSuperuser(); return (await db.query<T>(sql, p)).rows; };

const KNOWN = /invalid_purchase|invalid_date|item_not_found|order_not_found|total_mismatch|duplicate_reference|reason_required|purchase_not_found|already_voided|refunds_exist|invalid_refund|refund_exceeds|import_not_found|import_closed|not_authorised/;
const RAW = /invalid input syntax|violates|null value|out of range|does not exist|cannot cast|operator|division by zero|syntax error|jsonb|array|numeric field overflow|integer out of range|stack depth/i;

beforeAll(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Stress Admin");
  staff = await db.createStaff("porter", "Stress Porter");
  station = await db.createStaff("station", "Stress Station", { login: true });
  await db.asSuperuser();
  items = (await db.query<{ id: string }>("select id from public.shop_items limit 12")).rows.map((r) => r.id);
  if (items.length < 3) {
    for (let i = 0; i < 6; i++) items.push((await db.one<{ id: string }>("insert into public.shop_items (category, name, default_qty, default_action, sort_order) values ('T', $1, 1, 'buy', $2) returning id", [`Item ${i}`, 9000 + i])).id);
  }
});
afterAll(async () => { await db.close(); });

const junk = (): unknown => pick<unknown>([null, "", " ", "abc", "1e9", "-1", "NaN", "'; drop table shop_purchases; --", "ü€😀", -1, 0, 1, 1.5, -0.01, 2 ** 31, 2 ** 53, 1e308, true, false, [], {}, [1, 2], { a: 1 }, "00000000-0000-0000-0000-000000000000", "not-a-uuid", "9999-12-31", "2019-12-31", "2026-02-30", "x".repeat(5000)]);
function validLine() {
  return { item_id: pick([...items, null]), description: "Item " + int(1, 9), pack_label: pick(["1kg", "6 x 1L", "500g", null]), quantity: int(1, 12), gross_cents: int(0, 5000), discount_cents: 0, list_price_cents: int(0, 5000) };
}
function validPayload(): Record<string, any> {
  const lines = Array.from({ length: int(1, 5) }, validLine).map((l) => ({ ...l, discount_cents: int(0, l.gross_cents) }));
  return { supplier_code: "TSC", external_ref: `S-${int(0, 1e9)}`, purchased_on: "2026-12-10", source_type: "manual", confirmation_basis: pick(["buyer_attestation", "final_document"]), lines };
}
function mutate(p: Record<string, any>): Record<string, any> {
  const q = JSON.parse(JSON.stringify(p));
  const n = int(1, 3);
  for (let i = 0; i < n; i++) {
    const k = pick(["top", "line", "drop", "lines"]);
    if (k === "top") q[pick(["supplier_code", "external_ref", "purchased_on", "source_type", "confirmation_basis", "delivery_fee_cents", "service_fee_cents", "order_discount_unallocated_cents", "document_total_cents", "order_id", "purchased_at"])] = junk();
    else if (k === "line" && Array.isArray(q.lines) && q.lines.length && typeof q.lines[0] === "object" && q.lines[0] !== null) { const l = pick(q.lines.filter((x: unknown) => typeof x === "object" && x !== null)) as Record<string, unknown>; l[pick(["item_id", "description", "pack_label", "quantity", "gross_cents", "discount_cents", "list_price_cents"])] = junk(); }
    else if (k === "drop") delete q[pick(["supplier_code", "purchased_on", "lines", "external_ref"])];
    else q.lines = junk();
  }
  return q;
}

describe("fuzz de record_shop_purchase", () => {
  it("2000 cargas hostis: só sucesso ou código de regra; nunca erro cru de SQL", async () => {
    await db.as(admin);
    const bad = new Map<string, number>();
    let ok = 0, rule = 0;
    for (let i = 0; i < 2000; i++) {
      const p = i % 7 === 0 ? junk() : mutate(validPayload());
      const msg = await db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(p)]);
      if (msg === null) ok++;
      else if (KNOWN.test(msg) && !RAW.test(msg.replace(KNOWN, ""))) rule++;
      else bad.set(msg.slice(0, 120), (bad.get(msg.slice(0, 120)) ?? 0) + 1);
    }
    expect([...bad.entries()]).toEqual([]);
    expect(ok + rule).toBe(2000);
    expect(rule).toBeGreaterThan(200);
  }, 120000);

  it("nenhuma carga recusada deixou linha para trás (atomicidade)", async () => {
    const orphans = await sup<{ n: string }>("select count(*)::text n from public.shop_purchase_lines l left join public.shop_purchases p on p.id = l.purchase_id where p.id is null");
    expect(orphans[0].n).toBe("0");
    const empty = await sup<{ n: string }>("select count(*)::text n from public.shop_purchases p where not exists (select 1 from public.shop_purchase_lines l where l.purchase_id = p.id)");
    expect(empty[0].n).toBe("0");
  });
});

describe("propriedades contra o modelo em JS", () => {
  it("média ponderada, último pago e unitário do banco = cálculo da camada src/lib", async () => {
    await db.as(admin);
    for (let i = 0; i < 300; i++) {
      const p = validPayload();
      p.purchased_on = `2026-${pick(["10", "11", "12"])}-${String(int(1, 20)).padStart(2, "0")}`;
      p.lines.forEach((l: any) => { l.item_id = pick(items.slice(0, 3)); l.pack_label = pick(["1kg", "500g"]); });
      await db.query("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(p)]);
    }
    const hist = await sup<any>("select item_id, pack_label, supplier_code, currency, price_basis, purchased_on::text, quantity, net_cents, created_at::text, (net_cents::numeric / quantity)::float8 unit from public.shop_price_history where item_id = any($1)", [items.slice(0, 3)]);
    expect(hist.length).toBeGreaterThan(300);
    const groups = new Map<string, PricePoint[]>();
    for (const r of hist) {
      const k = [r.item_id, r.pack_label ?? "", r.supplier_code, r.currency, r.price_basis].join("|");
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push({ itemId: r.item_id, packLabel: r.pack_label ?? "", supplierCode: r.supplier_code, currency: r.currency, priceBasis: r.price_basis, purchasedOn: r.purchased_on, quantity: r.quantity, netCents: r.net_cents, createdAt: r.created_at });
      expect(Math.abs(r.unit - r.net_cents / r.quantity)).toBeLessThan(1e-9);
    }
    const avgs = await sup<any>("select item_id, coalesce(pack_label,'') pack_label, supplier_code, currency, price_basis, (sum(net_cents)::numeric / sum(quantity))::float8 avg from public.shop_price_history where item_id = any($1) group by 1,2,3,4,5", [items.slice(0, 3)]);
    for (const a of avgs) {
      const pts = groups.get([a.item_id, a.pack_label, a.supplier_code, a.currency, a.price_basis].join("|"))!;
      expect(Math.abs(weightedAverageCents(pts)! - a.avg)).toBeLessThan(1e-6);
    }
    const lp = await sup<any>("select item_id, coalesce(pack_label,'') pack_label, supplier_code, currency, price_basis, purchased_on::text, net_cents, quantity from public.shop_last_paid where item_id = any($1)", [items.slice(0, 3)]);
    expect(lp.length).toBe(groups.size);
    for (const r of lp) {
      const m = lastPaid(groups.get([r.item_id, r.pack_label, r.supplier_code, r.currency, r.price_basis].join("|"))!)!;
      expect(r.purchased_on).toBe(m.purchasedOn);
    }
  }, 120000);

  it("preço por embalagem nunca é arredondado antes de agregar", async () => {
    await db.as(admin);
    const p = { supplier_code: "TSC", external_ref: "ROUND-1", purchased_on: "2026-12-11", lines: [{ item_id: items[0], pack_label: "ROUND", quantity: 3, gross_cents: 1000 }, { item_id: items[0], pack_label: "ROUND", quantity: 3, gross_cents: 1000 }] };
    await db.query("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(p)]);
    const r = (await sup<{ a: string }>("select (sum(net_cents)::numeric / sum(quantity))::text a from public.shop_price_history where pack_label = 'ROUND'"))[0];
    expect(Number(r.a)).toBeCloseTo(333.3333, 3);
  });
});

describe("operações aleatórias: registrar, anular, corrigir, reembolsar", () => {
  it("600 operações mantêm os invariantes", async () => {
    await db.as(admin);
    const ids: string[] = [];
    for (let i = 0; i < 600; i++) {
      const op = pick(["rec", "rec", "rec", "dup", "void", "correct", "refund"]);
      if (op === "rec" || ids.length === 0) {
        const r = await db.error("select public.record_shop_purchase($1::jsonb, null)", [JSON.stringify(validPayload())]);
        expect(r === null || KNOWN.test(r)).toBe(true);
        await db.asSuperuser();
        ids.splice(0, ids.length, ...(await db.query<{ id: string }>("select id from public.shop_purchases where status = 'confirmed'")).rows.map((x) => x.id));
        await db.as(admin);
        continue;
      }
      const id = pick(ids);
      let sql = "", params: unknown[] = [];
      if (op === "dup") { const ref = (await sup<{ r: string }>("select external_ref r from public.shop_purchases where id = $1", [id]))[0]?.r; await db.as(admin); sql = "select public.record_shop_purchase($1::jsonb, null)"; params = [JSON.stringify({ ...validPayload(), external_ref: ref })]; }
      if (op === "void") { sql = "select public.void_shop_purchase($1, $2)"; params = [id, pick(["typo", "", "dup"])]; }
      if (op === "correct") { sql = "select public.correct_shop_purchase($1, $2::jsonb, $3)"; params = [id, JSON.stringify(validPayload()), pick(["fix", ""])]; }
      if (op === "refund") {
        const l = (await sup<{ id: string; net_cents: number }>("select id, net_cents from public.shop_purchase_lines where purchase_id = $1 limit 1", [id]))[0];
        await db.as(admin);
        sql = "select public.add_shop_refund($1, $2, $3, null, 'r', '2026-12-12')"; params = [id, l?.id, int(0, 3000)];
      }
      const msg = await db.error(sql, params);
      if (msg) { expect(msg).toMatch(KNOWN); expect(msg).not.toMatch(RAW); }
    }
    // invariantes
    expect((await sup<{ n: string }>("select count(*)::text n from (select supplier_code, external_ref from public.shop_purchases where status='confirmed' and external_ref is not null group by 1,2 having count(*) > 1) x"))[0].n).toBe("0");
    expect((await sup<{ n: string }>("select count(*)::text n from public.shop_price_history h join public.shop_purchases p on p.id = h.purchase_id where p.status <> 'confirmed'"))[0].n).toBe("0");
    expect((await sup<{ n: string }>("select count(*)::text n from public.shop_purchases where status = 'voided' and (void_reason is null or btrim(void_reason) = '')"))[0].n).toBe("0");
    expect((await sup<{ n: string }>(`select count(*)::text n from (select l.id from public.shop_purchase_lines l join public.shop_purchase_refunds r on r.line_id = l.id and r.voided_at is null group by l.id, l.net_cents having sum(r.amount_cents) > l.net_cents) x`))[0].n).toBe("0");
    expect((await sup<{ n: string }>("select count(*)::text n from public.shop_purchases c join public.shop_purchases o on o.id = c.supersedes_id where c.revision <> o.revision + 1 or o.status <> 'voided'"))[0].n).toBe("0");
  }, 240000);

  it("repetir a mesma referência 50 vezes grava uma única compra", async () => {
    await db.as(admin);
    const p = validPayload(); p.external_ref = "IDEMP-50";
    const out: boolean[] = [];
    for (let i = 0; i < 50; i++) out.push((await db.one<{ r: { duplicate: boolean } }>("select public.record_shop_purchase($1::jsonb, null) r", [JSON.stringify(p)])).r.duplicate);
    expect(out.filter((d) => !d)).toHaveLength(1);
    expect((await sup<{ n: string }>("select count(*)::text n from public.shop_purchases where external_ref = 'IDEMP-50'"))[0].n).toBe("1");
  });
});

describe("privacidade e permissões", () => {
  it("equipe comum e estação não leem nem escrevem nada; anon também não", async () => {
    for (const who of [staff, station]) {
      await db.as(who);
      for (const t of ["shop_purchases", "shop_purchase_lines", "shop_purchase_refunds", "receipt_imports", "ai_jobs", "shop_price_history", "shop_last_paid"]) {
        expect((await db.one<{ n: string }>(`select count(*)::text n from public.${t}`)).n).toBe("0");
      }
      for (const sql of ["insert into public.shop_purchases (supplier_code, purchased_on, status) values ('TSC', '2026-12-01', 'confirmed')", "update public.shop_purchase_lines set quantity = 1", "delete from public.shop_purchases"]) {
        const m = await db.error(sql);
        expect(m).not.toBeNull();
      }
    }
    await db.asSuperuser();
    await db.query("reset role; set local role anon");
    expect(await db.error("select count(*) from public.shop_purchases")).toMatch(/permission denied/);
    await db.asSuperuser();
  });
  it("mesmo a gestão não altera nem apaga direto: só pelas funções", async () => {
    await db.as(admin);
    for (const sql of ["update public.shop_purchase_lines set gross_cents = 1", "delete from public.shop_purchases", "insert into public.ai_jobs default values"]) {
      expect(await db.error(sql)).not.toBeNull();
    }
  });
});
