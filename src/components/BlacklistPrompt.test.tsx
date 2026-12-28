// @vitest-environment jsdom
// Pop-up da gestão quando alguém é colocado no Blacklist: nome, até quando e link do report; ao dispensar, marca como lida.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

let isManagement = true;
let rows: unknown[] = [];
const rpc = vi.fn(async (name: string) => (name === "my_notifications" ? { data: rows, error: null } : { data: null, error: null }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a?: unknown) => (rpc as (...x: unknown[]) => unknown)(n, a) } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ isManagement, lodges: [{ id: "l1", short_name: "Amiens" }] }) }));

import { I18nProvider } from "@/i18n";
import { BlacklistPrompt } from "./BlacklistPrompt";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); rpc.mockClear(); isManagement = true; rows = []; });
const n = (over: Record<string, unknown> = {}) => ({ id: 7, kind: "blacklist_recorded", lodge_id: "l1", resident_id: "r1", read: false, created_at: "2026-12-04T10:00:00Z", payload: { name: "Mark Casey", report_code: "AMS261204003", entry_id: "e1", valid_until: "2027-06-04T10:00:00Z" }, ...over });
const show = () => render(<I18nProvider><MemoryRouter><BlacklistPrompt /></MemoryRouter></I18nProvider>);

describe("BlacklistPrompt", () => {
  it("o Admin vê o pop-up com o nome, a casa, a data limite e o link do report", async () => {
    rows = [n()];
    show();
    expect(await screen.findByText(/Mark Casey/)).toBeTruthy();
    expect(screen.getByText(/Amiens/)).toBeTruthy();
    expect(screen.getByText(/04\/06\/2027/)).toBeTruthy();
    expect((await screen.findByRole("link", { name: /Open report AMS261204003/ })).getAttribute("href")).toBe("/handover?code=AMS261204003");
  });
  it("dispensar marca a notificação como lida e fecha o pop-up", async () => {
    rows = [n()];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_notification_read", { p_id: 7 }));
    await waitFor(() => expect(screen.queryByText(/Mark Casey/)).toBeNull());
  });
  it("abrir o report também marca como lida", async () => {
    rows = [n()];
    show();
    fireEvent.click(await screen.findByRole("link", { name: /Open report/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_notification_read", { p_id: 7 }));
  });
  it("não aparece para quem não é da gestão, nem para notificação já lida ou de outro tipo", async () => {
    isManagement = false;
    rows = [n()];
    show();
    await new Promise((r) => setTimeout(r, 50));
    expect(rpc).not.toHaveBeenCalled();
    cleanup();
    isManagement = true;
    rows = [n({ read: true }), n({ id: 8, kind: "warning_recorded" })];
    show();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_notifications", expect.anything()));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Blacklist/)).toBeNull();
  });
  it("vários avisos aparecem juntos, e dispensar marca todos", async () => {
    rows = [n(), n({ id: 9, payload: { name: "Dave Doe", report_code: "AMS261204004", valid_until: "2027-06-04T11:00:00Z" } })];
    show();
    expect(await screen.findByText(/Dave Doe/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_notification_read", { p_id: 9 }));
    expect(rpc).toHaveBeenCalledWith("mark_notification_read", { p_id: 7 });
  });
});
