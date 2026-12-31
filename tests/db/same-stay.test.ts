// Troca de cama não é estadia nova: "Resident since", Warnings e a trava do Final Warning acompanham a pessoa.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, station: Actor;
let amiens: string, connolly: string;
beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
});
afterEach(async () => { await db.close(); });

const IN = "2026-09-25T12:00:00Z", MOVED = "2026-12-14T12:00:00Z";
let n = 0;
async function admit(bed: string, at = IN, lodge = amiens) {
  await db.as(admin);
  return (await db.one<{ id: string }>("select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => 'Rowan', p_last_name => 'Ellis', p_pass_id => $3, p_admitted_at => $4) as id",
    [lodge, bed, `SAME-${++n}-${Math.random().toString(36).slice(2, 7)}`, at])).id;
}
async function move(stay: string, bed: string, at = MOVED) {
  await db.as(admin);
  return (await db.one<{ id: string }>("select public.transfer_resident($1, $2, $3) as id", [stay, bed, at])).id;
}
/** Mudar de casa: a reserva de origem termina e outra começa, sem ligação. */
async function moveHouse(stay: string, bed: string, lodge: string, at = MOVED) {
  const resident = await residentOf(stay);
  await db.as(admin);
  await db.query("select public.decide_out($1, 'Moved house', false, $2)", [stay, at]);
  return (await db.one<{ id: string }>("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3, p_admitted_at => $4) as id", [lodge, bed, resident, at])).id;
}
async function residentOf(stay: string) {
  await db.asSuperuser();
  return (await db.one<{ r: string }>("select resident_id r from public.stays where id = $1", [stay])).r;
}
const warn = (stay: string, type = "warning") => db.query("select public.record_warning($1, $2, 'Noise')", [stay, type]);
const counts = async (lodge: string | null = amiens) => (await db.query("select stay_id, total, final_active from public.current_stay_warnings($1)", [lodge])).rows;
/** Nota já gravada (como superusuário) com menção ao residente. */
async function note(lodge: string, resident: string, at: string, times = 1) {
  await db.asSuperuser();
  const id = (await db.one<{ id: string }>("insert into public.handover_entries (lodge_id, kind, body, occurred_at, operational_day, author_id) values ($1, 'note', 'Demo note', $2, public.operational_day($2::timestamptz), $3) returning id", [lodge, at, admin.staffId])).id;
  for (let i = 0; i < times; i++) await db.query("insert into public.handover_mentions (entry_id, resident_id) values ($1, $2)", [id, resident]);
  return id;
}

