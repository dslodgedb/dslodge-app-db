// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async () => ({ supabaseConfigured: true, supabase: (await import("./homeMocks")).supabase }));
let onDuty: { posts: unknown[]; loading: boolean; failed?: boolean } = { posts: [], loading: false };
vi.mock("@/lib/useOnDuty", async (orig) => ({ ...(await orig<typeof import("@/lib/useOnDuty")>()), useOnDuty: () => onDuty }));
let auth: Record<string, unknown> = {};
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
import { I18nProvider } from "@/i18n";
import { A, db, resetDb } from "./homeMocks";
vi.mock("@/lib/useStaffList", () => ({ useStaffNames: () => new Map([["s", "Porter B"]]), useStaffList: () => [] }));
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
  it("title is Day shift or Night shift with its hours and who is on duty", async () => {
    onDuty = { posts: [{ id: "f", staff_id: "f", function: "float", lodge_id: null, started_at: "2026-12-27T08:00:00Z", staff: { full_name: "Float D", display_name: null } }], loading: false };
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Day shift");
    expect((await screen.findByText("On duty · Porter B")).closest("header")!.textContent).toContain("07:00 – 19:00");
    expect(screen.getByText("Float · Float D")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open shift" })).toBeNull();
    cleanup();
    setNow("2026-12-27T23:10:00Z");
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night shift");
    expect(screen.getByText("19:00 – 07:00")).toBeTruthy();
  });
  it("no open shift: Open shift leads to the Handover; a failure never says so", async () => {
    db.shifts = [];
    show();
    expect((await screen.findByRole("link", { name: "Open shift" })).getAttribute("href")).toBe("/handover");
    cleanup();
    db.fail = ["handover_shifts"];
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.queryByRole("link", { name: "Open shift" })).toBeNull();
  });
  it("when shift or Roster cannot be read, it says so instead of Nobody", async () => {
    db.fail = ["handover_shifts"];
    show();
    expect(await screen.findByText("On duty · Could not be checked")).toBeTruthy();
    expect(screen.getByText("Float · Nobody")).toBeTruthy();
    cleanup();
    onDuty = { posts: [], loading: false, failed: true };
    show();
    expect(await screen.findByText("Float · Could not be checked")).toBeTruthy();
  });
  it("order: title, urgent strip, Notice Board, Welfare checks, Shift tasks and Recent entries, then the rest", async () => {
    db.counts = { checks: 1, maintenance: 2 };
    const { container } = show();
    await screen.findByText("4 of 7 complete");
    expect([...container.querySelectorAll("h1,h2,.attention-strip.is-now")].map((h) => h.className.includes("attention") ? h.getAttribute("aria-label") : h.textContent))
      .toEqual(["Day shift", "Needs attention now", "Notice Board", "Welfare checks", "Shift tasks", "Recent entries", "Other alerts", "Quick actions", "Presence", "House summary"]);
    expect(within(screen.getByRole("region", { name: "Needs attention now" })).getAllByRole("listitem")).toHaveLength(1);
  });
  it("no urgent item: no strip", async () => {
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.queryByRole("region", { name: "Needs attention now" })).toBeNull();
  });
  it("Welfare checks: done has a tick, the next says Next, a late one says Late", async () => {
    setNow("2026-12-27T23:10:00Z");
    show();
    const c = await card("Welfare checks");
    const pills = (await within(c).findAllByRole("listitem")).map((x) => [x.className.match(/is-(\w+)/)![1], x.textContent]);
    expect(pills[0]).toEqual(["done", expect.stringMatching(/^20:00/)]);
    expect(pills[1]).toEqual(["late", expect.stringMatching(/^22:00.*Late/)]);
    expect(pills.at(-1)).toEqual(["next", expect.stringMatching(/^00:00.*Next/)]);
  });
  it("a task row opens Daily Tasks and signs nothing", async () => {
    show();
    const c = await card("Shift tasks");
    expect((await within(c).findByRole("link", { name: /Wipe tables/ })).getAttribute("href")).toBe("/tasks");
    expect(within(c).queryByRole("checkbox")).toBeNull();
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
    expect((await screen.findByRole("link", { name: /Open the 18:00 Check-In/ })).getAttribute("href")).toBe("/sheet");
    cleanup();
    setNow("2026-12-27T23:10:00Z"); // 22:00 atrasado; próximo é a ronda das 00:00
    show();
    expect((await screen.findByRole("link", { name: /Open the 00:00 Welfare Check/ })).getAttribute("href")).toBe("/handover");
    expect(screen.getByRole("link", { name: /Open the 22:00 Check-In/ })).toBeTruthy();
  });
  it("às 19:00 as tarefas passam ao turno da noite sem recarregar", async () => {
    setNow("2026-12-27T18:59:30Z");
    show();
    await screen.findByText("4 of 7 complete");
    expect(db.calls.filter((c) => c.name === "shift_tasks").at(-1)!.args.p_shift).toBe("day");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await waitFor(() => expect(db.calls.filter((c) => c.name === "shift_tasks").at(-1)!.args.p_shift).toBe("night"));
    expect(screen.getByRole("heading", { level: 1, name: "Night shift" })).toBeTruthy();
  });
  it("carregando quem está de serviço, não diz Nobody", async () => {
    onDuty = { posts: [], loading: true };
    show();
    await screen.findByText("4 of 7 complete");
    expect(screen.queryByText(/Nobody/)).toBeNull();
    expect(screen.getAllByText(/· Loading…/).length).toBeGreaterThan(0);
  });
  it("nobody on duty is said only after loading", async () => {
    db.shifts = [];
    show();
    expect(await screen.findByText("On duty · Nobody")).toBeTruthy();
    expect(screen.getByText("Float · Nobody")).toBeTruthy();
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
