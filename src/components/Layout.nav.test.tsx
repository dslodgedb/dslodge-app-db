// @vitest-environment jsdom
// Revisão 8: módulos do menu retraídos, com a soma das pendências no cabeçalho e o detalhe ao expandir.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let role = "manager";
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: async (name: string) => ({
      data: name === "pending_counts" ? { tasks: 4, maintenance: 13, absences: 0, checks: 0, rounds: 10, no_shows: 0 } : name === "unread_notifications_count" ? 29 : null,
      error: null,
    }),
    from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "is", "order", "in", "limit"]) q[m] = () => q; q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok); return q; },
  },
}));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: false }],
    post: null, serverOffsetMs: 0, signOut: () => {},
    staff: { id: "me", full_name: "Me", display_name: null, role, home_lodge_id: "a" },
    isManagement: role === "manager", isStation: role === "station", canWriteLodge: () => true,
  }),
}));
vi.mock("@/lib/useOnDuty", () => ({ useOnDuty: () => ({ posts: [], loading: false }), onDutyFor: () => null }));
vi.mock("@/pages/Maintenance", () => ({ MaintenanceReminder: () => null }));

import { I18nProvider } from "@/i18n";
import { GROUPS, Layout } from "./Layout";

const show = (path: string) => render(<I18nProvider><MemoryRouter initialEntries={[path]}><Layout /></MemoryRouter></I18nProvider>);
beforeEach(() => { role = "manager"; window.localStorage.clear(); });
afterEach(cleanup);

describe("menu lateral em módulos", () => {
  it("first visit: Residents and Operations open, Services and Team & Management closed", async () => {
    show("/");
    const open = async (n: RegExp) => (await screen.findByRole("button", { name: n })).getAttribute("aria-expanded");
    expect([await open(/^Residents/), await open(/^Operations/), await open(/^Services/), await open(/^Team & Management/)]).toEqual(["true", "true", "false", "false"]);
  });
  it("a saved choice still wins over the default", async () => {
    window.localStorage.setItem("nav.open", JSON.stringify(["nav.groupServices"]));
    show("/");
    expect((await screen.findByRole("button", { name: /^Services/ })).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /^Residents/ }).getAttribute("aria-expanded")).toBe("false");
  });
  it("the first group has no heading and is always there", async () => {
    window.localStorage.setItem("nav.open", "[]");
    show("/residents");
    const menu = document.querySelector<HTMLElement>(".sidebar")!;
    expect(await within(menu).findByRole("link", { name: /Home/ })).toBeTruthy();
    expect(within(menu).queryByText("Overview")).toBeNull();
    expect(menu.querySelector(".nav-group")!.classList.contains("is-open")).toBe(true);
  });
  it("Procedures is always in sight, for every account", async () => {
    expect(GROUPS[0].items.map((i) => i.to)).toEqual(["/", "/tasks", "/procedures", "/notifications"]);
    role = "station"; window.localStorage.setItem("nav.open", "[]"); show("/");
    expect((await screen.findAllByRole("link", { name: "Procedures" })).length).toBeGreaterThan(0);
  });
  it("Roster sits in Operations and only for management", async () => {
    expect(GROUPS.find((g) => g.label === "nav.groupOccurrences")!.items.map((i) => i.to)).toEqual(["/handover", "/maintenance", "/rota"]);
    show("/");
    expect((await screen.findAllByRole("link", { name: /Roster/ })).length).toBe(1);
    cleanup(); role = "station"; show("/");
    await screen.findByRole("button", { name: /^Operations/ });
    expect(screen.queryByRole("link", { name: /Roster/ })).toBeNull();
  });
  it("every route that existed before is still in the menu", () => {
    expect(GROUPS.flatMap((g) => g.items.map((i) => i.to)).sort()).toEqual(["/", "/tasks", "/procedures", "/notifications", "/residents", "/sheet", "/absences", "/no-shows", "/warnings", "/beds", "/continuity", "/handover", "/maintenance", "/fridge", "/deliveries", "/dinner", "/laundry", "/linen", "/rota", "/purchases", "/price-history", "/hours", "/vacations", "/reports", "/users", "/audit", "/settings"].sort());
  });
  it("only overdue checks are red; the other counts are neutral", async () => {
    show("/handover");
    const menu = document.querySelector<HTMLElement>(".sidebar")!;
    const count = async (n: RegExp) => within(await within(menu).findByRole("link", { name: n })).findByText(/\d/);
    expect((await count(/Handover/)).hasAttribute("data-alert")).toBe(true);
    expect((await count(/Maintenance/)).hasAttribute("data-alert")).toBe(false);
    expect((await count(/Daily Tasks/)).hasAttribute("data-alert")).toBe(false);
    expect((await within(menu).findByLabelText("23 pending in total")).hasAttribute("data-alert")).toBe(true);
  });
  it("o módulo da rota ativa abre sozinho e os outros ficam retraídos", async () => {
    show("/handover");
    const occ = await screen.findByRole("button", { name: /^Operations/ });
    expect(occ.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /Services/ }).getAttribute("aria-expanded")).toBe("false");
  });
  it("o cabeçalho soma os submódulos (10 + 13 = 23) e cada submódulo mostra o seu número", async () => {
    show("/handover");
    const occ = await screen.findByRole("button", { name: /^Operations/ });
    expect(await within(occ).findByLabelText("23 pending in total")).toBeTruthy();
    const panel = document.getElementById(occ.getAttribute("aria-controls")!)!;
    expect(within(panel).getByRole("link", { name: /Handover/ }).textContent).toContain("10");
    expect(within(panel).getByRole("link", { name: /Maintenance/ }).textContent).toContain("13");
  });
  it("clicar no módulo alterna e a escolha fica guardada", async () => {
    show("/");
    const services = await screen.findByRole("button", { name: /Services/ });
    fireEvent.click(services);
    expect(services.getAttribute("aria-expanded")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem("nav.open")!)).toContain("nav.groupServices");
    fireEvent.click(services);
    expect(services.getAttribute("aria-expanded")).toBe("false");
  });
  it("conta de casa não vê Notifications", async () => {
    role = "station";
    show("/");
    await screen.findByRole("button", { name: /^Operations/ });
    expect(screen.queryByRole("link", { name: /Notifications/ })).toBeNull();
  });

  it("o topo mostra o perfil abreviado (Manager, não 'Manager (Admin)') para caber em qualquer nome", async () => {
    show("/");
    await screen.findByRole("button", { name: /^Operations/ });
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    const who = document.querySelector(".topbar .user-menu-who")!;
    expect(who.textContent).toBe("MeManager");
  });
});
