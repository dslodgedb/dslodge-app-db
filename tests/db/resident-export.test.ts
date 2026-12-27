// Direito de acesso (GDPR): só a gestão exporta os dados de um morador, tudo dele e nada de outro, e a exportação fica registrada.
import { afterEach, beforeEach, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";
let db: Db, manager: Actor, station: Actor, mine: string, other: string;
beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Nome Do Gestor");
  station = await db.createStaff("station", "Amiens Reception");
  const lodge = await db.lodgeId("AMIENS");
  const beds = await db.freeBeds("AMIENS", 2);
  await db.as(manager);
  const admit = async (bed: string, name: string, pass: string) => {
    await db.query("select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => $3, p_last_name => 'Test', p_pass_id => $4)", [lodge, bed, name, pass]);
    return (await db.one<{ id: string }>("select id from public.residents where pass_id = $1", [pass])).id;
  };
  mine = await admit(beds[0], "Alvo", "EXP-0001");
  other = await admit(beds[1], "Vizinho", "EXP-0002");
});
afterEach(async () => { await db.close(); });
const sql = "select public.export_resident_data($1) as d";

it("traz os dados do morador e a estadia, sem o vizinho nem o nome da equipe, e registra", async () => {
  await db.as(manager);
  const { d } = await db.one<{ d: { resident: { pass_id: string }[]; stays: unknown[] } }>(sql, [mine]);
  expect(d.resident[0].pass_id).toBe("EXP-0001");
  expect(d.stays).toHaveLength(1);
  expect(JSON.stringify(d)).not.toMatch(/Vizinho|EXP-0002|Nome Do Gestor/);
  expect(JSON.stringify(d)).not.toContain(other);
  await db.asSuperuser();
  expect((await db.query("select 1 from public.access_log where resident_id = $1 and context = 'export'", [mine])).rows).toHaveLength(1);
});
it("conta da casa e gestão sem a segunda etapa não exportam; morador inexistente dá erro", async () => {
  await db.as(station);
  expect(await db.error(sql, [mine])).toMatch(/not_authorised/);
  await db.as({ ...manager, session: "password" } as Actor);
  expect(await db.error(sql, [mine])).toMatch(/not_authorised/);
  await db.as(manager);
  expect(await db.error(sql, ["00000000-0000-0000-0000-000000000000"])).toMatch(/resident_not_found/);
});
