// @vitest-environment jsdom
// Marcar como lida com falha no servidor: a tela volta ao estado real (não finge que foi lida).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const row = { id: 1, kind: "note", lodge_id: null, resident_id: null, read: false, created_at: "2026-12-01T10:00:00Z", payload: {} };
let failMark = true;
const rpc = vi.fn(async (name: string) => {
  if (name === "my_notifications") return { data: [row], error: null };
  if (name === "mark_notification_read" || name === "mark_all_notifications_read") return { data: null, error: failMark ? { message: "network" } : null };
  return { data: null, error: null };
});
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string) => rpc(n), from: () => ({}) } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [], staff: { id: "me" } }) }));

import { I18nProvider } from "@/i18n";
import { Notifications } from "./Notifications";

afterEach(() => { cleanup(); vi.clearAllMocks(); failMark = true; });
const show = () => render(<I18nProvider><Notifications /></I18nProvider>);

describe("Notifications: erro ao marcar como lida", () => {
  it("se o servidor falha, a notificação volta a aparecer como não lida", async () => {
    show();
    const btn = await screen.findByRole("button", { name: /Mark as read/ });
    fireEvent.click(btn);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_notification_read"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Mark as read/ })).toBeTruthy());
  });
  it("se funciona, continua lida", async () => {
    failMark = false;
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Mark as read/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_notification_read"));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Mark as read", { selector: ".tag" })).toBeNull();
  });
});
