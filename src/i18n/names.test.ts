import { describe, expect, it } from "vitest";
import enIE from "./en-IE";

const flat = (o: unknown, p = ""): Record<string, string> =>
  Object.entries(o as Record<string, unknown>).reduce((acc, [k, v]) => (typeof v === "string" ? { ...acc, [p + k]: v } : { ...acc, ...flat(v, p + k + ".") }), {} as Record<string, string>);
const m = flat(enIE);

describe("nomes: Check-In List (12:00, 18:00, 22:00) e Welfare Check (checks de 2 em 2 horas)", () => {
  it("a lista de presença dos horários fixos se chama Check-In List", () => {
    expect(m["nav.sheet"]).toBe("Check-In List");
    expect(m["sheet.title"]).toBe("Check-In List");
    expect(m["settings.sRoomCheck"]).toBe("Check-In List times");
    expect(m["today.openSheet"]).toBe("Open Check-In List");
  });
  it("os checks de 2 em 2 horas do Handover se chamam Welfare Check", () => {
    expect(m["handover.rounds"]).toBe("Welfare Checks every 2 hours");
    expect(m["handover.filterRounds"]).toBe("Welfare Checks");
    expect(m["handover.roundDone"]).toBe("Welfare Check Done");
    expect(m["settings.sRounds"]).toBe("Welfare Checks");
  });
  it("nenhum texto da lista de presença fala em Welfare Check", () => {
    const keys = ["nav.sheet", "sheet.title", "sheet.printTitle", "seen.eyebrow", "noShows.alertHint", "noShows.step1Hint", "noShows.step2Hint", "seen.source_check", "settings.sRoomCheck", "settings.newCheckTime", "settings.addCheckTime"];
    for (const k of keys) expect(m[k], k).not.toMatch(/Welfare/);
  });
});
