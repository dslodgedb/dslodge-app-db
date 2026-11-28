// Testes em massa do código de report: 520 chamadas por função, cada uma conferindo formato, unicidade e sequência.
// Rodar: npm run test:mass (PRs que mexem no banco e rotina noturna). Fora do `npm test` por demorar mais.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "../db/helpers";

const N = 520;
const CODE = /^[A-Z]{3}\d{9}$/;
let db: Db;
let manager: Actor;
let station: Actor;
let amiens: string;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  station = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => {
  await db.close();
});

async function admit(name: string) {
  const [bed] = await db.freeBeds("AMIENS");
  await db.as(manager);
  const stay = (await db.one<{ id: string }>(
    "select public.admit_resident(p_pass_id => 'M' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => $3, p_last_name => 'Massa') as id",
    [amiens, bed, name])).id;
  return stay;
}

/** Confere: formato, unicidade, sequência 1..n do dia na casa e o tipo da entrada. */
async function expectSequence(codes: string[], kinds: string[]) {
  expect(codes.length).toBeGreaterThanOrEqual(N);
  for (const c of codes) expect(c).toMatch(CODE);
  expect(new Set(codes).size).toBe(codes.length);
  await db.asSuperuser();
  const rows = await db.query<{ report_code: string; kind: string }>(
    "select report_code, kind from public.handover_entries where report_code = any($1::text[]) order by report_code", [codes]);
  expect(rows.rows.length).toBe(codes.length);
  for (const r of rows.rows) expect(kinds).toContain(r.kind);
  const seqs = rows.rows.map((r) => Number(r.report_code.slice(9))).sort((a, b) => a - b);
  expect(seqs[0]).toBe(1);
  for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBe(seqs[i - 1] + 1);
}

describe("massa: 520 chamadas por função", () => {
  it("notas", async () => {
    const codes: string[] = [];
    for (let i = 0; i < N; i++) {
      await db.as(station);
      const id = (await db.one<{ id: string }>("select public.add_handover_note($1, $2, null, '[]'::jsonb, null, null, '{}'::uuid[]) as id", [amiens, `nota ${i}`])).id;
      await db.asSuperuser();
      codes.push((await db.one<{ c: string }>("select report_code as c from public.handover_entries where id = $1", [id])).c);
    }
    await expectSequence(codes, ["note"]);
  }, 600_000);

  it("Warning (metade confirmada) e código do report", async () => {
    await db.asSuperuser();
    const stay = await admit("Massa1");
    const codes: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < N; i++) {
      await db.as(station);
      const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', $2) as id", [stay, `w${i}`])).id;
      const rep = (await db.one<{ r: { report_code: string } }>("select public.warning_report($1) as r", [w])).r.report_code;
      codes.push(rep);
      if (i % 2 === 0) await db.query("select public.confirm_warning_code($1, $2)", [w, rep]);
      last = rep;
    }
    expect(last).toMatch(CODE);
    await expectSequence(codes, ["warning"]);
  }, 600_000);

  it("manutenção", async () => {
    const codes: string[] = [];
    for (let i = 0; i < N; i++) {
      await db.as(station);
      const r = (await db.one<{ r: { report_code: string } }>("select public.create_maintenance($1, $2, 'avaria', $3, gen_random_uuid()) as r", [amiens, `Room ${i}`, ["urgent", "normal", "low"][i % 3]])).r;
      codes.push(r.report_code);
    }
    await expectSequence(codes, ["maintenance"]);
  }, 600_000);

  it("cancelar cama e retirar (520 códigos)", async () => {
    await db.asSuperuser();
    const stay = await admit("Massa2");
    const codes: string[] = [];
    for (let i = 0; i < N / 2; i++) {
      await db.as(station);
      codes.push((await db.one<{ r: { report_code: string } }>("select public.decide_out($1, $2) as r", [stay, `motivo ${i}`])).r.report_code);
      await db.as(station);
      codes.push((await db.one<{ r: { report_code: string } }>("select public.withdraw_out($1) as r", [stay])).r.report_code);
    }
    await expectSequence(codes, ["bed_cancel", "out_withdrawn"]);
  }, 600_000);

  it("saída efetivada (admitir, cancelar, efetivar)", async () => {
    const codes: string[] = [];
    for (let i = 0; i < N / 2; i++) {
      await db.asSuperuser();
      const stay = await admit(`Massa${i}`);
      await db.as(station);
      codes.push((await db.one<{ r: { report_code: string } }>("select public.decide_out($1, 'x') as r", [stay])).r.report_code);
      await db.as(manager);
      codes.push((await db.one<{ r: { report_code: string } }>("select public.effect_out($1, now()) as r", [stay])).r.report_code);
    }
    await expectSequence(codes, ["bed_cancel", "bed_out"]);
  }, 900_000);

  it("Final Warning e desativação", async () => {
    await db.asSuperuser();
    const stay = await admit("Massa3");
    const codes: string[] = [];
    for (let i = 0; i < N / 2; i++) {
      await db.as(station);
      const w = (await db.one<{ id: string }>("select public.record_warning($1, 'final_warning', $2) as id", [stay, `fw${i}`])).id;
      codes.push((await db.one<{ r: { report_code: string } }>("select public.warning_report($1) as r", [w])).r.report_code);
      await db.as(manager);
      codes.push((await db.one<{ r: { report_code: string } }>("select public.deactivate_final_warning($1, 'resolvido') as r", [w])).r.report_code);
    }
    await expectSequence(codes, ["warning", "fw_deactivated"]);
  }, 900_000);

  it("leituras de geladeira fora da faixa", async () => {
    await db.asSuperuser();
    const fridge = (await db.one<{ id: string }>("select id from public.fridges where lodge_id = $1 and active limit 1", [amiens])).id;
    const codes: string[] = [];
    for (let i = 0; i < N; i++) {
      await db.as(station);
      const id = (await db.one<{ id: string }>("select public.record_fridge_reading($1, $2, null) as id", [fridge, 9 + (i % 5)])).id;
      await db.asSuperuser();
      codes.push((await db.one<{ c: string }>("select e.report_code as c from public.fridge_readings fr join public.handover_entries e on e.id = fr.handover_entry_id where fr.id = $1", [id])).c);
    }
    await expectSequence(codes, ["fridge_alert"]);
  }, 600_000);

  it("limite de 999 por dia e imutabilidade", async () => {
    const codes: string[] = [];
    for (let i = 0; i < 999; i++) {
      await db.as(station);
      const id = (await db.one<{ id: string }>("select public.add_handover_note($1, $2, null, '[]'::jsonb, null, null, '{}'::uuid[]) as id", [amiens, `n${i}`])).id;
      if (i === 998) codes.push(id);
    }
    await db.as(station);
    expect(await db.error("select public.add_handover_note($1, 'mais uma', null, '[]'::jsonb, null, null, '{}'::uuid[])", [amiens])).toMatch(/report_limit_reached/);
    await db.asSuperuser();
    expect(await db.error("update public.handover_entries set report_code = 'AMS000000001' where id = $1", [codes[0]])).toMatch(/report_code_immutable/);
  }, 900_000);
});
