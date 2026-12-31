// @vitest-environment jsdom
// Roster: um dia por vez abaixo de 1024 px, lacunas e estados em palavras.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const results: Record<string, unknown> = {};
const tables: Record<string, unknown[]> = {};
const rpc = vi.fn(async (name: string, _a?: unknown) => ({ data: results[name] ?? null, error: null }));
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: (n: string, a: unknown) => rpc(n, a),
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "order", "lt", "gt"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => void) => ok({ data: tables[t] ?? [], error: null });
      return q;
    },
  },
}));
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }];
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges, isManagement: true, staff: { id: "me" }, post: null }) }));

import { I18nProvider } from "@/i18n";
import { Rota } from "./Rota";

const shift = (id: string, extra = {}) => ({ id, staff_id: "s1", lodge_id: "a", function: "office", starts_at: "2026-11-25T07:00:00Z", ends_at: "2026-11-25T19:00:00Z", status: "published", planned_starts_at: "2026-11-25T07:00:00Z", planned_ends_at: "2026-11-25T19:00:00Z", ...extra });
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-25T12:00:00Z") }); // quarta-feira
  tables.staff = [{ id: "s1", full_name: "Maximiliano Fitzgerald-Montgomery", display_name: null, role: "porter" }, { id: "s2", full_name: "Bia Porter", display_name: null, role: "porter" }];
  tables.rota_shifts = [shift("p1")];
  results.coverage_gaps = [{ lodge_id: "a", lodge_code: "AMIENS", kind: "night", starts_at: "2026-11-27T19:00:00Z", ends_at: "2026-11-28T07:00:00Z" }];
  results.staff_hours = [{ staff_id: "s1", full_name: "Ana Porter", role: "porter", planned_minutes: 720, effective_minutes: 300 }];
  results.publish_rota = { published: 1, gaps: 0 };
});
afterEach(() => { cleanup(); vi.useRealTimers(); rpc.mockClear(); });
const open = async () => { render(<I18nProvider><MemoryRouter><Rota /></MemoryRouter></I18nProvider>); await screen.findByText(/Not covered/); };
const picker = () => within(screen.getByRole("group", { name: "Day" })).getAllByRole("button");
const shown = () => [...document.querySelectorAll(".rota-day.is-picked")].map((d) => d.querySelector(".rota-day-head")!.textContent);

it("below 1024 px the week opens on one day, today first, with buttons for the other days", async () => {
  await open();
  expect(picker()).toHaveLength(7);
  expect(picker().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent)).toEqual(["Wed25"]);
  expect(shown()).toEqual(["Wed25/11/2026"]);
  fireEvent.click(picker()[4]);
  expect(shown()).toEqual(["Fri27/11/2026"]);
  expect(picker()[4].getAttribute("aria-label")).toBe("Friday 27/11/2026, 1 not covered");
  fireEvent.click(screen.getByRole("button", { name: "Next week" }));
  await waitFor(() => expect(shown()).toEqual(["Mon30/11/2026"]));
  fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
  await waitFor(() => expect(shown()).toEqual(["Wed25/11/2026"]));
  const css = readFileSync("src/interface-v3.css", "utf8");
  expect(css).toMatch(/@media \(max-width:1023px\) \{[^@]*\.rota-day:not\(\.is-picked\) \{ display:none \}/);
  expect(css).toMatch(/@media \(min-width:1024px\) \{[^@]*repeat\(7,minmax\(148px,1fr\)\)/);
});
it("an uncovered shift says Not covered with an icon", async () => {
  await open();
  const gap = screen.getByText(/Not covered/).closest(".rota-gap")!;
  expect(gap.querySelector("svg")).toBeTruthy();
  expect(gap.textContent).toBe("Not coveredAmiens · Night");
});
it("draft, cover and changed are words, not only colours", async () => {
  tables.rota_shifts = [shift("d1", { status: "draft", planned_starts_at: null, planned_ends_at: null }), shift("c1", { planned_starts_at: null, planned_ends_at: null }), shift("x1", { ends_at: "2026-11-25T12:00:00Z" })];
  await open();
  const cards = [...document.querySelectorAll(".rota-shift")].map((b) => b.textContent);
  expect(cards[0]).toContain("Draft");
  expect(cards[1]).toContain("Cover");
  expect(cards[2]).toMatch(/Changed.*07:00–19:00/);
});
it("the name stays on one line and is still read in full; the bar is the colour of the house", async () => {
  tables.rota_shifts = [shift("p1"), shift("f1", { function: "float", lodge_id: null })];
  await open();
  const [office, float] = document.querySelectorAll<HTMLElement>(".rota-shift");
  expect(office.title).toBe("Maximiliano Fitzgerald-Montgomery");
  expect(office.textContent).toContain("Maximiliano Fitzgerald-Montgomery");
  expect([office.dataset.house, float.dataset.house]).toEqual(["amiens", undefined]);
});
it("Publish week, New Shift, edit, split, remove and Hours this week still work", async () => {
  tables.rota_shifts = [shift("d1", { status: "draft", planned_starts_at: null, planned_ends_at: null })];
  await open();
  expect(screen.getByRole("heading", { name: "Hours this week" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Publish week (1)" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("publish_rota", expect.anything()));
  await screen.findByText(/Not covered/);
  fireEvent.click(document.querySelector(".rota-shift")!);
  let dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Split shift" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("split_rota_shift", expect.objectContaining({ p_shift: "d1" })));
  await screen.findByText(/Not covered/);
  fireEvent.click(document.querySelector(".rota-shift")!);
  dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove shift" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_rota_shift", { p_id: "d1" }));
  await screen.findByText(/Not covered/);
  fireEvent.click(screen.getAllByRole("button", { name: /New Shift/ })[4]);
  dialog = await screen.findByRole("dialog");
  expect(dialog.querySelector<HTMLInputElement>(".date-input input")!.value).toBe("27/11/2026");
});
it("a date or time still being typed neither breaks the dialog nor splits the shift", async () => {
  await open();
  fireEvent.click(document.querySelector(".rota-shift")!);
  const dialog = await screen.findByRole("dialog");
  const [start, end, left] = dialog.querySelectorAll<HTMLInputElement>(".time-input input");
  fireEvent.change(start, { target: { value: "19:00" } });
  fireEvent.change(end, { target: { value: "07:00" } });
  expect(dialog.textContent).toContain("End: 26/11/2026");
  fireEvent.change(dialog.querySelector(".date-input input")!, { target: { value: "2" } });
  fireEvent.change(end, { target: { value: "0" } });
  expect(dialog.textContent).not.toContain("End: ");
  fireEvent.change(left, { target: { value: "1" } });
  expect((within(dialog).getByRole("button", { name: "Split shift" }) as HTMLButtonElement).disabled).toBe(true);
});
