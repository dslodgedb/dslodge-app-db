// Reunião com o Manager (31/12): entrega de comida nas duas casas, Daily Task assinada vai ao Handover com os dois do turno,
// e a gestão apaga pedidos de compra cancelados.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, amsHouse: Actor, cnlHouse: Actor, office: Actor, float: Actor, third: Actor;
let amiens: string, connolly: string, tesco: string, ripley: string;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  amsHouse = await db.createStaff("station", "Amiens Reception");
  cnlHouse = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  office = await db.createStaff("porter", "Office Person", { login: false });
  float = await db.createStaff("porter", "Float Person", { login: false });
  third = await db.createStaff("porter", "Third Person", { login: false });
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
  tesco = (await db.one<{ id: string }>("select id from public.suppliers where name = 'Tesco'")).id;
  ripley = (await db.one<{ id: string }>("select id from public.suppliers where name = 'Ripley''s'")).id;
  await db.query("delete from public.rota_shifts where starts_at < now() + interval '1 day' and ends_at > now() - interval '1 day'");
});
afterEach(async () => { await db.close(); });

const rows = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => {
  await db.asSuperuser();
  return (await db.query<T>(sql, params)).rows;
};
const deliver = async (who: Actor, lodge: string, supplier: string, product: string, batch: string | null = null) => {
  await db.as(who);
  return (await db.one<{ id: string }>("select public.record_food_delivery($1, $2, $3, $4, current_date + 40, null, null) as id", [lodge, product, supplier, batch])).id;
};

describe("Food Delivery nas duas casas", () => {
  it("Connolly registra a própria entrega, com o mesmo produto em dois lotes, e nada aparece em Amiens", async () => {
    await deliver(cnlHouse, connolly, ripley, "Ham", "L1");
    await deliver(cnlHouse, connolly, ripley, "Ham", "L2");
    const seen = async (who: Actor, lodge: string) => {
      await db.as(who);
      return (await db.query<{ batch: string }>("select batch from public.food_deliveries where lodge_id = $1 and product = 'Ham' order by batch", [lodge])).rows.map((r) => r.batch);
    };
    expect(await seen(cnlHouse, connolly)).toEqual(["L1", "L2"]);
    expect(await seen(amsHouse, amiens)).toEqual([]);
    expect(await seen(amsHouse, connolly)).toEqual([]);
  });
  it("cada casa só grava na própria casa", async () => {
    await db.as(cnlHouse);
    expect(await db.error("select public.record_food_delivery($1, 'Milk', $2, null, null, null, null)", [amiens, tesco])).toMatch(/not_authorised/);
    await db.as(amsHouse);
    expect(await db.error("select public.record_food_delivery($1, 'Milk', $2, null, null, null, null)", [connolly, tesco])).toMatch(/not_authorised/);
  });
});

