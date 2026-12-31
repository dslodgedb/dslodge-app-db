// @vitest-environment jsdom
// Telas da Fase 1 (2ª parte): Handover, tarefas e manutenção.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = false;
let station = false;
let post: Record<string, unknown> | null = { id: "p", function: "office", lodge_id: "a", started_at: "2026-11-20T07:00:00Z" };
const rpcResult: Record<string, unknown> = {};
const rpc = vi.fn(async (name: string, _args?: unknown) => ({ data: rpcResult[name] ?? null, error: null }));

const queryCalls: { method: string; args: unknown[] }[] = [];
function query(result: unknown, error: unknown = null) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "or", "in", "order", "limit", "is", "lte", "gt", "gte", "lt"]) q[m] = (...args: unknown[]) => { queryCalls.push({ method: m, args }); return q; };
  q.then = (resolve: (v: unknown) => void) => resolve({ data: result, error });
  return q;
}
const tables: Record<string, unknown[]> = {};
let failing: string | null = null;

vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: (t: string) => query(t === failing ? null : tables[t] ?? [], t === failing ? { message: "offline" } : null) },
}));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }],
    post,
    staff: { id: "me", full_name: "Me", display_name: null, role: management ? "manager" : station ? "station" : "porter" },
    isManagement: management,
    isStation: station,
    serverOffsetMs: 0,
    canWriteLodge: () => true,
  }),
}));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { groupRounds, type Entry } from "@/components/handover/entries";
import { Handover } from "./Handover";
import { Tasks } from "./Tasks";
import { TicketDialog, type Ticket } from "./Maintenance";
import { MaintenanceDialog } from "@/components/MaintenanceDialog";
import { Maintenance } from "./Maintenance";
import { Warnings } from "./Warnings";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

beforeEach(() => {
  management = false;
  failing = null;
  station = false;
  post = { id: "p", function: "office", lodge_id: "a", started_at: "2026-11-20T07:00:00Z" };
  for (const k of Object.keys(rpcResult)) delete rpcResult[k];
  for (const k of Object.keys(tables)) delete tables[k];
  tables.bed_occupancy = [
    { lodge_id: "a", lodge_code: "AMIENS", room_id: "r4", room_kind: "room", room_code: "4", room_sort: 4, bed_id: "b1", bed_number: 2, bed_label: "4B", bed_status: "in_use", stay_id: "s1", stay_status: "active", admitted_at: null, resident_id: "res1", first_name: "Seán", last_name: "Byrne", date_of_birth: null, pass_id: null },
  ];
  tables.staff = [{ id: "me", full_name: "Me", display_name: null, role: "porter" }];
  rpcResult.param_value = ["other_occurrence", "system_failure", "forgot", "info_received_later"];
  rpcResult.round_slots = ["08:00", "10:00"];
});

afterEach(() => {
  cleanup();
  rpc.mockClear();
  queryCalls.length = 0;
});

const wrap = (ui: React.ReactNode) => render(<I18nProvider><MemoryRouter>{ui}</MemoryRouter></I18nProvider>);

