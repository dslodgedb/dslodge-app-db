// Réguas de passos: só o que está registrado; nada fica feito nem ganha data por dedução.
import { describe, expect, it } from "vitest";
import { checkSteps, maintenanceSteps, purchaseSteps } from "./processSteps";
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

describe("maintenanceSteps", () => {
  type T = Parameters<typeof maintenanceSteps>[0];
  type Ev = NonNullable<Parameters<typeof maintenanceSteps>[1]>[number];
  const created_at = "2026-12-20T10:00:00Z";
  const m = (over: Partial<T>, events: Ev[] | null) => maintenanceSteps({ status: "open", created_at, created_by: "ana", resolved_at: null, ...over }, events);
  const ev = (to_value: string, day: number, staff_id = "sam"): Ev => ({ kind: "status", to_value, staff_id, at: `2026-12-${day}T10:00:00Z` });
  const created: Ev = { kind: "created", to_value: null, staff_id: "ana", at: created_at };
  const states = (r: ReturnType<typeof m>) => r.steps.map((s) => s.state);

  it("open → in progress → resolved, with dates and people, whatever the order received", () => {
    const events = [ev("resolved", 23, "lee"), ev("in_progress", 21), created];
    const r = m({ status: "resolved", resolved_at: "2026-12-23T10:00:00Z" }, events);
    expect(r).toEqual({ flag: null, steps: [
      { key: "open", state: "done", at: created_at, by: "ana" },
      { key: "in_progress", state: "done", at: "2026-12-21T10:00:00Z", by: "sam" },
      { key: "resolved", state: "done", at: "2026-12-23T10:00:00Z", by: "lee" },
    ] });
  });
  it("new request: Open is current and nothing else has a date", () => {
    const r = m({}, [created]);
    expect(states(r)).toEqual(["current", "upcoming", "upcoming"]);
    expect(r.steps.map((s) => s.at)).toEqual([created_at, null, null]);
  });
  it("resolved directly: In progress is Not recorded", () => {
    expect(m({ status: "resolved" }, [created, ev("resolved", 23)]).steps[1]).toMatchObject({ state: "unknown", at: null, by: null });
  });
  it("on hold after in progress: In progress is current and the flag is on_hold", () => {
    const r = m({ status: "on_hold" }, [created, ev("in_progress", 21), ev("on_hold", 22)]);
    expect(states(r)).toEqual(["done", "current", "upcoming"]);
    expect(r.flag).toBe("on_hold");
  });
  it("on hold before any work: Open is current", () => {
    expect(states(m({ status: "on_hold" }, [created, ev("on_hold", 22)]))).toEqual(["current", "upcoming", "upcoming"]);
  });
  it("reopened: Open is current, Resolved is upcoming, flag reopened", () => {
    const r = m({ status: "reopened" }, [created, ev("in_progress", 21), ev("resolved", 22), ev("reopened", 23, "kim")]);
    expect(states(r)).toEqual(["current", "upcoming", "upcoming"]);
    expect(r.steps[0]).toMatchObject({ at: "2026-12-23T10:00:00Z", by: "kim" });
    expect(r.steps.slice(1).map((s) => s.at)).toEqual([null, null]);
    expect(r.flag).toBe("reopened");
  });
  it("reopened, then in progress: uses the new date and still says reopened", () => {
    const r = m({ status: "in_progress" }, [created, ev("in_progress", 21), ev("resolved", 22), ev("reopened", 23), ev("in_progress", 24)]);
    expect(r.steps[1]).toMatchObject({ state: "current", at: "2026-12-24T10:00:00Z" });
    expect(r.steps[2]).toMatchObject({ state: "upcoming", at: null });
    expect(r.flag).toBe("reopened");
  });
  it("reopened and resolved directly: the first In progress is not reused", () => {
    const r = m({ status: "resolved" }, [created, ev("in_progress", 21), ev("resolved", 22), ev("reopened", 23), ev("resolved", 24)]);
    expect(r.steps[1]).toMatchObject({ state: "unknown", at: null });
    expect(r.steps[2].at).toBe("2026-12-24T10:00:00Z");
    expect(r.flag).toBeNull();
  });
  it("set to In progress from Resolved without Reopened: Resolved is not done and the old date is gone", () => {
    const r = m({ status: "in_progress" }, [created, ev("in_progress", 21), ev("resolved", 22), ev("in_progress", 24)]);
    expect(states(r)).toEqual(["done", "current", "upcoming"]);
    expect(r.steps[1].at).toBe("2026-12-24T10:00:00Z");
    expect(r.flag).toBe("reopened");
  });
  it("back to Open: In progress is upcoming again", () => {
    const r = m({ status: "open" }, [created, ev("in_progress", 21), ev("open", 22)]);
    expect(states(r)).toEqual(["current", "upcoming", "upcoming"]);
    expect(r.steps[1].at).toBeNull();
  });
  it("deadline and note events are not steps", () => {
    const deadline: Ev = { kind: "deadline", to_value: "2026-12-30", staff_id: "sam", at: "2026-12-25T10:00:00Z" };
    expect(m({ status: "in_progress" }, [created, ev("in_progress", 21), deadline]).steps[1].at).toBe("2026-12-21T10:00:00Z");
  });
  it("history not loaded: present step, no dates", () => {
    const r = m({ status: "in_progress" }, null);
    expect(r.steps.map((s) => s.at)).toEqual([created_at, null, null]);
    expect(states(r)).toEqual(["done", "current", "upcoming"]);
  });
  it("history not loaded, on hold: does not guess where it stopped", () => {
    const r = m({ status: "on_hold" }, null);
    expect(states(r)).toEqual(["done", "unknown", "upcoming"]);
    expect(r.flag).toBe("on_hold");
  });
  it("history not loaded, reopened: the first opening date is not shown as the new one", () => {
    expect(m({ status: "reopened" }, null).steps[0]).toMatchObject({ state: "current", at: null, by: null });
  });
});

