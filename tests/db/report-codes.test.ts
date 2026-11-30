// Código de report: AMS/CNL + AAMMDD (calendário, Dublin) + 3 dígitos na ordem do dia, por casa.
// Recebem código: notas, Warning, manutenção, cancelar cama, Out, retirar Out, desativar Final Warning, geladeira fora da faixa.
// Não recebem: Welfare Check, abrir/encerrar turno, lavanderia, vínculo de entrega.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let manager: Actor;
let stationA: Actor;
let stationC: Actor;
let amiens: string;
let connolly: string;

const CODE = /^(AMS|CNL)\d{6}\d{3}$/;

beforeEach(async () => {
  db = await Db.open();
  manager = await db.createStaff("manager", "Gestão");
  stationA = await db.createStaff("station", "Amiens Reception");
  stationC = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  amiens = await db.lodgeId("AMIENS");
  connolly = await db.lodgeId("CONNOLLY");
});
afterEach(async () => {
  await db.close();
});

const today = async () => {
  await db.asSuperuser();
  return (await db.one<{ d: string }>("select to_char(now() at time zone 'Europe/Dublin', 'YYMMDD') as d")).d;
};
async function note(actor: Actor, lodge: string, body: string, tags: string[] = []) {
  await db.as(actor);
  const id = (await db.one<{ id: string }>("select public.add_handover_note($1, $2, null, '[]'::jsonb, null, null, $3::uuid[]) as id", [lodge, body, tags])).id;
  await db.asSuperuser();
  return { id, code: (await db.one<{ c: string }>("select report_code as c from public.handover_entries where id = $1", [id])).c };
}
async function admit(lodge: "AMIENS" | "CONNOLLY", name: string) {
  const [bed] = await db.freeBeds(lodge);
  await db.as(manager);
  const stay = (
    await db.one<{ id: string }>(
      "select public.admit_resident(p_pass_id => 'T' || substr(md5(random()::text), 1, 10), p_lodge => $1, p_bed => $2, p_first_name => $3, p_last_name => 'Teste', p_admitted_at => now() - interval '3 days') as id",
      [lodge === "AMIENS" ? amiens : connolly, bed, name],
    )
  ).id;
  await db.asSuperuser();
  return { stay, resident: (await db.one<{ r: string }>("select resident_id as r from public.stays where id = $1", [stay])).r };
}
const entryOf = async (id: string) => {
  await db.asSuperuser();
  return db.one<{ id: string; kind: string; report_code: string | null; status: string; body: string; lodge_id: string }>(
    "select id, kind, report_code, status, body, lodge_id from public.handover_entries where id = $1", [id]);
};

describe("leitura direta do código pelo app (permissão por coluna)", () => {
  it("usuário logado lê report_code em handover_entries, também embutido a partir de warnings", async () => {
    const n = await note(stationA, amiens, "nota para ler o código");
    await db.as(stationA);
    const row = await db.one<{ report_code: string }>("select report_code from public.handover_entries where id = $1", [n.id]);
    expect(row.report_code).toBe(n.code);
    const { stay } = await admit("AMIENS", "Leitor");
    await db.as(stationA);
    await db.query("select public.record_warning($1, 'warning', 'x')", [stay]);
    const w = await db.one<{ code: string }>("select (select report_code from public.handover_entries e where e.id = w.handover_entry_id) as code from public.warnings w order by w.issued_at desc limit 1");
    expect(w.code).toMatch(CODE);
  });
});

describe("registros antigos sem código", () => {
  it("Warning anterior ao recurso (entrada sem código) não vira ponto de atenção", async () => {
    const { stay } = await admit("AMIENS", "Antigo");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'antigo') as id", [stay])).id;
    await db.asSuperuser();
    await db.query("alter table public.handover_entries disable trigger handover_report_code_immutable");
    await db.query("update public.handover_entries set report_code = null where id = (select handover_entry_id from public.warnings where id = $1)", [w]);
    await db.query("alter table public.handover_entries enable trigger handover_report_code_immutable");
    await db.as(manager);
    const a = (await db.one<{ a: { unconfirmed_warnings: unknown[] } }>("select public.attention_items($1) as a", [amiens])).a;
    expect(a.unconfirmed_warnings).toEqual([]);
  });
});

