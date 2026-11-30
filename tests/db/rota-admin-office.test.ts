// Admin (manager/owner/developer) pode assumir turnos Day/Night (função office); Cleaner continua só na limpeza.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor;
let amiens: string;
const start = "2026-12-01 07:00+00";
const end = "2026-12-01 19:00+00";

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => {
  await db.close();
});

describe("turnos Day/Night para Admin", () => {
  it.each(["manager", "owner", "developer"])("%s pode ocupar um turno office", async (role) => {
    const who = await db.createStaff(role, `Admin ${role}`);
    await db.as(admin);
    const id = (await db.one<{ id: string }>("select public.save_rota_shift(null, $1, $2, 'office', $3::timestamptz, $4::timestamptz) as id", [who.staffId, amiens, start, end])).id;
    expect(id).toBeTruthy();
  });
  it("Cleaner continua sem poder ocupar office e Porter sem poder fazer limpeza", async () => {
    const cleaner = await db.createStaff("cleaner", "Limpeza");
    const porter = await db.createStaff("porter", "Porteiro");
    await db.as(admin);
    expect(await db.error("select public.save_rota_shift(null, $1, $2, 'office', $3::timestamptz, $4::timestamptz)", [cleaner.staffId, amiens, start, end])).toMatch(/role_not_allowed/);
    expect(await db.error("select public.save_rota_shift(null, $1, $2, 'cleaner', $3::timestamptz, $4::timestamptz)", [porter.staffId, amiens, start, end])).toMatch(/role_not_allowed/);
  });
  it("Float segue igual: Admin só como Manager não entra (owner/developer recusados)", async () => {
    const owner = await db.createStaff("owner", "Dono");
    await db.as(admin);
    expect(await db.error("select public.save_rota_shift(null, $1, null, 'float', $2::timestamptz, $3::timestamptz)", [owner.staffId, start, end])).toMatch(/role_not_allowed/);
  });
});
