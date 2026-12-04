// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let offset = 0;
const tasks = [
  { kind: "template", task_id: "t1", title: { "en-IE": "Fridge temperature" }, suggested_time: "10:00", staff_id: null, due_at: null, sort_order: 1, signatures: [] },
  { kind: "template", task_id: "t2", title: { "en-IE": "Clean the fridge" }, suggested_time: "14:00", staff_id: null, due_at: null, sort_order: 2, signatures: [] },
];
const rpc = vi.fn(async (name: string, _args?: unknown) => ({ data: name === "shift_tasks" ? tasks : null, error: null }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }], post: { function: "office", lodge_id: "a" }, isManagement: false, canWriteLodge: () => true, serverOffsetMs: offset }),
}));
vi.mock("@/lib/activeLodge", () => ({ useLodgeState: () => ["a", () => {}] }));

import { I18nProvider } from "@/i18n";
import { TaskDuePrompt } from "./TaskDuePrompt";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { try { sessionStorage.clear(); } catch { /* sem storage */ } });
afterEach(() => { cleanup(); rpc.mockClear(); });

const renderAt = (iso: string) => {
  offset = new Date(iso).getTime() - Date.now();
  return render(<I18nProvider><MemoryRouter><TaskDuePrompt /></MemoryRouter></I18nProvider>);
};

describe("Pop-up de Daily Tasks na hora da atividade", () => {
  it("antes do horário não abre nada", async () => {
    renderAt("2026-12-01T09:50:00Z");
    await waitFor(() => expect(rpc).toHaveBeenCalled(), { timeout: 5000 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("no horário abre o pop-up com a tarefa; Open Daily Tasks leva para a tela e Later fecha", async () => {
    renderAt("2026-12-01T10:02:00Z");
    expect(await screen.findByText("Fridge temperature", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText("Clean the fridge")).toBeNull();
    expect(screen.getByRole("link", { name: "Open Daily Tasks" }).getAttribute("href")).toBe("/tasks");
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
  });
});
