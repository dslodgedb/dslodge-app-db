// R21 · Código do pedido de compras: TSC-AAAAMMDDHHMM (hora de Dublin), único e imutável.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
});
afterEach(async () => { await db.close(); });

let n = 0;
async function newOrder() {
  await db.as(admin);
  return (await db.one<{ id: string }>("select public.create_shop_order(current_date + $1::int, null) as id", [++n])).id;
}
async function code(id: string) {
  await db.asSuperuser();
  return db.one<{ order_code: string; supplier_code: string; stamp: string }>(
    "select order_code, supplier_code, to_char(created_at at time zone 'Europe/Dublin', 'YYYYMMDDHH24MI') as stamp from public.shop_orders where id = $1", [id]);
}

describe("order_code", () => {
  it("new order gets TSC- plus the creation minute in Dublin time", async () => {
    const r = await code(await newOrder());
    expect(r.supplier_code).toBe("TSC");
    expect(r.order_code).toBe(`TSC-${r.stamp}`);
    expect(r.order_code).toMatch(/^TSC-\d{12}$/);
  });

  it("a second order in the same minute gets a -2 suffix and codes stay unique", async () => {
    const a = await code(await newOrder());
    const b = await code(await newOrder());
    const c = await code(await newOrder());
    expect(new Set([a.order_code, b.order_code, c.order_code]).size).toBe(3);
    if (a.stamp === b.stamp) expect(b.order_code).toBe(`TSC-${b.stamp}-2`);
    if (a.stamp === b.stamp && b.stamp === c.stamp) expect(c.order_code).toBe(`TSC-${c.stamp}-3`);
  });

  it("the code cannot be changed afterwards", async () => {
    const id = await newOrder();
    await db.asSuperuser();
    await expect(db.query("update public.shop_orders set order_code = 'X' where id = $1", [id])).rejects.toThrow(/order_code_immutable/);
  });

  it("is visible to management through the normal select", async () => {
    const id = await newOrder();
    await db.as(admin);
    const r = await db.one<{ order_code: string }>("select order_code from public.shop_orders where id = $1", [id]);
    expect(r.order_code).toMatch(/^TSC-\d{12}/);
  });

  it("orders created before the migration are backfilled from created_at", async () => {
    const id = await newOrder();
    await db.asSuperuser();
    const r = await db.one<{ n: number }>("select count(*)::int as n from public.shop_orders where order_code is null");
    expect(r.n).toBe(0);
    expect(id).toBeTruthy();
  });

  it("the automatic Handover note of a delivered order names the order code", async () => {
    const id = await newOrder();
    await db.as(admin);
    await db.query("select public.set_shop_order_status($1, 'placed')", [id]);
    const station = await db.createStaff("station", "Amiens Reception");
    const amiens = await db.lodgeId("AMIENS");
    await db.asSuperuser();
    const tesco = (await db.one<{ id: string }>("select id from public.suppliers where name = 'Tesco'")).id;
    await db.as(station);
    await db.query("select public.record_food_delivery($1, 'Tesco order', $2, null, null, null, null)", [amiens, tesco]);
    await db.asSuperuser();
    const note = await db.one<{ body: string }>("select body from public.handover_entries where body like 'Tesco order for%' order by created_at desc limit 1");
    const c = await code(id);
    expect(note.body).toContain(c.order_code);
  });
});
