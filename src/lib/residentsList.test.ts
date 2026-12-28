// Lista de residentes: busca, filtros e totais. Sem dados de Warning, os totais são desconhecidos (nunca zero).
import { describe, expect, it } from "vitest";
import type { BedOccupancy } from "./types";
import { filterResidents, residentMatches, residentTotals, type WarningMap } from "./residentsList";

const bed = (label: string, first: string | null, over: Partial<BedOccupancy> = {}): BedOccupancy => {
  const [, apt, code] = /^(Apt)?(\d+)/.exec(label)!;
  return {
    lodge_id: "a", lodge_code: "AMIENS", room_id: `r${apt ?? ""}${code}`, room_kind: apt ? "apartment" : "room", room_code: code, room_sort: Number(code), bed_id: `b${label}`, bed_number: 1,
    bed_label: label, bed_status: "in_use", stay_id: first ? `s${label}` : null, stay_status: first ? "active" : null, admitted_at: null, resident_since: null,
    resident_id: first ? `p${label}` : null, first_name: first, last_name: first ? "Test" : null, date_of_birth: null, pass_id: null, ...over,
  };
};
const beds = [
  bed("2A", "Ari"), bed("4A", "José", { pass_id: "0012345" }), bed("4B", "Milo"), bed("4C", null), bed("10A", "Taylor"), bed("14A", "Casey"), bed("Apt4A", "Lee"),
  bed("1A", "Connor", { lodge_id: "c", room_id: "c1", bed_id: "c1A", stay_id: "sc1A" }),
];
const w: WarningMap = new Map([["s4A", { total: 2, final: true }], ["s4B", { total: 1, final: false }], ["s2A", { total: 1, final: false }]]);
const none = { lodge: "a", term: "", room: "", warnings: "" as const };
const labels = (list: BedOccupancy[]) => list.map((b) => b.bed_label);
const find = (term: string) => labels(beds.filter((b) => b.resident_id && b.lodge_id === "a" && residentMatches(b, term)));

describe("busca", () => {
  it.each([["4a", ["4A"]], ["room 4", ["4A", "4B"]], ["ROOM  4 ", ["4A", "4B"]], ["apt 4", ["Apt4A"]], ["jose", ["4A"]], ["José Test", ["4A"]], ["0012", ["4A"]], ["12345", ["4A"]], ["4", ["4A", "4B", "Apt4A"]], ["1", ["4A"]], ["zzz", []]])("%s → %j", (term, want) =>
    expect(find(term)).toEqual(want));
  it("Room 4 não acha o quarto 14", () => expect(find("Room 4")).not.toContain("14A"));
  it("busca vazia mostra todos", () => expect(find("  ")).toHaveLength(6));
});

describe("filtros", () => {
  it("mantém a ordem do mapa: 2A antes de 10A", () => expect(labels(filterResidents(beds, none, w))).toEqual(["2A", "4A", "4B", "10A", "14A", "Apt4A"]));
  it("não inclui cama livre nem a outra casa", () => expect(labels(filterResidents(beds, { ...none, lodge: "" }, w))).toHaveLength(7));
  it("quarto e Warnings se combinam", () => {
    expect(labels(filterResidents(beds, { ...none, room: "r4", warnings: "final" }, w))).toEqual(["4A"]);
    expect(labels(filterResidents(beds, { ...none, room: "r4", warnings: "any" }, w))).toEqual(["4A", "4B"]);
  });
  it("sem dados de Warning, o filtro não esconde ninguém", () => expect(filterResidents(beds, { ...none, warnings: "any" }, null)).toHaveLength(6));
});

describe("totais", () => {
  it("conta residentes, camas livres e Warnings da casa", () => expect(residentTotals(beds, "a", w)).toEqual({ current: 6, free: 1, withWarnings: 3, final: 1 }));
  it("as duas casas", () => expect(residentTotals(beds, "", w)).toMatchObject({ current: 7, free: 1 }));
  it("sem dados de Warning, os totais são desconhecidos, não zero", () => expect(residentTotals(beds, "a", null)).toEqual({ current: 6, free: 1, withWarnings: null, final: null }));
  it("Final Warning de estadia anterior ou da outra casa conta e entra no filtro", () => {
    const list = beds.map((b) => (b.bed_label === "10A" ? { ...b, final_warning: true } : b));
    expect(residentTotals(list, "a", w)).toMatchObject({ withWarnings: 4, final: 2 });
    expect(labels(filterResidents(list, { ...none, warnings: "final" }, w))).toEqual(["4A", "10A"]);
  });
  it("dados carregados e ninguém com Warning é zero confirmado", () => expect(residentTotals(beds, "a", new Map())).toMatchObject({ withWarnings: 0, final: 0 }));
});
