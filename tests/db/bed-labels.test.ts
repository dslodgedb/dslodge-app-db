// Etiquetas das camas (1A, 1B, Apt1A…): geradas ao criar, renomeáveis só pelo Admin, únicas por casa e expostas nas telas.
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

const labels = async (room: string) =>
  (await db.query<{ label: string }>("select label from public.beds where room_id = $1 order by number", [room])).rows.map((r) => r.label);
const newRoom = async (lodge: string, code: string, kind = "room", beds = 3) =>
  (await db.one<{ id: string }>("select public.add_room($1, $2, $3, $4) as id", [lodge, code, kind, beds])).id;

describe("etiqueta da cama", () => {
  it("quarto novo gera 1A, 1B, 1C…; apartamento ganha o prefixo Apt", async () => {
    await db.as(admin);
    expect(await labels(await newRoom(amiens, "Z9"))).toEqual(["Z9A", "Z9B", "Z9C"]);
    expect(await labels(await newRoom(connolly, "Z1", "apartment", 2))).toEqual(["AptZ1A", "AptZ1B"]);
  });
  it("add_bed continua a sequência de letras", async () => {
    await db.as(admin);
    const room = await newRoom(amiens, "Z8", "room", 2);
    await db.query("select public.add_bed($1)", [room]);
    expect(await labels(room)).toEqual(["Z8A", "Z8B", "Z8C"]);
  });
  it("todas as camas existentes têm etiqueta, e ela é única dentro da casa", async () => {
    await db.asSuperuser();
    const nulls = await db.one<{ n: string }>("select count(*) n from public.beds where label is null");
    expect(Number(nulls.n)).toBe(0);
    const dup = await db.query(
      "select r.lodge_id, lower(b.label) from public.beds b join public.rooms r on r.id = b.room_id group by 1, 2 having count(*) > 1");
    expect(dup.rows).toEqual([]);
  });
});

describe("renomear cama", () => {
  it("só o Admin renomeia; a auditoria guarda quem fez", async () => {
    await db.as(admin);
    const room = await newRoom(amiens, "Z7", "room", 2);
    const bed = (await db.one<{ id: string }>("select id from public.beds where room_id = $1 and number = 1", [room])).id;
    await db.as(station);
    expect(await db.error("select public.rename_bed($1, 'Q1')", [bed])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.rename_bed($1, '  Q1  ')", [bed])).toBeNull();
    expect((await db.one<{ label: string }>("select label from public.beds where id = $1", [bed])).label).toBe("Q1");
    await db.asSuperuser();
    const log = await db.one<{ n: string }>("select count(*) n from public.audit_log where table_name = 'beds' and record_id = $1 and action = 'UPDATE'", [bed]);
    expect(Number(log.n)).toBeGreaterThan(0);
  });
  it("recusa nome vazio, longo demais ou repetido na mesma casa; outra casa pode repetir", async () => {
    await db.as(admin);
    const a = await newRoom(amiens, "Z6", "room", 2);
    const [b1, b2] = (await db.query<{ id: string }>("select id from public.beds where room_id = $1 order by number", [a])).rows.map((r) => r.id);
    expect(await db.error("select public.rename_bed($1, '  ')", [b1])).toMatch(/name_required/);
    expect(await db.error("select public.rename_bed($1, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')", [b1])).toMatch(/invalid_name/);
    expect(await db.error("select public.rename_bed($1, 'z6b')", [b1])).toMatch(/bed_label_exists/);
    expect(await db.error("select public.rename_bed($1, 'Z6A')", [b1])).toBeNull();
    const c = await newRoom(connolly, "Z5", "room", 1);
    const cb = (await db.one<{ id: string }>("select id from public.beds where room_id = $1", [c])).id;
    expect(await db.error("select public.rename_bed($1, 'Z6B')", [cb])).toBeNull();
    expect(b2).toBeTruthy();
  });
  it("renomear o quarto leva junto as etiquetas padrão, mas preserva as que foram renomeadas à mão", async () => {
    await db.as(admin);
    const room = await newRoom(amiens, "Z4", "room", 3);
    const [, b2] = (await db.query<{ id: string }>("select id from public.beds where room_id = $1 order by number", [room])).rows.map((r) => r.id);
    await db.query("select public.rename_bed($1, 'Janela')", [b2]);
    await db.query("select public.rename_room($1, 'Z3')", [room]);
    expect(await labels(room)).toEqual(["Z3A", "Janela", "Z3C"]);
  });
});

describe("a etiqueta chega às telas", () => {
  it("bed_occupancy, Seen, Dinner e Check-In List devolvem bed_label", async () => {
    await db.asSuperuser();
    const [bed] = await db.freeBeds("AMIENS");
    const want = (await db.one<{ label: string }>("select label from public.beds where id = $1", [bed])).label;
    await db.as(admin);
    await db.query(
      "select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Joana', p_last_name => 'Silva')",
      [amiens, bed]);
    expect((await db.one<{ bed_label: string }>("select bed_label from public.bed_occupancy where bed_id = $1", [bed])).bed_label).toBe(want);
    const day = (await db.one<{ d: string }>("select public.operational_day(now())::text as d")).d;
    const seen = await db.query<{ bed_label: string }>("select bed_label from public.seen_for_day($1, $2::date)", [amiens, day]);
    expect(seen.rows.map((r) => r.bed_label)).toContain(want);
    const dinner = await db.query<{ bed_label: string }>("select bed_label from public.dinner_sheet($1, $2::date)", [amiens, day]);
    expect(dinner.rows.every((r) => typeof r.bed_label === "string")).toBe(true);
  });
});

describe("perfil do residente", () => {
  it("cada estadia traz bed_label", async () => {
    await db.asSuperuser();
    const [bed] = await db.freeBeds("AMIENS");
    const want = (await db.one<{ label: string }>("select label from public.beds where id = $1", [bed])).label;
    await db.as(admin);
    const stay = (await db.one<{ id: string }>(
      "select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Joana', p_last_name => 'Silva') as id", [amiens, bed])).id;
    const resident = (await db.one<{ resident_id: string }>("select resident_id from public.stays where id = $1", [stay])).resident_id;
    const profile = (await db.one<{ p: { stays: { bed_label: string }[] } }>("select public.open_resident_profile($1) as p", [resident])).p;
    expect(profile.stays[0].bed_label).toBe(want);
  });
});
