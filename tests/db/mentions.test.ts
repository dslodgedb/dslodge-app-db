// Menções no Handover: além de pessoas (@), quarto e cama da casa (#) e outro report (!).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, station: Actor;
let amiens: string, connolly: string, bed: string, room: string;
type Target = Record<string, string>;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
  bed = await bedOf("AMIENS", "1A");
  room = await roomOf("AMIENS", "4");
});
afterEach(async () => { await db.close(); });

async function bedOf(lodge: string, label?: string) {
  await db.asSuperuser();
  return (await db.one<{ id: string }>("select b.id from public.beds b join public.rooms r on r.id = b.room_id join public.lodges l on l.id = r.lodge_id where l.code = $1 and ($2::text is null or b.label = $2) order by b.label limit 1", [lodge, label ?? null])).id;
}
async function roomOf(lodge: string, code: string, kind = "room") {
  await db.asSuperuser();
  return (await db.one<{ id: string }>("select r.id from public.rooms r join public.lodges l on l.id = r.lodge_id where l.code = $1 and r.code = $2 and r.kind::text = $3", [lodge, code, kind])).id;
}
const SQL = "select public.add_handover_note($1, 'Demo note', null, $2::jsonb, null, $3) as id";
async function add(actor: Actor, mentions: Target[], lodge = amiens) {
  await db.as(actor);
  return (await db.one<{ id: string }>(SQL, [lodge, JSON.stringify(mentions), admin.staffId])).id;
}
async function refused(actor: Actor, mentions: Target[], lodge = amiens) {
  await db.as(actor);
  return db.error(SQL, [lodge, JSON.stringify(mentions), admin.staffId]);
}
async function edit(actor: Actor, id: string, mentions: Target[]) {
  await db.as(actor);
  await db.query("select public.correct_handover_note($1, 'Demo note edited', $2::jsonb)", [id, JSON.stringify(mentions)]);
}
async function rows(id: string) {
  await db.asSuperuser();
  return (await db.query<{ id: string; label: string | null; resident_id: string | null; staff_id: string | null }>("select id, label, resident_id, staff_id from public.handover_mentions where entry_id = $1 order by id", [id])).rows;
}
const labels = async (id: string) => (await rows(id)).map((r) => r.label);
async function code(id: string) {
  await db.asSuperuser();
  return (await db.one<{ c: string }>("select report_code c from public.handover_entries where id = $1", [id])).c;
}

describe("menções de lugares e reports", () => {
  it("stores bed, room and report with the label of that moment", async () => {
    const other = await add(station, []);
    expect(await labels(await add(station, [{ bed_id: bed }, { room_id: room }, { ref_entry_id: other }]))).toEqual(["1A", "Room 4", await code(other)]);
  });
  it("an apartment is written Apt, as on the bed labels", async () => {
    expect(await labels(await add(admin, [{ room_id: await roomOf("CONNOLLY", "1", "apartment") }], connolly))).toEqual(["Apt 1"]);
  });
  it("the label sent by the browser is ignored", async () => {
    expect(await labels(await add(station, [{ bed_id: bed, label: "Fake" }]))).toEqual(["1A"]);
  });
  it("a row with two targets, or none, is refused", async () => {
    expect(await refused(station, [{ bed_id: bed, room_id: room }])).toMatch(/handover_mentions/);
    expect(await refused(station, [{}])).toMatch(/handover_mentions/);
  });
  it("a bed or room of the other house is refused", async () => {
    expect(await refused(station, [{ bed_id: await bedOf("CONNOLLY") }])).toMatch(/invalid_mention/);
    expect(await refused(admin, [{ room_id: await roomOf("CONNOLLY", "1", "apartment") }])).toMatch(/invalid_mention/);
  });
  it("a report the account cannot see is refused; Admin can link reports of either house", async () => {
    const far = await add(admin, [], connolly);
    expect(await refused(station, [{ ref_entry_id: far }])).toMatch(/invalid_mention/);
    expect(await labels(await add(admin, [{ ref_entry_id: far }]))).toEqual([await code(far)]);
  });
  it("an entry without a code, the note itself, or an unknown id is refused", async () => {
    await db.asSuperuser();
    const round = (await db.one<{ id: string }>("insert into public.handover_entries (lodge_id, kind, body, occurred_at, operational_day, round_slot, author_id) values ($1, 'round', 'Welfare Check Done', now(), public.operational_day(now()), '08:00', $2) returning id", [amiens, admin.staffId])).id;
    expect(await refused(station, [{ ref_entry_id: round }])).toMatch(/invalid_mention/);
    expect(await refused(station, [{ bed_id: "00000000-0000-4000-8000-000000000001" }])).toMatch(/invalid_mention/);
    const note = await add(station, []);
    await db.as(station);
    expect(await db.error("select public.correct_handover_note($1, 'x', $2::jsonb)", [note, JSON.stringify([{ ref_entry_id: note }])])).toMatch(/invalid_mention/);
  });
  it("edit after a bed rename keeps the old label", async () => {
    const note = await add(station, [{ bed_id: bed }]);
    const before = await rows(note);
    await db.as(admin);
    await db.query("select public.rename_bed($1, '1Z')", [bed]);
    await edit(station, note, [{ bed_id: bed }, { room_id: room }]);
    const after = await rows(note);
    expect(after.map((r) => r.label)).toEqual(["1A", "Room 4"]);
    expect(after[0].id).toBe(before[0].id);
  });
  it("edit removes only the mentions taken out", async () => {
    const note = await add(station, [{ bed_id: bed }, { room_id: room }, { staff_id: admin.staffId }]);
    const before = await rows(note);
    await edit(station, note, [{ room_id: room }]);
    expect(await rows(note)).toEqual([before[1]]);
  });
  it("edit keeps a link the Admin made to a report this account cannot see", async () => {
    const far = await add(admin, [], connolly);
    const note = await add(admin, [{ ref_entry_id: far }]);
    await edit(station, note, [{ ref_entry_id: far }]);
    expect(await labels(note)).toEqual([await code(far)]);
  });
  it("the same target twice in an edit is stored once", async () => {
    const note = await add(station, []);
    await edit(station, note, [{ bed_id: bed }, { bed_id: bed }]);
    expect(await labels(note)).toEqual(["1A"]);
  });
  it("a mentioned bed can still be removed from the house, and the link stays", async () => {
    const note = await add(station, [{ bed_id: bed }]);
    await db.as(admin);
    await db.query("select public.set_bed_active($1, false)", [bed]);
    expect(await labels(note)).toEqual(["1A"]);
  });
  it("the calls of the version now live still work", async () => {
    const [free] = await db.freeBeds("AMIENS");
    await db.as(admin);
    const stay = (await db.one<{ id: string }>("select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => 'Rowan', p_last_name => 'Ellis', p_pass_id => 'MEN-1', p_admitted_at => now() - interval '1 day') as id", [amiens, free])).id;
    await db.asSuperuser();
    const r = (await db.one<{ r: string }>("select resident_id r from public.stays where id = $1", [stay])).r;
    const note = await add(station, [{ resident_id: r }, { staff_id: admin.staffId }]);
    expect((await rows(note)).map((x) => [x.resident_id, x.staff_id, x.label])).toEqual([[r, null, null], [null, admin.staffId, null]]);
    await edit(station, note, [{ resident_id: r }]);
    expect((await rows(note)).map((x) => x.resident_id)).toEqual([r]);
    await db.as(station);
    await db.query("select public.correct_handover_note($1, 'No mention list')", [note]);
    expect(await rows(note)).toHaveLength(1);
  });
});
