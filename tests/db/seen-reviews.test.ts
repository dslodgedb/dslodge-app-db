// Revisão do Seen no fim de cada turno e o No Show que depende dela (migration 66).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor;
let houseA: Actor;
let houseC: Actor;
let porter: Actor;
let amiens: string;
let connolly: string;

const DAY = "2026-06-10"; // dia de verão inteiro no passado do sistema
const at = (clock: string, plus = 0) => `((date '${DAY}' + ${plus}) + time '${clock}') at time zone 'Europe/Dublin'`;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  houseA = await db.createStaff("station", "Casa Amiens");
  houseC = await db.createStaff("station", "Casa Connolly", { home: "CONNOLLY" });
  porter = await db.createStaff("porter", "Pat");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
});
afterEach(async () => { await db.close(); });

async function admit(name: string, when = at("12:00", -30)) {
  const [bed] = await db.freeBeds("AMIENS");
  await db.as(manager);
  const stay = (await db.one<{ id: string }>(
    `select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => $3, p_admitted_at => ${when}) as id`, [amiens, bed, name])).id;
  await db.asSuperuser();
  const resident = (await db.one<{ r: string }>("select resident_id as r from public.stays where id = $1", [stay])).r;
  return { stay, resident };
}
/** Chama a versão com relógio (interna) como se fosse a pessoa: a identidade fica, o papel é o do banco. */
async function clock<T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) {
  await db.as(actor);
  await db.query("reset role");
  return (await db.query<T & Record<string, unknown>>(sql, params)).rows;
}
const pendingAt = async (when: string) => (await clock<{ d: string; shift: string }>(houseA, `select operational_day::text as d, shift from public.pending_seen_reviews_at($1, ${when})`, [amiens])).map((r) => `${r.d} ${r.shift}`);
const confirmAt = async (when: string, shift: string, seen: string[]) =>
  (await clock<{ r: { seen: number; not_seen: number; no_show_candidates: number } }>(houseA, `select public.confirm_shift_seen_at($1, '${DAY}', $2, $3::uuid[], $4, ${when}) as r`, [amiens, shift, seen, porter.staffId]))[0].r;
const confirm = "select public.confirm_shift_seen($1, $2::date, $3, $4::uuid[], $5) as r";
type Row = { stay_id: string; seen: boolean; sources: string[]; seen_other_shift: boolean; absent: boolean };
const review = async (shift: string) => {
  await db.as(houseA);
  return (await db.one<{ r: { confirmed_at: string | null; confirmed_by: string | null; residents: Row[] } }>("select public.shift_seen_review($1, $2::date, $3) as r", [amiens, DAY, shift])).r;
};
const sightings = async (resident: string) => {
  await db.asSuperuser();
  return (await db.query<{ t: string; place: string; recorded_by: string }>("select to_char(seen_at at time zone 'Europe/Dublin', 'YYYY-MM-DD HH24:MI') as t, place, recorded_by from public.sightings where resident_id = $1 order by seen_at", [resident])).rows;
};
async function launchLists(seen: Record<string, string[]> = {}) {
  for (const slot of ["12:00", "18:00", "22:00"]) {
    await db.as(houseA);
    const run = (await db.one<{ id: string }>("select public.open_room_check($1, $2::date, $3) as id", [amiens, DAY, slot])).id;
    for (const r of (await db.query<{ stay_id: string | null }>("select stay_id from public.room_check_sheet($1)", [run])).rows) {
      if (r.stay_id) await db.query("select public.mark_resident($1, $2, $3)", [run, r.stay_id, seen[slot]?.includes(r.stay_id) ? "seen" : "not_seen"]);
    }
    await db.query("select public.launch_room_check($1)", [run]);
  }
}
const noShows = async () => { await db.as(houseA); return (await db.one("select public.no_show_review($1, $2::date) as r", [amiens, DAY])).r; };

describe("Janela da revisão", () => {
  it("abre 30 minutos antes do fim do turno e fica até a próxima abrir", async () => {
    await admit("Ana");
    expect(await pendingAt(at("18:29"))).toEqual(["2026-06-09 night"]);
    expect(await pendingAt(at("18:30"))).toEqual([`${DAY} day`]);
    expect(await pendingAt(at("06:29", 1))).toEqual([`${DAY} day`]);
    expect(await pendingAt(at("06:30", 1))).toEqual([`${DAY} night`]);
    await confirmAt(at("06:31", 1), "night", []);
    expect(await pendingAt(at("06:32", 1))).toEqual([]);
  });
  it("casa sem residentes não pede revisão", async () => {
    await db.asSuperuser();
    await db.query("update public.stays set status = 'ended', ended_at = admitted_at, end_reason = 'out' where lodge_id = $1 and status <> 'ended'", [amiens]);
    expect(await pendingAt(at("18:40"))).toEqual([]);
  });
  it("antes de abrir não confirma; turno e dia inválidos também não", async () => {
    await admit("Ana");
    await db.as(houseA);
    const tomorrow = (await db.one<{ d: string }>("select (public.operational_day(now()) + 1)::text as d")).d;
    expect(await db.error(confirm, [amiens, tomorrow, "day", [], porter.staffId])).toMatch(/review_not_open/);
    expect(await db.error(confirm, [amiens, DAY, "noon", [], porter.staffId])).toMatch(/invalid_shift/);
    expect(await db.error(confirm, [amiens, null, "day", [], porter.staffId])).toMatch(/invalid_shift/);
  });
});