describe("prefixo da casa", () => {
  it("Amiens = AMS e Connolly = CNL; só 3 letras maiúsculas e únicas", async () => {
    await db.asSuperuser();
    const rows = await db.query<{ code: string; report_prefix: string }>("select code, report_prefix from public.lodges where code in ('AMIENS','CONNOLLY') order by code");
    expect(rows.rows).toEqual([{ code: "AMIENS", report_prefix: "AMS" }, { code: "CONNOLLY", report_prefix: "CNL" }]);
    expect(await db.error("update public.lodges set report_prefix = 'ab' where code = 'AMIENS'")).toBeTruthy();
    expect(await db.error("update public.lodges set report_prefix = 'AMSS' where code = 'AMIENS'")).toBeTruthy();
    expect(await db.error("update public.lodges set report_prefix = 'CNL' where code = 'AMIENS'")).toBeTruthy();
  });
  it("só Admin altera o prefixo; vale só para códigos novos; minúsculas viram maiúsculas", async () => {
    const before = await note(stationA, amiens, "antes");
    await db.as(stationA);
    expect(await db.error("select public.set_lodge_report_prefix($1, 'XYZ')", [amiens])).toMatch(/not_authorised/);
    await db.as(manager);
    expect(await db.error("select public.set_lodge_report_prefix($1, 'CNL')", [amiens])).toMatch(/prefix_taken/);
    expect(await db.error("select public.set_lodge_report_prefix($1, 'A1B')", [amiens])).toMatch(/invalid_prefix/);
    await db.query("select public.set_lodge_report_prefix($1, 'amx')", [amiens]);
    const after = await note(stationA, amiens, "depois");
    expect(before.code).toMatch(/^AMS/);
    expect(after.code).toMatch(/^AMX\d{9}$/);
    expect((await entryOf(before.id)).report_code).toBe(before.code); // o antigo nunca é renumerado
  });
});

describe("geração do código", () => {
  it("formato prefixo + AAMMDD (calendário de Dublin) + 3 dígitos; sequência por casa", async () => {
    const d = await today();
    const a1 = await note(stationA, amiens, "um");
    const a2 = await note(stationA, amiens, "dois");
    const c1 = await note(stationC, connolly, "um connolly");
    expect(a1.code).toBe(`AMS${d}001`);
    expect(a2.code).toBe(`AMS${d}002`);
    expect(c1.code).toBe(`CNL${d}001`);
    for (const c of [a1.code, a2.code, c1.code]) expect(c).toMatch(CODE);
  });
  it("sem lacunas na ordem e sem repetição em 60 notas seguidas", async () => {
    const codes: string[] = [];
    for (let i = 0; i < 60; i++) codes.push((await note(stationA, amiens, `nota ${i}`)).code);
    expect(new Set(codes).size).toBe(60);
    expect(codes.map((c) => Number(c.slice(-3)))).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });
  it("o dia seguinte começa de novo em 001 (contador por casa e por dia)", async () => {
    await db.asSuperuser();
    await db.query("insert into public.report_counters (lodge_id, day, last_seq) values ($1, (now() at time zone 'Europe/Dublin')::date - 1, 417)", [amiens]);
    const n = await note(stationA, amiens, "hoje");
    expect(n.code.slice(-3)).toBe("001");
  });
  it("estourar 999 no dia recusa com report_limit_reached e nada é gravado", async () => {
    await db.asSuperuser();
    await db.query("insert into public.report_counters (lodge_id, day, last_seq) values ($1, (now() at time zone 'Europe/Dublin')::date, 999)", [amiens]);
    await db.as(stationA);
    expect(await db.error("select public.add_handover_note($1, 'sem número', null, '[]'::jsonb, null, null, '{}'::uuid[])", [amiens])).toMatch(/report_limit_reached/);
    await db.asSuperuser();
    expect((await db.one("select count(*)::int as n from public.handover_entries where body = 'sem número'")).n).toBe(0);
  });
  it("só os tipos certos recebem código: nota sim; Welfare Check, turno e lavanderia não", async () => {
    const n = await note(stationA, amiens, "nota");
    expect(n.code).toMatch(CODE);
    await db.asSuperuser();
    const kinds = await db.query<{ kind: string; n: number }>("select kind, count(*) filter (where report_code is not null)::int as n from public.handover_entries group by kind");
    for (const k of kinds.rows) if (["round", "shift", "laundry"].includes(k.kind)) expect(k.n).toBe(0);
  });
  it("o código é imutável; corrigir e anular mantêm o código; o número de nota anulada não é reaproveitado", async () => {
    const n = await note(stationA, amiens, "original");
    await db.asSuperuser();
    expect(await db.error("update public.handover_entries set report_code = 'AMS000000999' where id = $1", [n.id])).toMatch(/report_code_immutable/);
    await db.as(stationA);
    await db.query("select public.correct_handover_note($1, 'corrigida', '[]'::jsonb)", [n.id]);
    expect((await entryOf(n.id)).report_code).toBe(n.code);
    await db.query("select public.void_handover_note($1, 'erro de lançamento')", [n.id]);
    expect((await entryOf(n.id)).report_code).toBe(n.code);
    const next = await note(stationA, amiens, "seguinte");
    expect(Number(next.code.slice(-3))).toBe(Number(n.code.slice(-3)) + 1);
  });
});