describe("produtos do mesmo pedido do Tesco", () => {
  const placed = async (days: number) => {
    await db.as(admin);
    const id = (await db.one<{ id: string }>("select public.create_shop_order(current_date + $1::int, null) as id", [days])).id;
    await db.query("select public.set_shop_order_status($1, 'placed')", [id]);
    return id;
  };
  const orderOf = async (id: string) => (await rows<{ order_id: string | null }>("select order_id from public.food_deliveries where id = $1", [id]))[0].order_id;
  const notes = () => rows("select id from public.handover_entries where body like 'Tesco order for%'");
  const alerts = () => rows("select id from public.notifications where kind = 'delivery_received'");

  it("os produtos do mesmo dia, nas duas casas, entram no pedido entregue: um aviso no Handover e nenhum alerta", async () => {
    const o = await placed(1);
    const first = await deliver(amsHouse, amiens, tesco, "Milk");
    const second = await deliver(amsHouse, amiens, tesco, "Ham");
    const other = await deliver(cnlHouse, connolly, tesco, "Milk");
    expect(await Promise.all([await orderOf(first), await orderOf(second), await orderOf(other)])).toEqual([o, o, o]);
    expect(await notes()).toHaveLength(1);
    expect(await alerts()).toHaveLength(0);
    expect(await rows("select delivery_id from public.shop_orders where id = $1", [o])).toEqual([{ delivery_id: first }]);
  });
  it("o pedido da semana seguinte, já feito, não é tomado pelos produtos de hoje", async () => {
    const o = await placed(1);
    await deliver(amsHouse, amiens, tesco, "Milk");
    const next = await placed(8);
    expect(await orderOf(await deliver(cnlHouse, connolly, tesco, "Milk"))).toBe(o);
    expect(await rows("select status from public.shop_orders where id = $1", [next])).toEqual([{ status: "placed" }]);
  });
  it("pedido entregue ontem não recebe os produtos de hoje", async () => {
    const o = await placed(1);
    await deliver(amsHouse, amiens, tesco, "Milk");
    await rows("update public.shop_orders set delivered_at = now() - interval '25 hours' where id = $1 returning id", [o]);
    expect(await orderOf(await deliver(cnlHouse, connolly, tesco, "Milk"))).toBeNull();
    expect(await alerts()).toHaveLength(1);
  });
  it("desligar um produto extra não reabre o pedido; desligar o primeiro passa a entrega ao próximo; sem nenhum, reabre", async () => {
    const o = await placed(1);
    const a = await deliver(amsHouse, amiens, tesco, "Milk");
    const b = await deliver(amsHouse, amiens, tesco, "Ham");
    const c = await deliver(cnlHouse, connolly, tesco, "Milk");
    const state = async () => (await rows("select status, delivery_id from public.shop_orders where id = $1", [o]))[0];
    const unlink = async (d: string) => { await db.as(admin); await db.query("select public.unlink_delivery_from_order($1)", [d]); };
    await unlink(b);
    expect(await state()).toEqual({ status: "delivered", delivery_id: a });
    await unlink(a);
    expect(await state()).toEqual({ status: "delivered", delivery_id: c });
    await unlink(c);
    expect(await state()).toEqual({ status: "awaiting", delivery_id: null });
  });
});

describe("Daily Task assinada vai ao Handover", () => {
  let task: string, day: string, shift: string;
  beforeEach(async () => {
    await db.asSuperuser();
    ({ d: day, s: shift } = await db.one<{ d: string; s: string }>("select public.operational_day(now())::text as d, public.shift_of(now()) as s"));
    task = (await db.one<{ id: string }>("insert into public.task_templates (lodge_id, title, shift) values ($1, '{\"en-IE\":\"Cross-checking\"}', $2) returning id", [amiens, shift])).id;
  });
  const roster = async (who: Actor, fn: string, lodge: string | null, status = "published") => {
    await db.asSuperuser();
    await db.query("insert into public.rota_shifts (staff_id, lodge_id, function, starts_at, ends_at, status, created_by) values ($1, $2, $3, now() - interval '1 hour', now() + interval '1 hour', $4, $5)", [who.staffId, lodge, fn, status, admin.staffId]);
  };
  const sign = async (by: Actor, as: Actor = amsHouse, s = shift, d = day) => {
    await db.as(as);
    return db.error("select public.sign_task('template', $1, $2, $3::date, $4, $5)", [task, amiens, d, s, by.staffId]);
  };
  const entries = () => rows<{ body: string; filled_by: string; colleagues: string[]; status: string; lodge_id: string }>(
    `select e.body, e.filled_by, e.lodge_id, coalesce((select array_agg(c.staff_id::text order by c.position) from public.handover_entry_staff c where c.entry_id = e.id), '{}') as colleagues
     from public.handover_entries e where e.kind = 'task' order by e.created_at`);

  it("cria uma entrada na casa, com quem assinou e o Float do turno", async () => {
    await roster(office, "office", amiens);
    await roster(float, "float", null);
    expect(await sign(office)).toBeNull();
    expect(await entries()).toEqual([{ body: "Daily Task done: Cross-checking", filled_by: office.staffId, lodge_id: amiens, colleagues: [float.staffId] }]);
  });
  it("se quem assina é o Float, o segundo nome é o do Office da casa", async () => {
    await roster(office, "office", amiens);
    await roster(third, "office", connolly);
    await roster(float, "float", null);
    expect(await sign(float)).toBeNull();
    expect((await entries())[0]).toMatchObject({ filled_by: float.staffId, colleagues: [office.staffId] });
  });
  it("sem Float publicado no turno, sai só quem assinou", async () => {
    await roster(float, "float", null, "draft");
    expect(await sign(office)).toBeNull();
    expect((await entries())[0]).toMatchObject({ filled_by: office.staffId, colleagues: [] });
  });
  it("a segunda assinatura não repete a entrada: junta o nome; repetir a própria não muda nada", async () => {
    await roster(float, "float", null);
    await sign(office);
    await sign(float);
    await sign(third);
    await sign(office);
    const all = await entries();
    expect(all).toHaveLength(1);
    expect(all[0].colleagues).toEqual([float.staffId, third.staffId]);
  });
  it("tarefa atrasada diz de que turno era", async () => {
    await rows("update public.task_templates set created_at = now() - interval '9 days' where id = $1 returning id", [task]);
    const old = (await rows<{ d: string; f: string }>("select ($1::date - 2)::text as d, to_char($1::date - 2, 'DD/MM/YYYY') as f", [day]))[0];
    expect(await sign(office, amsHouse, shift, old.d)).toBeNull();
    expect((await entries())[0].body).toBe(`Daily Task done: Cross-checking (from ${old.f}, ${shift === "day" ? "Day" : "Night"} shift)`);
  });
  it("a função gravada é a de quem assinou: Float é Float, Office é Office", async () => {
    await roster(float, "float", null);
    await sign(float);
    await sign(office);
    expect(await rows("select staff_id, duty_function from public.task_signatures where template_id = $1 order by duty_function", [task]))
      .toEqual([{ staff_id: float.staffId, duty_function: "float" }, { staff_id: office.staffId, duty_function: "office" }]);
  });
  it("cada assinatura deixa uma só linha no Audit", async () => {
    await sign(office);
    expect(await rows("select action from public.audit_log where table_name = 'task_signatures' and coalesce(new_data, old_data)->>'template_id' = $1", [task])).toEqual([{ action: "INSERT" }]);
  });
  it("a assinatura fica no Audit com a hora real, e a escolha do autor não vaza para a próxima entrada", async () => {
    await sign(office);
    const audit = await rows<{ actor_staff_id: string }>("select actor_staff_id from public.audit_log where table_name = 'task_signatures' and action = 'INSERT' and new_data->>'template_id' = $1", [task]);
    expect(audit).toEqual([{ actor_staff_id: amsHouse.staffId }]);
    expect(await rows("select nullif(current_setting('app.filled_by', true), '') as v")).toEqual([{ v: null }]);
  });
});

