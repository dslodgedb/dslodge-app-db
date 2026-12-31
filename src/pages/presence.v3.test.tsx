// @vitest-environment jsdom
// Interface v3, Entrega 4: entrada, presença e avisos.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  management: false, rpc: {} as Record<string, unknown>, tables: {} as Record<string, unknown[]>,
  auth: { signInWithPassword: vi.fn(), signInWithOtp: vi.fn(async () => ({ error: null })), updateUser: vi.fn() },
}));
vi.mock("@/lib/supabase", () => {
  const query = (data: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "or", "in", "order", "limit", "is", "lte", "gt", "gte", "lt"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => void) => ok({ data, error: null });
    return q;
  };
  return { supabaseConfigured: true, supabase: { auth: h.auth, rpc: async (n: string) => ({ data: h.rpc[n] ?? null, error: null }), from: (n: string) => query(h.tables[n] ?? []) } };
});
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }], post: null, notice: null, refresh: vi.fn(), signOut: vi.fn(),
    session: { user: { email: "someone@example.com" } }, staff: { id: "me", full_name: "Me", display_name: null, role: h.management ? "manager" : "station" },
    isManagement: h.management, isStation: !h.management, serverOffsetMs: 0, canWriteLodge: () => true,
  }),
}));
import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Absences } from "./Absences";
import { BedMap } from "./BedMap";
import { ChangePassword } from "./ChangePassword";
import { ContinuitySheet } from "./Continuity";
import { EmailCode } from "./EmailCode";
import { Login } from "./Login";
import { Notifications } from "./Notifications";
import { NoShows } from "./NoShows";
import { Seen } from "./Seen";
import { Tasks } from "./Tasks";
import { Warnings } from "./Warnings";

