// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

let answer: { data: unknown; error: unknown };
vi.mock("@/lib/supabase", () => {
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok(answer) };
  for (const m of ["select", "eq", "lte", "gt"]) q[m] = () => q;
  return { supabase: { from: () => q } };
});
import { useOnDuty } from "./useOnDuty";

it("a failed Roster read says failed; the next good one clears it", async () => {
  answer = { data: null, error: { message: "down" } };
  const { result } = renderHook(() => useOnDuty());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).toMatchObject({ posts: [], failed: true });
  answer = { data: [{ id: "p" }], error: null };
  await result.current.reload();
  await waitFor(() => expect(result.current).toMatchObject({ posts: [{ id: "p" }], failed: false }));
});
