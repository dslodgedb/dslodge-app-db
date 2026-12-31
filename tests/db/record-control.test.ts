// Controle dos registros: editar, cancelar e excluir ausências, tarefas, Warnings e manutenção; e as duas casas separadas.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor, houseA: Actor, houseC: Actor, porter: Actor;
let amiens: string, connolly: string;
beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  houseA = await db.createStaff("station", "Amiens Reception");
  houseC = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  porter = await db.createStaff("porter", "Pat");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
});
afterEach(async () => { await db.close(); });

let n = 0;
async function admit(code: "AMIENS" | "CONNOLLY" = "AMIENS", at = "now() - interval '3 days'") {
  const [bed] = await db.freeBeds(code);
  await db.as(manager);
  const stay = (await db.one<{ id: string }>(`select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => 'Rowan', p_last_name => 'Ellis', p_pass_id => $3, p_admitted_at => ${at}) as id`,
    [code === "AMIENS" ? amiens : connolly, bed, `RC-${++n}-${Math.random().toString(36).slice(2, 8)}`])).id;
  await db.asSuperuser();
  const resident = (await db.one<{ r: string }>("select resident_id r from public.stays where id = $1", [stay])).r;
  return { stay, resident, bed };
}
const row = async (table: string, id: string) => { await db.asSuperuser(); return (await db.query(`select * from public.${table} where id = $1`, [id])).rows[0]; };
const removedReason = async (table: string, id: string) => {
  await db.asSuperuser();
  return db.one<{ reason: string; old: Record<string, unknown> }>("select new_data ->> 'delete_reason' as reason, old_data as old from public.audit_log where table_name = $1 and record_id = $2 and action = 'DELETE'", [table, id]);
};