describe("busca por código e relatórios recentes", () => {
  it("report_by_code acha o fato (sem diferenciar maiúsculas) e a conta da casa não vê a outra casa", async () => {
    const n = await note(stationC, connolly, "fato em Connolly");
    await db.as(manager);
    const r = await db.one<{ r: { entry_id: string; lodge_id: string; operational_day: string; status: string } }>("select public.report_by_code($1) as r", [` ${n.code.toLowerCase()} `]);
    expect(r.r.entry_id).toBe(n.id);
    expect(r.r.lodge_id).toBe(connolly);
    await db.as(stationA);
    expect((await db.one("select public.report_by_code($1) as r", [n.code])).r).toBeNull();
    expect((await db.one("select public.report_by_code('XXX') as r")).r).toBeNull();
  });
  it("recent_reports: só da casa, sem anulados, só dentro da janela (7 dias) e com código", async () => {
    const ok = await note(stationA, amiens, "recente");
    const voided = await note(stationA, amiens, "anulada");
    const other = await note(stationC, connolly, "outra casa");
    const old = await note(stationA, amiens, "antiga");
    await db.as(stationA);
    await db.query("select public.void_handover_note($1, 'engano')", [voided.id]);
    await db.asSuperuser();
    await db.query("update public.handover_entries set created_at = now() - interval '8 days' where id = $1", [old.id]);
    await db.as(stationA);
    const rows = await db.query<{ id: string }>("select id from public.recent_reports($1)", [amiens]);
    const ids = rows.rows.map((r) => r.id);
    expect(ids).toContain(ok.id);
    for (const bad of [voided.id, other.id, old.id]) expect(ids).not.toContain(bad);
  });
  it("a janela é configurável (reports.reuse_window_days) e valida 1 a 60", async () => {
    const old = await note(stationA, amiens, "de 8 dias");
    await db.asSuperuser();
    await db.query("update public.handover_entries set created_at = now() - interval '8 days' where id = $1", [old.id]);
    await db.as(manager);
    await db.query("select public.set_system_parameter('reports.reuse_window_days', '10'::jsonb)");
    await db.as(stationA);
    expect((await db.query("select id from public.recent_reports($1) where id = $2", [amiens, old.id])).rowCount).toBe(1);
    await db.as(manager);
    for (const bad of ["0", "61", "2.5", "\"7\"", "true"]) expect(await db.error("select public.set_system_parameter('reports.reuse_window_days', $1::jsonb)", [bad])).toMatch(/invalid_parameter/);
  });
});

