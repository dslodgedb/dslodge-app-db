// Linen Control: folha semanal por casa (Connolly quarta, Amiens sexta — configurável), um check por cama e item
// (Towel, Sheet, Pillowcase, Blanket), totais Received/Sent e fechamento só pelo Admin.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, officeA: Actor, officeC: Actor, station: Actor;
let amiens: string, connolly: string;

beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  officeA = await db.createStaff("porter", "Office Amiens");
  officeC = await db.createStaff("porter", "Office Connolly");
  station = await db.createStaff("station", "Amiens Reception");
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
  await db.as(officeA); await db.query("select public.assume_post('office', $1)", [amiens]);
  await db.as(officeC); await db.query("select public.assume_post('office', $1)", [connolly]);
});
afterEach(async () => { await db.close(); });

// 2026-12-02 é quarta-feira; 2026-12-04, sexta-feira.
const WED = "2026-12-02", FRI = "2026-12-04";
const open = async (a: Actor, lodge: string, day: string) => {
  await db.as(a);
  return (await db.one<{ id: string }>("select public.open_linen_week($1, $2::date) as id", [lodge, day])).id;
};
const sheet = async (week: string) =>
  (await db.query<{ linen_bed_id: string; bed_label: string; resident_id: string | null; marks: Record<string, { by: string; at: string }> }>(
    "select linen_bed_id, bed_label, resident_id, marks from public.linen_sheet($1)", [week])).rows;
const first = async (week: string) => (await sheet(week))[0].linen_bed_id;

describe("calendário por casa", () => {
  it("o padrão é Connolly na quarta e Amiens na sexta; só o Admin muda", async () => {
    await db.asSuperuser();
    const w = await db.query<{ code: string; linen_weekday: number }>("select code, linen_weekday from public.lodges order by code");
    expect(w.rows).toEqual([{ code: "AMIENS", linen_weekday: 5 }, { code: "CONNOLLY", linen_weekday: 3 }]);
    await db.as(officeA);
    expect(await db.error("select public.set_linen_weekday($1, 2)", [amiens])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.set_linen_weekday($1, 9)", [amiens])).toMatch(/invalid_parameter/);
    expect(await db.error("select public.set_linen_weekday($1, 2)", [amiens])).toBeNull();
  });
  it("a semana começa no dia configurado: data de outro dia é recusada", async () => {
    await db.as(officeC);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [connolly, FRI])).toMatch(/invalid_week/);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [connolly, WED])).toBeNull();
  });
  it("sem data, devolve a semana do último dia de troca até hoje", async () => {
    await db.as(officeC);
    const d = await db.one<{ d: string }>("select public.linen_week_start($1, $2::date)::text d", [connolly, "2026-12-08"]);
    expect(d.d).toBe("2026-12-02");
    const same = await db.one<{ d: string }>("select public.linen_week_start($1, $2::date)::text d", [connolly, WED]);
    expect(same.d).toBe(WED);
  });
});

describe("abrir a semana", () => {
  it("gera uma linha por cama ativa da casa, com a etiqueta e o residente do momento; é idempotente", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(admin);
    await db.query("select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Joana', p_last_name => 'Silva')", [amiens, bed]);
    const week = await open(officeA, amiens, FRI);
    const rows = await sheet(week);
    await db.asSuperuser();
    const beds = Number((await db.one<{ n: string }>("select count(*) n from public.bed_occupancy where lodge_id = $1", [amiens])).n);
    expect(rows).toHaveLength(beds);
    expect(rows.filter((r) => r.resident_id)).toHaveLength(1);
    expect(rows[0].bed_label).toMatch(/^\d+A$/);
    expect(await open(officeA, amiens, FRI)).toBe(week);
    expect(await sheet(week)).toHaveLength(beds);
  });
  it("reabrir depois de uma admissão acrescenta o residente novo nas camas sem marca", async () => {
    const week = await open(officeA, amiens, FRI);
    expect((await sheet(week)).filter((r) => r.resident_id)).toHaveLength(0);
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(admin);
    await db.query("select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Nuno')", [amiens, bed]);
    await open(officeA, amiens, FRI);
    expect((await sheet(week)).filter((r) => r.resident_id)).toHaveLength(1);
  });
  it("conta de outra casa não abre nem escreve; Float e Admin escrevem nas duas", async () => {
    await db.as(officeC);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [amiens, FRI])).toMatch(/not_authorised/);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [amiens, FRI])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [amiens, FRI])).toBeNull();
  });
  it("a conta da casa escreve na própria casa e não na outra", async () => {
    await db.as(station);
    expect(await db.error("select public.open_linen_week($1, $2::date)", [amiens, FRI])).toBeNull();
    expect(await db.error("select public.open_linen_week($1, $2::date)", [connolly, WED])).toMatch(/not_authorised/);
  });
});

