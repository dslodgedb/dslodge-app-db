// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async () => ({ supabaseConfigured: true, supabase: (await import("./homeMocks")).supabase }));
let onDuty: { posts: unknown[]; loading: boolean } = { posts: [], loading: false };
vi.mock("@/lib/useOnDuty", async (orig) => ({ ...(await orig<typeof import("@/lib/useOnDuty")>()), useOnDuty: () => onDuty }));
let auth: Record<string, unknown> = {};
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
import { I18nProvider } from "@/i18n";
import { A, db, resetDb } from "./homeMocks";
import { HouseHome } from "./HouseHome";

const setNow = (iso: string) => vi.setSystemTime(new Date(iso));
beforeEach(() => {
  window.localStorage.clear();
  resetDb([A]);
  onDuty = { posts: [], loading: false };
  auth = { lodges: [A], post: null, staff: { full_name: "Amiens Reception", display_name: null, role: "station", home_lodge_id: "a" }, isManagement: false, isStation: true, serverOffsetMs: 0 };
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-12-27T17:10:00Z") });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const show = () => render(<I18nProvider><MemoryRouter><HouseHome lodgeId="a" /></MemoryRouter></I18nProvider>);
const card = async (name: string) => (await screen.findByRole("heading", { name })).closest("section")!;

describe("Home da casa", () => {
  it("os blocos vêm na ordem combinada", async () => {
    const { container } = show();
    await screen.findByText("4 of 7 complete");
    expect([...container.querySelectorAll(".home-blocks h2")].map((h) => h.textContent)).toEqual(["Notice Board", "Quick actions", "Welfare checks", "Shift tasks", "Presence", "House summary"]);
  });
  it("pergunta só pela própria casa", async () => {
    show();
    await screen.findByText("4 of 7 complete");
    const asked = new Set(db.calls.flatMap((c) => [c.args.p_lodge, c.args.lodge_id]).filter(Boolean));
    expect([...asked]).toEqual(["a"]);
  });
  it("tarefas: 4 of 7 complete, a atrasada primeiro; as feitas ficam recolhidas", async () => {
    show();
    const c = await card("Shift tasks");
    expect(await within(c).findByText("4 of 7 complete")).toBeTruthy();
    expect(within(c).getAllByRole("listitem").map((x) => x.textContent)).toEqual([expect.stringMatching(/Post letters.*late/), expect.stringContaining("Wipe tables"), expect.stringContaining("Restock linen")]);
    expect(within(c).queryByText(/Bins out/)).toBeNull();
    fireEvent.click(within(c).getByRole("button", { name: "4 completed" }));
    expect(within(c).getByText(/Bins out/)).toBeTruthy();
  });
  it("sem tarefas no turno: No tasks this shift, não 0 of 0", async () => {
    db.tasks = [];
    show();
    const c = await card("Shift tasks");
    expect(await within(c).findByText("No tasks this shift")).toBeTruthy();
    expect(c.textContent).not.toContain("0 of 0");
  });
  it("tarefas de turnos anteriores continuam avisadas", async () => {
    db.earlier = 2;
    show();
    expect((await screen.findByRole("link", { name: "2 from earlier shifts" })).getAttribute("href")).toBe("/tasks");
  });
  it("falha nas tarefas não vira No tasks this shift", async () => {
    db.fail = ["shift_tasks"];
    show();
    expect(await screen.findByText(/The tasks could not be loaded/)).toBeTruthy();
    expect(screen.queryByText("No tasks this shift")).toBeNull();
  });
  it("presença: 29 of 32 seen, 3 pending, abre o Seen", async () => {
    show();
    const c = await card("Presence");
    expect(await within(c).findByText("29 of 32 seen")).toBeTruthy();
    expect(within(c).getByRole("link", { name: "3 pending" }).getAttribute("href")).toBe("/sheet?view=seen");
  });
  it("falha nos números da casa avisa, sem mostrar zeros", async () => {
    db.fail = ["home_dashboard"];
    show();
    expect((await screen.findAllByText(/house numbers could not be loaded/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/0 of 0/)).toBeNull();
  });
  it("o passo Next abre a tela certa: Check-In → folha, Welfare Check → Handover", async () => {
    show(); // 17:10 → próximo é o Check-In das 18:00
    expect((await screen.findByRole("link", { name: "Open the 18:00 Check-In" })).getAttribute("href")).toBe("/sheet");
    cleanup();
    setNow("2026-12-27T23:10:00Z"); // 22:00 atrasado; próximo é a ronda das 00:00
    show();
    expect((await screen.findByRole("link", { name: "Open the 00:00 Welfare Check" })).getAttribute("href")).toBe("/handover");
    expect(screen.getByRole("link", { name: "Open the 22:00 Check-In" })).toBeTruthy();
  });
  it("às 19:00 as tarefas passam ao turno da noite sem recarregar", async () => {
    setNow("2026-12-27T18:59:30Z");
    show();
    await screen.findByText("4 of 7 complete");
    expect(db.calls.filter((c) => c.name === "shift_tasks").at(-1)!.args.p_shift).toBe("day");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await waitFor(() => expect(db.calls.filter((c) => c.name === "shift_tasks").at(-1)!.args.p_shift).toBe("night"));
    expect(screen.getByText(/Night shift/)).toBeTruthy();
  });
  it("carregando quem está de serviço, não diz Nobody", async () => {
    onDuty = { posts: [], loading: true };
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.queryByText("Nobody")).toBeNull();
    expect(screen.queryByText(/nobody on the Roster/)).toBeNull();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
  });
  it("depois de carregar, mostra quem está no posto ou Nobody; sem outra casa", async () => {
    onDuty = { posts: [{ id: "p", staff_id: "s", function: "office", lodge_id: "a", started_at: "2026-12-27T08:00:00Z", ends_at: "2026-12-27T20:00:00Z", staff: { full_name: "Porter B", display_name: null } }], loading: false };
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.getAllByText(/Porter B/).length).toBeGreaterThan(0);
    expect(screen.getByText("Nobody")).toBeTruthy(); // Float vazio
  });
  it("o resumo fica fechado com os números; aberto traz os cartões e fica lembrado", async () => {
    show();
    expect(await screen.findByText("32 residents · 4 beds available · 2 away · 3 open maintenance")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Dashboard" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /House summary/ }));
    expect(await screen.findByRole("region", { name: "Dashboard" })).toBeTruthy();
    expect(window.localStorage.getItem("home.fold.house")).toBe("1");
  });
  it("depois das 07:00, se a releitura falha, a presença de ontem não aparece como de hoje", async () => {
    setNow("2026-12-28T06:59:30Z");
    show();
    await screen.findByText("29 of 32 seen");
    db.fail = ["home_dashboard"];
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await waitFor(() => expect(screen.queryByText("29 of 32 seen")).toBeNull());
    expect(screen.getAllByText(/house numbers could not be loaded/).length).toBeGreaterThan(0);
  });
});