describe("ausências", () => {
  async function absence(stay: string, from = "now() - interval '2 hours'", to = "now() + interval '1 day'") {
    await db.as(manager);
    return (await db.one<{ id: string }>(`select public.register_absence($1, ${from}, ${to}, 'Family visit') as id`, [stay])).id;
  }
  const update = "select public.update_absence($1, now() - interval '3 hours', now() + interval '2 days', null, $2)";

  it("a conta da casa edita datas e nota", async () => {
    const { stay } = await admit();
    const id = await absence(stay);
    await db.as(houseA);
    await db.query(update, [id, "  Hospital  "]);
    expect(await row("absences", id)).toMatchObject({ notes: "Hospital", ended_at: null });
  });
  it("sem data de volta, a ausência encerrada reabre; com data, a volta é corrigida", async () => {
    const { stay } = await admit();
    const id = await absence(stay);
    await db.query("select public.end_absence($1, null)", [id]);
    await db.query(update, [id, ""]);
    expect(await row("absences", id)).toMatchObject({ ended_at: null, ended_by: null, notes: null });
    await db.as(manager);
    await db.query("select public.update_absence($1, now() - interval '3 hours', now() + interval '1 day', now() - interval '1 hour', '')", [id]);
    expect((await row("absences", id)).ended_at).not.toBeNull();
  });
  it("não reabre a ausência de quem já saiu", async () => {
    const { stay } = await admit();
    const id = await absence(stay);
    await db.query("select public.end_absence($1, null)", [id]);
    await db.query("select public.decide_out($1, 'Left')", [stay]);
    expect(await db.error(update, [id, ""])).toMatch(/stay_not_open/);
  });
  it("recusa datas sobrepostas, invertidas e volta no futuro", async () => {
    const { stay } = await admit();
    const first = await absence(stay);
    await absence(stay, "now() + interval '3 days'", "now() + interval '5 days'");
    expect(await db.error("select public.update_absence($1, now(), now() + interval '4 days', null, '')", [first])).toMatch(/absence_overlaps/);
    expect(await db.error("select public.update_absence($1, now(), now() - interval '1 day', null, '')", [first])).toMatch(/invalid_absence_period/);
    expect(await db.error("select public.update_absence($1, now() - interval '2 hours', now() + interval '1 day', now() - interval '3 hours', '')", [first])).toMatch(/invalid_absence_period/);
    expect(await db.error("select public.update_absence($1, now() - interval '2 hours', now() + interval '1 day', now() + interval '1 hour', '')", [first])).toMatch(/invalid_return_time/);
  });
  it("cancelada deixa de proteger a cama no próprio dia", async () => {
    const { stay } = await admit();
    const id = await absence(stay, "public.operational_day_start(public.operational_day(now()) - 1) + interval '5 hours'");
    const missing = async () => Number((await db.one("select public.pending_counts($1) as c", [amiens])).c.no_shows);
    await db.query("select public.confirm_shift_seen($1, public.operational_day(now()) - 1, 'night', '{}', null)", [amiens]);
    const protectedBed = await missing();
    expect(await db.error("select public.cancel_absence($1, '  ')", [id])).toMatch(/reason_required/);
    await db.as(houseA);
    await db.query("select public.cancel_absence($1, 'Entered by mistake')", [id]);
    expect(await missing()).toBe(protectedBed + 1);
    expect(await row("absences", id)).toMatchObject({ cancel_reason: "Entered by mistake", cancelled_by: houseA.staffId });
    await db.as(houseA);
    expect(await db.error("select public.cancel_absence($1, 'again')", [id])).toMatch(/absence_cancelled/);
    expect(await db.error(update, [id, ""])).toMatch(/absence_cancelled/);
  });
  it("cancelada antes de começar não impede registrar outra no mesmo período", async () => {
    const { stay } = await admit();
    const id = await absence(stay, "now() + interval '1 day'", "now() + interval '2 days'");
    await db.query("select public.cancel_absence($1, 'Not going')", [id]);
    await absence(stay, "now() + interval '1 day'", "now() + interval '2 days'");
  });
  it("só a gestão exclui, com motivo guardado no Audit; a outra casa não mexe", async () => {
    const { stay } = await admit();
    const id = await absence(stay);
    await db.as(houseC);
    for (const sql of [update, "select public.cancel_absence($1, $2)", "select public.delete_absence($1, $2)"]) expect(await db.error(sql, [id, "x"])).toMatch(/not_authorised/);
    await db.as(houseA);
    expect(await db.error("select public.delete_absence($1, 'x')", [id])).toMatch(/not_authorised/);
    await db.as(manager);
    expect(await db.error("select public.delete_absence($1, null)", [id])).toMatch(/reason_required/);
    await db.query("select public.delete_absence($1, 'Duplicated')", [id]);
    expect(await row("absences", id)).toBeUndefined();
    const audit = await removedReason("absences", id);
    expect(audit).toMatchObject({ reason: "Duplicated", old: { notes: "Family visit" } });
  });
  it("o motivo de uma exclusão não vaza para a seguinte", async () => {
    const a = await absence((await admit()).stay), b = await absence((await admit()).stay);
    await db.query("select public.delete_absence($1, 'First')", [a]);
    await db.asSuperuser();
    await db.query("delete from public.absences where id = $1", [b]);
    expect((await removedReason("absences", b)).reason).toBeNull();
  });
});

