// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ZERO = { tasks: 0, maintenance: 0, absences: 0, checks: 0, rounds: 0, no_shows: 0 };
const fridge = (n: number) => ({ reading_id: `f${n}`, fridge_name: `Fridge ${n}`, temperature: 9, report_code: `AMS26122800${n}` });
let att: Record<string, unknown>, counts: Record<string, unknown>, broken: string[], hang = false;
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: async (n: string, a: { p_lodge: string }) => {
  if (hang) return new Promise(() => {});
  if (broken.includes(a.p_lodge)) return { data: null, error: { message: "network" } };
  return { data: n === "attention_items" ? att[a.p_lodge] ?? {} : counts[a.p_lodge] ?? ZERO, error: null };
} } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [{ id: "a", short_name: "Amiens" }, { id: "c", short_name: "Connolly" }] }) }));
import { I18nProvider } from "@/i18n";
import { AttentionStrip } from "./AttentionStrip";

beforeEach(() => { att = {}; counts = {}; broken = []; hang = false; });
afterEach(cleanup);
const show = (p: Partial<Parameters<typeof AttentionStrip>[0]> = {}) =>
  render(<I18nProvider><MemoryRouter><AttentionStrip lodgeIds={["a", "c"]} showHouse {...p} /></MemoryRouter></I18nProvider>);

describe("AttentionStrip", () => {
  it("agrupa os repetidos: 3 geladeiras em Amiens viram uma linha com 3", async () => {
    att.a = { fridge_alerts: [fridge(1), fridge(2), fridge(3)] };
    show();
    expect((await screen.findByRole("link", { name: /Fridge out of range/ })).textContent).toMatch(/Amiens.*3/);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
  it("um alerta só mostra qual geladeira e o código do report", async () => {
    att.a = { fridge_alerts: [fridge(1)] };
    show();
    expect((await screen.findByRole("link", { name: /Fridge 1 9°C/ })).getAttribute("href")).toBe("/fridge");
    expect(screen.getByRole("link", { name: "Report AMS261228001" })).toBeTruthy();
  });
  it("mostra a casa para o Admin e esconde na conta da casa", async () => {
    counts.a = { ...ZERO, rounds: 2 };
    show();
    expect((await screen.findByRole("link", { name: /Welfare Check/ })).textContent).toContain("Amiens");
    cleanup();
    show({ lodgeIds: ["a"], showHouse: false });
    expect((await screen.findByRole("link", { name: /Welfare Check/ })).textContent).not.toContain("Amiens");
  });
  it("cada item abre a sua tela", async () => {
    counts.a = { ...ZERO, checks: 1, rounds: 1, no_shows: 1, absences: 1, maintenance: 1 };
    show();
    (await screen.findByRole("button", { name: "Show all (5)" })).click();
    await waitFor(() => expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/sheet", "/handover", "/no-shows", "/absences", "/maintenance"]));
  });
  it("uma casa falha: mostra a outra e diz que Connolly não pôde ser verificada", async () => {
    counts.a = { ...ZERO, checks: 1 };
    broken = ["c"];
    show({ quietText: "Nothing needs attention" });
    expect(await screen.findByText(/Connolly could not be checked/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Check-In/ })).toBeTruthy();
    expect(screen.queryByText("Nothing needs attention")).toBeNull();
  });
  it("tudo certo e sem falha: a casa não vê nada, o Admin vê Nothing needs attention", async () => {
    show({ quietText: "Nothing needs attention" });
    expect(await screen.findByText("Nothing needs attention")).toBeTruthy();
    cleanup();
    const { container } = show({ lodgeIds: ["a"], showHouse: false });
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
  it("carregando, não diz que está tudo certo", async () => {
    hang = true;
    show({ quietText: "Nothing needs attention" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Nothing needs attention")).toBeNull();
  });
  it("todo urgente fica à vista, das duas casas; só o resto fica em Show all", async () => {
    counts.a = { ...ZERO, checks: 1, rounds: 1, maintenance: 2 };
    att.a = { fridge_alerts: [fridge(1)] };
    counts.c = { ...ZERO, rounds: 3 };
    show();
    await screen.findByRole("button", { name: "Show all (5)" });
    const lines = screen.getAllByRole("listitem").map((l) => l.textContent);
    expect(lines).toHaveLength(4);
    // mesmo tipo junto: Welfare Checks de Amiens e de Connolly em seguida
    expect(lines[2]).toMatch(/Amiens.*Welfare/);
    expect(lines[3]).toMatch(/Connolly.*Welfare/);
  });
});
