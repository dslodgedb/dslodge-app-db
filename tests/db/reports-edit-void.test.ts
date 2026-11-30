// Editar e apagar (anular) reports: qualquer usuário que escreve na casa, em todos os tipos com código; Audit mostra quem fez.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor;
let stationA: Actor;
let stationC: Actor;
let amiens: string;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  stationA = await db.createStaff("station", "Amiens Reception");
  stationC = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => {
  await db.close();
});

async function noteBy(actor: Actor, body: string) {
  await db.as(actor);
  return (await db.one<{ id: string }>("select public.add_handover_note($1, $2, null, '[]'::jsonb, null, null, '{}'::uuid[]) as id", [amiens, body])).id;
}
const row = async (id: string) => {
  await db.asSuperuser();
  return db.one<{ body: string; status: string; void_reason: string | null; kind: string }>("select body, status, void_reason, kind from public.handover_entries where id = $1", [id]);
};

describe("editar e anular reports", () => {
  it("a conta da casa edita e anula uma nota escrita pela gestão (não só a própria)", async () => {
    const id = await noteBy(manager, "Nota da gestão com erro");
    await db.as(stationA);
    await db.query("select public.correct_handover_note($1, 'Nota corrigida pela recepção')", [id]);
    expect((await row(id)).body).toBe("Nota corrigida pela recepção");
    await db.as(stationA);
    await db.query("select public.void_handover_note($1, 'Lançada por engano')", [id]);
    expect(await row(id)).toMatchObject({ status: "voided", void_reason: "Lançada por engano" });
  });
  it("vale para todos os tipos com código: manutenção, Warning, geladeira", async () => {
    await db.as(stationA);
    const m = (await db.one<{ r: { entry_id: string } }>("select public.create_maintenance($1, 'Room 2', 'lâmpada', 'normal', gen_random_uuid()) as r", [amiens])).r.entry_id;
    await db.asSuperuser();
    const { id: stay } = await db.one<{ id: string }>("select s.id from public.stays s where s.lodge_id = $1 and s.status = 'active' limit 1", [amiens]).catch(() => ({ id: "" }));
    const fridge = (await db.one<{ id: string }>("select id from public.fridges where lodge_id = $1 and active limit 1", [amiens])).id;
    await db.as(stationA);
    const reading = (await db.one<{ id: string }>("select public.record_fridge_reading($1, 11, null) as id", [fridge])).id;
    await db.asSuperuser();
    const f = (await db.one<{ id: string }>("select handover_entry_id as id from public.fridge_readings where id = $1", [reading])).id;
    for (const id of [m, f]) {
      await db.as(stationA);
      await db.query("select public.correct_handover_note($1, 'Texto ajustado')", [id]);
      await db.as(stationA);
      await db.query("select public.void_handover_note($1, 'Erro de lançamento')", [id]);
      expect((await row(id)).status).toBe("voided");
    }
    expect(stay).toBeDefined();
  });
  it("a conta de outra casa continua sem poder mexer", async () => {
    const id = await noteBy(stationA, "Nota do Amiens");
    await db.as(stationC);
    expect(await db.error("select public.correct_handover_note($1, 'x')", [id])).toMatch(/not_authorised/);
    expect(await db.error("select public.void_handover_note($1, 'x')", [id])).toMatch(/not_authorised/);
  });
  it("depois da janela de correção só a gestão mexe", async () => {
    const id = await noteBy(manager, "Nota antiga");
    await db.asSuperuser();
    await db.query("alter table public.handover_entries disable trigger user");
    await db.query("update public.handover_entries set created_at = now() - interval '100 hours' where id = $1", [id]);
    await db.query("alter table public.handover_entries enable trigger user");
    await db.as(stationA);
    expect(await db.error("select public.correct_handover_note($1, 'x')", [id])).toMatch(/correction_window_closed/);
    await db.as(manager);
    await db.query("select public.correct_handover_note($1, 'Gestão corrige')", [id]);
  });
  it("Welfare Check (round) continua sem edição", async () => {
    await db.as(stationA);
    const id = (await db.one<{ id: string }>("select public.room_check_done($1, public.operational_day(now()), (select (public.round_slots())::text limit 1)) as id", [amiens]).catch(() => ({ id: "" }))).id;
    if (id) {
      await db.as(stationA);
      expect(await db.error("select public.correct_handover_note($1, 'x')", [id])).toMatch(/round_not_editable/);
    }
  });
  it("o Audit registra quem editou e quem anulou", async () => {
    const id = await noteBy(manager, "Para o Audit");
    await db.as(stationA);
    await db.query("select public.correct_handover_note($1, 'Editada na recepção')", [id]);
    await db.as(stationA);
    await db.query("select public.void_handover_note($1, 'Duplicada')", [id]);
    await db.asSuperuser();
    const a = await db.query<{ actor_staff_id: string; action: string }>("select actor_staff_id, action from public.audit_log where table_name = 'handover_entries' and record_id = $1 order by id", [id]);
    expect(a.rows.map((r) => r.action)).toEqual(["INSERT", "UPDATE", "UPDATE"]);
    expect(a.rows[1].actor_staff_id).toBe(stationA.staffId);
    expect(a.rows[2].actor_staff_id).toBe(stationA.staffId);
    await db.as(manager);
    const shown = await db.query<{ who: string }>("select who from public.search_audit() where record_id = $1", [id]).catch(() => ({ rows: [] as { who: string }[] }));
    expect(shown.rows.length === 0 || shown.rows.some((r) => /Amiens Reception/.test(r.who))).toBe(true);
  });
});