describe("Warning", () => {
  it("cria a entrada do Handover com código e fica 'não confirmado' até redigitar o código", async () => {
    const { stay } = await admit("AMIENS", "Declan");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'barulho') as id", [stay])).id;
    const info = (await db.one<{ r: { report_code: string; entry_id: string; confirmed: boolean; needs_confirmation: boolean } }>("select public.warning_report($1) as r", [w])).r;
    expect(info.report_code).toMatch(CODE);
    expect(info.confirmed).toBe(false);
    expect(info.needs_confirmation).toBe(true);
    expect(await db.error("select public.confirm_warning_code($1, 'AMS000000000')", [w])).toMatch(/code_mismatch/);
    await db.query("select public.confirm_warning_code($1, $2)", [w, `  ${info.report_code.toLowerCase()} `]);
    const after = (await db.one<{ r: { confirmed: boolean } }>("select public.warning_report($1) as r", [w])).r;
    expect(after.confirmed).toBe(true);
    await db.asSuperuser();
    const row = await db.one<{ code_confirmed_by: string }>("select code_confirmed_by from public.warnings where id = $1", [w]);
    expect(row.code_confirmed_by).toBe(stationA.staffId);
  });
  it("com a opção de redigitar desligada, nasce confirmado", async () => {
    const { stay } = await admit("AMIENS", "Declan");
    await db.as(manager);
    await db.query("select public.set_system_parameter('warnings.require_code_retype', 'false'::jsonb)");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'x') as id", [stay])).id;
    const info = (await db.one<{ r: { confirmed: boolean; needs_confirmation: boolean } }>("select public.warning_report($1) as r", [w])).r;
    expect(info).toMatchObject({ confirmed: true, needs_confirmation: false });
    await db.as(manager);
    expect(await db.error("select public.set_system_parameter('warnings.require_code_retype', '1'::jsonb)")).toMatch(/invalid_parameter/);
  });
  it("usar um report que já existe: liga ao fato em vez de criar outra entrada (sem duplicar)", async () => {
    const { stay, resident } = await admit("AMIENS", "Declan");
    const existing = await note(stationA, amiens, "Incidente no corredor");
    await db.asSuperuser();
    const before = (await db.one("select count(*)::int as n from public.handover_entries")).n;
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'ref. incidente', $2) as id", [stay, existing.id])).id;
    await db.asSuperuser();
    expect((await db.one("select count(*)::int as n from public.handover_entries")).n).toBe(before);
    const row = await db.one<{ handover_entry_id: string }>("select handover_entry_id from public.warnings where id = $1", [w]);
    expect(row.handover_entry_id).toBe(existing.id);
    expect((await db.one("select count(*)::int as n from public.handover_mentions where entry_id = $1 and resident_id = $2", [existing.id, resident])).n).toBe(1);
  });
  it("report existente inválido é recusado: outra casa, anulado, fora da janela ou inexistente", async () => {
    const { stay } = await admit("AMIENS", "Declan");
    const other = await note(stationC, connolly, "outra casa");
    const voided = await note(stationA, amiens, "anulada");
    const old = await note(stationA, amiens, "antiga");
    await db.as(stationA);
    await db.query("select public.void_handover_note($1, 'engano')", [voided.id]);
    await db.asSuperuser();
    await db.query("update public.handover_entries set created_at = now() - interval '9 days' where id = $1", [old.id]);
    await db.as(stationA);
    for (const bad of [other.id, voided.id, old.id, "00000000-0000-0000-0000-000000000000"]) {
      expect(await db.error("select public.record_warning($1, 'warning', 'x', $2)", [stay, bad])).toMatch(/invalid_report/);
    }
  });
  it("Final Warning: desativar gera a própria entrada com código que cita o original", async () => {
    const { stay } = await admit("AMIENS", "Declan");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'final_warning', 'grave') as id", [stay])).id;
    const orig = (await db.one<{ r: { report_code: string } }>("select public.warning_report($1) as r", [w])).r.report_code;
    await db.as(manager);
    const r = (await db.one<{ r: { report_code: string; original_code: string; entry_id: string } }>("select public.deactivate_final_warning($1, 'situação resolvida') as r", [w])).r;
    expect(r.report_code).toMatch(CODE);
    expect(r.original_code).toBe(orig);
    expect((await entryOf(r.entry_id)).body).toContain(orig);
    expect((await entryOf(r.entry_id)).kind).toBe("fw_deactivated");
    await db.as(manager);
    expect(await db.error("select public.deactivate_final_warning($1, 'de novo')", [w])).toMatch(/warning_not_active/);
  });
});

