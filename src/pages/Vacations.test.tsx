// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Vacations } from "./Vacations";

const h = vi.hoisted(() => ({ management: true, days: [] as object[], locks: [] as object[], rpc: vi.fn() }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ isManagement: h.management, lodges: [] }) }));
vi.mock("@/lib/supabase", () => {
  const chain = (data: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) c[m] = () => c;
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
    return c;
  };
  return { supabaseConfigured: true, supabase: { rpc: h.rpc, from: (n: string) => chain(n === "holiday_locks" ? h.locks : [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }]) } };
});

const named = (name: string, status: string) => ({ names: [{ name, status, vacation_id: `v-${name}` }], lock_note: null });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T12:00:00Z") });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  h.management = true;
  h.locks = [{ id: "l1", starts_on: "2026-03-24", ends_on: "2026-03-24", note: "Event" }];
  h.days = [
    { day: "2026-03-03", status: "under_review", people: named("Ana Porter", "under_review") },
    { day: "2026-03-10", status: "approved", people: named("Ben Float", "approved") },
    { day: "2026-03-24", status: "locked", people: { names: [], lock_note: "Event" } },
  ];
  h.rpc.mockReset().mockImplementation((n: string) => Promise.resolve({ data: n === "holiday_calendar" ? h.days : { id: "v", conflicts: 0 }, error: null }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const show = () => render(<MemoryRouter><I18nProvider><ToastProvider><Vacations /></ToastProvider></I18nProvider></MemoryRouter>);
const openMarch = async () => { show(); fireEvent.click(await screen.findByRole("button", { name: "Open March 2026" })); };

it("the year view opens a month, and the arrows then move month by month", async () => {
  await openMarch();
  expect(screen.getByRole("heading", { level: 2, name: "March 2026" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Open April 2026" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("heading", { level: 2, name: "April 2026" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Whole year" }));
  expect(screen.getByRole("button", { name: "Open March 2026" })).toBeTruthy();
});

it("December goes on to January of the next year", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Open December 2026" }));
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(await screen.findByRole("heading", { level: 2, name: "January 2027" })).toBeTruthy();
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("holiday_calendar", { p_year: 2027 }));
});

it("month cells are 44 px and say Under review, Approved or Locked", async () => {
  await openMarch();
  for (const [day, text] of [["3", "Under review"], ["10", "Approved"], ["24", "Locked"]]) {
    const cell = screen.getByRole("button", { name: new RegExp(`^${day} March 2026`) });
    expect(within(cell).getByText(text)).toBeTruthy();
  }
  const { readFileSync } = await import("node:fs");
  expect(readFileSync("src/interface-v3.css", "utf8")).toMatch(/\.holiday-cell \{[^}]*min-height:44px/);
});

it("a house account never sees names, nor opens a day", async () => {
  h.management = false; // o banco manda os nomes aqui de propósito: a tela também não pode mostrá-los
  await openMarch();
  const cell = screen.getByRole("button", { name: /^3 March 2026/ }) as HTMLButtonElement;
  expect(cell.disabled).toBe(true);
  expect(document.body.textContent).not.toMatch(/Ana Porter|Ben Float|Event/);
  expect(screen.queryByRole("button", { name: "New Holiday" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Lock dates" })).toBeNull();
});

it("Lock dates, New Holiday and Unlock still work inside the month", async () => {
  await openMarch();
  fireEvent.click(screen.getByRole("button", { name: "Lock dates" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Lock dates" }));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("lock_holiday_dates", expect.anything()));
  expect(await screen.findByRole("heading", { level: 2, name: "March 2026" })).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Unlock" }));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("unlock_holiday_dates", { p_id: "l1" }));
  fireEvent.click(screen.getByRole("button", { name: "New Holiday" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Person"), { target: { value: "s1" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("register_vacation", expect.objectContaining({ p_staff: "s1" })));
});

it("a day in the month opens who is off, to approve", async () => {
  await openMarch();
  fireEvent.click(screen.getByRole("button", { name: /^3 March 2026/ }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("set_vacation_status", { p_id: "v-Ana Porter", p_status: "approved" }));
});
