// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let offset = 0;
let canWrite = true;
const rows = [
  { resident_id: "r1", stay_id: "s1", first_name: "Seán", last_name: "Byrne", seen_day: true, seen_night: false },
  { resident_id: "r2", stay_id: "s2", first_name: "Paul", last_name: "Doyle", seen_day: false, seen_night: false },
  { resident_id: "r3", stay_id: "s3", first_name: "Tom", last_name: "Kelly", seen_day: false, seen_night: false },
];
const rpc = vi.fn(async (name: string, _args?: unknown) => ({ data: name === "seen_for_day" ? rows : null, error: null }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }], post: { function: "office", lodge_id: "a" }, isManagement: false, canWriteLodge: () => canWrite, serverOffsetMs: offset }),
}));
vi.mock("@/lib/activeLodge", () => ({ useLodgeState: () => ["a", () => {}] }));

import { I18nProvider } from "@/i18n";
import { SeenReviewPrompt } from "./SeenReviewPrompt";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { canWrite = true; try { sessionStorage.clear(); } catch { /* sem storage */ } });
afterEach(() => { cleanup(); rpc.mockClear(); });

const renderAt = (iso: string) => {
  offset = new Date(iso).getTime() - Date.now();
  return render(<I18nProvider><MemoryRouter><SeenReviewPrompt /></MemoryRouter></I18nProvider>);
};

describe("Revisão do Seen 30 min antes do fim do turno", () => {
  it("fora da janela não abre nada e nem consulta o banco", async () => {
    renderAt("2026-12-10T15:00:00Z");
    await new Promise((r) => setTimeout(r, 150));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("às 18:40 abre a revisão do turno Day com quem ainda não foi visto e leva ao Seen", async () => {
    renderAt("2026-12-10T18:40:00Z");
    expect(await screen.findByText(/2 residents not seen yet/, {}, { timeout: 5000 })).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("seen_for_day", { p_lodge: "a", p_day: "2026-12-10" });
    expect((await screen.findByRole("link", { name: "Review Seen" }, { timeout: 5000 })).getAttribute("href")).toBe("/sheet?view=seen&shift=day");
  });
  it("às 06:40 revisa o turno Night do dia operacional anterior", async () => {
    renderAt("2026-12-11T06:40:00Z");
    expect(await screen.findByText(/3 residents not seen yet/, {}, { timeout: 5000 })).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("seen_for_day", { p_lodge: "a", p_day: "2026-12-10" });
    expect((await screen.findByRole("link", { name: "Review Seen" }, { timeout: 5000 })).getAttribute("href")).toBe("/sheet?view=seen&shift=night");
  });
  it("Later fecha e não reabre logo em seguida", async () => {
    renderAt("2026-12-10T18:40:00Z");
    fireEvent.click(await screen.findByRole("button", { name: "Later" }, { timeout: 5000 }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
  });
  it("quem não pode escrever na casa não recebe a revisão", async () => {
    canWrite = false;
    renderAt("2026-12-10T18:40:00Z");
    await new Promise((r) => setTimeout(r, 150));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