describe("Daily Tasks", () => {
  const today = async () => (await db.one<{ d: string }>("select public.operational_day(now())::text as d")).d;
  async function template(shift = "day") {
    await db.as(manager);
    const id = (await db.one<{ id: string }>("select public.create_task_template($1, $2, null, '{\"en-IE\":\"Check boiler\"}'::jsonb, 1, '10:00') as id", [amiens, shift])).id;
    await db.asSuperuser();
    await db.query("update public.task_templates set created_at = now() - interval '9 days' where id = $1", [id]);
    await db.as(manager);
    return id;
  }
  async function extra(day: string) {
    await db.as(manager);
    return (await db.one<{ id: string }>("select public.create_extra_task($1, $2::date, 'day', null, 'Call supplier', null) as id", [amiens, day])).id;
  }
  const inShift = async (id: string, day: string) => (await db.query("select 1 from public.shift_tasks($1, $2::date, 'day') where task_id = $3", [amiens, day, id])).rowCount === 1;
  const dismiss = (items: unknown, reason: string | null = "Not needed") => ["select public.dismiss_tasks($1, $2::jsonb, $3) as n", [amiens, JSON.stringify(items), reason]] as [string, unknown[]];
  const before = async (days: number) => (await db.one<{ d: string }>("select (public.operational_day(now()) - $1::int)::text as d", [days])).d;

  it("dispensada sai do turno, das pendentes e da contagem só naquele dia", async () => {
    const id = await template();
    const [d2, d3] = [await before(2), await before(3)];
    const pending = async () => Number((await db.one("select public.pending_counts($1) as c", [amiens])).c.tasks);
    const was = await pending();
    expect((await db.one(...dismiss([{ kind: "template", task_id: id, day: d2, shift: "day" }]))).n).toBe(1);
    expect(await inShift(id, d2)).toBe(false);
    expect(await inShift(id, d3)).toBe(true);
    expect(await pending()).toBe(was - 1);
    expect((await db.query("select 1 from public.pending_tasks($1) where task_id = $2 and operational_day = $3::date", [amiens, id, d2])).rowCount).toBe(0);
  });
  it("dispensa todas as atrasadas de uma vez", async () => {
    for (let i = 0; i < 10; i++) await template(i % 2 ? "night" : "day");
    await extra(await before(1));
    const late = (await db.query("select kind, task_id, operational_day::text as day, shift from public.pending_tasks($1) where overdue", [amiens])).rows;
    expect(late.length).toBeGreaterThan(60);
    expect((await db.one(...dismiss(late))).n).toBe(late.length);
    expect((await db.query("select 1 from public.pending_tasks($1) where overdue", [amiens])).rowCount).toBe(0);
    expect((await db.one(...dismiss(late))).n).toBe(0);
  });
  it("já assinada: nada muda no lote inteiro", async () => {
    const [a, b] = [await template(), await template()];
    const day = await before(1);
    await db.query("select public.sign_task('template', $1, $2, $3::date, 'day', $4)", [a, amiens, day, porter.staffId]);
    expect(await db.error(...dismiss([b, a].map((id) => ({ kind: "template", task_id: id, day, shift: "day" }))))).toMatch(/task_already_signed/);
    expect(await inShift(b, day)).toBe(true);
  });
  it("só a gestão, com motivo, na casa certa e com itens válidos", async () => {
    const id = await template();
    const item = { kind: "template", task_id: id, day: await today(), shift: "day" };
    expect(await db.error(...dismiss([item], " "))).toMatch(/reason_required/);
    for (const bad of [{ ...item, task_id: "x" }, { ...item, day: "2026-02-31" }, { ...item, shift: "x" }, { ...item, kind: "x" }, { ...item, task_id: houseA.staffId }, null, {}]) expect(await db.error(...dismiss([bad])), JSON.stringify(bad)).toMatch(/task_not_found/);
    expect(await db.error(...dismiss({}))).toMatch(/task_not_found/);
    expect(await db.error("select public.dismiss_tasks($1, $2::jsonb, 'x')", [connolly, JSON.stringify([item])])).toMatch(/task_not_found/);
    await db.as(houseA);
    expect(await db.error(...dismiss([item]))).toMatch(/not_authorised/);
    expect(await db.error("select public.delete_task_template($1, 'x')", [id])).toMatch(/not_authorised/);
  });
  it("modelo excluído some dos turnos; o que já foi assinado continua registrado", async () => {
    const id = await template();
    const [signed, open] = [await before(1), await before(2)];
    await db.query("select public.sign_task('template', $1, $2, $3::date, 'day', $4)", [id, amiens, signed, porter.staffId]);
    expect(await db.error("select public.delete_task_template($1, '')", [id])).toMatch(/reason_required/);
    await db.query("select public.delete_task_template($1, 'Bell test is duplicated')", [id]);
    expect(await inShift(id, open)).toBe(false);
    expect(await inShift(id, await today())).toBe(false);
    expect(await inShift(id, signed)).toBe(true);
    expect((await db.query("select 1 from public.task_signatures where template_id = $1", [id])).rowCount).toBe(1);
    expect(await db.error("select public.set_task_template_active($1, true)", [id])).toMatch(/task_not_found/);
    expect(await db.error("select public.update_task_template($1, 'day', null, '{\"en-IE\":\"x\"}'::jsonb, null)", [id])).toMatch(/task_not_found/);
    expect(await db.error("select public.delete_task_template($1, 'x')", [id])).toMatch(/task_not_found/);
    expect(await row("task_templates", id)).toMatchObject({ delete_reason: "Bell test is duplicated", deleted_by: manager.staffId });
  });
});