describe("maintenanceSteps, cancelled", () => {
  const base = { created_at: "2026-12-20T10:00:00Z", created_by: "ana", resolved_at: null, resolved_by: null };
  const ev = (over: object) => ({ kind: "status", from_value: null, to_value: null, staff_id: "sam", at: "2026-12-21T10:00:00Z", ...over });
  const run = (events: ReturnType<typeof ev>[] | null) => maintenanceSteps({ ...base, status: "cancelled" } as Parameters<typeof maintenanceSteps>[0], events);
  it("never started: Open, then Cancelled, with who and when, and no Resolved", () => {
    const { steps } = run([ev({ kind: "cancelled", from_value: "open", at: "2026-12-22T10:00:00Z" })]);
    expect(steps.map((x) => [x.key, x.state])).toEqual([["open", "done"], ["cancelled", "current"]]);
    expect(steps[1]).toMatchObject({ at: "2026-12-22T10:00:00Z", by: "sam" });
  });
  it("started before: In progress stays in the ruler", () => {
    const { steps } = run([ev({ from_value: "open", to_value: "in_progress" }), ev({ kind: "cancelled", from_value: "in_progress", at: "2026-12-22T10:00:00Z" })]);
    expect(steps.map((x) => x.key)).toEqual(["open", "in_progress", "cancelled"]);
  });
  it("history not loaded: Cancelled is still the end, without a date", () => {
    expect(run(null).steps.at(-1)).toMatchObject({ key: "cancelled", state: "current", at: null, by: null });
  });
});

describe("purchaseSteps", () => {
  const created_at = "2026-12-20T10:00:00Z", placed_at = "2026-12-21T10:00:00Z";
  const p = (over: Partial<Parameters<typeof purchaseSteps>[0]>) => purchaseSteps({ status: "created", created_at, delivered_at: null, delivered_by: null, placed_at: null, ...over });
  it("awaiting: two done, one current, one upcoming; Awaiting has no date because none is stored", () => {
    const s = p({ status: "awaiting", placed_at });
    expect(s.map((x) => x.key)).toEqual(["created", "placed", "awaiting", "delivered"]);
    expect(s.map((x) => x.state)).toEqual(["done", "done", "current", "upcoming"]);
    expect(s.map((x) => x.at)).toEqual([created_at, placed_at, null, null]);
  });
  it("back to Created: Placed is upcoming again", () => {
    expect(p({}).map((x) => [x.state, x.at])).toEqual([["current", created_at], ["upcoming", null], ["upcoming", null], ["upcoming", null]]);
  });
  it("back to Placed: Placed is current with its date", () => expect(p({ status: "placed", placed_at })[1]).toMatchObject({ state: "current", at: placed_at }));
  it("delivered: the last step has the real time and who received it", () => {
    const s = p({ status: "delivered", placed_at, delivered_at: "2026-12-27T10:30:00Z", delivered_by: "sam" });
    expect(s.map((x) => x.state)).toEqual(["done", "done", "done", "done"]);
    expect(s[2].at).toBeNull();
    expect(s[3]).toMatchObject({ at: "2026-12-27T10:30:00Z", by: "sam" });
  });
  it("an old order without the placed time shows no date", () => expect(p({ status: "awaiting" })[1]).toMatchObject({ state: "done", at: null }));
});