describe("cancelar cama, saída e retirada", () => {
  it("cancelar cama exige motivo e gera entrada com código; efetivar e retirar também geram", async () => {
    const { stay, resident } = await admit("AMIENS", "Declan");
    await db.as(stationA);
    expect(await db.error("select public.decide_out($1, '   ')", [stay])).toMatch(/reason_required/);
    const c = (await db.one<{ r: { report_code: string; entry_id: string } }>("select public.decide_out($1, 'quebrou as regras') as r", [stay])).r;
    expect(c.report_code).toMatch(CODE);
    const e = await entryOf(c.entry_id);
    expect(e.kind).toBe("bed_cancel");
    expect(e.body).toContain("quebrou as regras");
    expect((await db.one("select count(*)::int as n from public.handover_mentions where entry_id = $1 and resident_id = $2", [c.entry_id, resident])).n).toBe(1);
    await db.as(stationA);
    const w = (await db.one<{ r: { report_code: string; entry_id: string } }>("select public.withdraw_out($1) as r", [stay])).r;
    expect((await entryOf(w.entry_id)).kind).toBe("out_withdrawn");
    await db.as(stationA);
    await db.query("select public.decide_out($1, 'de novo')", [stay]);
    await db.as(manager);
    const o = (await db.one<{ r: { report_code: string; entry_id: string } }>("select public.effect_out($1, now()) as r", [stay])).r;
    expect((await entryOf(o.entry_id)).kind).toBe("bed_out");
    expect(new Set([c.report_code, w.report_code, o.report_code]).size).toBe(3);
  });
  it("sem permissão ou estadia errada: nada é gravado e o contador não anda", async () => {
    const { stay } = await admit("CONNOLLY", "Declan");
    await db.as(stationA); // conta de Amiens tentando cancelar cama de Connolly
    expect(await db.error("select public.decide_out($1, 'x')", [stay])).toMatch(/not_authorised|stay_not_active/);
    await db.asSuperuser();
    expect((await db.one("select count(*)::int as n from public.handover_entries where kind = 'bed_cancel'")).n).toBe(0);
  });
});

