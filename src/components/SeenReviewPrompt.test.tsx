// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ canWrite: true, management: false, pending: [] as unknown[], rpc: null as unknown as ReturnType<typeof vi.fn> }));
h.rpc = vi.fn(async () => ({ data: h.pending, error: null }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => h.rpc(n, a) } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ isManagement: h.management, canWriteLodge: () => h.canWrite, serverOffsetMs: 0 }) }));
vi.mock("@/lib/activeLodge", () => ({ useLodgeState: () => ["a", () => {}] }));
// A janela tem os próprios testes; aqui só interessa quando ela abre, some e volta.
vi.mock("./seen/SeenReviewDialog", () => ({
  SeenReviewDialog: (p: { day: string; shift: string; closeLabel: string; onClose: () => void; onDone: () => void }) => (
    <div role="dialog">{p.day} {p.shift}<button onClick={p.onClose}>{p.closeLabel}</button><button onClick={p.onDone}>done</button></div>
  ),
}));

import { I18nProvider } from "@/i18n";
import { SeenReviewPrompt } from "./SeenReviewPrompt";

const pending = { operational_day: "2026-12-10", shift: "day", opens_at: "2026-12-10T18:30:00Z", ends_at: "2026-12-10T19:00:00Z" };
const show = () => render(<I18nProvider><MemoryRouter><SeenReviewPrompt /></MemoryRouter></I18nProvider>);
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  h.canWrite = true; h.management = false; h.pending = [pending]; sessionStorage.clear();
  vi.useFakeTimers({ now: new Date("2026-12-10T18:40:00Z") });
});
afterEach(() => { cleanup(); h.rpc.mockClear(); vi.useRealTimers(); });

describe("Pop-up da revisão do Seen", () => {
  it("abre o turno que o banco diz estar pendente", async () => {
    show(); await tick(10);
    expect(h.rpc).toHaveBeenCalledWith("pending_seen_reviews", { p_lodge: "a" });
    expect(screen.getByRole("dialog").textContent).toContain("2026-12-10 day");
  });
  it("sem revisão pendente não abre", async () => {
    h.pending = [];
    show(); await tick(10);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("adiar fecha e volta em 10 minutos", async () => {
    show(); await tick(10);
    fireEvent.click(screen.getByRole("button", { name: "Remind me in 10 minutes" }));
    await tick(9 * 60_000);
    expect(screen.queryByRole("dialog")).toBeNull();
    await tick(2 * 60_000);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
  it("aberta, a janela não some quando o banco deixa de listar a revisão (passo dos No Shows)", async () => {
    show(); await tick(10);
    h.pending = [];
    await tick(90_000);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    await tick(60_000);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("a gestão pode deixar com o turno: não volta a abrir para esta revisão", async () => {
    h.management = true;
    show(); await tick(10);
    fireEvent.click(screen.getByRole("button", { name: "Leave it to the shift" }));
    await tick(60 * 60_000);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("quem não pode escrever na casa não recebe a revisão", async () => {
    h.canWrite = false;
    show(); await tick(10);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
