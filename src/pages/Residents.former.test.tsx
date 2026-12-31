// @vitest-environment jsdom
// Former: última cama e saída, ordem por saída, nome abre no Handover e a volta restaura a lista.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/useOccupancy", async (orig) => ({ ...(await orig<typeof import("@/lib/useOccupancy")>()), useOccupancy: () => ({ loading: false, error: null, reload: vi.fn(), beds: [] }) }));
const stay = (lodge: string, bed: string, ended: string | null) => ({ status: ended ? "ended" : "active", ended_at: ended, lodge_id: lodge, beds: { label: bed } });
const people = [
  { id: "w1", first_name: "Ari", last_name: "West", date_of_birth: null, pass_id: null, stays: [stay("a", "2A", "2026-12-01T12:00:00Z")] },
  { id: "m1", first_name: "Morgan", last_name: "Vale", date_of_birth: "1988-06-12", pass_id: "900021", stays: [stay("a", "5A", "2026-10-01T12:00:00Z"), stay("a", "3B", "2026-12-20T12:00:00Z"), stay("c", "9C", "2026-12-24T12:00:00Z")] },
  { id: "x1", first_name: "Still", last_name: "Here", date_of_birth: null, pass_id: null, stays: [stay("a", "1A", "2026-01-01T12:00:00Z"), stay("a", "1B", null)] },
];
let result: { data: unknown; error: unknown } = { data: people, error: null };
let elsewhere: string[] = [];
const rpc = vi.fn(async (n: string, _a?: unknown) => ({ data: n === "residents_living_elsewhere" ? elsewhere : [], error: null }));
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "order"]) q[m] = () => q; q.range = async () => result; return q; } },
}));
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId: "a", setActiveId: vi.fn(), lodge: undefined }) }));
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }];
let auth: Record<string, unknown>;
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { saveResidentsView } from "@/lib/residentsView";
import { Residents } from "./Residents";

function Profile() {
  const l = useLocation();
  return <><p data-testid="at">{l.pathname + l.search} {JSON.stringify(l.state)}</p><Link to="/residents" state={{ restore: true }}>back</Link><Link to="/residents">menu</Link></>;
}
const show = () => render(<I18nProvider><ToastProvider><MemoryRouter initialEntries={["/residents"]}><Routes><Route path="/residents" element={<Residents />} /><Route path="/residents/:id" element={<Profile />} /></Routes></MemoryRouter></ToastProvider></I18nProvider>);
const openFormer = async () => { show(); fireEvent.click(screen.getByRole("tab", { name: "Former" })); await screen.findByText("Morgan Vale"); };
const rows = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
const scrollTo = vi.fn();
beforeEach(() => {
  elsewhere = [];
  result = { data: people, error: null };
  auth = { isManagement: true, staff: { id: "me" }, canWriteLodge: () => true, lodges };
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo; scrollTo.mockClear(); rpc.mockClear();
});
afterEach(cleanup);

describe("Former", () => {
  it("Voltar restaura o filtro de Warnings mesmo se a pessoa abriu o perfil antes de os Warnings chegarem", async () => {
    let release = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => { release = () => r({ data: [], error: null }); }));
    saveResidentsView("me", { tab: "current", house: "a", lodge: "a", term: "", room: "", warnings: "final", sort: { key: "bed", dir: "asc" }, scroll: 9, focusId: null });
    show();
    expect(scrollTo).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 9));
    expect((screen.getByLabelText("Warnings") as HTMLSelectElement).value).toBe("final");
  });
  it("ordena pela última saída na casa, com a última cama; quem voltou não aparece", async () => {
    await openFormer();
    expect(rows()).toEqual([
      ["Morgan Vale", "12 Jun 1988", "900021", "3B", "20 Dec 2026", "Readmit"],
      ["Ari West", "Not recorded", "—", "2A", "01 Dec 2026", "Readmit"],
    ]);
  });
  it("com All, vale a última saída em qualquer casa e a casa aparece", async () => {
    await openFormer();
    fireEvent.change(screen.getByLabelText("House"), { target: { value: "" } });
    expect(rows()[0]).toEqual(["Morgan Vale", "12 Jun 1988", "900021", "9C", "Connolly", "24 Dec 2026", "Readmit"]);
  });
  it("ordena por nome quando pedido e busca sem acento", async () => {
    await openFormer();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "last" } });
    expect(rows().map((r) => r[0])).toEqual(["Vale, Morgan", "West, Ari"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "VÁLE" } });
    expect(rows()).toHaveLength(1);
  });
  it("o nome abre na aba Handover e não admite ninguém", async () => {
    await openFormer();
    expect(screen.getByRole("link", { name: "Morgan Vale" }).getAttribute("href")).toBe("/residents/m1?tab=handover");
    fireEvent.click(screen.getByRole("link", { name: "Morgan Vale" }));
    expect(screen.getByTestId("at").textContent).toBe('/residents/m1?tab=handover {"from":"former"}');
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("admit_resident");
  });
  it("voltar restaura aba, busca, posição e foco", async () => {
    await openFormer();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "dob" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Morgan" } });
    Object.defineProperty(window, "scrollY", { value: 420, configurable: true });
    fireEvent.click(screen.getByRole("link", { name: "Morgan Vale" }));
    fireEvent.click(screen.getByText("back"));
    await screen.findByText("Morgan Vale");
    expect(screen.getByRole("tab", { name: "Former" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("Morgan");
    expect((screen.getByLabelText("Order") as HTMLSelectElement).value).toBe("dob");
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 420));
    expect(document.activeElement?.textContent).toBe("Morgan Vale");
  });
  it("entrar pelo menu começa limpo", async () => {
    await openFormer();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Morgan" } });
    fireEvent.click(screen.getByRole("link", { name: "Morgan Vale" }));
    fireEvent.click(screen.getByText("menu"));
    expect(screen.getByRole("tab", { name: "Living here" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
  it("falha ao carregar mostra o erro e Try again, não lista vazia", async () => {
    result = { data: null, error: { message: "network" } };
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Former" }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("No residents found.")).toBeNull();
    result = { data: people, error: null };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Morgan Vale")).toBeTruthy();
  });
  it("conta de casa também vê Readmit; clicar abre o formulário, não o perfil", async () => {
    auth = { ...auth, isManagement: false, post: null, isStation: true, canWriteLodge: (id: string) => id === "a", lodges: [lodges[0]] };
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    await openFormer();
    fireEvent.click(screen.getByRole("button", { name: "Readmit Morgan Vale" }));
    expect(screen.getByRole("dialog").textContent).toContain("Readmit resident");
    expect(screen.queryByTestId("at")).toBeNull();
  });
  it("quem saiu daqui mas mora na outra casa não recebe Readmit", async () => {
    elsewhere = ["m1"];
    await openFormer();
    expect(within(screen.getByText("Morgan Vale").closest("tr")!).getByText("Living in the other house")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Readmit Morgan Vale" })).toBeNull();
    expect(screen.getByRole("button", { name: "Readmit Ari West" })).toBeTruthy();
  });
  it("enquanto carrega não diz que está vazio", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Former" }));
    expect(screen.queryByText("No residents found.")).toBeNull();
  });
});
