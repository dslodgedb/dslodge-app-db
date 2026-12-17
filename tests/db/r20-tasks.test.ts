// R20 · Daily Tasks como controle real: editar modelo recorrente, editar/cancelar tarefa extra, reativar modelo.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor, officeA: Actor;
let amiens: string;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  officeA = await db.createStaff("porter", "Office Amiens");
  amiens = await db.lodgeId("AMIENS");
  await db.as(officeA); await db.query("select public.assume_post('office', $1)", [amiens]);
});
afterEach(async () => { await db.close(); });

const today = async () => (await db.one<{ d: string }>("select public.operational_day(now())::text as d")).d;
const tasks = async (day: string, shift: string) =>
  (await db.query<{ kind: string; task_id: string; title: Record<string, string>; suggested_time: string | null }>(
    "select kind, task_id, title, suggested_time from public.shift_tasks($1, $2::date, $3)", [amiens, day, shift])).rows;

async function template() {
  await db.as(manager);
  const id = (await db.one<{ id: string }>(
    "select public.create_task_template($1, 'day', null, '{\"en-IE\":\"Check boiler\"}'::jsonb, 1, '10:00') as id", [amiens])).id;
  await db.asSuperuser();
  await db.query("update public.task_templates set created_at = now() - interval '3 days' where id = $1", [id]);
  return id;
}
async function extra(day: string, staff: string | null = null) {
  await db.as(manager);
  return (await db.one<{ id: string }>(
    "select public.create_extra_task($1, $2::date, 'day', $3, 'Call supplier', null) as id", [amiens, day, staff])).id;
}

describe("modelos recorrentes", () => {
  it("o Admin edita título, turno, dias e horário; o histórico (assinaturas) fica", async () => {
    const id = await template();
    const day = await today();
    await db.as(manager);
    await db.query("select public.update_task_template($1, 'night', '{1,2}'::integer[], '{\"en-IE\":\"Check boiler pressure\"}'::jsonb, '22:00')", [id]);
    const row = await db.one<{ shift: string; weekdays: number[]; title: Record<string, string>; suggested_time: string; version: number }>(
      "select shift, weekdays, title, suggested_time, version from public.task_templates where id = $1", [id]);
    expect(row).toMatchObject({ shift: "night", weekdays: [1, 2], title: { "en-IE": "Check boiler pressure" }, suggested_time: "22:00" });
    expect(row.version).toBeGreaterThan(1);
    expect((await tasks(day, "day")).find((t) => t.task_id === id)).toBeUndefined();
  });

  it("a Staff não edita; título vazio é recusado", async () => {
    const id = await template();
    await db.as(officeA);
    expect(await db.error("select public.update_task_template($1, 'day', null, '{\"en-IE\":\"x\"}'::jsonb, null)", [id])).toMatch(/not_authorised/);
    await db.as(manager);
    expect(await db.error("select public.update_task_template($1, 'day', null, '{\"en-IE\":\"  \"}'::jsonb, null)", [id])).toMatch(/invalid_title/);
  });

  it("inativar tira dos turnos e reativar traz de volta; a gestão lista inativos", async () => {
    const id = await template();
    const day = await today();
    await db.as(manager);
    await db.query("select public.set_task_template_active($1, false)", [id]);
    expect((await tasks(day, "day")).some((t) => t.task_id === id)).toBe(false);
    const all = await db.query<{ id: string; active: boolean }>("select id, active from public.task_templates where lodge_id = $1", [amiens]);
    expect(all.rows.find((r) => r.id === id)?.active).toBe(false);
    await db.query("select public.set_task_template_active($1, true)", [id]);
    expect((await tasks(day, "day")).some((t) => t.task_id === id)).toBe(true);
  });
});

describe("tarefas extras", () => {
  it("o Admin edita título, pessoa e prazo", async () => {
    const day = await today();
    const id = await extra(day);
    await db.as(manager);
    await db.query("select public.update_extra_task($1, $2, 'Call the new supplier', now() + interval '2 hours')", [id, officeA.staffId]);
    const row = await db.one<{ title: string; staff_id: string; due_at: string | null }>("select title, staff_id, due_at from public.task_extras where id = $1", [id]);
    expect(row.title).toBe("Call the new supplier");
    expect(row.staff_id).toBe(officeA.staffId);
    expect(row.due_at).not.toBeNull();
    await db.as(officeA);
    expect(await db.error("select public.update_extra_task($1, null, 'x', null)", [id])).toMatch(/not_authorised/);
  });

  it("cancelar tira a tarefa do turno, dos pendentes e do alerta; não dá para assinar; fica no Audit", async () => {
    const day = await today();
    const id = await extra(day, officeA.staffId);
    await db.as(officeA);
    expect((await db.query("select 1 from public.my_task_alerts() where task_id = $1", [id])).rowCount).toBe(1);
    await db.as(manager);
    await db.query("select public.cancel_extra_task($1, 'Not needed anymore')", [id]);
    expect((await tasks(day, "day")).some((t) => t.task_id === id)).toBe(false);
    expect((await db.query("select 1 from public.pending_tasks($1) where task_id = $2", [amiens, id])).rowCount).toBe(0);
    await db.as(officeA);
    expect((await db.query("select 1 from public.my_task_alerts() where task_id = $1", [id])).rowCount).toBe(0);
    expect(await db.error("select public.sign_task('extra', $1, $2, $3::date, 'day')", [id, amiens, day])).toMatch(/task_not_in_shift/);
    await db.asSuperuser();
    const audit = await db.query("select 1 from public.audit_log where table_name = 'task_extras' and record_id = $1 and action ilike 'update'", [id]);
    expect(audit.rowCount).toBeGreaterThan(0);
  });

  it("só a gestão cancela; tarefa já cancelada não pode ser editada nem cancelada de novo", async () => {
    const day = await today();
    const id = await extra(day);
    await db.as(officeA);
    expect(await db.error("select public.cancel_extra_task($1, 'x')", [id])).toMatch(/not_authorised/);
    await db.as(manager);
    await db.query("select public.cancel_extra_task($1, 'dup')", [id]);
    expect(await db.error("select public.cancel_extra_task($1, 'dup')", [id])).toMatch(/task_not_found/);
    expect(await db.error("select public.update_extra_task($1, null, 'x', null)", [id])).toMatch(/task_not_found/);
  });
});