const css = readFileSync("src/interface-v3.css", "utf8");
const show = (ui: React.ReactNode) => render(<I18nProvider><ToastProvider><MemoryRouter>{ui}</MemoryRouter></ToastProvider></I18nProvider>);
beforeEach(() => {
  h.management = false; h.rpc = {}; h.tables = {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T12:00:00Z") });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("entrada", () => {
  it("Login: a wrong password says nothing about which part was wrong, and keeps the email", async () => {
    h.auth.signInWithPassword.mockResolvedValue({ error: { status: 400, message: "Invalid login credentials" } });
    show(<Login />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "x@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Email or password not recognised.")).toBeTruthy();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("x@example.com");
    expect(css).toMatch(/\.auth-logo \{[^}]*max-width:72px;max-height:56px/);
  });
  it("New password: the rules sit under the first field; a mismatch does not clear the fields", () => {
    show(<ChangePassword />);
    const first = screen.getByLabelText("New password") as HTMLInputElement;
    const again = screen.getByLabelText("Repeat the new password") as HTMLInputElement;
    const rules = screen.getByText(/At least 10 characters/);
    expect(first.getAttribute("aria-describedby")).toBe(rules.id);
    expect(rules.compareDocumentPosition(again) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(first, { target: { value: "abcdefgh12" } });
    fireEvent.change(again, { target: { value: "abcdefgh13" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect([first.value, again.value]).toEqual(["abcdefgh12", "abcdefgh13"]);
  });
  it("the code is valid for 10 minutes: said next to the field", async () => {
    show(<EmailCode />);
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const field = await screen.findByLabelText("Code");
    const hint = document.getElementById(field.getAttribute("aria-describedby")!)!;
    expect(hint.textContent).toMatch(/valid for 10 minutes/);
  });
});

describe("Daily Tasks", () => {
  const task = (id: string, title: string, signatures: object[] = []) => ({ kind: "template", task_id: id, title: { "en-IE": title }, suggested_time: "10:00", staff_id: null, due_at: null, signatures });
  it("what is left comes first; signed tasks are kept in a summary", async () => {
    h.rpc.shift_tasks = [task("1", "Signed one", [{ staff_id: "p", duty_function: "office", signed_at: "2026-12-28T10:05:00Z" }]), task("2", "Left one")];
    show(<Tasks />);
    const left = await screen.findByText("Left one");
    const done = screen.getByText("Signed one").closest("details")!;
    expect(done.querySelector("summary")!.textContent).toMatch(/1 signed/);
    expect(left.closest("details")).toBeNull();
    expect(left.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("a task signed by the fridge reading says so and takes no second signature", async () => {
    h.tables.staff = [{ id: "house", full_name: "Amiens Reception", display_name: null, role: "station" }];
    h.rpc.shift_tasks = [task("1", "Fridge temperature", [{ staff_id: "house", duty_function: "station", signed_at: "2026-12-28T10:05:00Z" }])];
    show(<Tasks />);
    const row = (await screen.findByText("Fridge temperature")).closest("li")!;
    expect(await within(row).findByText(/Signed by the fridge reading · 10:05/)).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "Sign" })).toBeNull();
  });
});

it("Notifications: reading does not resolve the item, and only unread ones are bold", async () => {
  const n = (id: number, read: boolean) => ({ id, kind: "note", lodge_id: null, read, created_at: "2026-12-28T10:00:00Z", payload: {} });
  h.rpc.my_notifications = [n(1, false), n(2, true)];
  show(<Notifications />);
  await waitFor(() => expect(document.querySelectorAll(".notification")).toHaveLength(2));
  expect(screen.getByText("Marking as read does not resolve the item.")).toBeTruthy();
  fireEvent.click(document.querySelector(".notification")!);
  expect(document.querySelectorAll(".notification")).toHaveLength(2);
  expect(document.querySelectorAll(".notification.is-read")).toHaveLength(2);
  expect(css).toMatch(/\.notification \.notif-text \{[^}]*font-weight:600/);
  expect(css).toMatch(/\.notification\.is-read \.notif-text \{[^}]*font-weight:400/);
});

it("Seen: source and time of the last sighting", async () => {
  h.rpc.seen_for_day = [{ resident_id: "r1", stay_id: "s1", first_name: "Ana", last_name: "X", room_kind: "room", room_code: "4", bed_number: 1, bed_label: "4A", seen_day: true, seen_night: false, day_sources: ["check", "manual"], night_sources: [] }];
  h.tables.sightings = [{ resident_id: "r1", seen_at: "2026-12-28T09:10:00Z" }, { resident_id: "r1", seen_at: "2026-12-28T11:40:00Z" }];
  h.tables.room_check_marks = [{ resident_id: "r1", run: { slot: "12:00", checked_at: "2026-12-28T11:00:00Z" } }];
  show(<Seen />);
  fireEvent.click(await screen.findByLabelText("Only not seen yet"));
  const row = (await screen.findByText("Ana X")).closest("li")!;
  await waitFor(() => expect(row.querySelector(".seen-time")!.textContent).toBe("11:40"));
  expect(row.querySelector(".seen-source")!.textContent).toBe("Manual");
});

it("Absences: Return overdue in words, dates with the month written", async () => {
  h.tables.absences = [{ id: "x", stay_id: "s", resident_id: "r", starts_at: "2026-12-20T10:00:00Z", expected_return_at: "2026-12-27T18:00:00Z", ended_at: null, notes: null, residents: { first_name: "Ana", last_name: "X" } }];
  show(<Absences />);
  expect(await screen.findByText("Return overdue")).toBeTruthy();
  expect(screen.getByText(/^20 Dec 2026/).textContent).toBe("20 Dec 2026 10:00");
  expect(screen.getByText(/^27 Dec 2026/)).toBeTruthy();
});

describe("No Shows", () => {
  const c = { stay_id: "s1", resident_id: "r1", first_name: "Ana", last_name: "X", room_kind: "room", room_code: "4", bed_label: "4A", month_count: 0 };
  it("before 06:30 it says why, links each sheet still to enter, and does not confirm", async () => {
    h.rpc.no_show_review = { operational_day: "2026-12-27", day_finished: false, complete: false, pending_slots: ["18:00", "22:00"], candidates: [c], confirmed: [] };
    show(<NoShows />);
    const strip = (await screen.findByText(/opens at 06:30/)).closest(".status-strip") as HTMLElement;
    expect(within(strip).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["18:00", "/sheet?day=2026-12-27&slot=18:00"], ["22:00", "/sheet?day=2026-12-27&slot=22:00"]]);
    expect((screen.getByRole("button", { name: "Confirm selected" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

it("Warnings: a Final Warning with its code unconfirmed shows both states, each in its column", async () => {
  h.tables.warnings = [{ id: "w", resident_id: "r", type: "final_warning", note: "Threat", issued_by: "p", issued_at: "2026-12-28T10:00:00Z", active: true, deactivation_reason: null, code_confirmed_at: null, entry: { report_code: "AMS261228001" }, residents: { first_name: "Ana", last_name: "X" } }];
  show(<Warnings />);
  const row = (await screen.findByText("Ana X")).closest("tr")!;
  const heads = screen.getAllByRole("columnheader").map((x) => x.textContent);
  const cell = (name: string) => row.children[heads.indexOf(name)].textContent;
  expect(cell("Type")).toContain("Final Warning");
  expect(cell("Report code")).toContain("AMS261228001");
  expect(cell("Report code")).toContain("not confirmed");
});

it("Bed map: every state has a name of its own, not only a colour", async () => {
  const bed = (n: number, more: object) => ({ lodge_id: "a", lodge_code: "AMIENS", room_id: "r", room_kind: "room", room_code: "1", room_sort: 1, bed_id: `b${n}`, bed_number: n, bed_label: `1${"ABCD"[n - 1]}`, bed_status: "in_use", stay_id: null, stay_status: null, resident_id: null, first_name: null, last_name: null, date_of_birth: null, pass_id: null, ...more });
  h.tables.bed_occupancy = [bed(1, { stay_id: "s", stay_status: "active", resident_id: "x", first_name: "Ana", last_name: "X" }), bed(2, {}), bed(3, { bed_status: "out_of_service" })];
  show(<BedMap />);
  await screen.findByText("Ana X");
  expect(screen.getByRole("button", { name: /1A.*Occupied.*Ana X/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /1B.*Free bed/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /1C.*Out of service/ })).toBeTruthy();
  expect(document.querySelectorAll(".bed svg")).toHaveLength(3);
});

it("Continuity: no copy says so; with a copy the strip gives houses, connection and time", () => {
  show(<ContinuitySheet snap={null} online={false} />);
  expect(screen.getByText(/This device has no saved copy/)).toBeTruthy();
  cleanup();
  show(<ContinuitySheet snap={{ at: "2026-12-28T11:00:00Z", float: null, houses: [{ id: "a", name: "Amiens St.", onDuty: null, rooms: [] }] }} online />);
  const strip = document.querySelector(".status-strip")!;
  expect(strip.textContent).toMatch(/Amiens St\./);
  expect(strip.textContent).toMatch(/Online/);
  expect(strip.textContent).toMatch(/28\/12\/2026 11:00/);
});
