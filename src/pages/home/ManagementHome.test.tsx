// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async () => ({ supabaseConfigured: true, supabase: (await import("./homeMocks")).supabase }));
vi.mock("@/lib/useOnDuty", async (orig) => ({ ...(await orig<typeof import("@/lib/useOnDuty")>()), useOnDuty: () => ({ posts: [], loading: false }) }));
let auth: Record<string, unknown> = {};
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider, useActiveLodge } from "@/lib/activeLodge";
import { ScopeSelect } from "@/components/ScopeSelect";
import { Today } from "../Today";
import { A, C, db, READS, resetDb } from "./homeMocks";

beforeEach(() => {
  window.localStorage.clear();
  resetDb([A, C]);
  auth = { lodges: [A, C], post: null, staff: { full_name: "Seán Murphy", display_name: null, role: "manager", home_lodge_id: null }, isManagement: true, isStation: false, serverOffsetMs: 0 };
});
afterEach(cleanup);
const Top = () => { const { activeId, setActiveId } = useActiveLodge(); return <><output data-testid="active">{activeId}</output><button onClick={() => setActiveId("c")}>top Connolly</button><ScopeSelect /></>; };
const show = () => render(<I18nProvider><MemoryRouter><ActiveLodgeProvider><Top /><Today /></ActiveLodgeProvider></MemoryRouter></I18nProvider>);
const tab = (name: string) => screen.getByRole("tab", { name });
const scope = () => screen.getByRole("button", { name: /Active house/ });
const selected = () => scope().textContent;
const choose = (name: string) => { fireEvent.click(scope()); fireEvent.click(screen.getByRole("option", { name })); };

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
    choose("Amiens St.");
    expect(screen.getByTestId("active").textContent).toBe("a");
    expect(screen.getByText("View as house")).toBeTruthy();
    expect(await screen.findByText("4 of 7 complete")).toBeTruthy();
  });
  it("trocar a casa no topo com uma casa aberta troca a visão; em Management fica em Management", async () => {
    show();
    fireEvent.click(screen.getByText("top Connolly"));
    expect(selected()).toBe("Management");
    choose("Amiens St.");
    fireEvent.click(screen.getByText("top Connolly"));
    expect(selected()).toBe("Connolly");
  });
  it("a visão da casa não assina nada: só leituras, e só daquela casa", async () => {
    show();
    await screen.findByRole("article", { name: "Connolly" });
    choose("Connolly");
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
  it("depois das 07:00, se a releitura falha, os cartões das casas não mostram números de ontem", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-12-28T06:59:30Z") });
    try {
      show();
      await screen.findByRole("article", { name: "Connolly" });
      db.fail = ["home_dashboard"];
      await act(async () => { vi.advanceTimersByTime(60_000); });
      await waitFor(() => expect(screen.queryByRole("article", { name: "Connolly" })).toBeNull());
    } finally { vi.useRealTimers(); }
  });
  it.each([["Float", { function: "float", lodge_id: null, started_at: "2026-12-27T08:00:00Z" }], ["sem posto", null]])("equipe %s: alertas e avisos das duas casas, e escolhe a casa dos blocos", async (_n, post) => {
    auth = { ...auth, isManagement: false, post, staff: { full_name: "Porter B", display_name: null, role: "porter", home_lodge_id: null } };
    show();
    await screen.findByText("4 of 7 complete");
    expect(db.calls.filter((c) => c.name === "attention_items").map((c) => c.args.p_lodge).sort()).toEqual(["a", "c"]);
    expect((await screen.findByRole("link", { name: /maintenance request/ })).textContent).toContain("Amiens");
    expect(screen.queryByRole("tab", { name: "Management" })).toBeNull();
    fireEvent.click(tab("Connolly"));
    await waitFor(() => expect(db.calls.filter((c) => c.name === "shift_tasks").at(-1)!.args.p_lodge).toBe("c"));
  });
  it("equipe no Office: só a casa do posto, sem escolha", async () => {
    auth = { ...auth, isManagement: false, post: { function: "office", lodge_id: "c", started_at: "2026-12-27T08:00:00Z" }, staff: { full_name: "Porter B", display_name: null, role: "porter", home_lodge_id: null } };
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(new Set(db.calls.filter((c) => c.name === "attention_items").map((c) => c.args.p_lodge))).toEqual(new Set(["c"]));
  });
  it("o Notice Board vem logo abaixo da busca, um só, em toda Home", async () => {
    const check = (container: HTMLElement) => {
      expect(container.querySelectorAll(".notice-board")).toHaveLength(1);
      expect(container.querySelector(".quickbar")!.nextElementSibling).toBe(container.querySelector(".notice-board"));
    };
    let { container } = show();
    check(container);
    choose("Amiens St.");
    check(container);
    cleanup();
    resetDb([A]);
    auth = { ...auth, lodges: [A], isManagement: false, isStation: true, staff: { full_name: "Amiens Reception", display_name: null, role: "station", home_lodge_id: "a" } };
    ({ container } = show());
    check(container);
    await screen.findByText("4 of 7 complete");
  });
});
