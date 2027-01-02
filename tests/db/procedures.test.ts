// Procedures: cada conta vê só o material da sua função, na tabela e nos arquivos; ninguém grava pela API.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db, station: Actor, manager: Actor, owner: Actor, developer: Actor;
const add = (audience: string, code: string, language = "en", extra = "") =>
  `insert into public.procedures (audience, code, language, kind, position, title, path, bytes${extra ? ", active" : ""})
   values ('${audience}', '${code}', '${language}', 'video', 1, '${code}', '${audience}/${language}/${code}.mp4', 1${extra})`;

beforeEach(async () => {
  db = await Db.open();
  [station, manager, owner, developer] = [await db.createStaff("station", "Casa"), await db.createStaff("manager", "Gestão"), await db.createStaff("owner", "Dono"), await db.createStaff("developer", "Dev")];
  await db.asSuperuser();
  await db.query("delete from public.procedures");
  for (const [a, c] of [["porter", "P01"], ["manager", "M01"], ["owner", "O01"]]) await db.query(add(a, c));
});
afterEach(async () => { await db.close(); });

const codes = async (actor: Actor) => { await db.as(actor); return (await db.query<{ code: string }>("select code from public.procedures order by code")).rows.map((r) => r.code); };

describe("catálogo", () => {
  it("a conta da casa vê só o material dos Porters", async () => expect(await codes(station)).toEqual(["P01"]));
  it("o Manager vê Porters e Manager", async () => expect(await codes(manager)).toEqual(["M01", "P01"]));
  it("o Owner e o Developer veem tudo", async () => { expect(await codes(owner)).toEqual(["M01", "O01", "P01"]); expect(await codes(developer)).toEqual(["M01", "O01", "P01"]); });
  it("gestão sem a segunda etapa vê só o dos Porters", async () => {
    expect(await codes({ ...manager, session: "password" })).toEqual(["P01"]);
    expect(await codes({ ...owner, session: "password" })).toEqual(["P01"]);
  });
  it("sem login, e com conta desativada, não lê nada", async () => {
    await db.asSuperuser();
    await db.query("update public.staff set active = false where id = $1", [station.staffId]);
    expect(await codes(station)).toEqual([]);
    await db.asSuperuser();
    await db.query("set local role anon");
    expect(await db.error("select * from public.procedures")).toMatch(/permission denied/);
    expect(await db.error("select public.can_view_procedures('porter')")).toMatch(/permission denied/);
  });
  it.each(["insert into public.procedures (audience, code, language, kind, position, title, path, bytes) values ('porter','X','en','video',1,'X','x',1)", "update public.procedures set title = 'X'", "delete from public.procedures"])("ninguém grava pela API: %s", async (sql) => {
    for (const a of [station, manager, owner]) { await db.as(a); expect(await db.error(sql)).toMatch(/permission denied/); }
  });
  it("polonês só existe para os Porters", async () => {
    expect(await db.error(add("manager", "M02", "pl"))).toMatch(/check constraint/);
    expect(await db.error(add("porter", "P02", "pl"))).toBeNull();
  });
  it("item retirado some da lista, e o mesmo código não repete no idioma", async () => {
    await db.query(add("porter", "P03", "en", ", false"));
    expect(await codes(station)).toEqual(["P01"]);
    await db.asSuperuser();
    expect(await db.error(add("porter", "P01").replace("P01.mp4", "outro.mp4"))).toMatch(/duplicate key/);
  });
  it("público desconhecido ou vazio é negado até para o Owner", async () => {
    await db.as(owner);
    expect(await db.one("select public.can_view_procedures('x') a, public.can_view_procedures(null) b")).toEqual({ a: false, b: false });
  });
});

describe("arquivos", () => {
  const names = async (actor: Actor) => { await db.as(actor); return (await db.query<{ name: string }>("select name from storage.objects order by name")).rows.map((r) => r.name); };
  beforeEach(async () => {
    await db.asSuperuser();
    await db.query(`create schema storage; grant usage on schema storage to authenticated, anon;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security; grant all on storage.objects to authenticated, anon;
      create function storage.foldername(name text) returns text[] language sql as $f$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $f$; grant execute on function storage.foldername(text) to public;`);
    const sql = readFileSync("supabase/migrations/20270105000069_procedures.sql", "utf8");
    await db.query(sql.slice(sql.indexOf("-- storage:start"), sql.indexOf("-- storage:end")));
    await db.query(`insert into storage.objects values ('procedures','porter/en/P01.mp4'),('procedures','manager/en/M01.mp4'),('procedures','owner/en/O01.mp4'),('procedures','solto.mp4'),('procedures','other/en/x.mp4'),('outro','porter/en/P01.mp4')`);
  });
  it("o bucket é privado, com limite de 50 MB e só os tipos do módulo", async () =>
    expect(await db.one("select public, file_size_limit::int l, allowed_mime_types t from storage.buckets where id = 'procedures'")).toEqual({ public: false, l: 52428800, t: ["video/mp4", "application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"] }));
  it("cada conta abre só os arquivos da sua função", async () => {
    expect(await names(station)).toEqual(["porter/en/P01.mp4"]);
    expect(await names(manager)).toEqual(["manager/en/M01.mp4", "porter/en/P01.mp4"]);
    expect(await names(owner)).toEqual(["manager/en/M01.mp4", "owner/en/O01.mp4", "porter/en/P01.mp4"]);
  });
  it("sem login não lê, e ninguém envia, troca ou apaga", async () => {
    await db.asSuperuser(); await db.query("set local role anon");
    expect((await db.query("select 1 from storage.objects")).rows).toEqual([]);
    await db.as(owner);
    expect(await db.error("insert into storage.objects values ('procedures','porter/en/novo.mp4')")).toMatch(/row-level security/);
    expect((await db.query("update storage.objects set name = 'porter/en/z.mp4'")).rowCount).toBe(0);
    expect((await db.query("delete from storage.objects")).rowCount).toBe(0);
  });
});
