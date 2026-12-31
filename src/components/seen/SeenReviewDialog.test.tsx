// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ management: false, answers: {} as Record<string, unknown>, errors: {} as Record<string, string | null>, calls: [] as [string, Record<string, unknown>][] }));
vi.mock("@/lib/supabase", () => {
  const rows: Record<string, unknown[]> = {
    handover_shifts: [{ staff_id: "p1" }],
    staff: [{ id: "p1", full_name: "Pat", display_name: null, role: "porter" }, { id: "p2", full_name: "Lucas", display_name: null, role: "porter" }],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "is", "limit", "order"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(ok);
    return q;
  };
  return {
    supabaseConfigured: true,
    supabase: { from, rpc: async (name: string, args: Record<string, unknown>) => {
      h.calls.push([name, args]);
      return h.errors[name] ? { data: null, error: { message: h.errors[name] } } : { data: h.answers[name] ?? null, error: null };
    } },
  };
});
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ staff: { id: "m1" }, isManagement: h.management, serverOffsetMs: 0 }) }));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { SeenReviewDialog } from "./SeenReviewDialog";

const row = (n: number, name: string, more: object = {}) => ({ stay_id: `s${n}`, resident_id: `r${n}`, first_name: name, last_name: "X", bed_label: `${n}A`, room_kind: "room", room_code: String(n), seen: false, sources: [], seen_other_shift: false, absent: false, ...more });
const candidate = (n: number, name: string) => ({ stay_id: `s${n}`, resident_id: `r${n}`, first_name: name, last_name: "X", bed_label: `${n}A`, room_kind: "room", room_code: String(n), bed_number: 1, month_count: 0 });
const noShow = (candidates: object[], more: object = {}) => ({ operational_day: "2026-12-10", day_finished: true, complete: true, pending_slots: [], reviews: { day: null, night: { confirmed_at: "2026-12-11T06:40:00Z", confirmed_by: "Pat" } }, confirmed: [], candidates, ...more });
const onClose = vi.fn(); const onDone = vi.fn();
const open = (shift: "day" | "night") => render(<I18nProvider><ToastProvider><MemoryRouter><SeenReviewDialog lodgeId="a" day="2026-12-10" shift={shift} onClose={onClose} onDone={onDone} closeLabel="Remind me in 10 minutes" /></MemoryRouter></ToastProvider></I18nProvider>);
const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) }) as HTMLInputElement;
const call = (name: string) => h.calls.find((c) => c[0] === name)?.[1];
const ready = () => screen.findByRole("checkbox", { name: /Ana/ });
const confirmSeen = async () => {
  await waitFor(() => expect((screen.getByLabelText("Confirmed by") as HTMLSelectElement).value).not.toBe(""));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Seen" }));
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  h.management = false; h.errors = {}; h.calls = [];
  h.answers = {
    shift_seen_review: { confirmed_at: null, confirmed_by: null, residents: [row(1, "Ana"), row(2, "Bia", { seen: true, sources: ["check", "dinner"] }), row(3, "Caio", { seen_other_shift: true }), row(4, "Davi", { absent: true })] },
    confirm_shift_seen: { seen: 1, not_seen: 2, no_show_candidates: 1 },
    no_show_review: noShow([candidate(1, "Ana")]),
    confirm_no_shows: [{ stay_id: "s1", month_count: 1 }],
  };
});
afterEach(() => { cleanup(); onClose.mockReset(); onDone.mockReset(); });

