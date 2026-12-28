// @vitest-environment jsdom
// Readmit: aberto às contas de casa, usa o cadastro existente e não perde o formulário se a cama acabou de ser ocupada.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const free = (id: string, lodge: string, label: string) => ({ lodge_id: lodge, bed_id: id, bed_label: label, bed_status: "in_use", stay_id: null, stay_status: null });
let beds = [free("b1", "a", "4C"), free("b2", "c", "9C")];
const mounted = vi.fn();
vi.mock("@/lib/useOccupancy", async () => {
  const { useEffect } = await import("react");
  return { useOccupancy: () => { useEffect(() => { mounted(); }, []); return { beds, loading: false, error: null, reload: vi.fn() }; } };
});
let blacklist: unknown[] = [];
vi.mock("@/lib/blacklist", () => ({ useResidentBlacklist: () => blacklist }));
vi.mock("@/components/BlacklistAlert", () => ({ BlacklistAlert: ({ rows }: { rows: unknown[] }) => (rows.length ? <p>On the Blacklist</p> : null) }));
let error: unknown = null;
const rpc = vi.fn(async (_n: string, _a?: unknown) => ({ data: "s9", error }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }];
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [lodges[0]], canWriteLodge: (id: string) => id === "a", isManagement: false }) }));

import { I18nProvider } from "@/i18n";
import { ReadmitDialog } from "./ReadmitDialog";

const morgan = { id: "m1", first_name: "Morgan", last_name: "Vale", date_of_birth: "1988-06-12", pass_id: "900021" as string | null };
const onDone = vi.fn();
const show = (r = morgan) => render(<I18nProvider><ReadmitDialog resident={r} lastExit="2026-12-20T12:00:00Z" onClose={vi.fn()} onDone={onDone} /></I18nProvider>);
const confirm = () => screen.getByRole("button", { name: "Confirm readmission" }) as HTMLButtonElement;
const pick = (id: string) => fireEvent.change(screen.getByLabelText("Bed"), { target: { value: id } });
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { beds = [free("b1", "a", "4C"), free("b2", "c", "9C")]; blacklist = []; error = null; rpc.mockClear(); onDone.mockClear(); mounted.mockClear(); });
afterEach(cleanup);

describe("Readmit resident", () => {
  it("mostra quem é e a última saída", () => {
    show();
    const d = screen.getByRole("dialog");
    for (const s of ["Morgan Vale", "12 Jun 1988", "900021", "20 Dec 2026"]) expect(within(d).getByText(s)).toBeTruthy();
  });
  it("conta de casa só vê camas da própria casa; confirmar fica desligado até escolher", () => {
    show();
    expect([...document.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Amiens St."]);
    expect(confirm().disabled).toBe(true);
    pick("b1");
    expect(confirm().disabled).toBe(false);
  });
  it("usa o cadastro existente e clique duplo envia uma vez", async () => {
    show();
    pick("b1");
    fireEvent.click(confirm()); fireEvent.click(confirm());
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls).toEqual([["admit_resident", { p_lodge: "a", p_bed: "b1", p_resident_id: "m1", p_admitted_at: null }]]);
  });
  it("cama ocupada nesse instante: formulário aberto, motivo na tela e lista de camas recarregada", async () => {
    error = { message: "bed_occupied" };
    show();
    pick("b1");
    const before = mounted.mock.calls.length;
    fireEvent.click(confirm());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(mounted.mock.calls.length).toBeGreaterThan(before);
    expect(confirm().disabled).toBe(true); // precisa escolher outra
  });
  it("mostra o alerta da Blacklist", () => { blacklist = [{ id: "x" }]; show(); expect(screen.getByText("On the Blacklist")).toBeTruthy(); });
  it("sem PASS ID também pode ser readmitido", async () => {
    show({ ...morgan, pass_id: null });
    pick("b1");
    fireEvent.click(confirm());
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });
});