describe("Warnings", () => {
  async function warning(stay: string, type = "warning", report: string | null = null) {
    await db.as(manager);
    return (await db.one<{ id: string }>("select public.record_warning($1, $2, 'Noise at night', $3) as id", [stay, type, report])).id;
  }
  const final = async (resident: string) => { await db.asSuperuser(); const r = (await db.one("select public.has_final_warning($1) v", [resident])).v; await db.as(manager); return r; };

  it("a conta da casa não edita, cancela, reativa nem exclui", async () => {
    const id = await warning((await admit()).stay);
    await db.as(houseA);
    for (const sql of ["select public.update_warning($1, 'warning', 'x', null)", "select public.cancel_warning($1, 'x')", "select public.reactivate_warning($1)", "select public.delete_warning($1, 'x')"]) expect(await db.error(sql, [id])).toMatch(/not_authorised/);
  });
  it("editar corrige também o texto da entrada do Handover", async () => {
    const { stay, resident } = await admit();
    const id = await warning(stay);
    await db.query("select public.update_warning($1, 'final_warning', ' Smoking in the room ', now() - interval '1 day')", [id]);
    const w = await row("warnings", id);
    expect(w).toMatchObject({ type: "final_warning", note: "Smoking in the room" });
    expect(w.issued_at.getTime()).toBeLessThan(Date.now() - 80_000_000);
    expect((await row("handover_entries", w.handover_entry_id)).body).toBe("Final Warning: Smoking in the room");
    expect(await final(resident)).toBe(true);
  });
  it("não aceita dois Final Warnings ativos, tipo inválido nem data no futuro", async () => {
    const { stay } = await admit();
    const id = await warning(stay);
    await warning(stay, "final_warning");
    expect(await db.error("select public.update_warning($1, 'final_warning', '', null)", [id])).toMatch(/final_warning_active/);
    expect(await db.error("select public.update_warning($1, 'x', '', null)", [id])).toMatch(/invalid_warning_type/);
    for (const at of ["2099-01-01", "-infinity"]) expect(await db.error("select public.update_warning($1, 'warning', '', $2)", [id, at])).toMatch(/invalid_date/);
  });
  it("cancelar um Warning guarda o motivo, tira da contagem e da confirmação de código; reativar devolve", async () => {
    const { stay } = await admit();
    const id = await warning(stay);
    const total = async () => (await db.query("select total from public.current_stay_warnings($1) where stay_id = $2", [amiens, stay])).rows[0]?.total ?? 0;
    const asked = async () => (await db.one("select public.attention_items($1) a", [amiens])).a.unconfirmed_warnings.some((x: { warning_id: string }) => x.warning_id === id);
    expect([await total(), await asked()]).toEqual([1, true]);
    expect(await db.error("select public.cancel_warning($1, ' ')", [id])).toMatch(/reason_required/);
    await db.query("select public.cancel_warning($1, 'Wrong resident')", [id]);
    expect([await total(), await asked()]).toEqual([0, false]);
    expect(await db.error("select public.cancel_warning($1, 'x')", [id])).toMatch(/warning_not_active/);
    expect(await row("warnings", id)).toMatchObject({ active: false, deactivation_reason: "Wrong resident", deactivated_by: manager.staffId });
    await db.as(manager);
    await db.query("select public.reactivate_warning($1)", [id]);
    expect([await total(), await asked()]).toEqual([1, true]);
    expect(await db.error("select public.reactivate_warning($1)", [id])).toMatch(/warning_active/);
  });
  it("Final Warning: cancelar gera o report; reativar devolve a etiqueta e anula esse report", async () => {
    const { stay, resident } = await admit();
    const id = await warning(stay, "final_warning");
    const r = (await db.one("select public.cancel_warning($1, 'Appeal accepted') r", [id])).r;
    expect(r.report_code).toMatch(/^AMS/);
    expect(await final(resident)).toBe(false);
    const other = await warning(stay, "final_warning");
    expect(await db.error("select public.reactivate_warning($1)", [id])).toMatch(/final_warning_active/);
    await db.query("select public.delete_warning($1, 'Duplicated')", [other]);
    await db.query("select public.reactivate_warning($1)", [id]);
    expect(await final(resident)).toBe(true);
    expect(await row("handover_entries", r.entry_id)).toMatchObject({ status: "voided" });
    expect(await row("warnings", id)).toMatchObject({ deactivation_entry_id: null, deactivated_at: null });
  });
  it("excluir tira do perfil, dos Reports e das notificações e anula a entrada", async () => {
    const { stay, resident } = await admit();
    const id = await warning(stay, "final_warning");
    const entry = (await row("warnings", id)).handover_entry_id;
    await db.as(manager);
    const reported = async () => (await db.query("select 1 from public.report_details_period(array[$1::uuid], public.operational_day(now()), public.operational_day(now()) + 1, 'warnings.final_warning') where ref_id = $2", [amiens, id])).rowCount;
    expect(await reported()).toBe(1);
    await db.query("insert into public.notification_reads (notification_id, staff_id) select id, $2 from public.notifications where payload ->> 'warning_id' = $1", [id, manager.staffId]).catch(() => undefined);
    await db.query("select public.delete_warning($1, 'Wrong person')", [id]);
    expect(await reported()).toBe(0);
    expect(await final(resident)).toBe(false);
    expect(await row("warnings", id)).toBeUndefined();
    expect(await row("handover_entries", entry)).toMatchObject({ status: "voided", void_reason: "Warning deleted: Wrong person" });
    expect((await db.query("select 1 from public.notifications where payload ->> 'warning_id' = $1", [id])).rowCount).toBe(0);
    expect((await removedReason("warnings", id)).reason).toBe("Wrong person");
  });
  it("não toca num report reaproveitado, nem na entrada usada por outro Warning", async () => {
    const { stay } = await admit();
    await db.as(manager);
    const note = (await db.one("select public.add_handover_note($1, 'Loud music', now(), '[]'::jsonb, null) as r", [amiens])).r;
    const report = typeof note === "string" ? note : note.entry_id ?? note.id;
    const reused = await warning(stay, "warning", report);
    await db.query("select public.update_warning($1, 'warning', 'Changed', null)", [reused]);
    await db.query("select public.delete_warning($1, 'x')", [reused]);
    expect(await row("handover_entries", report)).toMatchObject({ status: "active", body: "Loud music" });
    const first = await warning(stay);
    const shared = (await row("warnings", first)).handover_entry_id;
    await warning(stay, "warning", shared);
    await db.query("select public.delete_warning($1, 'x')", [first]);
    expect((await row("handover_entries", shared)).status).toBe("active");
  });
});