describe("passo 1: Seen do turno", () => {
  it("lista por cama: vistos marcados com a origem, não vistos sem marca, ausentes à parte e sem caixa", async () => {
    open("day");
    await ready();
    expect(screen.getAllByRole("checkbox").map((x) => x.closest("li")!.querySelector(".seen-room")!.textContent)).toEqual(["1A", "2A", "3A"]);
    expect(box("Ana").checked).toBe(false);
    expect(box("Bia")).toMatchObject({ checked: true, disabled: true });
    expect(screen.getByText("Check-In List, Dinner")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Davi/ })).toBeNull();
    expect(within(screen.getByText("Absent").closest("section")!).getByText("Davi X")).toBeTruthy();
    expect(screen.getByText("1 seen · 2 not seen")).toBeTruthy();
    fireEvent.click(box("Ana"));
    expect(screen.getByText("2 seen · 1 not seen")).toBeTruthy();
  });
  it("na noite, mostra quem também não foi visto de dia", async () => {
    open("night");
    await ready();
    expect(screen.getAllByText("Not seen in the day")).toHaveLength(1);
    expect(screen.getByText("Not seen in the day").closest("li")!.textContent).toContain("Ana");
  });
  it("sugere quem está no turno, exige um nome e envia as marcas", async () => {
    open("day");
    await ready();
    const who = await screen.findByLabelText("Confirmed by") as HTMLSelectElement;
    await waitFor(() => expect(who.value).toBe("p1"));
    fireEvent.change(who, { target: { value: "" } });
    expect((screen.getByRole("button", { name: "Confirm Seen" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(who, { target: { value: "p2" } });
    fireEvent.click(box("Ana"));
    await confirmSeen();
    await waitFor(() => expect(call("confirm_shift_seen")).toEqual({ p_lodge: "a", p_day: "2026-12-10", p_shift: "day", p_seen: ["s1", "s2"], p_by: "p2" }));
  });
  it("a gestão confirma no próprio nome", async () => {
    h.management = true;
    open("day");
    await ready();
    expect(screen.queryByLabelText("Confirmed by")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Seen" }));
    await waitFor(() => expect(call("confirm_shift_seen")?.p_by).toBeNull());
  });
  it("o dia termina dizendo quantos passaram à noite", async () => {
    open("day");
    await ready();
    await confirmSeen();
    expect(await screen.findByText("2 residents passed to the Night shift.")).toBeTruthy();
    expect(call("no_show_review")).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalled();
  });
  it("adiar fecha sem gravar", async () => {
    open("day");
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Remind me in 10 minutes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(call("confirm_shift_seen")).toBeUndefined();
  });
  it("outro computador já confirmou: avisa com o nome e fecha", async () => {
    open("day");
    await ready();
    h.errors.confirm_shift_seen = "review_already_confirmed";
    h.answers.shift_seen_review = { confirmed_at: "2026-12-10T18:41:00Z", confirmed_by: "Lucas", residents: [] };
    await confirmSeen();
    expect(await screen.findByText("Already confirmed by Lucas.")).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });
  it("falha de rede mantém as marcas e oferece tentar de novo", async () => {
    open("day");
    await ready();
    fireEvent.click(box("Ana"));
    h.errors.confirm_shift_seen = "Failed to fetch";
    await confirmSeen();
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(box("Ana").checked).toBe(true);
    h.errors.confirm_shift_seen = null;
    fireEvent.click(again);
    expect(await screen.findByText("2 residents passed to the Night shift.")).toBeTruthy();
  });
});

describe("passo 2: No Shows", () => {
  it("a noite segue na mesma janela para os No Shows, já marcados, e grava", async () => {
    open("night");
    await ready();
    await confirmSeen();
    const go = await screen.findByRole("button", { name: "Confirm 1 No Show" });
    expect(box("Ana").checked).toBe(true);
    fireEvent.click(go);
    await waitFor(() => expect(call("confirm_no_shows")).toEqual({ p_lodge: "a", p_day: "2026-12-10", p_stays: ["s1"] }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });
  it("sem candidatos conclui sozinho", async () => {
    h.answers.no_show_review = noShow([]);
    open("night");
    await ready();
    await confirmSeen();
    expect(await screen.findByText("No possible No Shows. Everybody was seen or is absent.")).toBeTruthy();
    expect(call("confirm_no_shows")).toBeUndefined();
  });
  it("mais da metade da casa: avisa antes de confirmar", async () => {
    h.answers.no_show_review = noShow([candidate(1, "Ana"), candidate(3, "Caio"), candidate(2, "Bia")]);
    open("night");
    await ready();
    await confirmSeen();
    expect(await screen.findByText("More than half the house is on this list. Check before confirming.")).toBeTruthy();
  });
  it("Check-In List por lançar bloqueia e traz o link", async () => {
    h.answers.no_show_review = noShow([candidate(1, "Ana")], { complete: false, pending_slots: ["22:00"] });
    open("night");
    await ready();
    await confirmSeen();
    expect((await screen.findByRole("link", { name: "22:00" })).getAttribute("href")).toBe("/sheet?day=2026-12-10&slot=22:00");
    expect((screen.getByRole("button", { name: "Confirm 1 No Show" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