describe("manutenção e geladeira", () => {
  it("chamado de manutenção: código na resposta, na entrada e na notificação, sem entrada duplicada", async () => {
    await db.as(stationA);
    const r = (await db.one<{ r: { entry_id: string; report_code: string } }>("select public.create_maintenance($1, 'Room 4', 'lâmpada', 'urgent', gen_random_uuid()) as r", [amiens])).r;
    expect(r.report_code).toMatch(CODE);
    expect((await entryOf(r.entry_id)).report_code).toBe(r.report_code);
    await db.asSuperuser();
    const n = await db.one<{ payload: { report_code: string } }>("select payload from public.notifications where kind = 'maintenance_opened'");
    expect(n.payload.report_code).toBe(r.report_code);
    expect((await db.one("select count(*)::int as n from public.handover_entries where kind = 'maintenance'")).n).toBe(1);
  });
  it("geladeira fora da faixa: uma entrada com código por leitura e ponto de atenção até voltar à faixa", async () => {
    await db.asSuperuser();
    const fridge = (await db.one<{ id: string }>("select id from public.fridges where lodge_id = $1 and active limit 1", [amiens])).id;
    await db.as(stationA);
    const r1 = (await db.one<{ id: string }>("select public.record_fridge_reading($1, 9.5, 'porta aberta') as id", [fridge])).id;
    const r2 = (await db.one<{ id: string }>("select public.record_fridge_reading($1, 3.0, null) as id", [fridge])).id;
    await db.asSuperuser();
    const a = await db.one<{ alert_status: string | null; handover_entry_id: string | null }>("select alert_status, handover_entry_id from public.fridge_readings where id = $1", [r1]);
    expect(a.handover_entry_id).toBeTruthy();
    expect((await entryOf(a.handover_entry_id!)).kind).toBe("fridge_alert");
    expect((await entryOf(a.handover_entry_id!)).report_code).toMatch(CODE);
    expect(a.alert_status).toBe("handled"); // a leitura seguinte, dentro da faixa, resolveu
    const b = await db.one<{ alert_status: string | null; handover_entry_id: string | null }>("select alert_status, handover_entry_id from public.fridge_readings where id = $1", [r2]);
    expect(b).toEqual({ alert_status: null, handover_entry_id: null });
  });
  it("ponto de atenção aberto aparece em attention_items e fecha manualmente com uma nota", async () => {
    await db.asSuperuser();
    const fridge = (await db.one<{ id: string }>("select id from public.fridges where lodge_id = $1 and active limit 1", [amiens])).id;
    await db.as(stationA);
    const r = (await db.one<{ id: string }>("select public.record_fridge_reading($1, 12, null) as id", [fridge])).id;
    await db.as(manager);
    let items: { fridge_alerts: { reading_id: string; report_code: string }[]; unconfirmed_warnings: unknown[] } = (await db.one<{ r: { fridge_alerts: { reading_id: string; report_code: string }[]; unconfirmed_warnings: unknown[] } }>("select public.attention_items($1) as r", [amiens])).r;
    expect(items.fridge_alerts.map((x) => x.reading_id)).toEqual([r]);
    expect(items.fridge_alerts[0].report_code).toMatch(CODE);
    expect(await db.error("select public.handle_fridge_alert($1, '  ')", [r])).toMatch(/note_required/);
    await db.query("select public.handle_fridge_alert($1, 'técnico chamado, compressor trocado')", [r]);
    items = (await db.one<{ r: typeof items }>("select public.attention_items($1) as r", [amiens])).r;
    expect(items.fridge_alerts).toEqual([]);
  });
  it("Warning não confirmado aparece em attention_items até a confirmação", async () => {
    const { stay } = await admit("AMIENS", "Declan");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'x') as id", [stay])).id;
    const code = (await db.one<{ r: { report_code: string } }>("select public.warning_report($1) as r", [w])).r.report_code;
    await db.as(manager);
    let items: { unconfirmed_warnings: { warning_id: string }[] } = (await db.one<{ r: { unconfirmed_warnings: { warning_id: string }[] } }>("select public.attention_items($1) as r", [amiens])).r;
    expect(items.unconfirmed_warnings.map((x) => x.warning_id)).toEqual([w]);
    await db.as(stationA);
    await db.query("select public.confirm_warning_code($1, $2)", [w, code]);
    await db.as(manager);
    items = (await db.one<{ r: typeof items }>("select public.attention_items($1) as r", [amiens])).r;
    expect(items.unconfirmed_warnings).toEqual([]);
  });
});

describe("notificações carregam o código", () => {
  it("tag do Handover e Warning levam report_code no payload", async () => {
    await db.asSuperuser();
    const tag = (await db.one<{ id: string }>("select id from public.handover_tags where code = 'incident'")).id;
    const n = await note(stationA, amiens, "incidente", [tag]);
    await db.asSuperuser();
    const t = await db.one<{ payload: { report_code: string } }>("select payload from public.notifications where kind = 'handover_tag'");
    expect(t.payload.report_code).toBe(n.code);
    const { stay } = await admit("AMIENS", "Declan");
    await db.as(stationA);
    const w = (await db.one<{ id: string }>("select public.record_warning($1, 'warning', 'x') as id", [stay])).id;
    const code = (await db.one<{ r: { report_code: string } }>("select public.warning_report($1) as r", [w])).r.report_code;
    await db.asSuperuser();
    const p = await db.one<{ payload: { report_code: string } }>("select payload from public.notifications where kind = 'warning_recorded'");
    expect(p.payload.report_code).toBe(code);
  });
});