describe("troca de cama é a mesma estadia", () => {
  it("lista: resident_since é a entrada e admitted_at é a cama atual", async () => {
    const [b1, b2] = await db.freeBeds("AMIENS", 2);
    const second = await move(await admit(b1), b2);
    const row = await db.one<{ resident_since: Date; admitted_at: Date }>("select * from public.bed_occupancy where stay_id = $1", [second]);
    expect(row.resident_since.toISOString()).toBe("2026-09-25T12:00:00.000Z");
    expect(row.admitted_at.toISOString()).toBe("2026-12-14T12:00:00.000Z");
  });
  it("cama livre não tem resident_since", async () => {
    const [b1] = await db.freeBeds("AMIENS");
    await db.as(admin);
    expect((await db.one<{ resident_since: Date | null }>("select resident_since from public.bed_occupancy where bed_id = $1", [b1])).resident_since).toBeNull();
  });
  it("Warning dado na cama anterior continua contando", async () => {
    const [b1, b2] = await db.freeBeds("AMIENS", 2);
    const first = await admit(b1);
    await warn(first);
    const second = await move(first, b2, new Date().toISOString());
    expect((await counts()).filter((r) => r.stay_id === second)).toEqual([{ stay_id: second, total: 1, final_active: false }]);
  });
  it("Warning de uma estadia encerrada não conta depois da readmissão", async () => {
    const [b1] = await db.freeBeds("AMIENS");
    const first = await admit(b1);
    const resident = await residentOf(first);
    await db.as(admin);
    await warn(first);
    await db.query("select public.decide_out($1, 'Moving out')", [first]);
    await db.asSuperuser();
    await db.query("update public.stays set status = 'ended', ended_at = now(), end_reason = 'out' where id = $1 and status <> 'ended'", [first]);
    await db.as(admin);
    const again = (await db.one<{ id: string }>("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3) as id", [amiens, b1, resident])).id;
    expect((await counts()).filter((r) => r.stay_id === again)).toEqual([]);
  });
  it("segundo Final Warning é recusado mesmo depois de trocar de cama", async () => {
    const [b1, b2] = await db.freeBeds("AMIENS", 2);
    const first = await admit(b1);
    await warn(first, "final_warning");
    const second = await move(first, b2, new Date().toISOString());
    expect(await db.error("select public.record_warning($1, 'final_warning', 'Again')", [second])).toMatch(/final_warning_active/);
    expect((await counts()).find((r) => r.stay_id === second)).toMatchObject({ total: 1, final_active: true });
    expect(await db.error("select public.record_warning($1, 'warning', 'Minor')", [second])).toBeNull();
  });
  it("o perfil devolve a ligação entre as camas", async () => {
    const [b1, b2] = await db.freeBeds("AMIENS", 2);
    const first = await admit(b1);
    const second = await move(first, b2);
    const resident = await residentOf(second);
    await db.as(admin);
    const { p } = await db.one<{ p: { stays: { id: string; transfer_from_stay_id: string | null }[] } }>("select public.open_resident_profile($1) as p", [resident]);
    expect(p.stays.map((s) => [s.id, s.transfer_from_stay_id])).toEqual([[second, first], [first, null]]);
  });
});

