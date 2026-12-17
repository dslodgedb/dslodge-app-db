import { describe, expect, it } from "vitest";
import { reviewWindow } from "./seenReview";

// Dezembro: Dublin = UTC.
const at = (iso: string) => new Date(iso);

describe("janela de revisão do Seen (30 min antes do fim do turno)", () => {
  it("Day: de 18:30 até 19:00; Night: de 06:30 até 07:00", () => {
    expect(reviewWindow(at("2026-12-10T18:29:59Z"))).toBeNull();
    expect(reviewWindow(at("2026-12-10T18:30:00Z"))).toMatchObject({ shift: "day", day: "2026-12-10", endsAtLabel: "19:00" });
    expect(reviewWindow(at("2026-12-10T18:59:59Z"))).toMatchObject({ shift: "day" });
    expect(reviewWindow(at("2026-12-10T19:00:00Z"))).toBeNull();
    expect(reviewWindow(at("2026-12-11T06:30:00Z"))).toMatchObject({ shift: "night", day: "2026-12-10", endsAtLabel: "07:00" });
    expect(reviewWindow(at("2026-12-11T06:59:00Z"))).toMatchObject({ shift: "night", day: "2026-12-10" });
    expect(reviewWindow(at("2026-12-11T07:00:00Z"))).toBeNull();
  });
  it("fora da janela não abre (meio do dia e meio da noite)", () => {
    expect(reviewWindow(at("2026-12-10T12:00:00Z"))).toBeNull();
    expect(reviewWindow(at("2026-12-11T02:00:00Z"))).toBeNull();
  });
  it("no horário de verão usa o relógio de Dublin (UTC+1)", () => {
    expect(reviewWindow(at("2026-07-10T17:30:00Z"))).toMatchObject({ shift: "day", day: "2026-07-10" });
    expect(reviewWindow(at("2026-07-10T18:30:00Z"))).toBeNull();
  });
});