describe("manutenção", () => {
  async function ticket(actor: Actor = manager) {
    await db.as(actor);
    return (await db.one("select public.create_maintenance($1, 'Room 4', 'Broken window', 'urgent', gen_random_uuid()) as r", [amiens])).r as { ticket_id: string; entry_id: string };
  }
  const events = async (id: string) => { await db.asSuperuser(); return (await db.query("select kind, from_value, to_value, note, staff_id from public.maintenance_events where ticket_id = $1 order by id", [id])).rows; };

  it("a conta da casa edita e cancela na própria casa; não exclui e não mexe na outra", async () => {
    const { ticket_id: id, entry_id } = await ticket(houseA);
    await db.query("select public.update_maintenance($1, ' Room 5 ', ' Broken lock ')", [id]);
    expect(await row("maintenance_tickets", id)).toMatchObject({ location: "Room 5", description: "Broken lock" });
    expect((await row("handover_entries", entry_id)).body).toBe("Room 5 — Broken lock");
    expect((await events(id)).at(-1)).toMatchObject({ kind: "edited", from_value: "Room 4 — Broken window", to_value: "Room 5 — Broken lock", staff_id: houseA.staffId });
    await db.as(houseA);
    await db.query("select public.update_maintenance($1, 'Room 5', 'Broken lock')", [id]);
    expect((await events(id)).filter((e) => e.kind === "edited")).toHaveLength(1);
    await db.as(houseA);
    expect(await db.error("select public.update_maintenance($1, ' ', 'x')", [id])).toMatch(/fields_required/);
    expect(await db.error("select public.delete_maintenance($1, 'x')", [id])).toMatch(/not_authorised/);
    await db.as(houseC);
    expect(await db.error("select public.update_maintenance($1, 'a', 'b')", [id])).toMatch(/not_authorised/);
    expect(await db.error("select public.cancel_maintenance($1, 'a')", [id])).toMatch(/not_authorised/);
    await db.as(houseA);
    expect(await db.error("select public.cancel_maintenance($1, '')", [id])).toMatch(/reason_required/);
    await db.query("select public.cancel_maintenance($1, 'Fixed by resident')", [id]);
    expect((await events(id)).at(-1)).toMatchObject({ kind: "cancelled", from_value: "open", note: "Fixed by resident" });
  });
  it("cancelada não conta como aberta nem vencida em lugar nenhum; Reopen devolve", async () => {
    const { ticket_id: id } = await ticket();
    await db.asSuperuser();
    await db.query("update public.maintenance_tickets set created_at = now() - interval '40 days', deadline_at = now() - interval '20 days' where id = $1", [id]);
    await db.query("update public.maintenance_events set at = now() - interval '40 days' where ticket_id = $1", [id]);
    await db.as(manager);
    const seen = async () => {
      const list = (await db.query("select status, overdue from public.maintenance_list($1) where id = $2", [amiens, id])).rows[0];
      return {
        home: (await db.one("select public.home_dashboard() d")).d.maintenance_open,
        pending: (await db.one("select public.pending_counts($1) c", [amiens])).c.maintenance,
        reminder: (await db.query("select 1 from public.maintenance_reminders() where id = $1", [id])).rowCount,
        report: (await db.query("select 1 from public.report_details_period(array[$1::uuid], public.operational_day(now()) - 1, public.operational_day(now()) + 1, 'maintenance.overdue') where ref_id = $2", [amiens, id])).rowCount,
        list,
      };
    };
    const open = await seen();
    expect(open).toMatchObject({ reminder: 1, report: 1, list: { status: "open", overdue: true } });
    await db.query("select public.cancel_maintenance($1, 'Duplicated')", [id]);
    const cancelled = await seen();
    expect(cancelled).toMatchObject({ reminder: 0, report: 0, pending: open.pending - 1, list: { status: "cancelled", overdue: false } });
    expect(cancelled.home).toMatchObject({ urgent: open.home.urgent - 1, overdue: open.home.overdue - 1 });
    expect(await db.error("select public.cancel_maintenance($1, 'x')", [id])).toMatch(/ticket_cancelled/);
    expect(await db.error("select public.maintenance_set_status($1, 'resolved', null, null)", [id])).toMatch(/ticket_cancelled/);
    await db.query("select public.maintenance_set_status($1, 'reopened', null, null)", [id]);
    expect((await seen()).list.status).toBe("reopened");
  });
  it("não cancela o que já foi resolvido", async () => {
    const { ticket_id: id } = await ticket();
    await db.query("select public.maintenance_set_status($1, 'resolved', null, null)", [id]);
    expect(await db.error("select public.cancel_maintenance($1, 'x')", [id])).toMatch(/ticket_resolved/);
  });
  it("excluir apaga chamado, histórico, lembretes e notificação e anula a entrada", async () => {
    const { ticket_id: id, entry_id } = await ticket();
    await db.query("select public.snooze_maintenance_reminder($1)", [id]);
    expect(await db.error("select public.delete_maintenance($1, null)", [id])).toMatch(/reason_required/);
    await db.query("select public.delete_maintenance($1, 'Test request')", [id]);
    expect(await row("maintenance_tickets", id)).toBeUndefined();
    expect(await events(id)).toHaveLength(0);
    expect((await db.query("select 1 from public.notifications where payload ->> 'ticket_id' = $1", [id])).rowCount).toBe(0);
    expect(await row("handover_entries", entry_id)).toMatchObject({ status: "voided", void_reason: "Maintenance request deleted: Test request" });
    expect((await removedReason("maintenance_tickets", id)).reason).toBe("Test request");
  });
});