describe("Handover do residente", () => {
  it("60 registros: primeira página são os 50 mais recentes, a segunda os outros 10, sem pular nem repetir", async () => {
    const [b1] = await db.freeBeds("AMIENS");
    const resident = await residentOf(await admit(b1));
    let newest = "";
    for (let i = 0; i < 60; i++) {
      // os registros 8 a 13 caem no mesmo instante, bem na divisa entre as páginas
      const minute = i >= 8 && i <= 13 ? 8 : i;
      newest = await note(amiens, resident, new Date(Date.UTC(2026, 9, 1, 10, minute)).toISOString());
    }
    await db.as(admin);
    const p1 = (await db.query<{ id: string; occurred_at: Date }>("select id, occurred_at from public.resident_handover($1)", [resident])).rows;
    const last = p1[p1.length - 1];
    const p2 = (await db.query<{ id: string }>("select id from public.resident_handover($1, null, $2, $3)", [resident, last.occurred_at, last.id])).rows;
    expect(p1).toHaveLength(50);
    expect(p2).toHaveLength(10);
    expect(new Set([...p1, ...p2].map((r) => r.id)).size).toBe(60);
    expect(p1[0].id).toBe(newest);
  });
  it("registro que cita a pessoa duas vezes aparece uma vez", async () => {
    const [b1] = await db.freeBeds("AMIENS");
    const resident = await residentOf(await admit(b1));
    await note(amiens, resident, "2026-10-01T10:00:00Z", 2);
    await db.as(admin);
    expect((await db.query("select id from public.resident_handover($1)", [resident])).rows).toHaveLength(1);
  });
  it("conta de casa: entrada correta após mudar de casa, sem texto da outra casa", async () => {
    const [a1] = await db.freeBeds("AMIENS");
    const [c1] = await db.freeBeds("CONNOLLY");
    const second = await moveHouse(await admit(c1, IN, connolly), a1, amiens);
    const resident = await residentOf(second);
    await note(connolly, resident, "2026-10-01T10:00:00Z");
    await note(amiens, resident, "2026-12-15T10:00:00Z");
    await db.as(station);
    expect((await db.one<{ resident_since: Date }>("select resident_since from public.bed_occupancy where stay_id = $1", [second])).resident_since.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    expect((await db.query("select lodge_id from public.resident_handover($1)", [resident])).rows).toEqual([{ lodge_id: amiens }]);
    expect((await db.query("select lodge_id from public.resident_handover($1, $2)", [resident, connolly])).rows).toEqual([]);
    expect(await db.error("select * from public.current_stay_warnings($1)", [connolly])).toMatch(/not_authorised/);
  });
  it("conta de casa não lê o Handover de residente que só esteve na outra casa", async () => {
    const [c1] = await db.freeBeds("CONNOLLY");
    const resident = await residentOf(await admit(c1, IN, connolly));
    await db.as(station);
    expect(await db.error("select * from public.resident_handover($1)", [resident])).toMatch(/not_authorised/);
  });
  it("conta de casa pode readmitir um ex-residente", async () => {
    const [b1] = await db.freeBeds("AMIENS");
    const first = await admit(b1);
    const resident = await residentOf(first);
    await db.query("update public.stays set status = 'ended', ended_at = now(), end_reason = 'out' where id = $1", [first]);
    await db.as(station);
    expect(await db.error("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3)", [amiens, b1, resident])).toBeNull();
  });
});

describe("o que a conta de uma casa sabe da outra", () => {
  it("Warnings dados na outra casa não acompanham a reserva nova; o Final Warning continua no cadastro para o Admin", async () => {
    const [a1] = await db.freeBeds("AMIENS");
    const [c1] = await db.freeBeds("CONNOLLY");
    const first = await admit(c1, IN, connolly);
    await warn(first, "final_warning");
    const second = await moveHouse(first, a1, amiens, new Date().toISOString());
    expect((await counts()).find((r) => r.stay_id === second)).toBeUndefined();
    expect((await db.one<{ v: boolean }>("select public.has_final_warning(resident_id) v from public.stays where id = $1", [second])).v).toBe(true);
    await db.as(station);
    expect((await counts()).find((r) => r.stay_id === second)).toBeUndefined();
  });
  it("diz quem saiu daqui e ainda mora na outra casa, sem revelar quem só esteve lá", async () => {
    const [a1] = await db.freeBeds("AMIENS");
    const [c1, c2] = await db.freeBeds("CONNOLLY", 2);
    const moved = await residentOf(await moveHouse(await admit(a1), c1, connolly));
    const other = await residentOf(await admit(c2, IN, connolly));
    await db.as(station);
    const ids = (await db.query<{ id: string }>("select id from public.residents_living_elsewhere() as id")).rows.map((r) => r.id);
    expect(ids).toContain(moved);
    expect(ids).not.toContain(other);
    await db.as(admin);
    expect((await db.query("select id from public.residents_living_elsewhere() as id")).rows).toEqual([]);
  });
  it("o motivo da saída da outra casa e quem decidiu não vão para a conta de casa", async () => {
    const [a1] = await db.freeBeds("AMIENS");
    const [c1] = await db.freeBeds("CONNOLLY");
    const there = await admit(c1, IN, connolly);
    const resident = await residentOf(there);
    await db.query("update public.stays set status = 'ended', ended_at = now(), end_reason = 'out', out_reason = 'Private matter', out_decided_by = $2 where id = $1", [there, admin.staffId]);
    await db.as(admin);
    await db.query("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3)", [amiens, a1, resident]);
    const read = async (who: Actor) => {
      await db.as(who);
      const { p } = await db.one<{ p: { stays: { id: string; out_reason: string | null; out_decided_by_name: string | null }[] } }>("select public.open_resident_profile($1) as p", [resident]);
      const s = p.stays.find((x) => x.id === there)!;
      return [s.out_reason, s.out_decided_by_name];
    };
    expect(await read(admin)).toEqual(["Private matter", "Gestão"]);
    expect(await read(station)).toEqual([null, null]);
  });
});
