// R20 · Purchases: entrega do Tesco liga sozinha ao pedido aberto (só se houver exatamente um) e cancelar/restaurar pedido.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, station: Actor;
let amiens: string;
let tesco: string, ripley: string;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
  await db.asSuperuser();
  tesco = (await db.one<{ id: string }>("select id from public.suppliers where name = 'Tesco'")).id;
  ripley = (await db.one<{ id: string }>("select id from public.suppliers where name = 'Ripley''s'")).id;
});
afterEach(async () => { await db.close(); });

let n = 0;
async function order(status: "created" | "placed" | "awaiting" = "created") {
  await db.as(admin);
  const id = (await db.one<{ id: string }>("select public.create_shop_order(current_date + $1::int, null) as id", [++n])).id;
  if (status !== "created") await db.query("select public.set_shop_order_status($1, 'placed')", [id]);
  if (status === "awaiting") await db.query("select public.set_shop_order_status($1, 'awaiting')", [id]);
  return id;
}
/** No mesmo dia os produtos entram no pedido que chegou; estes casos são de dias diferentes. */
async function deliveredYesterday(id: string) {
  await db.asSuperuser();
  await db.query("update public.shop_orders set delivered_at = delivered_at - interval '1 day' where id = $1", [id]);
}
async function deliver(supplier = tesco, product = "Tesco order") {
  await db.as(station);
  const opts = supplier === ripley ? "'B1', current_date + 40" : "null, null";
  return (await db.one<{ id: string }>(`select public.record_food_delivery($1, $2, $3, ${opts}, null, null) as id`, [amiens, product, supplier])).id;
}
async function row<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  await db.asSuperuser();
  return db.one<T>(sql, params);
}
const orderState = (id: string) => row<{ status: string; delivery_id: string | null }>("select status, delivery_id from public.shop_orders where id = $1", [id]);
const deliveryOrder = (id: string) => row<{ order_id: string | null }>("select order_id from public.food_deliveries where id = $1", [id]);
const alerts = async () => {
  await db.asSuperuser();
  return (await db.query<{ payload: { open_orders: number; supplier: string } }>("select payload from public.notifications where kind = 'delivery_received' order by id")).rows;
};

describe("entrega do Tesco liga sozinha ao pedido aberto", () => {
  it("com exatamente um pedido Awaiting Delivery: liga, marca Delivered, cria a nota no Handover e NÃO alerta", async () => {
    const o = await order("awaiting");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: o });
    expect(await orderState(o)).toEqual({ status: "delivered", delivery_id: d });
    expect(await alerts()).toHaveLength(0);
    const note = await row<{ body: string; lodge_id: string }>("select body, lodge_id from public.handover_entries where body like 'Tesco order for%' order by created_at desc limit 1");
    expect(note.lodge_id).toBe(amiens);
    expect(note.body).toMatch(/received by Amiens Reception/);
  });

  it("com exatamente um pedido Placed (ainda não Awaiting) também liga", async () => {
    const o = await order("placed");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: o });
    expect((await orderState(o)).status).toBe("delivered");
  });

  it("com DOIS pedidos abertos: não liga nada e alerta o Manager com open_orders = 2; o Manager liga à mão e o outro segue aberto", async () => {
    const a = await order("placed"), b = await order("awaiting");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: null });
    expect((await orderState(a)).status).toBe("placed");
    expect((await orderState(b)).status).toBe("awaiting");
    expect(await alerts()).toEqual([{ payload: expect.objectContaining({ open_orders: 2, supplier: "Tesco" }) }]);
    await db.as(admin);
    expect(await db.error("select public.link_delivery_to_order($1, $2)", [d, b])).toBeNull();
    expect((await orderState(b)).status).toBe("delivered");
    expect((await orderState(a)).status).toBe("placed");
  });

  it("com TRÊS pedidos abertos também não adivinha", async () => {
    await order("placed"); await order("placed"); await order("awaiting");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: null });
    expect((await alerts())[0].payload.open_orders).toBe(3);
  });

  it("sem pedido aberto (só Created): não liga e alerta com open_orders = 0", async () => {
    const o = await order("created");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: null });
    expect((await orderState(o)).status).toBe("created");
    expect((await alerts())[0].payload.open_orders).toBe(0);
  });

  it("Created, Delivered e Cancelled não contam como abertos: liga ao único Placed", async () => {
    await order("created");
    const done = await order("awaiting");
    await deliver(); // entrega o pedido "done"
    await deliveredYesterday(done);
    const cancelled = await order("placed");
    await db.as(admin);
    await db.query("select public.cancel_shop_order($1, 'duplicate')", [cancelled]);
    const open = await order("placed");
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: open });
    expect((await orderState(done)).status).toBe("delivered");
    expect((await orderState(cancelled)).status).toBe("placed"); // cancelado não é tocado
  });

  it("segunda entrega do Tesco em outro dia (nenhum aberto): fica solta e alerta", async () => {
    const o = await order("awaiting");
    await deliver();
    await deliveredYesterday(o);
    const d2 = await deliver();
    expect(await deliveryOrder(d2)).toEqual({ order_id: null });
    expect(await alerts()).toHaveLength(1);
  });

  it("fornecedor que não vincula pedido (Ripley's) segue sem vínculo e sem alerta, mesmo com um pedido aberto", async () => {
    const o = await order("awaiting");
    const d = await deliver(ripley, "Bread");
    expect(await deliveryOrder(d)).toEqual({ order_id: null });
    expect((await orderState(o)).status).toBe("awaiting");
    expect(await alerts()).toHaveLength(0);
  });

  it("o vínculo manual continua exclusivo do Admin e recusa entrega já ligada", async () => {
    const o = await order("awaiting");
    const d = await deliver();
    await db.as(station);
    expect(await db.error("select public.link_delivery_to_order($1, $2)", [d, o])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.link_delivery_to_order($1, $2)", [d, o])).toMatch(/already_linked/);
  });

  it("a função de núcleo não é chamável por usuários", async () => {
    const o = await order("awaiting");
    await db.as(admin);
    expect(await db.error("select public.link_delivery_core(gen_random_uuid(), $1)", [o])).toMatch(/permission denied/);
  });
});

