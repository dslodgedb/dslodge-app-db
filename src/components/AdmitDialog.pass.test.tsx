// @vitest-environment jsdom
// Admissão pelo print do PASS e sugestão de ex-residente pelo nome.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const BED = { bed_id: "bed-1", lodge_id: "lodge-a", bed_label: "1A", bed_status: "in_use", stay_id: null, stay_status: null };
const ROWAN = { firstName: "Rowan", lastName: "Ellis", passId: "900123", dateOfBirth: "1986-05-08" };
const OLD = { resident_id: "res-7", first_name: "Rowan", last_name: "Ellis", date_of_birth: null as string | null, last_ended_at: "2026-10-01T10:00:00Z", last_house: "Connolly", blacklisted: true };
const BLACK = { id: "b1", resident_id: "res-7", lodge_id: "lodge-a", entry_id: "e1", report_code: "AMS261201002", reason: "Threats", starts_at: "2026-12-01T10:00:00Z", valid_until: "2027-06-01T10:00:00Z" };

let former: unknown[], possible: () => Promise<{ data: unknown; error: unknown }>, readResult: unknown;
const rpc = vi.fn(async (name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> =>
  name === "find_former_resident" ? { data: former, error: null } : name === "find_possible_former" ? possible()
    : name === "active_blacklist" ? { data: args.p_resident === "res-7" ? [BLACK] : [], error: null } : { data: "stay-1", error: null });
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: (n: string, a: Record<string, unknown>) => rpc(n, a ?? {}),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "or", "limit"]) q[m] = () => q;
      q.single = async () => ({ data: { resident_id: "res-1" }, error: null });
      q.then = (resolve: (v: unknown) => void) => resolve({ data: table === "bed_occupancy" ? [BED] : [], error: null });
      return q;
    },
  },
}));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [{ id: "lodge-a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }], canWriteLodge: () => true }) }));
vi.mock("@/lib/passReader", () => ({ readPass: async () => readResult }));

import { I18nProvider } from "@/i18n";
import { AdmitDialog } from "./AdmitDialog";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => undefined;
});
beforeEach(() => { former = []; possible = async () => ({ data: [], error: null }); readResult = { ok: true, fields: ROWAN }; });
afterEach(() => { cleanup(); rpc.mockClear(); });

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const values = () => ["First name", "Surname", "PASS ID", "Date of birth"].map((l) => (l === "Date of birth" ? document.querySelector<HTMLInputElement>("input[data-typed]")! : field(l)).value);
const admit = () => screen.getByRole("button", { name: "Admit Resident" }) as HTMLButtonElement;
const paste = (fields?: unknown) => { if (fields) readResult = { ok: true, fields }; fireEvent.paste(document, { clipboardData: { files: [new File(["x"], "p.png", { type: "image/png" })], getData: () => "" } }); };
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const calls = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, a]) => a);
async function open() {
  render(<I18nProvider><MemoryRouter><AdmitDialog initialBed={{ bedId: "bed-1", lodgeId: "lodge-a" }} onClose={() => {}} onDone={() => {}} /></MemoryRouter></I18nProvider>);
  await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(1));
}

describe("print do PASS na admissão", () => {
  it("preenche os quatro campos, mantém a cama, não grava sozinho e depois envia tudo", async () => {
    await open();
    paste();
    await waitFor(() => expect(values()).toEqual(["Rowan", "Ellis", "900123", "08/05/1986"]));
    expect(document.querySelector("select")!.value).toBe("bed-1");
    expect(screen.getAllByText("From PASS – check it")).toHaveLength(4);
    await waitFor(() => expect(admit().disabled).toBe(false));
    expect(calls("admit_resident")).toEqual([]);
    fireEvent.click(admit());
    await waitFor(() => expect(calls("admit_resident")[0]).toMatchObject({ p_bed: "bed-1", p_resident_id: null, p_first_name: "Rowan", p_last_name: "Ellis", p_pass_id: "900123", p_date_of_birth: "1986-05-08" }));
  });
  it("campo não lido fica vazio com aviso; a marca some quando o Staff edita", async () => {
    await open();
    type("Surname", "Before");
    paste({ ...ROWAN, lastName: null, dateOfBirth: null });
    await waitFor(() => expect(values()).toEqual(["Rowan", "", "900123", ""]));
    expect(screen.getAllByText("Could not read this – type it in.")).toHaveLength(2);
    expect(screen.getAllByText("From PASS – check it")).toHaveLength(2);
    type("Surname", "Ellis");
    type("First name", "Rowena");
    expect(screen.getAllByText("Could not read this – type it in.")).toHaveLength(1);
    expect(screen.getAllByText("From PASS – check it")).toHaveLength(1);
  });
  it("data digitada pela metade é trocada pela do print", async () => {
    await open();
    fireEvent.change(document.querySelector("input[data-typed]")!, { target: { value: "01/0" } });
    paste({ ...ROWAN, dateOfBirth: null });
    await waitFor(() => expect(values()).toEqual(["Rowan", "Ellis", "900123", ""]));
  });
  it("imagem recusada não muda campo nenhum", async () => {
    await open();
    type("First name", "Typed");
    readResult = { ok: false, error: "not_pass" };
    paste();
    await screen.findByText(/does not look like the PASS booking screen/);
    expect(values()[0]).toBe("Typed");
  });
});

