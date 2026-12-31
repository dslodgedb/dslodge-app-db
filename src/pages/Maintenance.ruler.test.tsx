// @vitest-environment jsdom
// Régua do pedido de manutenção: mostra a etapa, não muda o estado.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = true;
const rpc = vi.fn(async () => ({ data: null, error: null }));
let events: { data: unknown; error: unknown } = { data: [], error: null };
function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "is"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve(result);
  return q;
}
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: (...a: unknown[]) => rpc(...(a as [])),
    from: (table: string) => query(table === "maintenance_events" ? events : { data: [{ id: "ana", full_name: "Ana", display_name: null, role: "manager" }, { id: "sam", full_name: "Sam", display_name: null, role: "manager" }], error: null }),
  },
}));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ isManagement: management, post: null, staff: { id: "ana" }, lodges: [], canWriteLodge: () => true }) }));

import { I18nProvider } from "@/i18n";
import { TicketDialog, type Ticket } from "./Maintenance";

const base: Ticket = {
  id: "k1", lodge_id: "a", location: "Room 4", description: "Broken window", priority: "normal", status: "open",
  deadline_at: "2026-12-30T10:00:00Z", created_at: "2026-12-20T10:00:00Z", created_by: "ana", resolved_at: null, overdue: false,
};
const row = (id: number, kind: string, to_value: string | null, staff_id: string, at: string) => ({ id, kind, from_value: null, to_value, note: null, staff_id, at });
const created = row(1, "created", null, "ana", base.created_at);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { events = { data: [created], error: null }; management = true; });
afterEach(() => { cleanup(); rpc.mockClear(); });

const open = (over: Partial<Ticket> = {}) => render(<I18nProvider><TicketDialog ticket={{ ...base, ...over }} onClose={() => {}} onDone={() => {}} /></I18nProvider>);
const ruler = () => screen.getByRole("list", { name: "Request steps" });
const step = (i: number) => within(ruler()).getAllByRole("listitem")[i];

describe("régua do pedido", () => {
  it("shows each step with its date and person", async () => {
    events = { data: [row(2, "status", "in_progress", "sam", "2026-12-21T09:30:00Z"), created], error: null };
    open({ status: "in_progress" });
    await waitFor(() => expect(step(1).textContent).toContain("21/12/2026 09:30"));
    await waitFor(() => expect(step(1).textContent).toContain("Sam"));
    expect(step(1).textContent).toContain("Now");
    expect(step(0).textContent).toContain("20/12/2026 10:00");
    expect(step(2).textContent).toContain("Not yet");
  });
  it("resolved without In progress says Not recorded", async () => {
    events = { data: [row(2, "status", "resolved", "sam", "2026-12-21T09:30:00Z"), created], error: null };
    open({ status: "resolved", resolved_at: "2026-12-21T09:30:00Z" });
    await waitFor(() => expect(step(1).textContent).toContain("Not recorded"));
  });
  it("on hold is written above the ruler", async () => {
    open({ status: "on_hold" });
    const flag = screen.getByRole("status");
    expect(flag.textContent).toBe("On hold");
    expect(flag.compareDocumentPosition(ruler()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("history that fails to load: present step, and the failure is said", async () => {
    events = { data: null, error: { message: "network" } };
    open({ status: "resolved", resolved_at: "2026-12-21T09:30:00Z" });
    expect(await screen.findByText("The history could not be loaded.")).toBeTruthy();
    expect(step(1).textContent).toContain("Not loaded");
    expect(step(1).textContent).not.toContain("Not recorded");
    expect(step(2).textContent).toContain("Done");
  });
  it("dialog: the ruler does not change the status when clicked", async () => {
    open();
    fireEvent.click(step(2));
    expect(within(ruler()).queryAllByRole("button")).toHaveLength(0);
    expect((screen.getByLabelText("Change status") as HTMLSelectElement).value).toBe("open");
    expect(rpc).not.toHaveBeenCalledWith("maintenance_set_status", expect.anything());
  });
});

describe("prioridade do pedido", () => {
  const priority = () => screen.getByLabelText("Priority") as HTMLSelectElement;
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Update" }));

  it("a new priority saves everything in one call and lets the deadline follow the rule", async () => {
    open();
    expect(priority().value).toBe("normal");
    fireEvent.change(priority(), { target: { value: "urgent" } });
    expect(screen.getByText("Leave the deadline empty to follow the Urgent rule, counted from now.")).toBeTruthy();
    save();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_priority", { p_ticket: "k1", p_priority: "urgent", p_status: null, p_deadline: null, p_note: "" }));
    expect(rpc).not.toHaveBeenCalledWith("maintenance_set_status", expect.anything());
  });
  const day = () => (document.querySelector("dialog .date-input input[data-typed]") as HTMLInputElement).value;
  it("the old deadline leaves the field, and comes back with the old priority", () => {
    open();
    expect(day()).toBe("30/12/2026");
    fireEvent.change(priority(), { target: { value: "urgent" } });
    expect(day()).toBe("");
    fireEvent.change(priority(), { target: { value: "normal" } });
    expect(day()).toBe("30/12/2026");
  });
  it("a deadline already chosen by hand stays", () => {
    open();
    const field = document.querySelector("dialog .date-input input[data-typed]") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "05/01/2027" } });
    fireEvent.change(priority(), { target: { value: "urgent" } });
    expect(day()).toBe("05/01/2027");
    expect(screen.queryByText(/Leave the deadline empty/)).toBeNull();
  });
  it("status changed together goes in the same call", async () => {
    open();
    fireEvent.change(priority(), { target: { value: "low" } });
    fireEvent.change(screen.getByLabelText("Change status"), { target: { value: "on_hold" } });
    save();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_priority", expect.objectContaining({ p_priority: "low", p_status: "on_hold" })));
  });
  it("same priority keeps the usual save, without the deadline hint", async () => {
    open();
    expect(screen.queryByText(/Leave the deadline empty/)).toBeNull();
    save();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("maintenance_set_status", expect.objectContaining({ p_ticket: "k1", p_status: null, p_deadline: null })));
  });
  it("no deadline hint when the request ends resolved", () => {
    open();
    fireEvent.change(priority(), { target: { value: "urgent" } });
    fireEvent.change(screen.getByLabelText("Change status"), { target: { value: "resolved" } });
    expect(screen.queryByText(/Leave the deadline empty/)).toBeNull();
  });
  it("the history says the new priority", async () => {
    events = { data: [row(2, "priority", "urgent", "sam", "2026-12-21T09:30:00Z"), created], error: null };
    open({ priority: "urgent" });
    expect(await screen.findByText(/priority: Urgent/)).toBeTruthy();
  });
  it("house accounts do not see it", () => {
    management = false;
    open();
    expect(screen.queryByLabelText("Priority")).toBeNull();
  });
});
