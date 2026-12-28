// Réguas de passos: só o que está registrado; nada fica feito nem ganha data por dedução.
import { describe, expect, it } from "vitest";
import { checkSteps } from "./processSteps";
import { dublinWallTimeToDate } from "./time";

const DAY = "2026-12-28";
const at = (time: string, day = DAY) => dublinWallTimeToDate(day, time);
const SLOTS = ["12:00", "18:00", "22:00"];
const run = (slot: string, status: string) => ({ slot, status, checked_at: `${DAY}T${slot}:00Z`, performed_by: "me" });

describe("checkSteps", () => {
  const states = (runs: ReturnType<typeof run>[], time: string, day = DAY) => checkSteps(SLOTS, runs, day, at(time)).map((s) => s.state);
  it("submitted, opened, late, next", () => {
    expect(states([run("12:00", "launched"), run("18:00", "pending")], "18:51")).toEqual(["done", "current", "next"]);
  });
  it("due and never opened is late", () => expect(states([], "18:51")).toEqual(["late", "late", "next"]));
  it("only the first one to come is next", () => expect(states([], "09:00")).toEqual(["next", "upcoming", "upcoming"]));
  it("opened and not submitted when the next one is due: each keeps its own state", () => {
    expect(states([run("12:00", "launched"), run("18:00", "pending")], "22:10")).toEqual(["done", "current", "late"]);
  });
  it("a past day has no Next", () => expect(states([run("12:00", "launched")], "18:51", "2026-12-27")).toEqual(["done", "late", "late"]));
  it("a future day has no Next", () => expect(states([], "18:51", "2026-12-29")).toEqual(["upcoming", "upcoming", "upcoming"]));
  it("only a submitted sheet has a time and a person", () => {
    const [a, b, c] = checkSteps(SLOTS, [run("12:00", "launched"), run("18:00", "pending")], DAY, at("18:51"));
    expect([a.at, a.by]).toEqual([`${DAY}T12:00:00Z`, "me"]);
    expect([b.at, b.by, c.at, c.by]).toEqual([null, null, null, null]);
  });
});
