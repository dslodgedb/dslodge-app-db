// @vitest-environment jsdom
// Perfil em abas: uma estadia mesmo com troca de cama, Handover completo a partir do mais recente, e toda ação antiga continua lá.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const bed = (id: string, label: string, from: string, to: string | null, prev: string | null, over: Row = {}): Row => ({
  id, lodge_id: "a", lodge_code: "AMIENS", room_code: label.slice(0, -1), room_kind: "room", bed_number: 1, bed_label: label, status: to ? "ended" : "active", admitted_at: from, ended_at: to,
  end_reason: to ? "transfer" : null, out_reason: null, out_decided_at: null, out_decided_by_name: null, version: 1, transfer_from_stay_id: prev, ...over,
});
const old = bed("s0", "5A", "2025-03-01T12:00:00Z", "2025-04-01T12:00:00Z", null, { end_reason: "out", out_reason: "Moving out" });
const rowan = [bed("s2", "1A", "2026-12-14T12:00:00Z", null, "s1"), bed("s1", "3B", "2026-09-25T12:00:00Z", "2026-12-14T12:00:00Z", null), old];
const entries = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({
  id: `e${from + i}`, kind: "note", body: `Entry ${from + i}\nsecond line`, occurred_at: new Date(Date.UTC(2026, 11, 27, 9, 5) - (from + i) * 3_600_000).toISOString(), status: "active", lodge_id: "a", report_code: `AMS26122700${from + i}`,
}));
let occupied: Row[] = [];
let links: Row[] = [];
let stays: Row[], pages: { data: unknown; error: unknown }[], warnings: { data: unknown; error: unknown };
const rpc = vi.fn(async (name: string, _args?: unknown): Promise<{ data: unknown; error: unknown }> => {
  if (name === "open_resident_profile") return { data: { resident: { id: "r1", first_name: "Rowan", last_name: "Ellis", date_of_birth: "1986-05-08", pass_id: "DEMO-001", notes: "Quiet room", version: 1 }, stays }, error: null };
  if (name === "resident_handover") return pages.shift() ?? { data: [], error: null };
  return { data: [], error: null };
});
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: (t: string) => { const q: Row = {}; for (const m of ["select", "order", "eq", "in"]) q[m] = () => q; q.then = (r: (v: unknown) => void) => r(t === "handover_mentions" ? { data: links, error: null } : warnings); return q; } },
}));
vi.mock("@/lib/useOccupancy", () => ({ useOccupancy: () => ({ beds: occupied, loading: false, error: null, reload: vi.fn() }) }));
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }];
let auth: Row;
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { ResidentProfile } from "./ResidentProfile";

