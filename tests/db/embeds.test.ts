// Toda consulta do app com tabelas embutidas (ex.: warnings → handover_entries) precisa apontar para UMA relação:
// com duas chaves estrangeiras entre as tabelas o Supabase recusa a consulta ("more than one relationship") e a tela fica vazia.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db } from "./helpers";

let db: Db;
type Fk = { from_t: string; to_t: string; name: string; cols: string[] };
let fks: Fk[] = [];

beforeAll(async () => {
  db = await Db.open();
  await db.asSuperuser();
  fks = (await db.query<{ from_t: string; to_t: string; name: string; cols: string[] }>(`
    select ct.relname as from_t, rt.relname as to_t, con.conname as name,
           array(select a.attname::text from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any (con.conkey)) as cols
    from pg_constraint con join pg_class ct on ct.oid = con.conrelid join pg_class rt on rt.oid = con.confrelid
    join pg_namespace n on n.oid = ct.relnamespace where con.contype = 'f' and n.nspname = 'public'`)).rows;
});
afterAll(async () => { await db.close(); });

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}
function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++; else if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
/** Lista os embutidos de um select (recursivo): { parent, table, hint } */
function embeds(parent: string, sel: string): { parent: string; table: string; hint?: string }[] {
  const out: { parent: string; table: string; hint?: string }[] = [];
  for (const raw of splitTop(sel)) {
    const m = raw.trim().match(/^(?:[A-Za-z0-9_]+:)?([A-Za-z0-9_]+)(?:!([A-Za-z0-9_]+))?\(([\s\S]*)\)$/);
    if (!m) continue;
    const hint = m[2] === "inner" ? undefined : m[2];
    out.push({ parent, table: m[1], hint }, ...embeds(m[1], m[3]));
  }
  return out;
}

describe("consultas com tabelas embutidas", () => {
  it("cada embutido tem uma só relação possível (ou usa !dica)", () => {
    const re = /\.from\("([a-z_]+)"\)\s*\.select\(\s*(["'`])([\s\S]*?)\2/g;
    const problems: string[] = [];
    let checked = 0;
    for (const f of files("src")) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(re)) {
        for (const e of embeds(m[1], m[3])) {
          checked++;
          const rel = fks.filter((k) => (k.from_t === e.parent && k.to_t === e.table) || (k.from_t === e.table && k.to_t === e.parent));
          if (e.hint) { if (!rel.some((k) => k.name === e.hint || k.cols.includes(e.hint!))) problems.push(`${f}: ${e.parent}→${e.table} usa a dica "${e.hint}" que não existe`); continue; }
          if (rel.length === 0) problems.push(`${f}: ${e.parent}→${e.table} sem relação`);
          if (rel.length > 1) problems.push(`${f}: ${e.parent}→${e.table} ambíguo (${rel.map((k) => k.name).join(", ")})`);
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(8);
    expect(problems).toEqual([]);
  });
});
