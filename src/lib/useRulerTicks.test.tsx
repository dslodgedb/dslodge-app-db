// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let recorded: string[] = [];
let fail = false;
const days: string[] = [];
const q = (result: () => unknown) => {
  const o: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) o[m] = (k: string, v: string) => { if (k === "operational_day") days.push(v); return o; };
  o.then = (ok: (v: unknown) => void) => ok(fail ? { data: null, error: { message: "x" } } : { data: result(), error: null });
  return o;
};
vi.mock("@/lib/supabase", () => ({ supabase: {
  rpc: async (n: string) => ({ data: n === "round_slots" ? ["16:00", "20:00", "08:00"] : [], error: null }),
  from: (t: string) => q(() => (t === "handover_entries" ? recorded.map((round_slot) => ({ round_slot })) : [])),
} }));
const auth = { lodges: [{ id: "a", short_name: "Amiens" }], serverOffsetMs: 0 };
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
import { useRulerTicks } from "./useRulerTicks";

beforeEach(() => { recorded = []; fail = false; days.length = 0; vi.useFakeTimers({ now: new Date("2026-12-27T15:50:00Z") }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const state = (r: ReturnType<typeof useRulerTicks>, slot: string) => r.rows?.[0].ticks.find((x) => x.slot === slot)?.state;
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("useRulerTicks", () => {
  it("com a tela aberta, o horário vence sozinho e o registro novo aparece sem recarregar", async () => {
    const { result } = renderHook(() => useRulerTicks(["a"]));
    await flush();
    expect(state(result.current, "16:00")).toBe("upcoming");
    await flush(11 * 60_000);
    expect(state(result.current, "16:00")).toBe("due");
    recorded = ["16:00"];
    await flush(120_000);
    expect(state(result.current, "16:00")).toBe("done");
  });
  it("às 07:00 passa ao novo dia operacional", async () => {
    vi.setSystemTime(new Date("2026-12-28T06:58:00Z"));
    const { result } = renderHook(() => useRulerTicks(["a"]));
    await flush();
    expect(result.current.day).toBe("2026-12-27");
    await flush(3 * 60_000);
    expect(result.current.day).toBe("2026-12-28");
    expect(state(result.current, "08:00")).toBe("upcoming");
    expect(days).toContain("2026-12-28");
  });
  it("falha na consulta não vira tudo atrasado: avisa e mantém o que já mostrava", async () => {
    fail = true;
    const first = renderHook(() => useRulerTicks(["a"]));
    await flush();
    expect(first.result.current).toMatchObject({ rows: null, error: true });
    first.unmount();
    fail = false; recorded = ["08:00"];
    const { result } = renderHook(() => useRulerTicks(["a"]));
    await flush();
    fail = true;
    await flush(120_000);
    expect(state(result.current, "08:00")).toBe("done");
    expect(result.current.error).toBe(true);
  });
});
