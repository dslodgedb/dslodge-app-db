// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async () => ({ supabaseConfigured: true, supabase: (await import("./homeMocks")).supabase }));
vi.mock("@/lib/useOnDuty", async (orig) => ({ ...(await orig<typeof import("@/lib/useOnDuty")>()), useOnDuty: () => onDuty }));
let onDuty: { posts: unknown[]; loading: boolean; failed?: boolean };
let auth: Record<string, unknown> = {};
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("@/lib/useStaffList", () => ({ useStaffNames: () => new Map(), useStaffList: () => [] }));
import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider, useActiveLodge } from "@/lib/activeLodge";
import { ScopeSelect } from "@/components/ScopeSelect";
import { Today } from "../Today";
import { A, C, db, READS, resetDb } from "./homeMocks";

HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
beforeEach(() => {
  window.localStorage.clear();
  resetDb([A, C]);
  onDuty = { posts: [], loading: false };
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
  it("each house card shows On duty, Occupied beds and Pending tasks and opens the house", async () => {
    db.earlier = 5;
    onDuty = { posts: [
      { id: "p", staff_id: "s", function: "office", lodge_id: "a", started_at: "2026-12-27T08:00:00Z", staff: { full_name: "Siobhán Doyle", display_name: null } },
      { id: "f", staff_id: "f", function: "float", lodge_id: null, started_at: "2026-12-27T08:00:00Z", staff: { full_name: "Mark Reilly", display_name: null } }], loading: false };
    show();
    expect(selected()).toBe("Management");
    const card = await screen.findByRole("article", { name: "Amiens St." });
    await within(card).findByText("32 / 37");
    expect([...card.querySelectorAll("dl > div")].map((d) => d.textContent)).toEqual(["On dutySiobhán Doyle, Mark Reilly (Float)", "Occupied beds32 / 37", "Pending tasks5"]);
    fireEvent.click(within(card).getByRole("button", { name: "View house: Amiens St." }));
    expect(selected()).toBe("Amiens St.");
  });
  it("order: title, Notice Board, House overview, Needs attention, then the day ruler and the rest", async () => {
    const { container } = show();
    await screen.findByRole("heading", { name: "Staffing" });
    expect(container.querySelector("h1")!.textContent).toBe("Management overview");
    expect([...container.querySelectorAll("h1,h2")].map((h) => h.textContent)).toEqual(["Management overview", "Notice Board", "House overview", "Needs attention", "Operational day", "Quick actions", "Staffing", "Analytics"]);
    expect(screen.queryByText(/Good (morning|afternoon|evening)/)).toBeNull();
  });
  it("a Roster that cannot be read is not shown as nobody on duty", async () => {
    onDuty = { posts: [], loading: false, failed: true };
    show();
    const card = await screen.findByRole("article", { name: "Amiens St." });
    expect(card.querySelector("dl > div")!.textContent).toBe("On dutyCould not be checked");
  });
  it("one house failing says so and shows no zeros for it", async () => {
    db.broken = "c";
    show();
    const card = await screen.findByRole("article", { name: "Connolly" });
    expect(await within(card).findByText(/Connolly could not be checked/)).toBeTruthy();
    expect(card.textContent).not.toMatch(/\d/);
    await within(screen.getByRole("article", { name: "Amiens St." })).findByText("32 / 37");
  });
  it("New Notice in the title opens the editor; a house preview has none", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "New Notice" }));
    expect(screen.getByRole("textbox", { name: /^Title/ })).toBeTruthy();
    cleanup(); show();
    choose("Amiens St.");
    expect(screen.queryByRole("button", { name: "New Notice" })).toBeNull();
  });
  it("escolher Amiens troca a casa ativa e mostra View as house; o cartão da casa também abre", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "View house: Connolly" }));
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
    expect(await screen.findByRole("link", { name: /Amiens.*3 maintenance request/ })).toBeTruthy();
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
      await within(await screen.findByRole("article", { name: "Connolly" })).findByText("32 / 37");
      db.fail = ["home_dashboard"];
      await act(async () => { vi.advanceTimersByTime(60_000); });
      await waitFor(() => expect(screen.queryByText("32 / 37")).toBeNull());
      expect(screen.getByRole("article", { name: "Connolly" }).textContent).toContain("could not be checked");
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
  it("o Notice Board vem logo abaixo do título, um só, em toda Home", async () => {
    const check = (container: HTMLElement) => {
      expect(container.querySelectorAll(".notice-board")).toHaveLength(1);
      expect(container.querySelector(".page-title")!.nextElementSibling).toBe(container.querySelector(".notice-board"));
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
