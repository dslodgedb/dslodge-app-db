// @vitest-environment jsdom
// Lista de residentes: abre na casa ativa (a do tema no topo); "All" continua disponível.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Over = Record<string, unknown>;
const bed = (id: string, lodge: string, first: string | null, last: string, over: Over = {}) => ({
  bed_id: id, bed_label: id, room_id: "r" + lodge + id.slice(0, -1), room_code: id.slice(0, -1), room_kind: "room", lodge_id: lodge, bed_status: "in_use", resident_id: first && "res" + id,
  first_name: first, last_name: first && last, date_of_birth: null, pass_id: null, stay_id: first && "s" + id, stay_status: first && "active", admitted_at: null, resident_since: null, final_warning: false, ...over,
});
const base = [bed("1A", "a", "Aaron", "Amiens"), bed("2A", "c", "Connor", "Connolly")];
const full = [
  bed("1A", "a", "Rowan", "Ellis", { pass_id: "DEMO-001", date_of_birth: "1986-05-08", admitted_at: "2026-12-14T12:00:00Z", resident_since: "2026-09-25T12:00:00Z" }),
  bed("2A", "a", "Milo", "Carter"), bed("2B", "a", "Taylor", "Shaw", { final_warning: true }), bed("2C", "a", null, ""), bed("9A", "c", "Connor", "Connolly"),
];
let beds: unknown[] = base;
let bedsError: unknown = null;
const reload = vi.fn();
vi.mock("@/lib/useOccupancy", async (orig) => ({ ...(await orig<typeof import("@/lib/useOccupancy")>()), useOccupancy: () => ({ loading: false, error: bedsError, reload, beds }) }));
let warnings: { data: unknown; error: unknown } = { data: [], error: null };
const rpc = vi.fn(async (_name: string, _args?: unknown) => warnings);
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
let active = "a";
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId: active, setActiveId: vi.fn(), lodge: undefined }) }));
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }];
const admin = { isManagement: true, post: null, staff: { id: "me" }, canWriteLodge: () => true, lodges };
const house = { ...admin, isManagement: false, isStation: true, lodges: [lodges[0]], canWriteLodge: (id: string) => id === "a" };
let auth: Record<string, unknown> = admin;
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { saveResidentsView } from "@/lib/residentsView";
import { Residents } from "./Residents";

const tree = () => <I18nProvider><ToastProvider><MemoryRouter><Residents /></MemoryRouter></ToastProvider></I18nProvider>;
const show = () => render(tree());
beforeEach(() => { beds = base; bedsError = null; auth = admin; active = "a"; warnings = { data: [], error: null }; rpc.mockClear(); });
afterEach(cleanup);
const row = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("link")[0].textContent);

describe("Residents: casa", () => {
  it("abre só com os residentes da casa ativa", () => {
    show();
    expect(screen.getByText("Aaron Amiens")).toBeTruthy();
    expect(screen.queryByText("Connor Connolly")).toBeNull();
  });
  it("acompanha a casa ativa quando ela é Connolly", () => {
    active = "c";
    show();
    expect(screen.getByText("Connor Connolly")).toBeTruthy();
    expect(screen.queryByText("Aaron Amiens")).toBeNull();
  });
  it("All mostra as duas casas", () => {
    show();
    fireEvent.change(screen.getByLabelText(/house/i), { target: { value: "" } });
    expect(screen.getByText("Aaron Amiens")).toBeTruthy();
    expect(screen.getByText("Connor Connolly")).toBeTruthy();
  });
});

