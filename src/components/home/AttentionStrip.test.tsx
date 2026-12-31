// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ZERO = { tasks: 0, maintenance: 0, absences: 0, checks: 0, rounds: 0, no_shows: 0 };
const fridge = (n: number) => ({ reading_id: `f${n}`, fridge_name: `Fridge ${n}`, temperature: 9, report_code: `AMS26122800${n}` });
let att: Record<string, unknown>, counts: Record<string, unknown>, broken: string[];
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: async (n: string, a: { p_lodge: string }) => {
  if (broken.includes(a.p_lodge)) return { data: null, error: { message: "network" } };
  return { data: n === "attention_items" ? att[a.p_lodge] ?? {} : counts[a.p_lodge] ?? ZERO, error: null };
} } }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [{ id: "a", short_name: "Amiens" }, { id: "c", short_name: "Connolly" }] }) }));
import { I18nProvider } from "@/i18n";
import { useAttention } from "@/lib/useAttention";
import { AttentionStrip } from "./AttentionStrip";

const Strips = ({ lodgeIds, showHouse }: { lodgeIds: string[]; showHouse: boolean }) => {
  const { items, failed } = useAttention(lodgeIds);
  return <><AttentionStrip items={items} failed={failed} showHouse={showHouse} only="urgent" /><AttentionStrip items={items} failed={failed} showHouse={showHouse} only="rest" /></>;
};

beforeEach(() => { att = {}; counts = {}; broken = []; });
afterEach(cleanup);
const show = (p: Partial<Parameters<typeof Strips>[0]> = {}) =>
  render(<I18nProvider><MemoryRouter><Strips lodgeIds={["a", "c"]} showHouse {...p} /></MemoryRouter></I18nProvider>);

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
  it("cada item abre a sua tela; urgentes numa faixa, o resto em outra", async () => {
    counts.a = { ...ZERO, checks: 1, rounds: 1, no_shows: 1, absences: 1, maintenance: 1 };
    show();
    const urgent = await screen.findByRole("region", { name: "Needs attention now" }), rest = screen.getByRole("region", { name: "Other alerts" });
    const to = (r: HTMLElement) => within(r).getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(to(urgent)).toEqual(["/sheet", "/handover"]);
    expect(to(rest)).toEqual(["/no-shows", "/absences", "/maintenance"]);
  });
  it("uma casa falha: mostra a outra e diz, uma vez, que Connolly não pôde ser verificada", async () => {
    counts.a = { ...ZERO, checks: 1, maintenance: 1 };
    broken = ["c"];
    show();
    expect(await screen.findAllByText(/Connolly could not be checked/)).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Check-In/ })).toBeTruthy();
  });
  it("tudo certo e sem falha: nada aparece", async () => {
    const { container } = show();
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
  it("todo urgente fica à vista, das duas casas; o resto passa de três atrás de Show all", async () => {
    counts.a = { ...ZERO, checks: 1, rounds: 1, maintenance: 2, absences: 1 };
    att.a = { fridge_alerts: [fridge(1)] };
    counts.c = { ...ZERO, rounds: 3, maintenance: 1, absences: 1 };
    show();
    const urgent = await screen.findByRole("region", { name: "Needs attention now" });
    const lines = within(urgent).getAllByRole("listitem").map((l) => l.textContent);
    expect(lines).toHaveLength(4);
    expect(lines[2]).toMatch(/Amiens.*Welfare/);
    expect(lines[3]).toMatch(/Connolly.*Welfare/);
    const rest = screen.getByRole("region", { name: "Other alerts" });
    expect(within(rest).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(within(rest).getByRole("button", { name: "Show all (4)" }));
    expect(within(rest).getAllByRole("listitem")).toHaveLength(4);
  });
});