describe("Handover", () => {
  const entry = (id: string, kind: Entry["kind"], at: string): Entry => ({
    id, lodge_id: "a", kind, body: kind === "round" ? "Welfare Check Done" : "nota", occurred_at: at, operational_day: "2026-11-20",
    round_slot: kind === "round" ? at.slice(11, 16) : null, author_id: "me", filled_by: null, late_reason: null, status: "active", void_reason: null, version: 1,
  });

  it("agrupa rondas seguidas numa linha só (Handover não fica poluído)", () => {
    const g = groupRounds([entry("1", "round", "2026-11-20T12:00:00Z"), entry("2", "round", "2026-11-20T10:00:00Z"), entry("3", "note", "2026-11-20T09:00:00Z"), entry("4", "round", "2026-11-20T08:00:00Z")]);
    expect(g.map((x) => (x.kind === "round-group" ? `g${x.entries.length}` : x.kind))).toEqual(["g2", "note", "g1"]);
  });

  it("Check-In List e Welfare Check ficam em grupos separados no Handover", () => {
    const ci = (id: string, at: string): Entry => ({ ...entry(id, "round", at), body: "Check-In List Done" });
    const g = groupRounds([entry("1", "round", "2026-11-20T14:00:00Z"), ci("2", "2026-11-20T12:00:00Z"), ci("3", "2026-11-20T11:00:00Z"), entry("4", "round", "2026-11-20T10:00:00Z")]);
    expect(g.map((x) => (x.kind === "round-group" ? `g${x.entries.length}` : x.kind))).toEqual(["g1", "g2", "g1"]);
  });

  it("R20: o Handover do dia vai de 00:00 a 23:59 (data civil de Dublin), não de 07:00 a 07:00", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T02:00:00Z") }); // 02:00: dia operacional 14, mas a data já é 15
    tables.handover_entries = [];
    wrap(<Handover />);
    await waitFor(() => expect(queryCalls.some((c) => c.method === "gte")).toBe(true));
    expect(queryCalls.find((c) => c.method === "gte")!.args).toEqual(["occurred_at", "2026-12-15T00:00:00.000Z"]);
    expect(queryCalls.find((c) => c.method === "lt")!.args).toEqual(["occurred_at", "2026-12-16T00:00:00.000Z"]);
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("15/12/2026");
    vi.useRealTimers();
  });

  it("R20: coluna de data antes do horário, 2 tons alternando por dia e separador por data", async () => {
    tables.handover_entries = [
      { id: "n2", lodge_id: "a", kind: "note", body: "After midnight", occurred_at: "2026-11-21T00:30:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "me", late_reason: null, status: "active", void_reason: null, version: 1 },
      { id: "n1", lodge_id: "a", kind: "note", body: "Before midnight", occurred_at: "2026-11-20T23:30:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "me", late_reason: null, status: "active", void_reason: null, version: 1 },
    ];
    wrap(<Handover />);
    const after = (await screen.findByText("After midnight")).closest("li")!;
    const before = screen.getByText("Before midnight").closest("li")!;
    const dateAfter = after.querySelector(".timeline-date")!;
    const dateBefore = before.querySelector(".timeline-date")!;
    expect(dateAfter.textContent).toBe("21/11");
    expect(dateBefore.textContent).toBe("20/11");
    expect(dateAfter.className).not.toBe(dateBefore.className);
    expect(dateAfter.nextElementSibling?.className).toContain("timeline-time");
    expect(document.querySelectorAll(".timeline-date-sep")).toHaveLength(2);
  });

  it("bug: anotação de lavanderia (tipo novo da Fase 2) aparece no Handover sem quebrar a tela", async () => {
    tables.handover_entries = [
      { id: "l1", lodge_id: "a", kind: "laundry", body: "Laundry — A · Wash", occurred_at: "2026-11-20T09:00:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "me", late_reason: null, status: "active", void_reason: null, version: 1 },
    ];
    wrap(<Handover />);
    expect(await screen.findByText("Laundry — A · Wash")).toBeTruthy();
    expect(screen.getAllByText("Laundry").length).toBeGreaterThan(0);
  });

  it("Edit e Void aparecem em qualquer report com código (nota de outro autor, manutenção), não em Welfare Check nem turno", async () => {
    station = true;
    const base = { lodge_id: "a", occurred_at: "2026-11-20T09:00:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "someone-else", late_reason: null, status: "active", void_reason: null, version: 1 };
    tables.handover_entries = [
      { ...base, id: "n1", kind: "note", body: "Nota de outra pessoa" },
      { ...base, id: "m1", kind: "maintenance", body: "Maintenance request: Room 2 — lamp" },
      { ...base, id: "r1", kind: "round", body: "Welfare Check Done", round_slot: "08:00" },
      { ...base, id: "sh1", kind: "shift", body: "Shift opened — Rafa" },
    ];
    wrap(<Handover />);
    expect(await screen.findByText("Nota de outra pessoa")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Amend" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Void" })).toHaveLength(2);
  });

  it("Warning que reaproveita um report existente aparece no Handover: etiqueta no report e na aba Warnings", async () => {
    station = true;
    const base = { lodge_id: "a", operational_day: "2026-11-20", round_slot: null, author_id: "me", late_reason: null, status: "active", void_reason: null, version: 1 };
    tables.handover_entries = [
      { ...base, id: "n1", kind: "note", body: "Resident came back drunk and shouted at staff", occurred_at: "2026-11-20T09:00:00Z" },
      { ...base, id: "n2", kind: "note", body: "Kitchen open for lunch", occurred_at: "2026-11-20T08:00:00Z" },
    ];
    tables.warnings = [{ id: "w1", handover_entry_id: "n1", type: "warning", residents: { first_name: "David", last_name: "Byrne" } }];
    wrap(<Handover />);
    expect(await screen.findByText("Resident came back drunk and shouted at staff")).toBeTruthy();
    expect(await screen.findByText("Warning · David Byrne")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "warning" } });
    expect(screen.queryByText("Kitchen open for lunch")).toBeNull();
    expect(screen.getByText("Resident came back drunk and shouted at staff")).toBeTruthy();
  });

  it("@ marca residente: escolhe na lista e envia a menção junto da anotação", async () => {
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    fireEvent.change(box, { target: { value: "Conversei com @Se", selectionStart: 17 } });
    (box as HTMLTextAreaElement).setSelectionRange(17, 17);
    fireEvent.change(box, { target: { value: "Conversei com @Se" } });
    const option = await screen.findByText("@Seán Byrne");
    fireEvent.click(option);
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("add_handover_note", expect.objectContaining({ p_lodge: "a", p_mentions: [{ resident_id: "res1" }], p_late_reason: null })),
    );
  });

  const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
  const choose = async (box: HTMLElement, value: string, option: string) => { type(box, value); fireEvent.click(await screen.findByText(option)); };
  const sent = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).at(-1)?.[1] as { p_mentions: unknown };
  const REPORTS = [{ id: "e2", report_code: "AMS261120002", kind: "note", body: "Lamp", occurred_at: "2026-11-20T09:00:00Z", created_at: "2026-11-20T09:00:00Z" }];

  it("post sends resident, bed and report ids", async () => {
    rpcResult.recent_reports = REPORTS;
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    await choose(box, "@Se", "@Seán Byrne");
    await choose(box, "@Seán Byrne about #4B", "#4B");
    await choose(box, "@Seán Byrne about #4B under !AMS", "!AMS261120002");
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(sent("add_handover_note")?.p_mentions).toEqual([{ resident_id: "res1" }, { bed_id: "b1" }, { ref_entry_id: "e2" }]));
  });

  it("recent_reports fails: the entry is still saved, as plain text", async () => {
    rpc.mockImplementation(async (n: string) => (n === "recent_reports" ? Promise.reject(new Error("offline")) : { data: rpcResult[n] ?? null, error: null }) as never);
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    type(box, "see !AMS261120002");
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(sent("add_handover_note")).toMatchObject({ p_body: "see !AMS261120002", p_mentions: [] }));
    rpc.mockImplementation(async (n: string) => ({ data: rpcResult[n] ?? null, error: null }));
  });

  const M = { entry_id: "n1", resident_id: null, staff_id: null, room_id: null, bed_id: null, ref_entry_id: null, label: null };
  const noteRow = { id: "n1", lodge_id: "a", kind: "note", body: "Lamp in #9Z, @Seán Byrne", occurred_at: "2026-11-20T09:00:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "me", late_reason: null, status: "active", void_reason: null, version: 1 };

  it("editing a note offers the same menu and keeps existing mentions", async () => {
    tables.handover_entries = [noteRow];
    tables.handover_mentions = [{ ...M, bed_id: "old", label: "9Z" }, { ...M, resident_id: "res1" }, { ...M, staff_id: "gone" }];
    wrap(<Handover />);
    fireEvent.click(await screen.findByRole("button", { name: "Amend" }));
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByRole("combobox");
    type(box, "Lamp in #9Z and #4B");
    fireEvent.click(within(dialog).getByText("#4B"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    // Fica a cama com o rótulo antigo; sai o residente tirado do texto; quem nunca esteve no texto como @nome fica.
    await waitFor(() => expect(sent("correct_handover_note").p_mentions).toEqual([{ bed_id: "old" }, { staff_id: "gone" }, { bed_id: "b1" }]));
  });

  it("editing a Warning report keeps the resident, whose name is not written with @", async () => {
    tables.handover_entries = [{ ...noteRow, kind: "warning", body: "Warning: Seán Byrne. Noise" }];
    tables.handover_mentions = [{ ...M, resident_id: "res1" }];
    wrap(<Handover />);
    fireEvent.click(await screen.findByRole("button", { name: "Amend" }));
    type(within(screen.getByRole("dialog")).getByRole("combobox"), "Warning: Seán Byrne. Loud noise");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("correct_handover_note").p_mentions).toEqual([{ resident_id: "res1" }]));
  });

  it("mentions that did not load are left as they are when the note is edited", async () => {
    tables.handover_entries = [noteRow];
    failing = "handover_mentions";
    wrap(<Handover />);
    fireEvent.click(await screen.findByRole("button", { name: "Amend" }));
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByRole("combobox");
    type(box, "Lamp in #4B");
    fireEvent.click(within(dialog).getByText("#4B"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toBeTruthy(); // vínculo novo sem saber os antigos: não grava pela metade
    expect(rpc.mock.calls.some((c) => c[0] === "correct_handover_note")).toBe(false);
    type(box, "Lamp fixed");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("correct_handover_note")).toMatchObject({ p_body: "Lamp fixed", p_mentions: null }));
  });

  it("a ! link to an older report shows it whatever the tab, and keeps the note being written", async () => {
    tables.handover_entries = [noteRow, { ...noteRow, id: "m1", kind: "maintenance", body: "Tap drips" }];
    tables.handover_mentions = [{ ...M, ref_entry_id: "m1", label: "AMS261120007" }];
    rpcResult.report_by_code = { entry_id: "m1", lodge_id: "a", operational_day: "2026-11-20" };
    wrap(<Handover />);
    const today = (screen.getByLabelText("Date") as HTMLInputElement).value;
    type(await screen.findByPlaceholderText(/Write an entry/), "Half written");
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "note" } });
    expect(screen.queryByText("Tap drips")).toBeNull();
    fireEvent.click(await screen.findByRole("link", { name: "Report AMS261120007" }));
    expect(await screen.findByText("Tap drips")).toBeTruthy();
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("20/11/2026");
    expect(screen.queryByRole("button", { name: "Save entry" })).toBeNull(); // só se escreve no dia de hoje
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: today } });
    expect((await screen.findByPlaceholderText(/Write an entry/) as HTMLTextAreaElement).value).toBe("Half written");
    expect(screen.getByRole("button", { name: "Save entry" })).toBeTruthy();
  });

  it("Beta: conta da casa — o Author começa com quem está no Roster e vai junto da anotação; dá para trocar", async () => {
    station = true;
    post = null;
    tables.staff = [
      { id: "me", full_name: "Amiens Reception", display_name: null, role: "station" },
      { id: "pedro", full_name: "Pedro Almeida", display_name: null, role: "porter" },
      { id: "ana", full_name: "Ana Lima", display_name: null, role: "porter" },
    ];
    tables.rota_shifts = [{ id: "r1", staff_id: "pedro", function: "office", lodge_id: "a", started_at: "2026-11-20T07:00:00Z", ends_at: "2099-01-01T00:00:00Z", staff: { full_name: "Pedro Almeida", display_name: null } }];
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    fireEvent.change(box, { target: { value: "Bins out" } });
    const authorBtn = await screen.findByRole("button", { name: /Change author/ });
    await waitFor(() => expect(authorBtn.textContent).toContain("Pedro Almeida"));
    fireEvent.click(authorBtn);
    expect(within(screen.getByRole("listbox")).queryByRole("option", { name: /Amiens Reception/ })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("Search colleague"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("add_handover_note", expect.objectContaining({ p_filled_by: "pedro" })));
    expect(rpc.mock.calls.find((c) => c[0] === "add_handover_note")![1]).not.toHaveProperty("p_co_authors");
    fireEvent.click(screen.getByRole("button", { name: /Change author/ }));
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: /Ana Lima/ }));
    // Revisão 8: colega junto do autor.
    fireEvent.click(screen.getByRole("button", { name: /Add colleague/ }));
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: /Pedro Almeida/ }));
    fireEvent.change(box, { target: { value: "Covered the desk" } });
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("add_handover_note", expect.objectContaining({ p_body: "Covered the desk", p_filled_by: "ana", p_co_authors: ["pedro"] })));
  });

  it("Revisão 25/11: sem turno aberto, abre com quem está no Roster; com turno aberto, encerra passando o serviço", async () => {
    station = true;
    post = null;
    tables.staff = [
      { id: "pedro", full_name: "Pedro Almeida", display_name: null, role: "porter" },
      { id: "ana", full_name: "Ana Lima", display_name: null, role: "porter" },
    ];
    tables.rota_shifts = [{ id: "r1", staff_id: "pedro", function: "office", lodge_id: "a", started_at: "2026-11-20T07:00:00Z", ends_at: "2099-01-01T00:00:00Z", staff: { full_name: "Pedro Almeida", display_name: null } }];
    wrap(<Handover />);
    fireEvent.click(await screen.findByRole("button", { name: "Open shift" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Open shift" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("open_handover_shift", expect.objectContaining({ p_lodge: "a", p_staff: "pedro", p_function: "office", p_at: expect.any(String) })));
    cleanup();
    tables.handover_shifts = [{ id: "sh1", staff_id: "pedro", opened_at: "2026-11-25T07:02:00Z" }];
    wrap(<Handover />);
    expect((await screen.findByLabelText("Office shift")).textContent).toContain("Pedro Almeida");
    await waitFor(() => expect(screen.getByRole("button", { name: /Change author/ }).textContent).toContain("Pedro Almeida"));
    fireEvent.click(screen.getByRole("button", { name: "Hand Over Shift" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Hand over to"), { target: { value: "ana" } });
    // revisão 5: o horário da passagem é informado (aqui, 19:10 de 24/11 em Dublin = UTC no inverno)
    fireEvent.change(within(dialog).getByLabelText(/^Handover time/), { target: { value: "24/11/2026" } });
    fireEvent.change(dialog.querySelector(".time-input input")!, { target: { value: "19:10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hand over" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("close_handover_shift", { p_shift: "sh1", p_handed_to: "ana", p_note: "", p_at: "2026-11-24T19:10:00.000Z" }));
  });

  it("Revisão 4: Float — início com quem assume o Float (do Roster) e fim passando para quem assume", async () => {
    station = true;
    post = null;
    tables.staff = [
      { id: "ana", full_name: "Ana Lima", display_name: null, role: "porter" },
      { id: "rui", full_name: "Rui Costa", display_name: null, role: "porter" },
    ];
    tables.rota_shifts = [{ id: "r2", staff_id: "ana", function: "float", lodge_id: null, started_at: "2026-11-20T12:00:00Z", ends_at: "2099-01-01T00:00:00Z", staff: { full_name: "Ana Lima", display_name: null } }];
    wrap(<Handover />);
    fireEvent.click(await screen.findByRole("button", { name: "Start Float shift" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Start Float shift" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("open_handover_shift", expect.objectContaining({ p_lodge: "a", p_staff: "ana", p_function: "float" })));
  });

  it("Revisão 3: tags no lugar dos atalhos — marcar a tag vai junto da anotação; tag escondida pelo Admin não aparece", async () => {
    tables.handover_tags = [
      { id: "g1", code: "incident", label: "Incident / Safety", sort_order: 1, visible: true, notify_default: true },
      { id: "g2", code: "delivery", label: "Delivery", sort_order: 7, visible: false, notify_default: false },
    ];
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    fireEvent.change(box, { target: { value: "Fight in room 4" } });
    const group = await screen.findByRole("group", { name: "Tags" });
    expect(within(group).queryByRole("button", { name: "Delivery" })).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Incident / Safety" }));
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("add_handover_note", expect.objectContaining({ p_body: "Fight in room 4", p_tags: ["g1"] })));
  });

  it("Revisão 8: filtro na URL procura em vários dias pelo banco e mostra a contagem; sem filtro volta ao dia", async () => {
    rpcResult.search_handover = [
      { id: "e1", lodge_id: "a", kind: "note", body: "Fire alarm test", occurred_at: "2026-11-20T10:00:00Z", operational_day: "2026-11-20", round_slot: null, author_id: "me", filled_by: null, late_reason: null, status: "active", void_reason: null, version: 1 },
    ];
    render(<I18nProvider><MemoryRouter initialEntries={["/handover?q=alarm&from=2026-11-01&to=2026-11-25"]}><Handover /></MemoryRouter></I18nProvider>);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("search_handover", expect.objectContaining({ p_lodge: "a", p_q: "alarm", p_from: "2026-11-01", p_to: "2026-11-25" })));
    expect(await screen.findByText("Fire alarm test")).toBeTruthy();
    expect(screen.getByText("1 result(s)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(screen.queryByText("1 result(s)")).toBeNull());
  });

  it("B38: fato de turno encerrado → Office precisa escolher motivo; sem motivo o botão fica bloqueado", async () => {
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    fireEvent.change(box, { target: { value: "Aconteceu ontem" } });
    const input = document.querySelector('.composer .day-time input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "10/01/2026" } });
    expect(await screen.findByText("Occurred in a finished shift. Select a reason.")).toBeTruthy();
    const post = screen.getByRole("button", { name: "Save entry" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason for late entry"), { target: { value: "forgot" } });
    expect(post.disabled).toBe(false);
  });

  it("R19: o check 'Now' vem sempre desmarcado (hora editável); marcar volta a usar a hora atual", async () => {
    wrap(<Handover />);
    await screen.findByPlaceholderText(/Write an entry/);
    const now = screen.getByLabelText("Now") as HTMLInputElement;
    expect(now.checked).toBe(false);
    expect(document.querySelector('.composer .day-time input')).toBeTruthy();
    fireEvent.click(now);
    expect(document.querySelector('.composer .day-time input')).toBeNull();
  });

  it("B39: para a gestão não aparece pedido de motivo", async () => {
    management = true;
    wrap(<Handover />);
    const box = await screen.findByPlaceholderText(/Write an entry/);
    fireEvent.change(box, { target: { value: "Nota antiga" } });
    fireEvent.change(document.querySelector('.composer .day-time input') as HTMLInputElement, { target: { value: "10/01/2026" } });
    expect(screen.queryByText("Occurred in a finished shift. Select a reason.")).toBeNull();
  });
});

describe("Manutenção", () => {
  it("clique duplo envia o mesmo pedido (o servidor não duplica)", async () => {
    wrap(<MaintenanceDialog lodgeId="a" onClose={() => {}} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("Where"), { target: { value: "Room 4" } });
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Broken window" } });
    const save = screen.getByRole("button", { name: "Save" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(rpc.mock.calls.filter((c) => c[0] === "create_maintenance").length).toBeGreaterThanOrEqual(1));
    const keys = new Set(rpc.mock.calls.filter((c) => c[0] === "create_maintenance").map((c) => (c[1] as { p_request_key: string }).p_request_key));
    expect(keys.size).toBe(1);
  });

  const ticket: Ticket = {
    id: "k1", lodge_id: "a", location: "Room 4", description: "Broken window", priority: "normal", status: "open",
    deadline_at: "2026-11-27T10:00:00Z", created_at: "2026-11-20T10:00:00Z", created_by: "me", resolved_at: null, overdue: false,
  };

  it("Office do próprio Lodge só vê 'Mark resolved' (sem mudar prazo nem status)", async () => {
    wrap(<TicketDialog ticket={ticket} onClose={() => {}} onDone={() => {}} />);
    expect(screen.getByRole("button", { name: "Mark resolved" })).toBeTruthy();
    expect(screen.queryByLabelText("New deadline")).toBeNull();
  });

  it("Float sozinho não resolve", async () => {
    post = { id: "p", function: "float", lodge_id: null, started_at: "2026-11-20T07:00:00Z" };
    wrap(<TicketDialog ticket={ticket} onClose={() => {}} onDone={() => {}} />);
    expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
  });

  it("a gestão resolve com um toque, e o Status fica em destaque antes do resto", async () => {
    management = true;
    wrap(<TicketDialog ticket={ticket} onClose={() => {}} onDone={() => {}} />);
    const box = screen.getByRole("group", { name: "Status" });
    expect(within(box).getByLabelText("Change status")).toBeTruthy();
    expect(within(box).queryByLabelText("New deadline")).toBeNull();
    expect(box.compareDocumentPosition(screen.getByLabelText("New deadline")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Mark resolved" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_status", expect.objectContaining({ p_ticket: "k1", p_status: "resolved", p_deadline: null })));
  });

  it("pedido já resolvido não oferece Mark resolved à gestão", () => {
    management = true;
    wrap(<TicketDialog ticket={{ ...ticket, status: "resolved" }} onClose={() => {}} onDone={() => {}} />);
    expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
  });

  it("Manager muda status e prazo", async () => {
    management = true;
    wrap(<TicketDialog ticket={ticket} onClose={() => {}} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText("Change status"), { target: { value: "in_progress" } });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_status", expect.objectContaining({ p_ticket: "k1", p_status: "in_progress" })));
  });
});

describe("Daily Tasks (de volta na revisão 25/11)", () => {
  it("assinar chama sign_task com o turno e o dia exibidos", async () => {
    rpcResult.shift_tasks = [{ kind: "template", task_id: "t1", title: { "en-IE": "Fridge temperature" }, suggested_time: "10:00", staff_id: null, due_at: null, signatures: [] }];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    const row = (await screen.findByText("Fridge temperature")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Sign" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("sign_task", expect.objectContaining({ p_kind: "template", p_task: "t1", p_lodge: "a" })));
  });

  it("B50: mostra quem assinou, a função e a hora", async () => {
    rpcResult.shift_tasks = [{
      kind: "template", task_id: "t1", title: { "en-IE": "Fridge temperature" }, suggested_time: null, staff_id: null, due_at: null,
      signatures: [{ staff_id: "me", duty_function: "office", signed_at: "2026-11-20T10:05:00Z" }, { staff_id: "x", duty_function: "float", signed_at: "2026-11-20T10:07:00Z" }],
    }];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    expect(await screen.findByText("Me · Office · 10:05")).toBeTruthy();
    expect(screen.getByText(/Float · 10:07/)).toBeTruthy();
  });

  it("a tarefa assinada fica no lugar dela, com Done embaixo; a que falta não tem Done", async () => {
    rpcResult.shift_tasks = [
      { kind: "template", task_id: "t1", title: { "en-IE": "Cross-checking" }, suggested_time: "09:00", staff_id: null, due_at: null, signatures: [{ staff_id: "me", duty_function: "office", signed_at: "2026-11-20T10:05:00Z" }] },
      { kind: "template", task_id: "t2", title: { "en-IE": "Clean the fridge" }, suggested_time: "10:00", staff_id: null, due_at: null, signatures: [] },
    ];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    const done = (await screen.findByText("Cross-checking")).closest("li")!;
    const left = screen.getByText("Clean the fridge").closest("li")!;
    expect(done.parentElement).toBe(left.parentElement);
    expect(done.nextElementSibling).toBe(left);
    expect(done.closest("details")).toBeNull();
    expect(within(done).getByText("Done")).toBeTruthy();
    expect(within(left).queryByText("Done")).toBeNull();
  });

  it("assinar não abre janela e avisa que foi para o Handover", async () => {
    rpcResult.shift_tasks = [{ kind: "template", task_id: "t1", title: { "en-IE": "Cross-checking" }, suggested_time: null, staff_id: null, due_at: null, signatures: [] }];
    rpcResult.pending_tasks = [];
    wrap(<ToastProvider><Tasks /></ToastProvider>);
    const row = (await screen.findByText("Cross-checking")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Sign" }));
    expect(await screen.findByText("Task signed and added to the Handover.")).toBeTruthy();
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("conta da casa assina em nome de quem está no turno aberto do Handover", async () => {
    station = true;
    post = null;
    tables.staff = [{ id: "pedro", full_name: "Pedro Almeida", display_name: null, role: "porter" }];
    tables.handover_shifts = [{ staff_id: "pedro" }];
    rpcResult.shift_tasks = [{ kind: "extra", task_id: "x1", title: { "en-IE": "Call the plumber" }, suggested_time: null, staff_id: null, due_at: null, signatures: [] }];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    await waitFor(() => expect((screen.getByLabelText("Signing as") as HTMLSelectElement).value).toBe("pedro"));
    const row = (await screen.findByText("Call the plumber")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Sign" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("sign_task", expect.objectContaining({ p_task: "x1", p_signed_by: "pedro" })));
  });

  it("Admin cria tarefa recorrente para o turno nos dias escolhidos", async () => {
    management = true;
    rpcResult.shift_tasks = [];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    fireEvent.click(await screen.findByRole("button", { name: "Recurring task" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Task"), { target: { value: "Check fire exits" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mon" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_task_template", expect.objectContaining({ p_lodge: "a", p_shift: "day", p_weekdays: [1], p_title: { "en-IE": "Check fire exits" } })));
  });

  const extraRow = { kind: "extra", task_id: "x1", title: { "en-IE": "Call the plumber" }, suggested_time: null, staff_id: null, due_at: null, signatures: [] };
  const templateRow = { kind: "template", task_id: "t1", title: { "en-IE": "Fridge temperature" }, suggested_time: "10:00", staff_id: null, due_at: null, signatures: [] };

  it("Admin edita uma tarefa extra (título) com update_extra_task", async () => {
    management = true;
    rpcResult.shift_tasks = [extraRow];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    const row = (await screen.findByText("Call the plumber")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Task"), { target: { value: "Call the electrician" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_extra_task", { p_id: "x1", p_staff: null, p_title: "Call the electrician", p_due_at: null }));
  });

  it("Admin cancela uma tarefa extra com motivo opcional (cancel_extra_task)", async () => {
    management = true;
    rpcResult.shift_tasks = [extraRow];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    const row = (await screen.findByText("Call the plumber")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Cancel task" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: "Already fixed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel task" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_extra_task", { p_id: "x1", p_reason: "Already fixed" }));
  });

  it("Staff não vê Edit nem Cancel task", async () => {
    rpcResult.shift_tasks = [extraRow];
    rpcResult.pending_tasks = [];
    wrap(<Tasks />);
    const row = (await screen.findByText("Call the plumber")).closest("li")!;
    expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Cancel task" })).toBeNull();
  });

  it("Admin edita um modelo recorrente (update_task_template)", async () => {
    management = true;
    rpcResult.shift_tasks = [templateRow];
    rpcResult.pending_tasks = [];
    tables.task_templates = [{ id: "t1", title: { "en-IE": "Fridge temperature" }, shift: "day", weekdays: [1, 3], suggested_time: "10:00", active: true, sort_order: 1 }];
    wrap(<Tasks />);
    const row = (await screen.findByText("Fridge temperature")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Task"), { target: { value: "Fridge temperature check" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_task_template", { p_id: "t1", p_shift: "day", p_weekdays: [1, 3], p_title: { "en-IE": "Fridge temperature check" }, p_suggested_time: "10:00" }));
  });

  it("Admin vê os modelos inativos em Manage recurring e reativa um", async () => {
    management = true;
    rpcResult.shift_tasks = [];
    rpcResult.pending_tasks = [];
    tables.task_templates = [{ id: "t9", title: { "en-IE": "Old round" }, shift: "night", weekdays: null, suggested_time: null, active: false, sort_order: 1 }];
    wrap(<Tasks />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage recurring" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Old round")).toBeTruthy();
    expect(within(dialog).getByText("Old round").closest("li")?.classList.contains("no-check")).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_task_template_active", { p_id: "t9", p_active: true }));
  });
});

describe("Revisão 8: filtros em Maintenance e Warnings", () => {
  const ticket = (id: string, priority: string, location: string, overdue = false) => ({
    id, lodge_id: "a", priority, status: "open", location, description: `Fix ${location}`, deadline_at: "2026-11-30T10:00:00Z",
    created_at: "2026-11-10T10:00:00Z", created_by: "me", resolved_at: null, overdue,
  });
  it("Maintenance: prioridade e busca de texto reduzem a lista e mostram a contagem", async () => {
    rpcResult.maintenance_list = [ticket("t1", "urgent", "Room 4 sink"), ticket("t2", "low", "Garden light"), ticket("t3", "urgent", "Boiler", true)];
    render(<I18nProvider><MemoryRouter initialEntries={["/maintenance?priority=urgent&q=boiler"]}><Maintenance /></MemoryRouter></I18nProvider>);
    expect(await screen.findByText("Boiler")).toBeTruthy();
    expect(screen.queryByText("Room 4 sink")).toBeNull();
    expect(screen.queryByText("Garden light")).toBeNull();
    expect(screen.getByText("1 result(s)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(await screen.findByText("Garden light")).toBeTruthy();
  });
  it("Warnings: filtro por tipo e por situação (ativo/inativo)", async () => {
    const w = (id: string, type: string, active: boolean, name: string) => ({
      id, resident_id: `r-${id}`, type, note: null, issued_by: "me", issued_at: "2026-11-12T10:00:00Z", active, deactivation_reason: null,
      residents: { first_name: name, last_name: "Test" },
    });
    tables.warnings = [w("1", "warning", true, "Alice"), w("2", "final_warning", true, "Bruno"), w("3", "final_warning", false, "Carla")];
    render(<I18nProvider><MemoryRouter initialEntries={["/warnings?type=final_warning&status=active"]}><Warnings /></MemoryRouter></I18nProvider>);
    expect(await screen.findByText("Bruno Test")).toBeTruthy();
    expect(screen.queryByText("Alice Test")).toBeNull();
    expect(screen.queryByText("Carla Test")).toBeNull();
    expect(screen.getByText("1 result(s)")).toBeTruthy();
  });
});