describe("Residents: lista", () => {
  beforeEach(() => {
    beds = full;
    warnings = { data: [{ stay_id: "s2A", total: 1, final_active: false }, { stay_id: "s2B", total: 2, final_active: true }], error: null };
  });
  it("mostra a data de entrada, não a da cama atual", () => {
    show();
    expect(row("Rowan Ellis").textContent).toMatch(/1A.*DEMO-001.*08 May 1986.*25 Sep 2026/s);
    expect(row("Rowan Ellis").textContent).not.toContain("14 Dec 2026");
  });
  it("Warnings: traço, 1 Warning e 2 · Final Warning, com link para a aba", async () => {
    show();
    const link = await screen.findByRole("link", { name: /^1 Warning/ });
    expect(link.getAttribute("href")).toBe("/residents/res2A?tab=warnings");
    expect(within(row("Taylor Shaw")).getByRole("link", { name: /2 · Final Warning/ })).toBeTruthy();
    expect(within(row("Rowan Ellis")).getByText("—")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("current_stay_warnings", { p_lodge: "a" });
  });
  it("totais filtram a lista e Current residents limpa", async () => {
    show();
    const withW = await screen.findByRole("button", { name: /^2\s*With warnings/ });
    fireEvent.click(withW);
    expect(withW.getAttribute("aria-pressed")).toBe("true");
    expect(names()).toEqual(["Milo Carter", "Taylor Shaw"]);
    fireEvent.click(screen.getByRole("button", { name: /^1\s*Final warnings/ }));
    expect(names()).toEqual(["Taylor Shaw"]);
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^3\s*Current residents/ }));
    expect(names()).toHaveLength(3);
  });
  it("Available beds leva ao mapa de camas", () => {
    show();
    expect(screen.getByRole("link", { name: /1\s*Available beds/ }).getAttribute("href")).toBe("/beds");
  });
  it("falha ao carregar os Warnings: Unavailable, filtro desligado e nenhum zero falso", async () => {
    warnings = { data: null, error: { message: "network" } };
    show();
    await waitFor(() => expect(screen.getAllByText("Unavailable").length).toBe(5)); // 3 linhas + 2 totais
    expect((screen.getByLabelText("Warnings") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /With warnings/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(row("Rowan Ellis")).queryByText("—")).toBeNull();
  });
  it("the four totals are one strip and still filter or open Bed map", async () => {
    show();
    const strip = screen.getByRole("group", { name: "Totals" });
    expect(strip.classList.contains("res-strip")).toBe(true);
    expect(strip.children).toHaveLength(4);
    fireEvent.click(await within(strip).findByRole("button", { name: /^1\s*Final warnings/ }));
    expect(names()).toEqual(["Taylor Shaw"]);
    expect(within(strip).getByRole("link", { name: /Available beds/ }).getAttribute("href")).toBe("/beds");
  });
  it("on a phone the filters open in a panel and the button shows how many are active", async () => {
    show();
    const more = screen.getByRole("button", { name: "Filters" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(more.getAttribute("aria-controls")!)!;
    expect(panel.classList.contains("is-open")).toBe(true);
    fireEvent.change(within(panel).getByLabelText("Room"), { target: { value: "ra2" } });
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeTruthy();
    await waitFor(() => expect((within(panel).getByLabelText("Warnings") as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(within(panel).getByLabelText("Warnings"), { target: { value: "final" } });
    expect(screen.getByRole("button", { name: "Filters (2)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
  });
  it("Room 2 comes before Room 10", () => {
    beds = [bed("2A", "a", "Milo", "Carter"), bed("10A", "a", "Rowan", "Ellis")];
    show();
    expect(names()).toEqual(["Milo Carter", "Rowan Ellis"]);
    expect(within(screen.getByLabelText("Room")).getAllByRole("option").map((o) => o.textContent)).toEqual(["All rooms", "Room 2", "Room 10"]);
  });
  it("coming back from a profile restores search, filters, position and focus", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    saveResidentsView("me", { tab: "current", house: "a", lodge: "a", term: "taylor", room: "ra2", warnings: "final", sort: { key: "bed", dir: "asc" }, scroll: 300, focusId: "res2B" });
    show();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 300));
    expect(names()).toEqual(["Taylor Shaw"]);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("taylor");
    expect(screen.getByRole("button", { name: "Filters (2)" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Taylor Shaw");
  });
  it("filtro de quarto e Clear filters", () => {
    show();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Room"), { target: { value: "ra2" } });
    expect(names()).toEqual(["Milo Carter", "Taylor Shaw"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(names()).toHaveLength(3);
  });
  it("coluna House só quando All está escolhido", () => {
    show();
    expect(screen.queryByRole("columnheader", { name: "House" })).toBeNull();
    fireEvent.change(screen.getByLabelText("House"), { target: { value: "" } });
    expect(screen.getByRole("columnheader", { name: "House" })).toBeTruthy();
    expect(names()).toHaveLength(4);
  });
  it("conta de casa vê Admit Resident", () => {
    auth = house;
    show();
    expect(screen.getByRole("button", { name: "Admit Resident" })).toBeTruthy();
  });
  it("menu da linha: teclado, Esc devolve o foco, Copy PASS ID só quando existe", () => {
    show();
    const more = screen.getByRole("button", { name: "More actions for Rowan Ellis" });
    fireEvent.click(more);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["View profile", "Copy PASS ID", "New Warning"]);
    expect(document.activeElement?.textContent).toBe("View profile");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Copy PASS ID");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);
    fireEvent.click(screen.getByRole("button", { name: "More actions for Milo Carter" }));
    expect(screen.queryByRole("menuitem", { name: "Copy PASS ID" })).toBeNull();
  });
  it("falha ao carregar as camas mostra o erro e Try again, não uma lista vazia", () => {
    beds = []; bedsError = { message: "network" };
    show();
    expect(screen.queryByText("No residents found.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalled();
  });
  it("trocar de casa no topo solta o filtro de quarto da outra casa", () => {
    beds = [...full, bed("2A", "c", "Shay", "Connolly")];
    const { rerender } = render(tree());
    fireEvent.change(screen.getByLabelText("Room"), { target: { value: "ra2" } });
    active = "c";
    rerender(tree());
    expect(names()).toEqual(["Connor Connolly", "Shay Connolly"]);
  });
  it("Final Warning que não é desta estadia continua sinalizado", async () => {
    beds = [bed("1A", "a", "Rowan", "Ellis", { final_warning: true })];
    warnings = { data: [], error: null };
    show();
    expect(await screen.findByRole("link", { name: /^Final Warning on record/ })).toBeTruthy();
  });
  it("carregando os Warnings não é falha: nada de Unavailable", () => {
    show();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });
  it("Order muda a ordem, a seta inverte e o sobrenome vem primeiro", () => {
    show();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "last" } });
    expect(names()).toEqual(["Carter, Milo", "Ellis, Rowan", "Shaw, Taylor"]);
    fireEvent.click(screen.getByRole("button", { name: "Ascending" }));
    expect(names()).toEqual(["Shaw, Taylor", "Ellis, Rowan", "Carter, Milo"]);
    expect(screen.getByRole("button", { name: "Descending" })).toBeTruthy();
    expect(document.querySelector("tr.new-room")).toBeNull();
  });
  it("clicar no cabeçalho ordena, com aria-sort; sem PASS ID fica no fim", () => {
    beds = [bed("1A", "a", "Ana", "One", { pass_id: "18182" }), bed("2A", "a", "Bob", "Two"), bed("3A", "a", "Cat", "Three", { pass_id: "9886" })];
    show();
    const head = screen.getByRole("columnheader", { name: "PASS ID" });
    expect(head.getAttribute("aria-sort")).toBe("none");
    fireEvent.click(within(head).getByRole("button"));
    expect(names()).toEqual(["Cat Three", "Ana One", "Bob Two"]);
    expect(head.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(within(head).getByRole("button"));
    expect(names()).toEqual(["Ana One", "Cat Three", "Bob Two"]);
  });
  it("a ordem volta ao padrão ao trocar de aba", () => {
    show();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "dob" } });
    fireEvent.click(screen.getByRole("tab", { name: "Former" }));
    expect((screen.getByLabelText("Order") as HTMLSelectElement).value).toBe("exit");
  });
});
