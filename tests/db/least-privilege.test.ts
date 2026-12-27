// Menor privilégio: colunas de identidade, login e autoria não são graváveis pela API; as das telas continuam.
import { afterEach, beforeEach, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";
let db: Db, manager: Actor;
beforeEach(async () => { db = await Db.open(); manager = await db.createStaff("manager", "Gestão"); await db.as(manager); });
afterEach(async () => { await db.close(); });
it.each([
  "update public.residents set is_demo = true", "update public.residents set created_by = null", "update public.residents set id = gen_random_uuid()",
  "insert into public.residents (first_name) values ('x')",
  "update public.staff set user_id = null", "update public.staff set created_at = now()", "update public.staff set deactivated_by = null",
])("recusa: %s", async (sql) => { expect(await db.error(sql)).toMatch(/permission denied/); });
it("a gestão ainda edita o cadastro da equipe e dos moradores", async () => {
  expect(await db.error("update public.staff set display_name = 'Novo', role = role, active = active, must_change_password = false")).toBeNull();
  expect(await db.error("update public.residents set first_name = first_name, notes = 'x'")).toBeNull();
});
it("a gestão cadastra uma pessoa como a função admin-users faz", async () => {
  expect(await db.error("insert into public.staff (user_id, full_name, display_name, email, role, locale, home_lodge_id, must_change_password) values (null, 'Pessoa Nova', null, null, 'porter', 'en-IE', null, false) returning id")).toBeNull();
});
