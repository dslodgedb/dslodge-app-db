// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async () => ({ supabaseConfigured: true, supabase: (await import("./homeMocks")).supabase }));
vi.mock("@/lib/useOnDuty", async (orig) => ({ ...(await orig<typeof import("@/lib/useOnDuty")>()), useOnDuty: () => ({ posts: [], loading: false }) }));
let auth: Record<string, unknown> = {};
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider, useActiveLodge } from "@/lib/activeLodge";
import { Today } from "../Today";
import { A, C, db, READS, resetDb } from "./homeMocks";

beforeEach(() => {
  window.localStorage.clear();
  resetDb([A, C]);
  auth = { lodges: [A, C], post: null, staff: { full_name: "Seán Murphy", display_name: null, role: "manager", home_lodge_id: null }, isManagement: true, isStation: false, serverOffsetMs: 0 };
});
afterEach(cleanup);
const Top = () => { const { activeId, setActiveId } = useActiveLodge(); return <><output data-testid="active">{activeId}</output><button onClick={() => setActiveId("c")}>top Connolly</button></>; };
const show = () => render(<I18nProvider><MemoryRouter><ActiveLodgeProvider><Top /><Today /></ActiveLodgeProvider></MemoryRouter></I18nProvider>);
const tab = (name: string) => screen.getByRole("tab", { name });
const selected = () => screen.getAllByRole("tab").find((x) => x.getAttribute("aria-selected") === "true")?.textContent;

describe("Home do Admin", () => {
  it("abre em Management com as duas casas", async () => {
    show();
    expect(selected()).toBe("Management");
    const amiens = await screen.findByRole("article", { name: "Amiens St." });
    expect(within(amiens).getByText("29/32")).toBeTruthy();
    expect(within(amiens).getByText("1/3")).toBeTruthy();
    expect(screen.getByRole("article", { name: "Connolly" })).toBeTruthy();
    expect((await screen.findByRole("link", { name: /maintenance request/ })).textContent).toContain("Amiens");
  });
  it("escolher Amiens troca a casa ativa e mostra View as house; o cartão da casa também abre", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Open Connolly" }));
    expect(screen.getByTestId("active").textContent).toBe("c");
    expect(selected()).toBe("Connolly");
    fireEvent.click(tab("Amiens"));
    expect(screen.getByTestId("active").textContent).toBe("a");
    expect(screen.getByText("View as house")).toBeTruthy();
    expect(await screen.findByText("4 of 7 complete")).toBeTruthy();
  });
  it("trocar a casa no topo com uma casa aberta troca a aba; em Management fica em Management", async () => {
    show();
    fireEvent.click(screen.getByText("top Connolly"));
    expect(selected()).toBe("Management");
    fireEvent.click(tab("Amiens"));
    fireEvent.click(screen.getByText("top Connolly"));
    expect(selected()).toBe("Connolly");
  });
  it("a visão da casa não assina nada: só leituras, e só daquela casa", async () => {
    show();
    await screen.findByRole("article", { name: "Connolly" });
    fireEvent.click(tab("Connolly"));
    await screen.findByText("4 of 7 complete");
    db.calls.length = 0;
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(db.calls.some((c) => c.name === "shift_tasks")).toBe(true));
    const rpcs = (await import("./homeMocks")).supabase.rpc.mock.calls.map(([n]) => n);
    expect(rpcs.filter((n) => !READS.includes(n))).toEqual([]);
    expect([...new Set(db.calls.flatMap((c) => [c.args.p_lodge, c.args.lodge_id]).filter(Boolean))]).toEqual(["c"]);
    expect(screen.queryByRole("button", { name: "New Notice" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /House summary/ }));
    // os gráficos somam as duas casas: não entram na visão de uma casa
    expect(screen.queryByRole("img", { name: /Occupancy/ })).toBeNull();
  });
  it("Staffing lista Office e Float das casas, Nobody em texto de aviso, com os atalhos", async () => {
    show();
    const s = (await screen.findByRole("heading", { name: "Staffing" })).closest("section")!;
    expect(within(s).getByText("Office — Amiens")).toBeTruthy();
    expect(within(s).getByText("Office — Connolly")).toBeTruthy();
    expect(within(s).getAllByText("Nobody").map((x) => x.className)).toEqual(["warn-text", "warn-text", "warn-text"]);
    expect(within(s).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/rota", "/hours", "/vacations"]);
  });
  it("Analytics começa fechado; os alertas continuam à vista", async () => {
    show();
    expect(await screen.findByRole("link", { name: /3 maintenance request/ })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Analytics/ }));
    expect(await screen.findByRole("group", { name: "Period" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /3 maintenance request/ })).toBeTruthy();
  });
  it("tarefas pendentes das casas aparecem para o Admin", async () => {
    db.earlier = 2;
    show();
    expect((await screen.findAllByRole("link", { name: /2 task\(s\) pending/ }))[0].getAttribute("href")).toBe("/tasks");
  });
  it("conta da casa nunca recebe a Home do Admin", async () => {
    resetDb([A]);
    auth = { ...auth, lodges: [A], isManagement: false, isStation: true, staff: { full_name: "Amiens Reception", display_name: null, role: "station", home_lodge_id: "a" } };
    show();
    expect(await screen.findByText("4 of 7 complete")).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.queryByText("View as house")).toBeNull();
  });
});
