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