describe("possível ex-residente", () => {
  const one = (o = {}) => { possible = async () => ({ data: [{ ...OLD, ...o }], error: null }); };
  it("sugere pelo nome, segura o Admit e usa o cadastro antigo completando PASS ID e nascimento", async () => {
    one();
    await open();
    paste();
    const box = (await screen.findByText("Possible former resident")).closest("[role=alert]")!;
    for (const text of ["Rowan Ellis", "Not recorded", "Connolly", "01/10/2026", "On the Blacklist"]) expect(box.textContent).toContain(text);
    expect(calls("find_possible_former")[0]).toEqual({ p_first_name: "Rowan", p_last_name: "Ellis", p_date_of_birth: "1986-05-08" });
    expect(admit().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Use this record" }));
    await waitFor(() => expect(document.querySelector(".blacklist-alert")).toBeTruthy());
    expect(field("PASS ID").disabled).toBe(true);
    fireEvent.click(admit());
    await waitFor(() => expect(calls("admit_resident")[0]).toMatchObject({ p_resident_id: "res-7", p_first_name: null, p_last_name: null, p_pass_id: "900123", p_date_of_birth: "1986-05-08" }));
  });
  it("não é a mesma pessoa: cadastro novo, e a pergunta só volta se o nome mudar", async () => {
    one();
    await open();
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Not the same person" }));
    await waitFor(() => expect(admit().disabled).toBe(false));
    type("PASS ID", "900124");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByText("Possible former resident")).toBeNull();
    type("Surname", "Ellison");
    await screen.findByText("Possible former resident");
    fireEvent.click(screen.getByRole("button", { name: "Not the same person" }));
    await waitFor(() => expect(admit().disabled).toBe(false));
    fireEvent.click(admit());
    await waitFor(() => expect(calls("admit_resident")[0]).toMatchObject({ p_resident_id: null, p_first_name: "Rowan", p_last_name: "Ellison", p_pass_id: "900124" }));
  });
  it("dois candidatos: cada um com seu botão, e dá para voltar atrás", async () => {
    possible = async () => ({ data: [OLD, { ...OLD, resident_id: "res-8", last_house: "Amiens St.", blacklisted: false }], error: null });
    await open();
    type("First name", "rowan"); type("Surname", "ellis"); type("PASS ID", "900123");
    expect((await screen.findAllByRole("button", { name: "Use this record" }))).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Use this record" })[1]);
    expect(values().slice(0, 3)).toEqual(["Rowan", "Ellis", "900123"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(values().slice(0, 3)).toEqual(["rowan", "ellis", "900123"]);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Use this record" })).toHaveLength(2));
  });
  it("com a busca em andamento o Admit espera; com erro avisa e libera", async () => {
    let answer!: (r: { data: unknown; error: unknown }) => void;
    possible = () => new Promise((r) => { answer = r; });
    await open();
    paste();
    await waitFor(() => expect(calls("find_possible_former")).toHaveLength(1));
    expect(admit().disabled).toBe(true);
    answer({ data: null, error: { message: "network" } });
    await screen.findByText("Could not check former residents. Search the former residents list before admitting.");
    expect(admit().disabled).toBe(false);
  });
  it("PASS ID encontrado: segue o aviso atual, sem busca por nome, e mostra o que difere do cadastro", async () => {
    former = [{ resident_id: "res-9", first_name: "Rowan", last_name: "Ellys", date_of_birth: "1986-05-09", pass_id: "900123", has_open_stay: false, last_ended_at: null, last_house: "Connolly" }];
    await open();
    paste();
    await screen.findByText("A former resident has this PASS ID.");
    expect(calls("find_possible_former")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Use former record" }));
    expect(screen.getByText("You entered Rowan Ellis. The record keeps Rowan Ellys. Change it in Edit details if needed.")).toBeTruthy();
    expect(screen.getByText("You entered 08/05/1986. The record keeps 09/05/1986. Change it in Edit details if needed.")).toBeTruthy();
    fireEvent.click(admit());
    await waitFor(() => expect(calls("admit_resident")[0]).toMatchObject({ p_resident_id: "res-9", p_pass_id: null, p_date_of_birth: null }));
  });
  it("colar o print de outra pessoa desfaz a escolha do ex-residente", async () => {
    one();
    await open();
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Use this record" }));
    possible = async () => ({ data: [], error: null });
    paste({ firstName: "Ash", lastName: "Byrne", passId: "900777", dateOfBirth: null });
    await waitFor(() => expect(values()).toEqual(["Ash", "Byrne", "900777", ""]));
    await waitFor(() => expect(admit().disabled).toBe(false));
    fireEvent.click(admit());
    await waitFor(() => expect(calls("admit_resident")[0]).toMatchObject({ p_resident_id: null, p_first_name: "Ash" }));
  });
});