describe("apagar pedido de compra", () => {
  const make = async (cancel = true) => {
    await db.as(admin);
    const id = (await db.one<{ id: string }>("select public.create_shop_order(current_date + 3, null) as id")).id;
    if (cancel) await db.query("select public.cancel_shop_order($1, 'test')", [id]);
    return id;
  };
  it("a gestão apaga um pedido cancelado, com as linhas, e o Audit guarda quem apagou", async () => {
    const id = await make();
    expect(await db.error("select public.delete_shop_order($1)", [id])).toBeNull();
    expect(await rows("select id from public.shop_orders where id = $1", [id])).toEqual([]);
    expect(await rows("select id from public.shop_order_lines where order_id = $1", [id])).toEqual([]);
    expect(await rows("select actor_staff_id, old_data->>'cancel_reason' as reason from public.audit_log where table_name = 'shop_orders' and action = 'DELETE' and record_id = $1", [id]))
      .toEqual([{ actor_staff_id: admin.staffId, reason: "test" }]);
  });
  it("pedido não cancelado não se apaga; pedido inexistente avisa", async () => {
    const id = await make(false);
    expect(await db.error("select public.delete_shop_order($1)", [id])).toMatch(/order_not_cancelled/);
    expect(await db.error("select public.delete_shop_order(gen_random_uuid())")).toMatch(/order_not_found/);
  });
  it("pedido com preço pago registrado não se apaga", async () => {
    const id = await make(false);
    await rows("insert into public.shop_purchases (order_id, purchased_on, source_type, confirmation_basis, confirmed_by) values ($1, current_date, 'manual', 'buyer_attestation', $2) returning id", [id, admin.staffId]);
    await db.as(admin);
    await db.query("select public.cancel_shop_order($1, null)", [id]);
    expect(await db.error("select public.delete_shop_order($1)", [id])).toMatch(/order_in_use/);
  });
  it("a conta da casa não apaga", async () => {
    const id = await make();
    await db.as(amsHouse);
    expect(await db.error("select public.delete_shop_order($1)", [id])).toMatch(/not_authorised/);
  });
});
