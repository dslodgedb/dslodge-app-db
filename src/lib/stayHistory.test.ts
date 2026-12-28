// Uma troca de cama é a mesma estadia; readmissão é outra. A linha do tempo não repete nem antecipa fatos.
import { describe, expect, it } from "vitest";
import { buildTimeline, groupStays, lengthOfStay, type BedStay, type ProfileEntry, type ProfileWarning } from "./stayHistory";

const stay = (id: string, label: string, from: string, to: string | null, prev: string | null, over: Partial<BedStay> = {}): BedStay => ({
  id, lodge_id: "a", bed_label: label, admitted_at: from, ended_at: to, status: to ? "ended" : "active", end_reason: to ? "transfer" : null, out_reason: null, transfer_from_stay_id: prev, ...over,
});
const rowan = [stay("s2", "1A", "2026-12-14T12:00:00Z", null, "s1"), stay("s1", "3B", "2026-09-25T12:00:00Z", "2026-12-14T12:00:00Z", null)];
const old = stay("s0", "5A", "2025-03-01T12:00:00Z", "2025-04-01T12:00:00Z", null, { end_reason: "out", out_reason: "Moving out" });

describe("groupStays", () => {
  it("troca de cama é uma estadia com duas camas", () => {
    const [e, ...rest] = groupStays(rowan);
    expect(rest).toEqual([]);
    expect(e).toMatchObject({ since: "2026-09-25T12:00:00Z", bedSince: "2026-12-14T12:00:00Z", endedAt: null, current: true });
    expect(e.beds.map((b) => b.bed_label)).toEqual(["1A", "3B"]);
  });
  it("readmissão é uma segunda estadia, a mais nova primeiro", () => {
    const list = groupStays([old, ...rowan]);
    expect(list.map((e) => e.current)).toEqual([true, false]);
    expect(list[1]).toMatchObject({ endedAt: "2025-04-01T12:00:00Z" });
  });
  it("cama anterior que não veio na consulta não derruba a tela", () => expect(groupStays([rowan[0]])).toMatchObject([{ since: "2026-12-14T12:00:00Z", current: true }]));
  it("sem estadias", () => expect(groupStays([])).toEqual([]));
});

describe("lengthOfStay", () => {
  it("94 dias, passando pela mudança de horário", () => expect(lengthOfStay("2026-09-25T12:00:00Z", "2026-12-28T18:51:00Z")).toBe(94));
  it("conta dias de Dublin: 23:30 e 00:30 são dias diferentes", () => expect(lengthOfStay("2026-09-25T22:30:00Z", "2026-09-25T23:30:00Z")).toBe(1));
});

describe("buildTimeline", () => {
  const entry = (id: string, at: string, code: string | null, kind = "note"): ProfileEntry => ({ id, kind, body: `body ${id}`, occurred_at: at, status: "active", lodge_id: "a", report_code: code });
  const warning = (id: string, at: string, entryId: string | null): ProfileWarning => ({ id, type: "warning", note: "Noise", issued_at: at, active: true, stay_id: "s1", handover_entry_id: entryId });
  const input = {
    entries: [entry("e2", "2026-12-20T10:00:00Z", "AMS261220001"), entry("e1", "2026-11-10T10:00:00Z", "AMS261110002", "warning")],
    warnings: [warning("w1", "2026-11-10T10:00:05Z", "e1"), warning("w0", "2026-10-05T10:00:00Z", null)],
    episodes: groupStays(rowan), hasMore: false,
  };
  it("ordena do mais recente ao mais antigo, com entrada e troca de cama", () =>
    expect(buildTimeline(input).map((x) => x.type)).toEqual(["handover", "bed", "warning", "warning", "admitted"]));
  it("Warning com registro próprio no Handover aparece uma vez", () => {
    const list = buildTimeline(input);
    expect(list.filter((x) => x.code === "AMS261110002")).toHaveLength(1);
    expect(list.filter((x) => x.type === "warning")).toHaveLength(2);
  });
  it("Warning ligado a uma nota já existente aparece, e a nota também", () => {
    const list = buildTimeline({ ...input, warnings: [{ ...warning("w2", "2026-12-20T10:01:00Z", "e2"), type: "final_warning" }] });
    expect(list.filter((x) => x.type === "warning" && x.warningType === "final_warning")).toHaveLength(1);
    expect(list.filter((x) => x.type === "handover")).toHaveLength(1);
  });
  it("o registro de um Final Warning diz que é Final", () => {
    const list = buildTimeline({ ...input, warnings: [{ ...warning("w1", "2026-11-10T10:00:05Z", "e1"), type: "final_warning" }] });
    expect(list.find((x) => x.code === "AMS261110002")?.warningType).toBe("final_warning");
  });
  it("havendo mais páginas, nada mais antigo que o último registro carregado aparece", () =>
    expect(buildTimeline({ ...input, hasMore: true }).map((x) => x.at)).toEqual(["2026-12-20T10:00:00Z", "2026-12-14T12:00:00Z", "2026-11-10T10:00:00Z"]));
  it("saída aparece como fim da estadia", () => expect(buildTimeline({ entries: [], warnings: [], episodes: groupStays([old]), hasMore: false }).map((x) => x.type)).toEqual(["ended", "admitted"]));
});
