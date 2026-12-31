// @vitest-environment jsdom
// Editar, cancelar e excluir: Absences, Daily Tasks, Warnings e Maintenance. Excluir é só da gestão.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = true;
let fails: string | null = null;
const results: Record<string, unknown> = {};
const rpc = vi.fn(async (n: string, _a?: unknown) => (n === fails ? { data: null, error: { message: "task_already_signed" } } : { data: results[n] ?? null, error: null }));
const tables: Record<string, unknown> = {};
function query(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "limit", "is", "in"]) q[m] = () => q;
  q.then = (done: (v: unknown) => void) => done({ data: tables[table] ?? [], error: null });
  return q;
}
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: (t: string) => query(t) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }], post: null, isManagement: management, isStation: !management, serverOffsetMs: 0,
    staff: { id: "me", full_name: "Me", display_name: null, role: management ? "manager" : "station" }, canWriteLodge: () => true,
  }),
}));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Absences } from "./Absences";
import { Maintenance } from "./Maintenance";
import { Tasks } from "./Tasks";
import { Warnings } from "./Warnings";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  management = true;
  fails = null;
  for (const o of [results, tables]) for (const k of Object.keys(o)) delete (o as Record<string, unknown>)[k];
  tables.staff = [{ id: "me", full_name: "Me", display_name: null, role: "manager" }];
});
afterEach(() => { cleanup(); rpc.mockClear(); });

const show = (ui: React.ReactNode, at = "/") => render(<I18nProvider><ToastProvider><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></ToastProvider></I18nProvider>);
const dialog = () => document.querySelector("dialog[open]") as HTMLElement;
const menuOf = (el: HTMLElement) => {
  fireEvent.click(within(el).getByRole("button", { name: /^More actions/ }));
  return within(screen.getByRole("menu")).getAllByRole("menuitem").map((m) => m.textContent);
};
const pick = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name }));
/** Preenche o motivo e confirma; sem motivo o botão fica desligado. */
const giveReason = (button: string, reason = "Entered by mistake") => {
  const ok = within(dialog()).getByRole("button", { name: button }) as HTMLButtonElement;
  expect(ok.disabled).toBe(true);
  fireEvent.change(within(dialog()).getByLabelText("Reason"), { target: { value: reason } });
  fireEvent.click(ok);
};

