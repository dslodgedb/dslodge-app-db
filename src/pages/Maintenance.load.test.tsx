// @vitest-environment jsdom
// Lista de manutenção: uma falha ao carregar não pode parecer "nenhum pedido".
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const ticket = {
  id: "k1", lodge_id: "a", location: "Room 4", description: "Broken window", priority: "normal", status: "open",
  deadline_at: "2026-12-30T10:00:00Z", created_at: "2026-12-20T10:00:00Z", created_by: "ana", resolved_at: null, overdue: false,
};
const list = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (...a: unknown[]) => list(...a) } }));
vi.mock("@/auth/AuthProvider", () => {
  const auth = { isManagement: true, post: null, staff: { id: "ana" }, lodges: [{ id: "a", name: "Amiens", short_name: "Amiens" }], canWriteLodge: () => true };
  return { useAuth: () => auth };
});

import { ToastProvider } from "@/components/Toast";
import { I18nProvider } from "@/i18n";
import { Maintenance } from "./Maintenance";

afterEach(() => { cleanup(); list.mockReset(); });
const open = () => render(<MemoryRouter><I18nProvider><ToastProvider><Maintenance /></ToastProvider></I18nProvider></MemoryRouter>);

it("a failed load says so and Try again loads the list", async () => {
  list.mockResolvedValueOnce({ data: null, error: { message: "network" } });
  open();
  expect(await screen.findByText("Could not load the maintenance requests.")).toBeTruthy();
  expect(screen.queryByText("No requests here.")).toBeNull();
  list.mockResolvedValueOnce({ data: [ticket], error: null });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Room 4")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Could not load the maintenance requests.")).toBeNull());
});

it("an empty list still says there are no requests", async () => {
  list.mockResolvedValueOnce({ data: [], error: null });
  open();
  expect(await screen.findByText("No requests here.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("overdue first, then urgent, then the nearest deadline; On hold and Reopened are written", async () => {
  const row = (id: string, more: object) => ({ ...ticket, id, location: id, ...more });
  list.mockResolvedValueOnce({ data: [
    row("low", { priority: "low", deadline_at: "2026-12-21T10:00:00Z" }), row("normal", { deadline_at: "2026-12-29T10:00:00Z", status: "reopened" }), row("urgent", { priority: "urgent" }),
    row("late", { overdue: true, status: "on_hold" }), row("late urgent", { overdue: true, priority: "urgent" }),
  ], error: null });
  open();
  await screen.findByText("late");
  const rows = [...document.querySelectorAll(".ticket")];
  expect(rows.map((r) => r.querySelector("strong")!.textContent)).toEqual(["late urgent", "late", "urgent", "normal", "low"]);
  expect(rows[1].textContent).toContain("Overdue");
  expect(rows[1].textContent).toContain("On hold");
  expect(rows[3].textContent).toContain("Reopened");
});
it("a long description opens in place with Show more, without opening the request", async () => {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return this.classList.contains("ticket-text") ? 90 : 0; } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return this.classList.contains("ticket-text") ? 40 : 0; } });
  list.mockResolvedValueOnce({ data: [ticket], error: null });
  open();
  const more = await screen.findByRole("button", { name: "Show more" });
  fireEvent.click(more);
  expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByRole("dialog")).toBeNull();
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
});
