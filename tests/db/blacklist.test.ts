// Cancel Bed passa a ser definitivo (sem "Out" nem retirada) e ganha o Blacklist: 6 meses sem voltar, sem validação do Admin,
// com alerta vermelho (report e admissão) e aviso à gestão (notificação + pop-up com o link do report).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db, type Actor } from "./helpers";

let db: Db;
let admin: Actor, owner: Actor, station: Actor, connolly: Actor;
let amiens: string;
beforeEach(async () => {
  db = await Db.open();
  admin = await db.createStaff("manager", "Gestão");
  owner = await db.createStaff("owner", "Dono");
  station = await db.createStaff("station", "Amiens Reception");
  connolly = await db.createStaff("station", "Connolly Reception", { home: "CONNOLLY" });
  amiens = await db.lodgeId("AMIENS");
});
afterEach(async () => { await db.close(); });

let n = 0;
async function admit(bed: string, name = "Pat") {
  await db.as(admin);
  const r = await db.one<{ id: string }>("select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => $3, p_pass_id => $4, p_admitted_at => now() - interval '5 days') as id", [amiens, bed, name, `BL-${++n}-${Math.random().toString(36).slice(2, 7)}`]);
  await db.asSuperuser();
  const s = await db.one<{ resident_id: string }>("select resident_id from public.stays where id = $1", [r.id]);
  return { stay: r.id, resident: s.resident_id };
}
type Res = { entry_id: string; report_code: string };
const cancel = async (who: Actor, stay: string, reason = "Reservation cancelled", blacklist?: boolean) => {
  await db.as(who);
  return (await db.one<{ r: Res }>(blacklist === undefined ? "select public.decide_out($1, $2) as r" : "select public.decide_out($1, $2, $3) as r", blacklist === undefined ? [stay, reason] : [stay, reason, blacklist])).r;
};
const entry = async (id: string) => { await db.asSuperuser(); return db.one<{ kind: string; body: string; status: string }>("select kind, body, status from public.handover_entries where id = $1", [id]); };

describe("Cancel Bed é definitivo", () => {
  it("encerra a estadia na hora, libera a cama e gera o report laranja (bed_cancel); sem Out nem retirada", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Leaving");
    const r = await cancel(station, a.stay);
    expect(r.report_code).toMatch(/^AMS\d{6}\d{3}$/);
    expect(await entry(r.entry_id)).toMatchObject({ kind: "bed_cancel", status: "active" });
    await db.asSuperuser();
    expect(await db.one("select status::text, end_reason::text, out_reason, ended_by from public.stays where id = $1", [a.stay])).toMatchObject({ status: "ended", end_reason: "out", out_reason: "Reservation cancelled", ended_by: station.staffId });
    expect((await db.one<{ n: number }>("select count(*)::int n from public.bed_occupancy where bed_id = $1 and stay_id is not null", [bed])).n).toBe(0);
    expect(await db.error("select public.effect_out($1)", [a.stay])).toMatch(/does not exist/);
    expect(await db.error("select public.withdraw_out($1)", [a.stay])).toMatch(/does not exist/);
  });
  it("sem motivo não cancela; estadia já encerrada não cancela de novo; a cama liberada recebe outro residente", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Leaving");
    await db.as(station);
    expect(await db.error("select public.decide_out($1, '  ')", [a.stay])).toMatch(/reason_required/);
    await cancel(station, a.stay);
    await db.as(station);
    expect(await db.error("select public.decide_out($1, 'again')", [a.stay])).toMatch(/stay_not_active/);
    expect(await db.error("select public.admit_resident(p_lodge => $1, p_bed => $2, p_first_name => 'Newcomer', p_pass_id => 'BL-NEW1')", [amiens, bed])).toBeNull();
  });
  it("sem Blacklist: nenhum registro de bloqueio e nenhuma notificação", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Leaving");
    await cancel(station, a.stay);
    await db.asSuperuser();
    expect((await db.one<{ n: number }>("select count(*)::int n from public.resident_blacklist where resident_id = $1", [a.resident])).n).toBe(0);
    expect((await db.one<{ n: number }>("select count(*)::int n from public.notifications where kind = 'blacklist_recorded' and resident_id = $1", [a.resident])).n).toBe(0);
    await db.as(admin);
    expect(await db.query("select * from public.active_blacklist($1)", [a.resident]).then((x) => x.rowCount)).toBe(0);
  });
  it("a casa da outra conta não cancela a cama de quem é daqui", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Leaving");
    await db.as(connolly);
    expect(await db.error("select public.decide_out($1, 'x')", [a.stay])).toMatch(/not_authorised|stay_not_active/);
  });
});