describe("Absences", () => {
  const row = (id: string, last: string, over: object = {}) => ({
    id, stay_id: `s-${id}`, resident_id: `r-${id}`, starts_at: "2026-12-20T10:00:00Z", expected_return_at: "2099-01-02T10:00:00Z", ended_at: null, notes: null,
    cancelled_at: null, cancel_reason: null, residents: { first_name: "Alex", last_name: last }, ...over,
  });
  beforeEach(() => {
    tables.absences = [
      row("1", "Open", { notes: "Family" }),
      row("2", "Back", { ended_at: "2026-12-22T10:00:00Z" }),
      row("3", "Void", { ended_at: "2026-12-20T10:00:00Z", cancelled_at: "2026-12-20T09:00:00Z", cancel_reason: "Wrong resident" }),
    ];
  });
  const line = async (last: string) => (await screen.findByText(`Alex ${last}`)).closest("tr")!;

  it("abre em Current; Past traz as encerradas e as canceladas com o motivo", async () => {
    show(<Absences />);
    await line("Open");
    expect(screen.queryByText("Alex Back")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Past" }));
    expect((await line("Back")).textContent).toContain("Returned");
    const voided = await line("Void");
    expect(voided.textContent).toContain("Cancelled");
    expect(voided.textContent).toContain("Wrong resident");
    expect(voided.textContent).not.toContain("Returned 20");
    expect(screen.queryByText("Alex Open")).toBeNull();
  });
  it("gestão: Edit, Cancel e Delete; casa: sem Delete", async () => {
    show(<Absences />);
    expect(menuOf(await line("Open"))).toEqual(["Edit", "Cancel absence", "Delete"]);
    cleanup();
    management = false;
    show(<Absences />);
    expect(menuOf(await line("Open"))).toEqual(["Edit", "Cancel absence"]);
    fireEvent.click(screen.getByRole("tab", { name: "Past" }));
    expect(within(await line("Void")).queryByRole("button")).toBeNull();
  });
  it("Edit manda as datas e a nota sem encerrar", async () => {
    show(<Absences />);
    menuOf(await line("Open"));
    pick("Edit");
    fireEvent.change(within(dialog()).getByLabelText(/^Notes/), { target: { value: "Hospital" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_absence", { p_id: "1", p_starts_at: "2026-12-20T10:00:00.000Z", p_expected_return_at: "2099-01-02T10:00:00.000Z", p_returned_at: null, p_notes: "Hospital" }));
  });
  it("Edit de uma encerrada mostra a hora de volta", async () => {
    show(<Absences />);
    fireEvent.click(screen.getByRole("tab", { name: "Past" }));
    menuOf(await line("Back"));
    pick("Edit");
    expect(within(dialog()).getByText("Return time")).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_absence", expect.objectContaining({ p_id: "2", p_returned_at: "2026-12-22T10:00:00.000Z" })));
  });
  it("Cancel e Delete pedem motivo", async () => {
    show(<Absences />);
    menuOf(await line("Open"));
    pick("Cancel absence");
    giveReason("Cancel absence");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_absence", { p_id: "1", p_reason: "Entered by mistake" }));
    await waitFor(() => expect(dialog()).toBeNull());
    menuOf(await line("Open"));
    pick("Delete");
    giveReason("Delete absence");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_absence", { p_id: "1", p_reason: "Entered by mistake" }));
  });
});

describe("Daily Tasks", () => {
  const late = (id: string, day: string, over: object = {}) => ({ kind: "template", task_id: id, title: { "en-IE": `Task ${id}` }, operational_day: day, shift: "day", staff_id: null, overdue: true, overdue_since: `${day}T19:00:00Z`, ...over });
  beforeEach(() => {
    results.shift_tasks = [
      { kind: "template", task_id: "t1", title: { "en-IE": "Check boiler" }, suggested_time: "10:00", staff_id: null, due_at: null, signatures: [] },
      { kind: "extra", task_id: "x1", title: { "en-IE": "Call plumber" }, suggested_time: null, staff_id: "me", due_at: null, signatures: [] },
      { kind: "template", task_id: "t2", title: { "en-IE": "Signed one" }, suggested_time: null, staff_id: null, due_at: null, signatures: [{ staff_id: "me", duty_function: "office", signed_at: "2026-12-30T10:00:00Z" }] },
    ];
    results.pending_tasks = [late("a", "2026-12-28"), late("b", "2026-12-28", { shift: "night" }), late("x9", "2026-12-29", { kind: "extra" }), late("now", "2026-12-31", { overdue: false })];
    tables.task_templates = [
      { id: "t1", title: { "en-IE": "Check boiler" }, shift: "day", weekdays: [1, 3], suggested_time: "10:00", active: true, sort_order: 1 },
      { id: "t2", title: { "en-IE": "Signed one" }, shift: "day", weekdays: null, suggested_time: null, active: true, sort_order: 1 },
      { id: "t9", title: { "en-IE": "Old round" }, shift: "night", weekdays: null, suggested_time: null, active: false, sort_order: 2 },
    ];
  });
  const item = async (title: string) => (await screen.findByText(title)).closest("li")!;

  it("gestão vê três abas; a casa, duas", async () => {
    show(<Tasks />);
    expect(await screen.findByRole("tab", { name: "Late (3)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Shift tasks" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Manage" })).toBeTruthy();
    expect(screen.queryByText("Task a")).toBeNull();
    cleanup();
    management = false;
    show(<Tasks />, "/tasks?view=manage");
    await item("Check boiler");
    expect(screen.queryByRole("tab", { name: "Manage" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^More actions/ })).toBeNull();
  });
  it("no turno: tirar só deste turno, com motivo; assinada não sai", async () => {
    show(<Tasks />);
    await waitFor(() => expect(within(screen.getByText("Signed one").closest("li")!).getByRole("button", { name: /^More actions/ })).toBeTruthy());
    expect(menuOf(await item("Check boiler"))).toEqual(["Edit", "Remove from this shift"]);
    pick("Remove from this shift");
    giveReason("Remove task");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("dismiss_tasks", { p_lodge: "a", p_items: [expect.objectContaining({ kind: "template", task_id: "t1" })], p_reason: "Entered by mistake" }));
    expect(menuOf(await item("Signed one"))).toEqual(["Edit"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(menuOf(await item("Call plumber"))).toEqual(["Edit", "Pass to the shift", "Remove from this shift"]);
  });
  it("sem o modelo carregado não oferece Edit, que apagaria os dias da semana", async () => {
    tables.task_templates = [];
    show(<Tasks />);
    expect(menuOf(await item("Check boiler"))).toEqual(["Remove from this shift"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(within(await item("Signed one")).queryByRole("button", { name: /^More actions/ })).toBeNull();
  });
  it("atrasadas por dia: seleciona e tira várias com um motivo só", async () => {
    show(<Tasks />, "/tasks?view=late");
    await item("Task a");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toHaveLength(2);
    const remove = () => screen.getByRole("button", { name: /^Remove selected/ }) as HTMLButtonElement;
    expect(remove().disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(remove().textContent).toBe("Remove selected (3)");
    fireEvent.click(screen.getByRole("checkbox", { name: /Task a/ }));
    expect((screen.getByRole("checkbox", { name: "Select all" }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(remove());
    giveReason("Remove tasks", "Before go-live");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("dismiss_tasks", {
      p_lodge: "a", p_reason: "Before go-live",
      p_items: [{ kind: "template", task_id: "b", day: "2026-12-28", shift: "night" }, { kind: "extra", task_id: "x9", day: "2026-12-29", shift: "day" }],
    }));
  });
  it("erro ao tirar fica na janela", async () => {
    fails = "dismiss_tasks";
    show(<Tasks />, "/tasks?view=late");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Task a/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Remove selected/ }));
    giveReason("Remove task");
    expect((await within(dialog()).findByRole("alert")).textContent).toContain("already signed");
  });
  it("editar uma extra atrasada mantém o prazo dela", async () => {
    tables.task_extras = [{ due_at: "2026-12-29T15:00:00Z" }];
    show(<Tasks />, "/tasks?view=late");
    menuOf(await item("Task x9"));
    pick("Edit");
    await waitFor(() => expect(dialog()).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_extra_task", { p_id: "x9", p_staff: null, p_title: "Task x9", p_due_at: "2026-12-29T15:00:00.000Z" }));
  });
  it("a casa assina as atrasadas, sem caixas nem Remove", async () => {
    management = false;
    show(<Tasks />, "/tasks?view=late");
    fireEvent.click(within(await item("Task b")).getByRole("button", { name: "Sign" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("sign_task", expect.objectContaining({ p_task: "b", p_day: "2026-12-28", p_shift: "night" })));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
  it("Manage: filtra por turno, desliga, religa e exclui com motivo", async () => {
    show(<Tasks />, "/tasks?view=manage");
    await item("Old round");
    fireEvent.click(screen.getByRole("tab", { name: "Day" }));
    expect(screen.queryByText("Old round")).toBeNull();
    expect((await item("Check boiler")).textContent).toContain("Mon, Wed");
    expect(menuOf(await item("Check boiler"))).toEqual(["Edit", "Stop repeating", "Delete"]);
    pick("Stop repeating");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_task_template_active", { p_id: "t1", p_active: false }));
    fireEvent.click(screen.getByRole("tab", { name: "Night" }));
    expect(menuOf(await item("Old round"))).toEqual(["Edit", "Switch on", "Delete"]);
    pick("Delete");
    giveReason("Delete task");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_task_template", { p_id: "t9", p_reason: "Entered by mistake" }));
  });
  it("New one-off pergunta o dia e o turno", async () => {
    show(<Tasks />, "/tasks?view=manage");
    fireEvent.click(await screen.findByRole("button", { name: "New one-off task" }));
    fireEvent.change(within(dialog()).getByLabelText("Task"), { target: { value: "Call supplier" } });
    fireEvent.change(within(dialog()).getByLabelText("Shift"), { target: { value: "night" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_extra_task", expect.objectContaining({ p_lodge: "a", p_shift: "night", p_title: "Call supplier", p_day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })));
  });
});

describe("Warnings", () => {
  const w = (id: string, last: string, over: object = {}) => ({
    id, resident_id: `r-${id}`, type: "warning", note: "Noise", issued_by: "me", issued_at: "2026-12-20T10:00:00Z", active: true, deactivation_reason: null, code_confirmed_at: null,
    entry: { report_code: `AMS26122000${id}` }, residents: { first_name: "Alex", last_name: last }, ...over,
  });
  beforeEach(() => { tables.warnings = [w("1", "Plain"), w("2", "Final", { type: "final_warning", code_confirmed_at: "2026-12-20T11:00:00Z" }), w("3", "Off", { active: false, deactivation_reason: "Wrong person" })]; });
  const line = async (last: string) => (await screen.findByText(`Alex ${last}`)).closest("tr")!;

  it("menu da gestão; a conta da casa não tem menu", async () => {
    show(<Warnings />);
    expect(menuOf(await line("Plain"))).toEqual(["Edit", "Cancel warning", "Delete"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const off = await line("Off");
    expect(off.textContent).toContain("Cancelled");
    expect(off.textContent).toContain("Wrong person");
    expect(menuOf(off)).toEqual(["Edit", "Reactivate", "Delete"]);
    pick("Reactivate");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("reactivate_warning", { p_id: "3" }));
    cleanup();
    management = false;
    show(<Warnings />);
    await line("Plain");
    expect(screen.queryByRole("button", { name: /^More actions/ })).toBeNull();
  });
  it("coluna Report code: código em cima, estado embaixo; só a não confirmada tem botão", async () => {
    show(<Warnings />);
    const cell = (tr: HTMLElement) => tr.querySelector(".warning-code") as HTMLElement;
    const plain = cell(await line("Plain")), final = cell(await line("Final"));
    expect(plain.children[0].textContent).toBe("AMS261220001");
    expect(within(plain).getByRole("button", { name: "Confirm code" })).toBe(plain.children[1]);
    expect(final.children[1].textContent).toBe("Confirmed");
    expect(within(final).queryByRole("button", { name: "Confirm code" })).toBeNull();
    expect(within(cell(await line("Off"))).queryByRole("button", { name: "Confirm code" })).toBeNull();
  });
  it("Edit abre preenchido e grava", async () => {
    show(<Warnings />);
    menuOf(await line("Plain"));
    pick("Edit");
    expect(dialog().textContent).toContain("Alex Plain");
    expect(within(dialog()).queryByText("Use an existing report")).toBeNull();
    fireEvent.click(within(dialog()).getByRole("tab", { name: "Final Warning" }));
    fireEvent.change(within(dialog()).getByLabelText(/^What happened/), { target: { value: "Smoking" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_warning", { p_id: "1", p_type: "final_warning", p_note: "Smoking", p_issued_at: "2026-12-20T10:00:00.000Z" }));
  });
  it("cancelar um Final Warning mostra o report gerado; excluir pede motivo", async () => {
    results.cancel_warning = { report_code: "AMS261231009" };
    show(<Warnings />);
    menuOf(await line("Final"));
    pick("Cancel warning");
    giveReason("Cancel warning");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_warning", { p_id: "2", p_reason: "Entered by mistake" }));
    await waitFor(() => expect(dialog().textContent).toContain("AMS261231009"));
    cleanup();
    show(<Warnings />);
    menuOf(await line("Plain"));
    pick("Delete");
    giveReason("Delete warning");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_warning", { p_id: "1", p_reason: "Entered by mistake" }));
  });
});

describe("Maintenance", () => {
  const k = (id: string, status: string) => ({ id, lodge_id: "a", priority: "normal", status, location: `Room ${id}`, description: "Broken window", deadline_at: "2026-12-30T10:00:00Z", created_at: "2026-12-20T10:00:00Z", created_by: "me", resolved_at: null, overdue: false });
  beforeEach(() => { results.maintenance_list = [k("1", "open"), k("2", "resolved"), k("3", "cancelled")]; });
  const card = async (id: string) => (await screen.findByText(`Room ${id}`)).closest("li")!;

  it("três abas: cada pedido só na sua", async () => {
    show(<Maintenance />);
    await card("1");
    expect(screen.queryByText("Room 3")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Resolved" }));
    await card("2");
    expect(screen.queryByText("Room 3")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Cancelled" }));
    expect(menuOf(await card("3"))).toEqual(["Reopen", "Delete"]);
    pick("Reopen");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_status", { p_ticket: "3", p_status: "reopened", p_deadline: null, p_note: null }));
  });
  it("menu da gestão e da casa", async () => {
    show(<Maintenance />);
    expect(menuOf(await card("1"))).toEqual(["Edit", "Mark resolved", "Cancel request", "Delete"]);
    cleanup();
    management = false;
    show(<Maintenance />);
    expect(menuOf(await card("1"))).toEqual(["Edit", "Mark resolved", "Cancel request"]);
    fireEvent.click(screen.getByRole("tab", { name: "Cancelled" }));
    expect(within(await card("3")).queryByRole("button", { name: /^More actions/ })).toBeNull();
  });
  it("Edit, Cancel e Delete", async () => {
    show(<Maintenance />);
    menuOf(await card("1"));
    pick("Edit");
    fireEvent.change(within(dialog()).getByLabelText("Where"), { target: { value: "Room 9" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_maintenance", { p_ticket: "1", p_location: "Room 9", p_description: "Broken window" }));
    await waitFor(() => expect(dialog()).toBeNull());
    menuOf(await card("1"));
    pick("Cancel request");
    giveReason("Cancel request");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_maintenance", { p_ticket: "1", p_reason: "Entered by mistake" }));
    await waitFor(() => expect(dialog()).toBeNull());
    menuOf(await card("1"));
    pick("Delete");
    giveReason("Delete request");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_maintenance", { p_ticket: "1", p_reason: "Entered by mistake" }));
  });
  it("pedido cancelado: a régua para em Cancelled, com o motivo, e não há o que atualizar", async () => {
    tables.maintenance_events = [
      { id: 2, kind: "cancelled", from_value: "open", to_value: "cancelled", note: "Fixed by resident", staff_id: "me", at: "2026-12-21T09:30:00Z" },
      { id: 1, kind: "created", from_value: null, to_value: null, note: null, staff_id: "me", at: "2026-12-20T10:00:00Z" },
    ];
    show(<Maintenance />);
    fireEvent.click(await screen.findByRole("tab", { name: "Cancelled" }));
    fireEvent.click(within(await card("3")).getByRole("button", { name: "Room 3" }));
    const steps = await within(dialog()).findAllByRole("listitem");
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Request steps" })).getAllByRole("listitem").at(-1)!.textContent).toContain("21/12/2026 09:30"));
    expect(steps.length).toBeGreaterThan(1);
    expect(within(screen.getByRole("list", { name: "Request steps" })).queryByText("Resolved")).toBeNull();
    expect(dialog().textContent).toContain("Reason: Fixed by resident");
    expect(within(dialog()).queryByLabelText("Change status")).toBeNull();
    expect(within(dialog()).queryByRole("button", { name: "Update" })).toBeNull();
  });
});