function List() { return <p data-testid="list">{JSON.stringify(useLocation().state)}</p>; }
const show = (query = "", state?: unknown) => render(
  <I18nProvider><ToastProvider><MemoryRouter initialEntries={[{ pathname: "/residents/r1", search: query.startsWith("#") ? "" : query, hash: query.startsWith("#") ? query : "", state }]}>
    <Routes><Route path="/residents" element={<List />} /><Route path="/residents/:id" element={<ResidentProfile />} /></Routes>
  </MemoryRouter></ToastProvider></I18nProvider>,
);
const calls = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);
const panel = () => screen.getByRole("tabpanel");
const tab = (name: string) => screen.findByRole("tab", { name });

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:51:00Z") });
  links = []; occupied = []; stays = rowan; pages = [{ data: entries(3), error: null }];
  warnings = { data: [
    { id: "w1", type: "final_warning", note: "Noise in 3B", issued_at: "2026-11-10T10:00:00Z", active: true, stay_id: "s1", handover_entry_id: null },
    { id: "w0", type: "warning", note: "Old smoking", issued_at: "2025-03-10T10:00:00Z", active: true, stay_id: "s0", handover_entry_id: null },
  ], error: null };
  auth = { lodges, canWriteLodge: () => true, isManagement: true, post: null };
  rpc.mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Perfil em abas", () => {
  it("troca de cama: uma estadia, desde 25 Sep, na cama desde 14 Dec, 94 dias", async () => {
    show();
    const card = (await screen.findByRole("heading", { name: "Current stay" })).closest("section")!;
    for (const s of ["25 Sep 2026", "14 Dec 2026", "94 days", "1A"]) expect(within(card).getByText(s)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Rowan Ellis");
  });
  it("sem troca de cama não repete a data em Current bed since", async () => {
    stays = [bed("s1", "3B", "2026-09-25T12:00:00Z", null, null)];
    show();
    await screen.findByRole("heading", { name: "Current stay" });
    expect(screen.queryByText("Current bed since")).toBeNull();
  });
  it("visão geral mostra só 5 eventos e leva à Timeline", async () => {
    show();
    await screen.findByText(/Entry 0/);
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "View full timeline" }));
    expect((await tab("Timeline")).getAttribute("aria-selected")).toBe("true");
    expect(within(panel()).getByText(/Moved to bed 1A/)).toBeTruthy();
  });
  it("?tab=handover abre o Handover com texto inteiro, data e hora", async () => {
    show("?tab=handover");
    expect((await screen.findByText(/Entry 0/)).textContent).toBe("Entry 0\nsecond line");
    expect(within(panel()).getAllByText("27 Dec 2026")).toHaveLength(3);
    expect(within(panel()).getByText("09:05")).toBeTruthy();
  });
  it("pede os 50 mais recentes e depois os anteriores a partir da última linha", async () => {
    const first = entries(50);
    pages = [{ data: first, error: null }, { data: entries(2, 50), error: null }];
    show("?tab=handover");
    const more = await screen.findByRole("button", { name: "Load earlier entries" });
    expect(calls("resident_handover")).toEqual([{ p_resident: "r1", p_lodge: null, p_before: null, p_before_id: null, p_limit: 50 }]);
    fireEvent.click(more);
    await screen.findByText(/Entry 51/);
    expect(calls("resident_handover")[1]).toEqual({ p_resident: "r1", p_lodge: null, p_before: first[49].occurred_at, p_before_id: "e49", p_limit: 50 });
    expect(screen.queryByRole("button", { name: "Load earlier entries" })).toBeNull();
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(52);
  });
  it("falha ao buscar os anteriores mantém o que já estava na tela", async () => {
    pages = [{ data: entries(50), error: null }, { data: null, error: { message: "network" } }, { data: entries(1, 50), error: null }];
    show("?tab=handover");
    fireEvent.click(await screen.findByRole("button", { name: "Load earlier entries" }));
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(50);
    fireEvent.click(retry);
    expect(await screen.findByText(/Entry 50/)).toBeTruthy();
  });
  it("falha no Handover mostra o erro, nunca 'nenhum registro', e tentar de novo não registra outro acesso", async () => {
    pages = [{ data: null, error: { message: "network" } }, { data: entries(1), error: null }];
    show("?tab=handover");
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Entry 0/)).toBeTruthy();
    expect(calls("open_resident_profile")).toHaveLength(1);
  });
  it("mostra os vínculos de lugar e de report; os de pessoas não, como antes", async () => {
    const none = { resident_id: null, staff_id: null, room_id: null, bed_id: null, ref_entry_id: null, label: null };
    links = [{ ...none, entry_id: "e1", resident_id: "r1" }, { ...none, entry_id: "e1", bed_id: "b1", label: "1A" }, { ...none, entry_id: "e1", ref_entry_id: "x", label: "AMS261228002" }];
    show("?tab=handover");
    const item = (await screen.findByRole("link", { name: "Bed 1A" })).closest("li")!;
    expect(item.textContent).toContain("Entry 1");
    expect(within(item).getByRole("link", { name: "Report AMS261228002" })).toBeTruthy();
    expect(document.querySelectorAll(".mention-chips .chip")).toHaveLength(2);
  });
  it("sem registros diz que não há", async () => { pages = [{ data: [], error: null }]; show("?tab=handover"); expect(await screen.findByText("No handover entries found.")).toBeTruthy(); });
  it("Warnings separa esta estadia (com a cama anterior) das antigas", async () => {
    show("?tab=warnings");
    const now = (await screen.findByRole("heading", { name: "This stay" })).closest("section")!;
    const before = screen.getByRole("heading", { name: "Earlier stays" }).closest("section")!;
    expect(within(now).getByText(/Noise in 3B/)).toBeTruthy();
    expect(within(before).getByText(/Old smoking/)).toBeTruthy();
  });
  it("falha nos Warnings não diz 'No Warnings'", async () => {
    warnings = { data: null, error: { message: "network" } };
    show("?tab=warnings");
    expect(await screen.findByText("Could not load the Warnings.")).toBeTruthy();
    expect(screen.queryByText("No Warnings.")).toBeNull();
  });
  it("Final Warning de estadia antiga, ou da outra casa, aparece como histórico, não como desta estadia", async () => {
    warnings = { data: [], error: null };
    occupied = [{ stay_id: "s2", final_warning: true }];
    show();
    await screen.findByRole("heading", { name: "Current stay" });
    expect(screen.getByText("Final Warning on record")).toBeTruthy();
    expect(screen.queryByText("Final Warning")).toBeNull();
  });
  it("casa que a conta não vê aparece como Other house, não em branco", async () => {
    stays = [bed("s2", "1A", "2026-12-14T12:00:00Z", null, "s1"), bed("s1", "9C", "2026-09-25T12:00:00Z", "2026-12-14T12:00:00Z", null, { lodge_id: "zz" })];
    show("?tab=stays");
    expect(await screen.findByText(/Other house/)).toBeTruthy();
  });
  it("link antigo #warnings abre a aba; aba desconhecida abre Overview", async () => {
    show("#warnings");
    expect((await tab("Warnings")).getAttribute("aria-selected")).toBe("true");
    cleanup();
    show("?tab=zzz");
    expect((await tab("Overview")).getAttribute("aria-selected")).toBe("true");
  });
  it("Stays: uma linha por estadia, aberta mostra as camas; trocar de aba não registra outro acesso", async () => {
    show();
    fireEvent.click(await tab("Stays"));
    const toggles = within(panel()).getAllByRole("button", { name: /beds?$/ });
    expect(toggles).toHaveLength(2);
    expect(within(panel()).getByText("3B")).toBeTruthy();
    fireEvent.click(toggles[0]);
    expect(within(panel()).queryByText("3B")).toBeNull();
    expect(calls("open_resident_profile")).toHaveLength(1);
  });
  it("volta para Former ou Residents, mesmo depois de trocar de aba", async () => {
    show("?tab=handover", { from: "former" });
    fireEvent.click(await tab("Stays"));
    fireEvent.click(screen.getByRole("link", { name: /Back to Former/ }));
    expect(screen.getByTestId("list").textContent).toBe('{"restore":true}');
    cleanup();
    show();
    expect(await screen.findByRole("link", { name: /Back to Residents/ })).toBeTruthy();
  });
  it("ex-residente: Readmit no lugar de Change bed, sem Cancel Bed", async () => {
    stays = [old];
    auth = { lodges, canWriteLodge: () => true, isManagement: false, post: null };
    show();
    expect(await screen.findByRole("button", { name: "Readmit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change bed" })).toBeNull();
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Last stay" })).toBeTruthy();
  });
  it("todas as ações antigas continuam, e Cancel Bed é a última do menu", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Change bed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit details" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Export/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More actions/ }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["New Warning", "Edit details", "Cancel Bed"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Cancel Bed" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
  it("filtro da Timeline por tipo", async () => {
    show("?tab=timeline");
    await screen.findByText(/Entry 0/);
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "stay" } });
    expect(screen.queryByText(/Entry 0/)).toBeNull();
    await waitFor(() => expect(within(panel()).getAllByRole("listitem")).toHaveLength(4)); // 2 entradas, 1 troca, 1 saída
  });
  it("Former header: initials, name, Former, house and Last stay ended 18 Dec 2026, Readmit, More actions, Profile access is recorded", async () => {
    stays = [bed("s1", "1A", "2026-09-25T12:00:00Z", "2026-12-18T12:00:00Z", null, { end_reason: "out" })];
    show();
    const header = (await screen.findByRole("heading", { level: 1, name: "Rowan Ellis" })).closest("header")!;
    for (const s of ["RE", "Former", "Amiens · Last stay ended 18 Dec 2026", "Profile access is recorded"]) expect(within(header).getByText(s)).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Readmit" })).toBeTruthy();
    expect(within(header).getByRole("button", { name: /More actions/ })).toBeTruthy();
  });
  it("a current resident shows bed and Change bed, and no Readmit", async () => {
    show();
    const header = (await screen.findByRole("heading", { level: 1, name: "Rowan Ellis" })).closest("header")!;
    expect(within(header).getByText("1A")).toBeTruthy();
    expect(within(header).getByText("Amiens · Resident since 25 Sep 2026")).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Change bed" })).toBeTruthy();
    expect(within(header).queryByRole("button", { name: "Readmit" })).toBeNull();
  });
  it("the sections are underlined tabs", async () => { show(); expect((await tab("Overview")).closest('[role="tablist"]')!.className).toContain("is-underline"); });
});