describe("Blacklist", () => {
  it("o cancelamento com Blacklist encerra a estadia, cria o report vermelho e bloqueia por 6 meses — sem validação do Admin", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Barred");
    const r = await cancel(station, a.stay, "Threats to staff", true);
    expect(await entry(r.entry_id)).toMatchObject({ kind: "bed_blacklist", body: "Blacklisted: Barred — Threats to staff" });
    await db.asSuperuser();
    expect(await db.one("select status::text from public.stays where id = $1", [a.stay])).toMatchObject({ status: "ended" });
    const b = await db.one<{ months: number; created_by: string; entry_id: string }>(
      "select round(extract(epoch from (valid_until - starts_at)) / 86400 / 30.4)::int months, created_by, entry_id from public.resident_blacklist where resident_id = $1", [a.resident]);
    expect(b).toMatchObject({ months: 6, created_by: station.staffId, entry_id: r.entry_id });
  });
  it("só a gestão e as contas de casa enxergam o bloqueio ativo, em qualquer casa (alerta na admissão)", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Barred");
    const r = await cancel(station, a.stay, "Violence", true);
    for (const who of [connolly, station, admin]) {
      await db.as(who);
      const rows = (await db.query<{ report_code: string; valid_until: string; reason: string }>("select report_code, valid_until, reason from public.active_blacklist($1)", [a.resident])).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ report_code: r.report_code, reason: "Violence" });
    }
    await db.as(station);
    expect((await db.query("select * from public.active_blacklist()")).rowCount).toBe(1);
  });
  it("a tabela não aceita escrita nem leitura direta", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Barred");
    await cancel(station, a.stay, "Violence", true);
    await db.as(admin);
    expect(await db.error("select * from public.resident_blacklist")).toMatch(/permission denied/);
    expect(await db.error("delete from public.resident_blacklist")).toMatch(/permission denied/);
  });
  it("a gestão é avisada: notificação com o link do report; o Staff não recebe", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Barred");
    const r = await cancel(station, a.stay, "Violence", true);
    await db.as(owner);
    const rows = (await db.query<{ kind: string; read: boolean; payload: Record<string, string> }>("select kind, read, payload from public.my_notifications(50) where kind = 'blacklist_recorded'")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].read).toBe(false);
    expect(rows[0].payload).toMatchObject({ entry_id: r.entry_id, report_code: r.report_code, name: "Barred", resident_id: a.resident });
    await db.as(station);
    expect((await db.query("select * from public.my_notifications(50) where kind = 'blacklist_recorded'")).rowCount).toBe(0);
  });
  it("o aviso entra no push da gestão por padrão (chave blacklist)", async () => {
    await db.asSuperuser();
    expect((await db.one<{ k: string[] }>("select public.push_keys('blacklist_recorded', '{}'::jsonb) as k")).k).toEqual(["blacklist"]);
    expect((await db.one<{ d: boolean }>("select public.push_default('blacklist') as d")).d).toBe(true);
    await db.as(admin);
    const prefs = (await db.one<{ p: { key: string }[] }>("select public.my_push_prefs() as p")).p;
    expect(prefs.some((x) => x.key === "blacklist")).toBe(true);
  });
  it("não impede uma nova admissão (só alerta na tela) e mostra o bloqueio da pessoa readmitida", async () => {
    const [bed] = await db.freeBeds("AMIENS");
    const a = await admit(bed, "Barred");
    await cancel(station, a.stay, "Violence", true);
    await db.as(station);
    expect(await db.error("select public.admit_resident(p_lodge => $1, p_bed => $2, p_resident_id => $3)", [amiens, bed, a.resident])).toBeNull();
    expect((await db.query("select * from public.active_blacklist($1)", [a.resident])).rowCount).toBe(1);
  });
  it("anular o report do Blacklist retira o bloqueio (correção de engano); o bloqueio vence depois de 6 meses", async () => {
    const [b1, b2] = await db.freeBeds("AMIENS", 2);
    const a = await admit(b1, "Mistake");
    const c = await admit(b2, "Old");
    const r1 = await cancel(station, a.stay, "Wrong person", true);
    await cancel(station, c.stay, "Violence", true);
    await db.asSuperuser();
    await db.query("update public.resident_blacklist set valid_until = now() - interval '1 day' where resident_id = $1", [c.resident]);
    await db.as(admin);
    await db.query("select public.void_handover_note($1, 'Wrong resident')", [r1.entry_id]);
    expect((await db.query("select * from public.active_blacklist($1)", [a.resident])).rowCount).toBe(0);
    expect((await db.query("select * from public.active_blacklist($1)", [c.resident])).rowCount).toBe(0);
  });
  it("estadias que ficaram em 'out_pending' pelo fluxo antigo não existem mais depois da migração", async () => {
    await db.asSuperuser();
    expect((await db.one<{ n: number }>("select count(*)::int n from public.stays where status = 'out_pending'")).n).toBe(0);
  });
});

