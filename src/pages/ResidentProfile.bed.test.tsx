// @vitest-environment jsdom
// Perfil do residente: "Change bed" (troca de cama) e "Readmit" (quando ele não tem cama). Uma cama por residente.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Stay = Record<string, unknown>;
let stays: Stay[] = [];
let canWrite: (lodge: string) => boolean = () => true;
let linen: { week_start: string; lodge_id: string; bed_label: string; items: string[] }[] = [];
const rpc = vi.fn(async (name: string, _args?: unknown) => {
  if (name === "open_resident_profile") {
    return { data: { resident: { id: "r1", first_name: "Joao", last_name: "Silva", date_of_birth: null, pass_id: "P1", notes: null }, stays }, error: null };
  }
  if (name === "linen_for_resident") return { data: linen, error: null };
  return { data: null, error: null };
});
function query() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "eq", "limit"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  return q;
}
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: () => query() } }));
const beds = [
  { lodge_id: "a", lodge_code: "AMIENS", room_id: "x", room_kind: "room", room_code: "4", room_sort: 4, bed_id: "b9", bed_number: 3, bed_label: "4C", bed_status: "in_use", stay_id: null, stay_status: null },
  { lodge_id: "c", lodge_code: "CONNOLLY", room_id: "y", room_kind: "room", room_code: "9", room_sort: 9, bed_id: "c9", bed_number: 1, bed_label: "9A", bed_status: "in_use", stay_id: null, stay_status: null },
];
vi.mock("@/lib/useOccupancy", () => ({ useOccupancy: () => ({ beds, loading: false, error: null, reload: vi.fn() }) }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }], canWriteLodge: (id: string) => canWrite(id), isManagement: true, post: null }),
}));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { ResidentProfile } from "./ResidentProfile";

const show = (query = "") =>
  render(
    <I18nProvider><ToastProvider>
      <MemoryRouter initialEntries={["/residents/r1" + query]}>
        <Routes><Route path="/residents/:id" element={<ResidentProfile />} /></Routes>
      </MemoryRouter>
    </ToastProvider></I18nProvider>,
  );
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
const stay = (over: Stay = {}): Stay => ({
  id: "s1", lodge_id: "a", lodge_code: "AMIENS", room_code: "1", room_kind: "room", bed_number: 1, bed_label: "1A", status: "active",
  admitted_at: "2026-11-01T10:00:00Z", ended_at: null, end_reason: null, out_reason: null, out_decided_at: null, out_decided_by_name: null, version: 1, ...over,
});
beforeEach(() => { canWrite = () => true; stays = []; linen = []; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Perfil: folha de Check-In", () => {
  it("aparece para quem escreve na casa da estadia; não para a outra casa nem para ex-residente", async () => {
    stays = [stay()];
    show();
    expect((await screen.findByRole("link", { name: "Print check-in sheet" })).getAttribute("href")).toBe("/residents/r1/check-in-sheet");
    cleanup();
    canWrite = (lodge) => lodge === "c";
    show();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Print check-in sheet" })).toBeNull();
    cleanup();
    canWrite = () => true;
    stays = [stay({ status: "ended", ended_at: "2026-11-05T10:00:00Z", end_reason: "out" })];
    show();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Print check-in sheet" })).toBeNull();
  });
});

describe("Perfil: cama", () => {
  it("mostra a etiqueta da cama atual e o botão 'Change bed'", async () => {
    stays = [stay()];
    show();
    expect((await screen.findAllByText("1A")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Change bed" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Readmit" })).toBeNull();
  });
  it("'Change bed' chama transfer_resident com a cama escolhida", async () => {
    stays = [stay()];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Change bed" }));
    const dlg = document.querySelector("dialog[open]") as HTMLElement;
    fireEvent.change(within(dlg).getByRole("combobox"), { target: { value: "b9" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Change bed" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("transfer_resident", expect.objectContaining({ p_stay: "s1", p_new_bed: "b9" })));
  });
  it("sem estadia aberta aparece 'Readmit' e ele é admitido na cama escolhida (mesmo residente)", async () => {
    stays = [stay({ status: "ended", ended_at: "2026-11-10T10:00:00Z", end_reason: "out" })];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Readmit" }));
    const dlg = document.querySelector("dialog[open]") as HTMLElement;
    fireEvent.change(within(dlg).getByRole("combobox"), { target: { value: "b9" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Confirm readmission" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admit_resident", expect.objectContaining({ p_lodge: "a", p_bed: "b9", p_resident_id: "r1" })));
  });
  it("'Change bed' só oferece camas da mesma casa e diz como mudar de casa", async () => {
    stays = [stay()];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Change bed" }));
    const dlg = document.querySelector("dialog[open]") as HTMLElement;
    expect(within(dlg).queryByRole("option", { name: "9A" })).toBeNull();
    expect(within(dlg).getByText("To move house, cancel this bed and make a new booking.")).toBeTruthy();
  });
  it("a opção da lista mostra a etiqueta da cama livre", async () => {
    stays = [stay()];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Change bed" }));
    const dlg = document.querySelector("dialog[open]") as HTMLElement;
    expect(within(dlg).getByRole("option", { name: "4C" })).toBeTruthy();
  });
  it("mostra, só para leitura, o enxoval recebido por semana", async () => {
    stays = [stay()];
    linen = [{ week_start: "2026-12-04", lodge_id: "a", bed_label: "1A", items: ["towel", "sheet"] }];
    show("?tab=linen");
    const card = (await screen.findByText("Linen received")).closest("section")!;
    expect(within(card).getByText(/04\/12\/2026/)).toBeTruthy();
    expect(within(card).getByText("Towel, Sheet")).toBeTruthy();
    expect(within(card).queryByRole("button")).toBeNull();
    expect(within(card).queryByRole("checkbox")).toBeNull();
  });
  it("sem registros, diz que ainda não há enxoval registrado", async () => {
    stays = [stay()];
    show("?tab=linen");
    expect(await screen.findByText("No linen recorded yet.")).toBeTruthy();
  });
});