describe("cancelar e restaurar pedido", () => {
  it("só o Admin cancela; o pedido some dos abertos mas fica guardado com motivo, quem e quando", async () => {
    const o = await order("placed");
    await db.as(station);
    expect(await db.error("select public.cancel_shop_order($1, 'x')", [o])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.cancel_shop_order($1, '  Wrong week  ')", [o])).toBeNull();
    const r = await row<{ cancelled_at: string; cancel_reason: string; who: string }>(
      "select cancelled_at, cancel_reason, (select full_name from public.staff where id = cancelled_by) who from public.shop_orders where id = $1", [o]);
    expect(r.cancel_reason).toBe("Wrong week");
    expect(r.who).toBe("Gestão");
    expect(r.cancelled_at).toBeTruthy();
  });

  it("pedido Delivered não se cancela; já cancelado não se cancela de novo; id inexistente é recusado", async () => {
    const o = await order("awaiting");
    await deliver();
    await db.as(admin);
    expect(await db.error("select public.cancel_shop_order($1, null)", [o])).toMatch(/order_delivered/);
    const p = await order("created");
    await db.as(admin);
    await db.query("select public.cancel_shop_order($1, null)", [p]);
    expect(await db.error("select public.cancel_shop_order($1, null)", [p])).toMatch(/order_cancelled/);
    expect(await db.error("select public.cancel_shop_order(gen_random_uuid(), null)")).toMatch(/order_not_found/);
  });

  it("pedido cancelado fica congelado: cabeçalho, status, linhas e vínculo são recusados", async () => {
    const o = await order("placed");
    await db.as(admin);
    const line = await db.one<{ id: string }>("select id from public.shop_order_lines where order_id = $1 limit 1", [o]);
    await db.query("select public.cancel_shop_order($1, null)", [o]);
    expect(await db.error("select public.set_shop_order($1, current_date + 1, 'x', true)", [o])).toMatch(/order_cancelled/);
    expect(await db.error("select public.set_shop_order_status($1, 'awaiting')", [o])).toMatch(/order_cancelled/);
    expect(await db.error("select public.set_shop_line($1, 'more', 9, 1.0)", [line.id])).toMatch(/order_cancelled/);
    const d = await deliver();
    await db.as(admin);
    expect(await db.error("select public.link_delivery_to_order($1, $2)", [d, o])).toMatch(/order_not_open/);
  });

  it("restaurar devolve o pedido ao estado anterior, editável de novo; restaurar quem não está cancelado é recusado", async () => {
    const o = await order("awaiting");
    await db.as(admin);
    expect(await db.error("select public.restore_shop_order($1)", [o])).toMatch(/order_not_cancelled/);
    await db.query("select public.cancel_shop_order($1, 'oops')", [o]);
    await db.as(station);
    expect(await db.error("select public.restore_shop_order($1)", [o])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.restore_shop_order($1)", [o])).toBeNull();
    expect((await orderState(o)).status).toBe("awaiting");
    await db.as(admin);
    expect(await db.error("select public.set_shop_order($1, current_date + 3, 'back', true)", [o])).toBeNull();
    const d = await deliver();
    expect(await deliveryOrder(d)).toEqual({ order_id: o });
  });

  it("cancelar e restaurar ficam no Audit", async () => {
    const o = await order("created");
    await db.as(admin);
    await db.query("select public.cancel_shop_order($1, 'dup')", [o]);
    await db.query("select public.restore_shop_order($1)", [o]);
    await db.asSuperuser();
    const a = await db.query("select 1 from public.audit_log where table_name = 'shop_orders' and record_id = $1 and action = 'UPDATE'", [o]);
    expect(a.rowCount).toBeGreaterThanOrEqual(2);
  });
});

describe("relatório de compras ignora pedidos cancelados", () => {
  it("pedido cancelado não conta em orders/placed/created; restaurado volta a contar", async () => {
    const o = await order("placed");
    await order("created");
    await db.as(admin);
    const rep = async () => (await db.one<{ r: { orders: number; placed: number; by_status: { created: number } } }>("select public.report_purchases(current_date, current_date + 60) as r")).r;
    expect((await rep()).orders).toBe(1);
    await db.query("select public.cancel_shop_order($1, 'Wrong week')", [o]);
    const r = await rep();
    expect(r.orders).toBe(0);
    expect(r.placed).toBe(0);
    expect(r.by_status.created).toBe(1);
    await db.query("select public.restore_shop_order($1)", [o]);
    expect((await rep()).orders).toBe(1);
  });
});
