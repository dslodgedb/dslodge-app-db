// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

let review: Record<string, unknown> = {};
let management = false;
const night = { confirmed_at: "2026-11-20T06:41:00Z", confirmed_by: "Pat" };
const reviews = { day: { confirmed_at: "2026-11-19T18:41:00Z", confirmed_by: "Lucas" }, night };
const rpc = vi.fn(async (name: string, _args?: unknown) => {
  if (name === "no_show_review") return { data: review, error: null };
  if (name === "param_value") return { data: 3, error: null };
  if (name === "confirm_no_shows") return { data: [{ stay_id: "s1", month_count: 3 }], error: null };
  return { data: null, error: null };
});
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
vi.mock("@/components/seen/SeenReviewDialog", () => ({ SeenReviewDialog: (p: { day: string; shift: string }) => <div role="dialog">{p.day} {p.shift}</div> }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }],
    post: { function: "office", lodge_id: "a" },
    staff: null,
    isManagement: management,
    serverOffsetMs: 0,
    canWriteLodge: () => true,
  }),
}));

import { I18nProvider } from "@/i18n";
import { NoShows } from "./NoShows";

const candidate = { stay_id: "s1", resident_id: "r1", first_name: "Ana", last_name: "X", room_kind: "room", room_code: "4", bed_number: 2, month_count: 2 };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

afterEach(() => {
  cleanup();
  rpc.mockClear();
  management = false;
});

async function renderPage() {
  render(
    <I18nProvider>
      <MemoryRouter>
        <NoShows />
      </MemoryRouter>
    </I18nProvider>,
  );
  await waitFor(() => expect(screen.getByText("Possible No Shows")).toBeTruthy());
}

describe("No Shows", () => {
  it("B27: com check por lançar, avisa lista incompleta e bloqueia confirmar", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: false, reviews, pending_slots: ["22:00"], candidates: [candidate], confirmed: [] };
    await renderPage();
    expect(screen.getByRole("link", { name: "22:00" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Confirm selected" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("lista completa: confirma os selecionados e avisa quando chega a 3 no mês", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: true, reviews, pending_slots: [], candidates: [candidate], confirmed: [] };
    await renderPage();
    expect(screen.getByText("2/3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm selected" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("confirm_no_shows", { p_lodge: "a", p_day: expect.any(String), p_stays: ["s1"] }));
    await waitFor(() => expect(screen.getByText(/Ana X: 3 No Shows this month/)).toBeTruthy());
  });

  it("mostra quem confirmou o Seen do dia e o da noite, e a que horas", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: true, reviews, pending_slots: [], candidates: [candidate], confirmed: [] };
    await renderPage();
    expect(screen.getByText("Seen Day").closest("li")!.textContent).toMatch(/Confirmed by Lucas, 18:41/);
    expect(screen.getByText("Seen Night").closest("li")!.textContent).toMatch(/Confirmed by Pat, 06:41/);
    expect(screen.queryByRole("button", { name: /Review Seen/ })).toBeNull();
  });

  it("sem o Seen da noite não confirma No Shows; o botão abre a revisão, também de um dia antigo", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: false, reviews: { day: null, night: null }, pending_slots: [], candidates: [candidate], confirmed: [] };
    await renderPage();
    expect((screen.getByRole("button", { name: "Confirm selected" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Confirm Seen Night first.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review Seen Night" }));
    expect(screen.getByRole("dialog").textContent).toMatch(/night/);
  });

  it("antes da hora, diz quando o Seen da noite abre", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-19T20:00:00Z") });
    review = { operational_day: "2026-11-19", day_finished: false, complete: false, reviews: { day: reviews.day, night: null }, pending_slots: [], candidates: [candidate], confirmed: [] };
    await renderPage();
    expect(screen.getByText("Seen Night").closest("li")!.textContent).toContain("Opens at 06:30");
    expect(screen.queryByRole("button", { name: "Review Seen Night" })).toBeNull();
    vi.useRealTimers();
  });

  it("desmarcar o residente tira da confirmação", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: true, reviews, pending_slots: [], candidates: [candidate], confirmed: [] };
    await renderPage();
    fireEvent.click(screen.getByLabelText("Ana X"));
    expect((screen.getByRole("button", { name: "Confirm selected" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("só a gestão vê 'Undo' em No Show confirmado", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: true, reviews, pending_slots: [], candidates: [], confirmed: [{ id: "n1", resident_id: "r1", first_name: "Ana", last_name: "X", status: "confirmed", undo_reason: null, month_count: 1 }] };
    render(<I18nProvider><MemoryRouter><NoShows /></MemoryRouter></I18nProvider>);
    await waitFor(() => expect(screen.getByText("Confirmed")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    cleanup();
    management = true;
    render(<I18nProvider><MemoryRouter><NoShows /></MemoryRouter></I18nProvider>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy());
  });

  it("a coluna da caixa tem nome para o leitor de tela e largura própria", async () => {
    review = { operational_day: "2026-11-19", day_finished: true, complete: true, reviews, pending_slots: [], candidates: [candidate], confirmed: [] };
    render(<I18nProvider><MemoryRouter><NoShows /></MemoryRouter></I18nProvider>);
    expect((await screen.findByRole("columnheader", { name: "Select" })).className).toContain("check-cell");
  });
});