describe("marcar itens", () => {
  it("marca e desmarca; guarda quem e quando; item inválido é recusado", async () => {
    const week = await open(officeA, amiens, FRI);
    const bed = await first(week);
    await db.as(officeA);
    expect(await db.error("select public.mark_linen($1, 'towel', true)", [bed])).toBeNull();
    expect(await db.error("select public.mark_linen($1, 'towel', true)", [bed])).toBeNull(); // repetir não duplica
    expect(await db.error("select public.mark_linen($1, 'hat', true)", [bed])).toMatch(/invalid_item/);
    let row = (await sheet(week)).find((r) => r.linen_bed_id === bed)!;
    expect(Object.keys(row.marks)).toEqual(["towel"]);
    expect(row.marks.towel.by).toBe("Office Amiens");
    expect(row.marks.towel.at).toBeTruthy();
    await db.query("select public.mark_linen($1, 'towel', false)", [bed]);
    row = (await sheet(week)).find((r) => r.linen_bed_id === bed)!;
    expect(row.marks).toEqual({});
  });
  it("a ordem dos itens é Towel, Sheet, Pillowcase, Blanket", async () => {
    await db.as(officeA);
    const { rows } = await db.query<{ items: string[] }>("select public.linen_items() items");
    expect(rows[0].items).toEqual(["towel", "sheet", "pillowcase", "blanket"]);
  });
  it("a auditoria registra a marcação", async () => {
    const week = await open(officeA, amiens, FRI);
    const bed = await first(week);
    await db.as(officeA);
    await db.query("select public.mark_linen($1, 'sheet', true)", [bed]);
    await db.asSuperuser();
    const n = await db.one<{ n: string }>("select count(*) n from public.audit_log where table_name = 'linen_marks' and action = 'INSERT'");
    expect(Number(n.n)).toBe(1);
  });
  it("escrita direta nas tabelas é recusada (só pelas funções)", async () => {
    const week = await open(officeA, amiens, FRI);
    const bed = await first(week);
    await db.as(officeA);
    expect(await db.error("insert into public.linen_marks (linen_bed_id, item, marked_by) values ($1, 'towel', public.current_staff_id())", [bed])).not.toBeNull();
    expect(await db.error("update public.linen_weeks set status = 'closed' where id = $1", [week])).not.toBeNull();
  });
});

describe("totais e balanço", () => {
  it("Distributed = soma dos checks; variação = Sent − Distributed; estoque = anterior + Received − Sent", async () => {
    const week = await open(officeA, amiens, FRI);
    const rows = await sheet(week);
    await db.as(officeA);
    for (const r of rows.slice(0, 3)) await db.query("select public.mark_linen($1, 'towel', true)", [r.linen_bed_id]);
    await db.query("select public.mark_linen($1, 'blanket', true)", [rows[0].linen_bed_id]);
    await db.query("select public.save_linen_totals($1, $2::jsonb, $3::jsonb)", [week, JSON.stringify({ towel: 10, sheet: 4 }), JSON.stringify({ towel: 2, sheet: 1 })]);
    const s = (await db.one<{ s: Record<string, Record<string, number>> }>("select public.linen_summary($1) s", [week])).s;
    expect(s.distributed).toEqual({ towel: 3, sheet: 0, pillowcase: 0, blanket: 1 });
    expect(s.received).toEqual({ towel: 10, sheet: 4, pillowcase: 0, blanket: 0 });
    expect(s.sent).toEqual({ towel: 2, sheet: 1, pillowcase: 0, blanket: 0 });
    expect(s.variance).toEqual({ towel: -1, sheet: 1, pillowcase: 0, blanket: -1 });
    expect(s.stock).toEqual({ towel: 8, sheet: 3, pillowcase: 0, blanket: 0 });
  });
  it("o estoque de fechamento vira o saldo de abertura da semana seguinte", async () => {
    const w1 = await open(officeA, amiens, FRI);
    await db.as(officeA);
    await db.query("select public.save_linen_totals($1, $2::jsonb, $3::jsonb)", [w1, JSON.stringify({ towel: 10 }), JSON.stringify({ towel: 4 })]);
    const w2 = await open(officeA, amiens, "2026-12-11");
    const s = (await db.one<{ s: Record<string, Record<string, number>> }>("select public.linen_summary($1) s", [w2])).s;
    expect(s.opening.towel).toBe(6);
    expect(s.stock.towel).toBe(6);
  });
  it("só o Admin ajusta o saldo de abertura; valores negativos ou absurdos são recusados", async () => {
    const week = await open(officeA, amiens, FRI);
    await db.as(officeA);
    expect(await db.error("select public.set_linen_opening($1, '{\"towel\": 5}'::jsonb)", [week])).toMatch(/not_authorised/);
    expect(await db.error("select public.save_linen_totals($1, '{\"towel\": -1}'::jsonb, '{}'::jsonb)", [week])).toMatch(/invalid_count/);
    expect(await db.error("select public.save_linen_totals($1, '{\"cap\": 1}'::jsonb, '{}'::jsonb)", [week])).toMatch(/invalid_item/);
    await db.as(admin);
    expect(await db.error("select public.set_linen_opening($1, '{\"towel\": 5}'::jsonb)", [week])).toBeNull();
    expect((await db.one<{ s: { opening: Record<string, number> } }>("select public.linen_summary($1) s", [week])).s.opening.towel).toBe(5);
  });
});

