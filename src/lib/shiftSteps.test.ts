import { describe, expect, it } from "vitest";
import { rulerTicks } from "./shiftRuler";
import { shiftSteps } from "./shiftSteps";
import { addDays, dublinWallTimeToDate } from "./time";

const day = "2026-12-27";
const at = (time: string) => dublinWallTimeToDate(time < "07:00" ? addDays(day, 1) : day, time);
const ROUNDS = ["00:00", "02:00", "04:00", "06:00", "08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00"];
const steps = (time: string, done: string[]) =>
  shiftSteps(rulerTicks({ day, now: at(time), checkSlots: ["12:00", "18:00", "22:00"], launchedChecks: done, roundSlots: ROUNDS, recordedRounds: done }), day, at(time));
const states = (time: string, done: string[]) => steps(time, done).map((s) => s.state);
const night = ["20:00", "22:00", "00:00", "02:00"];

describe("etapas do turno", () => {
  it("o turno da noite lista só os seus horários, em ordem depois da meia-noite", () =>
    expect(steps("02:45", night).map((s) => s.slot)).toEqual(["20:00", "22:00", "00:00", "02:00", "04:00", "06:00"]));
  it("só o primeiro horário por vir é o próximo", () => expect(states("02:45", night)).toEqual(["done", "done", "done", "done", "next", "upcoming"]));
  it("horário perdido fica atrasado, mesmo com um posterior feito", () => expect(states("02:45", ["20:00", "00:00", "02:00"])[1]).toBe("late"));
  it("horário vencendo agora é o próximo, e o seguinte só está por vir", () =>
    expect(states("02:10", ["20:00", "22:00", "00:00"])).toEqual(["done", "done", "done", "next", "upcoming", "upcoming"]));
  it("às 19:00 o turno do dia dá lugar ao da noite", () => {
    expect(steps("18:59", []).map((s) => s.slot)).toEqual(["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"]);
    expect(steps("19:00", [])[0].slot).toBe("20:00");
  });
  it("o relógio nunca marca um horário como feito", () => expect(states("06:59", [])).toEqual(Array(6).fill("late")));
  it("sabe qual horário é Check-In e qual é Welfare Check", () =>
    expect(steps("19:10", []).slice(0, 2).map((s) => s.kind)).toEqual(["round", "check"]));
});