describe("Confirmar o Seen do turno", () => {
  it("depois das 19:00 o Seen fica às 18:59, ainda no turno do dia, em nome de quem confirmou", async () => {
    const a = await admit("Ana");
    const b = await admit("Bia");
    expect(await confirmAt(at("19:10"), "day", [a.stay])).toMatchObject({ seen: 1, not_seen: 1 });
    expect(await sightings(a.resident)).toEqual([{ t: `${DAY} 18:59`, place: "Shift review", recorded_by: porter.staffId }]);
    expect(await sightings(b.resident)).toEqual([]);
    const r = await review("day");
    expect(r.confirmed_by).toBe("Pat");
    expect(r.residents.find((x) => x.stay_id === a.stay)).toMatchObject({ seen: true, sources: ["manual"], absent: false });
    expect((await review("night")).residents.find((x) => x.stay_id === a.stay)).toMatchObject({ seen: false, seen_other_shift: true });
  });
  it("antes do fim do turno o Seen fica na hora real", async () => {
    const a = await admit("Ana");
    await confirmAt(at("18:41"), "day", [a.stay]);
    expect((await sightings(a.resident))[0].t).toBe(`${DAY} 18:41`);
  });
  it("quem já constava (Check-In List, Dinner, Seen) não ganha registro repetido", async () => {
    const list = await admit("Ana");
    const dinner = await admit("Bia");
    const manual = await admit("Caio");
    await launchLists({ "22:00": [list.stay] });
    await db.query("select public.mark_dinner($1, $2::date, $3, true)", [amiens, DAY, dinner.stay]);
    await db.query(`select public.record_sighting($1, $2, ${at("20:00")}, 'Door')`, [manual.resident, amiens]);
    await db.query(confirm, [amiens, DAY, "night", [list.stay, dinner.stay, manual.stay], porter.staffId]);
    expect(await sightings(list.resident)).toHaveLength(0);
    expect(await sightings(dinner.resident)).toHaveLength(0);
    expect(await sightings(manual.resident)).toHaveLength(1);
    expect((await review("night")).residents.find((x) => x.stay_id === dinner.stay)).toMatchObject({ seen: true, sources: ["dinner"] });
  });
  it("a segunda confirmação do mesmo turno é recusada e não grava nada", async () => {
    const a = await admit("Ana");
    await db.as(houseA);
    await db.query(confirm, [amiens, DAY, "day", [], porter.staffId]);
    expect(await db.error(confirm, [amiens, DAY, "day", [a.stay], porter.staffId])).toMatch(/review_already_confirmed/);
    expect(await sightings(a.resident)).toHaveLength(0);
  });
  it("saída depois de abrir é ignorada; troca de cama vale para a estadia nova; admitido no turno já conta como visto", async () => {
    const left = await admit("Ana");
    const moved = await admit("Bia");
    const arrived = await admit("Caio", at("15:00"));
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(manager);
    await db.query(`select public.decide_out($1, 'Left', false, ${at("18:45")})`, [left.stay]);
    const now = (await db.one<{ id: string }>(`select public.transfer_resident($1, $2, ${at("09:00", 3)}) as id`, [moved.stay, bed])).id;
    await db.as(houseA);
    const r = (await db.one(confirm, [amiens, DAY, "day", [left.stay, now], porter.staffId])).r;
    expect(r).toMatchObject({ seen: 2, not_seen: 0 });
    expect(await sightings(left.resident)).toHaveLength(0);
    expect(await sightings(moved.resident)).toHaveLength(1);
    expect(await sightings(arrived.resident)).toHaveLength(0);
  });
  it("ausente aparece à parte e não entra nos não vistos", async () => {
    const a = await admit("Ana");
    await db.as(houseA);
    await db.query(`select public.register_absence($1, ${at("08:00", -1)}, ${at("08:00", 4)}, null)`, [a.stay]);
    expect((await review("day")).residents.find((x) => x.stay_id === a.stay)).toMatchObject({ absent: true, seen: false });
    expect((await db.one(confirm, [amiens, DAY, "day", [], porter.staffId])).r).toMatchObject({ seen: 0, not_seen: 0 });
  });
  it("outra casa não lê nem confirma; quem confirma precisa ser da equipe ativa", async () => {
    await admit("Ana");
    await db.as(houseC);
    expect(await db.error(confirm, [amiens, DAY, "day", [], porter.staffId])).toMatch(/not_authorised/);
    expect(await db.error("select public.shift_seen_review($1, $2::date, 'day')", [amiens, DAY])).toMatch(/not_authorised/);
    expect(await db.error("select * from public.pending_seen_reviews($1)", [amiens])).toMatch(/not_authorised/);
    await db.as(houseA);
    expect(await db.error(confirm, [amiens, DAY, "day", [], null])).toMatch(/invalid_filled_by/);
    await db.asSuperuser();
    await db.query("update public.staff set active = false where id = $1", [porter.staffId]);
    await db.as(houseA);
    expect(await db.error(confirm, [amiens, DAY, "day", [], porter.staffId])).toMatch(/invalid_filled_by/);
    expect(await db.error("select public.confirm_shift_seen_at($1, current_date, 'day', '{}', null, now())", [amiens])).toMatch(/permission denied/);
    expect(await db.error("insert into public.shift_seen_reviews (lodge_id, operational_day, shift, confirmed_by) values ($1, current_date, 'day', $2)", [amiens, porter.staffId])).toMatch(/permission denied/);
  });
  it("fica no Audit", async () => {
    await admit("Ana");
    await db.as(houseA);
    await db.query(confirm, [amiens, DAY, "day", [], porter.staffId]);
    await db.asSuperuser();
    expect((await db.one("select actor_staff_id, new_data ->> 'confirmed_by' as by from public.audit_log where table_name = 'shift_seen_reviews'"))).toEqual({ actor_staff_id: houseA.staffId, by: porter.staffId });
  });
});