describe("fechamento", () => {
  it("só o Admin fecha; semana fechada não aceita marcas nem totais; o Admin reabre", async () => {
    const week = await open(officeA, amiens, FRI);
    const bed = await first(week);
    await db.as(officeA);
    expect(await db.error("select public.close_linen_week($1)", [week])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.close_linen_week($1)", [week])).toBeNull();
    await db.as(officeA);
    expect(await db.error("select public.mark_linen($1, 'towel', true)", [bed])).toMatch(/week_closed/);
    expect(await db.error("select public.save_linen_totals($1, '{}'::jsonb, '{}'::jsonb)", [week])).toMatch(/week_closed/);
    expect(await db.error("select public.reopen_linen_week($1)", [week])).toMatch(/not_authorised/);
    await db.as(admin);
    expect(await db.error("select public.reopen_linen_week($1)", [week])).toBeNull();
    await db.as(officeA);
    expect(await db.error("select public.mark_linen($1, 'towel', true)", [bed])).toBeNull();
  });
  it("a lista de semanas mostra o estado e quem fechou", async () => {
    const week = await open(officeA, amiens, FRI);
    await db.as(admin);
    await db.query("select public.close_linen_week($1)", [week]);
    const { rows } = await db.query<{ status: string; closed_by_name: string }>("select status, closed_by_name from public.linen_weeks_list($1)", [amiens]);
    expect(rows[0]).toEqual({ status: "closed", closed_by_name: "Gestão" });
  });
});

describe("perfil do residente (só leitura)", () => {
  it("devolve, por semana, os itens que o residente recebeu", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    await db.as(admin);
    const stay = (await db.one<{ id: string }>("select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Joana') as id", [amiens, bed])).id;
    const resident = (await db.one<{ resident_id: string }>("select resident_id from public.stays where id = $1", [stay])).resident_id;
    const week = await open(officeA, amiens, FRI);
    const row = (await sheet(week)).find((r) => r.resident_id === resident)!;
    await db.as(officeA);
    await db.query("select public.mark_linen($1, 'towel', true)", [row.linen_bed_id]);
    await db.query("select public.mark_linen($1, 'sheet', true)", [row.linen_bed_id]);
    const { rows } = await db.query<{ week_start: string; bed_label: string; items: string[] }>("select week_start::text, bed_label, items from public.linen_for_resident($1)", [resident]);
    expect(rows).toEqual([{ week_start: FRI, bed_label: row.bed_label, items: ["towel", "sheet"] }]);
  });
  it("conta de casa não vê o histórico de residente de outra casa", async () => {
    const [bed] = await db.freeBeds("CONNOLLY");
    await db.as(admin);
    const stay = (await db.one<{ id: string }>("select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => 'Nuno') as id", [connolly, bed])).id;
    const resident = (await db.one<{ resident_id: string }>("select resident_id from public.stays where id = $1", [stay])).resident_id;
    await db.as(station);
    expect(await db.error("select * from public.linen_for_resident($1)", [resident])).toMatch(/not_authorised/);
  });
});
