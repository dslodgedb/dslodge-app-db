// Reports com gráficos: uma linha por casa e dia, com os mesmos números do resumo; troca de cama conta uma vez.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

type Row = { day: string; lodge_id: string; occupied: number; admissions: number; outs: number; no_shows: number; warnings: number; maintenance_opened: number; maintenance_resolved: number; dinners: number };
let db: Db;
let manager: Actor, house: Actor;
let amiens: string, connolly: string;
beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  house = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
});
afterEach(async () => { await db.close(); });

let n = 0;
async function admit(code: "AMIENS" | "CONNOLLY", daysAgo: number) {
  const [bed] = await db.freeBeds(code);
  await db.as(manager);
  return (await db.one<{ id: string }>(`select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => 'Rowan', p_last_name => 'Ellis', p_pass_id => $3, p_admitted_at => public.operational_day_start(public.operational_day(now()) - ${daysAgo}) + interval '1 hour') as id`,
    [code === "AMIENS" ? amiens : connolly, bed, `RS-${++n}-${Math.random().toString(36).slice(2, 8)}`])).id;
}
const series = async (from: number, to: number, lodges = [amiens, connolly]) =>
  (await db.query<Row>(`select day::text, lodge_id, occupied, admissions, outs, no_shows, warnings, maintenance_opened, maintenance_resolved, dinners
    from public.report_series($1::uuid[], public.operational_day(now()) - ${from}, public.operational_day(now()) + ${to})`, [lodges])).rows;
const report = async (from: number, to: number, lodges = [amiens, connolly]) =>
  (await db.one<{ r: Record<string, Record<string, number>> }>(`select public.report_period($1::uuid[], public.operational_day(now()) - ${from}, public.operational_day(now()) + ${to}) as r`, [lodges])).r;
const sum = (rows: Row[], k: keyof Row) => rows.reduce((a, r) => a + Number(r[k]), 0);

describe("report_series", () => {
  it("a soma da série é igual aos números do resumo, por casa e nas duas", async () => {
    const a = await admit("AMIENS", 5), b = await admit("AMIENS", 2);
    await admit("CONNOLLY", 3);
    await db.asSuperuser();
    const who = (await db.one<{ id: string }>("select id from public.staff where id = $1", [manager.staffId])).id;
    for (const [stay, day] of [[a, 3], [a, 1], [b, 1]] as const)
      await db.query(`insert into public.no_shows (resident_id, stay_id, lodge_id, operational_day, confirmed_by) select resident_id, id, lodge_id, public.operational_day(now()) - ${day}, $2 from public.stays where id = $1`, [stay, who]);
    await db.query("update public.no_shows set status = 'undone', undone_at = now(), undone_by = confirmed_by, undo_reason = 'x' where stay_id = $1", [b]);
    await db.as(house);
    await db.query("select public.record_warning($1, 'warning', 'Smoking')", [a]);
    const ticket = (await db.one<{ id: string }>("select public.create_maintenance($1, 'Kitchen', 'Tap leaking', 'normal', gen_random_uuid()) ->> 'ticket_id' as id", [amiens])).id;
    await db.query("select public.maintenance_set_status($1, 'resolved', null, 'Done')", [ticket]);
    await db.as(manager);
    for (const lodges of [[amiens], [connolly], [amiens, connolly]]) {
      const rows = await series(6, 1, lodges), r = await report(6, 1, lodges);
      expect(rows).toHaveLength(7 * lodges.length);
      expect(sum(rows, "admissions")).toBe(r.occupancy.admissions);
      expect(sum(rows, "outs")).toBe(r.occupancy.outs);
      expect(sum(rows, "no_shows")).toBe(r.no_shows.total);
      expect(sum(rows, "warnings")).toBe(r.warnings.warning + r.warnings.final_warning);
      expect(sum(rows, "maintenance_opened")).toBe(r.maintenance.opened);
      expect(sum(rows, "maintenance_resolved")).toBe(r.maintenance.resolved);
      expect(sum(rows, "dinners")).toBe(r.dinner?.served ?? 0);
    }
    const all = await series(6, 1);
    expect([sum(all, "admissions"), sum(all, "no_shows"), sum(all, "warnings"), sum(all, "maintenance_opened")]).toEqual([3, 2, 1, 1]);
    const own = all.filter((r) => r.lodge_id === amiens).map((r) => r.occupied);
    expect(own).toEqual([0, 1, 1, 1, 2, 2, 2]);
  });

  it("a ocupação média conta hoje mesmo antes das 23:00 e é a média da série", async () => {
    await admit("AMIENS", 3); await admit("AMIENS", 1);
    await db.as(manager);
    expect(Number((await report(0, 1, [amiens])).occupancy.average_occupancy)).toBe(2);
    const rows = await series(3, 20, [amiens]);
    expect(rows.map((r) => r.occupied)).toEqual([1, 1, 2, 2]);
    expect(Number((await report(3, 20, [amiens])).occupancy.average_occupancy)).toBe(1.5);
  });

  it("dia que ainda não chegou não aparece; período inteiro no futuro vem vazio", async () => {
    await db.as(manager);
    expect(await series(1, 10, [amiens])).toHaveLength(2);
    expect(await series(-2, 5, [amiens])).toHaveLength(0);
  });

  it("o resumo de um período futuro abre com zeros, sem erro", async () => {
    await admit("AMIENS", 3);
    const r = await report(-3, 6);
    expect([r.occupancy.admissions, r.no_shows.total, r.hours.effective_minutes, r.coverage.shifts_below_minimum]).toEqual([0, 0, 0, 0]);
  });
  it("só a gestão lê; período inválido é recusado", async () => {
    const call = "select * from public.report_series(array[$1]::uuid[], current_date - 3, current_date)";
    await db.as(house);
    expect(await db.error(call, [amiens])).toMatch(/not_authorised/);
    await db.as(manager);
    expect(await db.error(call, [amiens])).toBeNull();
    expect(await db.error("select * from public.report_series(array[$1]::uuid[], current_date, current_date)", [amiens])).toMatch(/invalid_period/);
  });
});

describe("troca de cama", () => {
  it("conta uma vez, no dia da troca, e a lista mostra de onde para onde", async () => {
    const stay = await admit("AMIENS", 4);
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(manager);
    await db.query("select public.transfer_resident($1, $2, now() - interval '1 minute')", [stay, bed]);
    const r = await report(6, 1);
    expect(r.occupancy.bed_changes).toBe(1);
    expect(r.occupancy.admissions).toBe(1);
    for (const k of ["transfers_in", "transfers_out"]) expect(r.occupancy).not.toHaveProperty(k);
    expect(r.movements).toEqual({ admissions: 1, outs: 0, bed_changes: 1 });
    const d = (await db.query<{ label: string; extra: string }>("select label, extra from public.report_details_period(array[$1]::uuid[], public.operational_day(now()) - 6, public.operational_day(now()) + 1, 'occupancy.bed_changes')", [amiens])).rows;
    expect(d).toHaveLength(1);
    expect(d[0].label).toBe("Rowan Ellis");
    expect(d[0].extra).toMatch(/^\S.* → \S/);
  });
});