describe("No Show a partir do Seen", () => {
  it("só quem não foi visto nem de dia nem de noite vira candidato", async () => {
    const byDay = await admit("Ana");
    const byNight = await admit("Bia");
    const never = await admit("Caio");
    const away = await admit("Davi");
    await db.as(houseA);
    await db.query(`select public.register_absence($1, ${at("08:00", -1)}, ${at("08:00", 4)}, null)`, [away.stay]);
    await launchLists();
    await db.query(confirm, [amiens, DAY, "day", [byDay.stay], porter.staffId]);
    expect((await db.one(confirm, [amiens, DAY, "night", [byNight.stay], porter.staffId])).r.no_show_candidates).toBe(1);
    const r = await noShows();
    expect(r.candidates.map((c: { stay_id: string }) => c.stay_id)).toEqual([never.stay]);
    expect(r).toMatchObject({ complete: true, reviews: { day: { confirmed_by: "Pat" }, night: { confirmed_by: "Pat" } } });
  });
  it("sem o Seen da noite não confirma; com ele, falta o Check-In List", async () => {
    const a = await admit("Ana");
    const sql = "select public.confirm_no_shows($1, $2::date, $3::uuid[])";
    expect(await noShows()).toMatchObject({ complete: false, reviews: { day: null, night: null } });
    expect(await db.error(sql, [amiens, DAY, [a.stay]])).toMatch(/seen_not_confirmed/);
    await db.query(confirm, [amiens, DAY, "night", [], porter.staffId]);
    expect((await noShows()).complete).toBe(false);
    expect(await db.error(sql, [amiens, DAY, [a.stay]])).toMatch(/checks_pending/);
    await launchLists();
    await db.query(sql, [amiens, DAY, [a.stay]]);
  });
  it("marcado presente num Check-In List é visto, mesmo sem marca na revisão", async () => {
    const a = await admit("Ana");
    await launchLists({ "12:00": [a.stay] });
    expect((await db.one(confirm, [amiens, DAY, "day", [], porter.staffId])).r).toMatchObject({ seen: 1, not_seen: 0 });
    await db.query(confirm, [amiens, DAY, "night", [], porter.staffId]);
    expect((await noShows()).candidates).toEqual([]);
  });
  it("a pendência de No Show só conta o dia com a noite confirmada", async () => {
    await admit("Ana");
    await db.as(houseA);
    const count = async () => (await db.one("select public.pending_counts($1) as c", [amiens])).c.no_shows;
    expect(await count()).toBe(0);
    await db.query("select public.confirm_shift_seen($1, public.operational_day(now()) - 1, 'night', '{}', $2)", [amiens, porter.staffId]);
    expect(await count()).toBeGreaterThan(0);
  });
});
