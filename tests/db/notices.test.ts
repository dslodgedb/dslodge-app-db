// Notice Board: só o Admin publica; todos leem (por casa); o autor aparece sempre como "Management" (quem fez fica no Audit).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor;
let owner: Actor;
let stationA: Actor;
let stationC: Actor;
let amiens: string;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  owner = await db.createStaff("owner", "Dono");
  stationA = await db.createStaff("station", "Amiens Reception");
  stationC = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => {
  await db.close();
});

const post = async (a: Actor, body: string, lodge: string | null = null, until: string | null = null) => {
  await db.as(a);
  return (await db.one<{ id: string }>("select public.post_notice($1, $2::uuid, $3::timestamptz) as id", [body, lodge, until])).id;
};
const visible = async (a: Actor) => {
  await db.as(a);
  return (await db.query<{ id: string; body: string }>("select id, body from public.notices order by created_at")).rows.map((r) => r.body);
};

describe("Notice Board", () => {
  it("o Admin publica e as duas contas de casa leem; a conta de casa não publica nem remove", async () => {
    const id = await post(manager, "Fire drill on Friday at 11:00.");
    expect(await visible(stationA)).toEqual(["Fire drill on Friday at 11:00."]);
    expect(await visible(stationC)).toEqual(["Fire drill on Friday at 11:00."]);
    await db.as(stationA);
    expect(await db.error("select public.post_notice('x', null, null)")).toMatch(/not_authorised/);
    expect(await db.error("select public.remove_notice($1)", [id])).toMatch(/not_authorised/);
  });
  it("aviso de uma casa só aparece para ela", async () => {
    await post(owner, "Amiens only: boiler service Monday.", amiens);
    expect(await visible(stationA)).toHaveLength(1);
    expect(await visible(stationC)).toHaveLength(0);
  });
  it("quem lê não vê o autor (coluna sem permissão); o Audit guarda quem publicou", async () => {
    const id = await post(manager, "Welcome, new colleagues.");
    await db.as(stationA);
    expect(await db.error("select created_by from public.notices")).toMatch(/permission denied/);
    await db.asSuperuser();
    const a = await db.one<{ actor_staff_id: string; action: string }>("select actor_staff_id, action from public.audit_log where table_name = 'notices' and record_id = $1", [id]);
    expect(a).toEqual({ actor_staff_id: manager.staffId, action: "INSERT" });
  });
  it("remover tira da lista e fica no Audit; vencido (expires_at) também some", async () => {
    const id = await post(manager, "Old news");
    await post(manager, "Short notice", null, new Date(Date.now() + 3_600_000).toISOString());
    await db.asSuperuser();
    await db.query("update public.notices set expires_at = now() - interval '1 minute' where body = 'Short notice'");
    await db.as(manager);
    await db.query("select public.remove_notice($1)", [id]);
    expect(await visible(stationA)).toEqual([]);
    await db.asSuperuser();
    expect((await db.one("select count(*)::int as n from public.audit_log where table_name = 'notices' and record_id = $1", [id])).n).toBe(2);
  });
  it("texto obrigatório, no máximo 1000 caracteres; casa inexistente é recusada", async () => {
    await db.as(manager);
    expect(await db.error("select public.post_notice('   ', null, null)")).toMatch(/body_required/);
    expect(await db.error("select public.post_notice(repeat('a', 1001), null, null)")).toMatch(/body_too_long/);
    expect(await db.error("select public.post_notice('x', gen_random_uuid(), null)")).toMatch(/lodge_not_found/);
  });
  it("o Admin edita o texto de um aviso", async () => {
    const id = await post(manager, "Meeting at 10");
    await db.as(manager);
    await db.query("select public.edit_notice($1, 'Meeting at 11')", [id]);
    expect(await visible(stationA)).toEqual(["Meeting at 11"]);
    await db.as(stationA);
    expect(await db.error("select public.edit_notice($1, 'x')", [id])).toMatch(/not_authorised/);
  });
});