describe("casas separadas", () => {
  it("ninguém troca para uma cama da outra casa, nem a gestão", async () => {
    const { stay } = await admit();
    const [other] = await db.freeBeds("CONNOLLY");
    await db.as(manager);
    expect(await db.error("select public.transfer_resident($1, $2)", [stay, other])).toMatch(/other_house_bed/);
    const [same] = await db.freeBeds("AMIENS");
    await db.as(manager);
    expect(await db.error("select public.transfer_resident($1, $2)", [stay, same])).toBeNull();
  });
  it("nem por gravação direta uma estadia se liga à outra casa", async () => {
    const { stay, resident } = await admit();
    const [other] = await db.freeBeds("CONNOLLY");
    await db.asSuperuser();
    await db.query("update public.stays set status = 'ended', ended_at = now() where id = $1", [stay]);
    expect(await db.error("insert into public.stays (resident_id, lodge_id, bed_id, transfer_from_stay_id) values ($1, $2, $3, $4)", [resident, connolly, other, stay])).toMatch(/other_house_bed/);
  });
  it("encerrar numa casa e admitir na outra cria duas estadias sem ligação", async () => {
    const { stay, resident } = await admit("CONNOLLY");
    await db.as(houseC);
    await db.query("select public.decide_out($1, 'Private reason', true)", [stay]);
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(houseA);
    const former = (await db.query("select * from public.former_residents() where id = $1", [resident])).rows;
    expect(former).toHaveLength(1);
    expect(former[0]).toMatchObject({ first_name: "Rowan", last_name: "Ellis", last_lodge_id: connolly, last_lodge: expect.stringMatching(/Connolly/) });
    expect(former[0].last_bed).toBeTruthy();
    expect(former[0].last_exit).toBeInstanceOf(Date);
    expect((await db.query("select 1 from public.active_blacklist($1)", [resident])).rowCount).toBe(1);
    const profile = (await db.one("select public.open_resident_profile($1) p", [resident])).p;
    expect(profile.stays[0].out_reason).toBeNull();
    expect((await db.query("select 1 from public.resident_handover($1)", [resident])).rowCount).toBe(0);
    const next = (await db.one("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3) id", [amiens, bed, resident])).id;
    await db.asSuperuser();
    expect((await db.query("select transfer_from_stay_id t from public.stays where resident_id = $1", [resident])).rows).toEqual([{ t: null }, { t: null }]);
    expect(next).not.toBe(stay);
  });
  it("quem mora em Connolly continua invisível para Amiens e fora dos ex-residentes", async () => {
    const { resident } = await admit("CONNOLLY");
    await db.as(houseA);
    expect(await db.error("select public.open_resident_profile($1)", [resident])).toMatch(/not_authorised/);
    expect((await db.query("select 1 from public.former_residents() where id = $1", [resident])).rowCount).toBe(0);
  });
  it("sem conta ativa, a lista de ex-residentes não responde", async () => {
    const cleaner = await db.createStaff("porter", "Inactive");
    await db.asSuperuser();
    await db.query("update public.staff set active = false where id = $1", [cleaner.staffId]);
    await db.as(cleaner);
    expect(await db.error("select * from public.former_residents()")).toMatch(/not_authorised/);
  });
});
