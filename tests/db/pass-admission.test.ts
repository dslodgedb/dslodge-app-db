// Admissão pelo print do PASS: ex-residente sem PASS ID é sugerido pelo nome, e o cadastro antigo recebe o que faltava.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let station: Actor, admin: Actor;
let amiens: string;

beforeEach(async () => {
  db = await Db.open();
  station = await db.createStaff("station", "Amiens Reception");
  admin = await db.createStaff("manager", "Gestão");
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => { await db.close(); });

type Row = { resident_id: string; first_name: string; last_house: string | null; last_ended_at: Date | null; blacklisted: boolean };
type Resident = { first_name: string; last_name: string; pass_id: string | null; date_of_birth: string | null };

/** Ex-residente como veio da carga do histórico. `leftDaysAgo` null = ainda com estadia aberta. */
async function former(first: string, last: string, o: { pass?: string; dob?: string; leftDaysAgo?: number | null } = {}) {
  const [bed] = await db.freeBeds("AMIENS");
  const { id } = await db.one<{ id: string }>("insert into public.residents (first_name, last_name, pass_id, date_of_birth) values ($1, $2, $3, $4) returning id", [first, last, o.pass ?? null, o.dob ?? null]);
  const left = o.leftDaysAgo === undefined ? 30 : o.leftDaysAgo;
  await db.query("insert into public.stays (resident_id, lodge_id, bed_id, admitted_at, status, ended_at, end_reason) values ($1, $2, $3, now() - interval '90 days', $4, now() - make_interval(days => $5), $6)",
    [id, amiens, bed, left === null ? "active" : "ended", left, left === null ? null : "out"]);
  return id;
}
const find = async (first: string, last: string, dob: string | null = null) => (await db.query<Row>("select * from public.find_possible_former($1, $2, $3)", [first, last, dob])).rows;
const person = async (id: string) => { await db.asSuperuser(); return db.one<Resident>("select first_name, last_name, pass_id, date_of_birth::text from public.residents where id = $1", [id]); };
const readmit = (bed: string, id: string, pass: string | null, dob: string | null) =>
  db.error("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3, p_pass_id => $4, p_date_of_birth => $5)", [amiens, bed, id, pass, dob]);

describe("find_possible_former", () => {
  it("acha sem contar acento, maiúscula, apóstrofo, hífen nem espaço; sobrenome diferente não", async () => {
    const id = await former("Seán", "O'Brien");
    await former("Anne-Marie", "De Burca");
    await db.as(station);
    for (const last of ["OBRIEN", "O’Brien", "o brien"]) expect((await find(" sean ", last)).map((r) => r.resident_id)).toEqual([id]);
    expect(await find("Anne Marie", "DeBurca")).toHaveLength(1);
    expect(await find("Sean", "Byrne")).toEqual([]);
  });
  it("não devolve quem tem PASS ID nem quem ainda é residente", async () => {
    await former("Rowan", "Ellis", { pass: "900555" });
    await former("Rowan", "Ellis", { leftDaysAgo: null });
    await db.as(station);
    expect(await find("Rowan", "Ellis")).toEqual([]);
  });
  it("nascimentos diferentes ficam fora; com um deles vazio a pessoa é sugerida", async () => {
    await former("Rowan", "Ellis", { dob: "1986-05-08" });
    await db.as(station);
    expect(await find("Rowan", "Ellis", "1990-01-01")).toEqual([]);
    expect(await find("Rowan", "Ellis", "1986-05-08")).toHaveLength(1);
    expect(await find("Rowan", "Ellis")).toHaveLength(1);
  });
  it("vários candidatos: a saída mais recente primeiro, com a casa", async () => {
    const old = await former("Rowan", "Ellis", { leftDaysAgo: 60 });
    const recent = await former("Rowan", "Ellis", { leftDaysAgo: 5 });
    await db.as(station);
    const rows = await find("Rowan", "Ellis");
    expect(rows.map((r) => r.resident_id)).toEqual([recent, old]);
    expect(rows[0].last_house).toBe("Amiens St.");
    expect(rows[0].last_ended_at).not.toBeNull();
  });
  it("diz quem está na Blacklist ativa", async () => {
    const id = await former("Rowan", "Ellis", { leftDaysAgo: null });
    await db.as(admin);
    await db.query("select public.decide_out((select id from public.stays where resident_id = $1), 'Threats', true)", [id]);
    await db.as(station);
    expect((await find("Rowan", "Ellis")).map((r) => r.blacklisted)).toEqual([true]);
    await db.asSuperuser();
    await db.query("update public.resident_blacklist set starts_at = now() - interval '7 months', valid_until = now() - interval '1 day' where resident_id = $1", [id]);
    await db.as(station);
    expect((await find("Rowan", "Ellis")).map((r) => r.blacklisted)).toEqual([false]);
  });
  it("sem nome ou sobrenome não busca; só conta ativa pode perguntar", async () => {
    await former("Rowan", "");
    await former("Rowan", "Ellis");
    await db.as(station);
    expect(await find("Rowan", " ")).toEqual([]);
    expect(await find("", "Ellis")).toEqual([]);
    expect(await find("-", "'")).toEqual([]);
    await db.asSuperuser();
    await db.query("update public.staff set active = false where id = $1", [station.staffId]);
    await db.as(station);
    expect(await find("Rowan", "Ellis")).toEqual([]);
    await db.asSuperuser();
    expect((await db.one<{ ok: boolean }>("select has_function_privilege('anon', 'public.find_possible_former(text, text, date)', 'execute') ok")).ok).toBe(false);
  });
});

describe("admit_resident com cadastro antigo", () => {
  it("completa PASS ID e nascimento vazios, na mesma pessoa, com registro no audit", async () => {
    const id = await former("Rowan", "Ellis");
    const [bed] = await db.freeBeds("AMIENS");
    const before = (await db.one<{ n: number }>("select count(*)::int n from public.residents")).n;
    await db.as(station);
    expect(await readmit(bed, id, " 900123 ", "1986-05-08")).toBeNull();
    expect(await person(id)).toEqual({ first_name: "Rowan", last_name: "Ellis", pass_id: "900123", date_of_birth: "1986-05-08" });
    expect((await db.one<{ n: number }>("select count(*)::int n from public.residents")).n).toBe(before);
    expect((await db.one<{ n: number }>("select count(*)::int n from public.stays where resident_id = $1 and status = 'active'", [id])).n).toBe(1);
    expect((await db.one<{ n: number }>("select count(*)::int n from public.audit_log where table_name = 'residents' and record_id = $1::text and action ilike 'update'", [id])).n).toBe(1);
  });
  it("dado já preenchido nunca é trocado", async () => {
    const id = await former("Rowan", "Ellis", { pass: "900555", dob: "1986-05-08" });
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(station);
    expect(await readmit(bed, id, "900123", "1990-01-01")).toBeNull();
    expect(await person(id)).toMatchObject({ pass_id: "900555", date_of_birth: "1986-05-08" });
  });
  it("PASS ID de outra pessoa recusa tudo", async () => {
    await former("Other", "Person", { pass: "900123" });
    const id = await former("Rowan", "Ellis");
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(station);
    expect(await readmit(bed, id, "900123", "1986-05-08")).toMatch(/pass_id_exists/);
    expect(await person(id)).toMatchObject({ pass_id: null, date_of_birth: null });
    expect((await db.one<{ n: number }>("select count(*)::int n from public.stays where resident_id = $1 and status <> 'ended'", [id])).n).toBe(0);
  });
  it("só com o id, como no Readmit, nada do cadastro muda", async () => {
    const id = await former("Rowan", "Ellis");
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(station);
    expect(await readmit(bed, id, null, null)).toBeNull();
    expect(await person(id)).toMatchObject({ pass_id: null, date_of_birth: null });
  });
});
