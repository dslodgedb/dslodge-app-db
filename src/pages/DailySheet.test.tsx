// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const row = (i: number, over: Record<string, unknown> = {}) => ({
  room_id: `room-${i}`, room_kind: "room", room_code: String(i), room_sort: i, bed_id: `bed-${i}`, bed_number: 1, bed_status: "in_use",
  stay_id: `stay-${i}`, resident_id: `res-${i}`, first_name: `Resident${i}`, last_name: "X", date_of_birth: "1980-01-01",
  absence_id: null, result: null, marked_by: null, ...over,
});

let sheet: ReturnType<typeof row>[] = [];
let canWrite = true;
const rpcResults: Record<string, unknown> = {};
let gate: { name: string; until: Promise<void> } | null = null;
const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
  if (gate?.name === name) await gate.until;
  if (name === "check_slots") return { data: ["12:00", "18:00", "22:00"], error: null };
  if (name === "room_check_sheet") return { data: sheet, error: null };
  if (name === "mark_resident") {
    sheet = sheet.map((r) => (r.stay_id === args?.p_stay ? { ...r, result: args?.p_result } : r)) as typeof sheet;
    return { data: rpcResults.mark_resident ?? { absence_active: false }, error: null };
  }
  if (name === "launch_room_check") return { data: { status: "launched" }, error: null };
  return { data: null, error: null };
});

const RUN = { id: "run-1", slot: "12:00", status: "pending", sheet_number: "AM-20261119-1200", checked_at: "2026-11-19T12:00:00Z", performed_by: "me", entered_by: "me", performed_reported_by_entrant: false };

let runs: (typeof RUN)[] = [RUN];
let runsError: unknown = null;
function query(result: unknown, error: unknown = null) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "is", "lte", "gt"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: error ? null : result, error });
  return q;
}

vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: (name: string, args?: Record<string, unknown>) => rpc(name, args),
    from: (table: string) => table === "room_check_runs" ? query(runs, runsError) : query(table === "staff" ? [{ id: "me", full_name: "Me", display_name: null, role: "porter" }] : []),
  },
}));

vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "lodge-a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true }],
    post: { id: "p", function: "office", lodge_id: "lodge-a", started_at: "2026-11-19T07:00:00Z" },
    staff: null,
    serverOffsetMs: 0,
    canWriteLodge: () => canWrite,
  }),
}));

import { I18nProvider } from "@/i18n";
import { DailySheet } from "./DailySheet";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

beforeEach(() => {
  sheet = [row(1), row(2, { stay_id: null, resident_id: null, first_name: null }), row(3)];
  canWrite = true;
  runs = [RUN];
  runsError = null;
  gate = null;
  delete rpcResults.mark_resident;
});

afterEach(() => {
  cleanup();
  rpc.mockClear();
});

async function renderSheet() {
  render(
    <I18nProvider>
      <MemoryRouter>
        <DailySheet />
      </MemoryRouter>
    </I18nProvider>,
  );
  await waitFor(() => expect(screen.getByText("Resident1 X")).toBeTruthy());
}

describe("Folha do dia", () => {
  it("cama livre aparece como 'free bed' e sem botões", async () => {
    await renderSheet();
    const freeRow = screen.getByText("free bed").closest("tr")!;
    expect(within(freeRow).queryAllByRole("button")).toHaveLength(0);
  });

  it("Revisão 25/11: progresso do check, atalhos em teclas e separador por quarto", async () => {
    await renderSheet();
    expect(document.querySelectorAll("tr.room-sep").length).toBeGreaterThan(0);
    expect(document.querySelector(".rc-strip .meter")).not.toBeNull();
  });

  it("the keyboard help opens from the Keyboard button", async () => {
    await renderSheet();
    expect(document.querySelectorAll("kbd")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    expect(within(screen.getByRole("dialog", { hidden: true })).getByText("Not seen")).toBeTruthy();
    expect(document.querySelectorAll("kbd").length).toBeGreaterThanOrEqual(5);
  });

  it("Next unmarked moves to the first resident without a result", async () => {
    sheet = [row(1, { result: "seen" }), row(2, { stay_id: null, resident_id: null, first_name: null }), row(3), row(4)];
    await renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Next unmarked" }));
    expect(document.querySelector("tr.row-selected")!.textContent).toContain("Resident3");
    expect(document.activeElement).toBe(document.querySelector(".sheet-table-wrap"));
    fireEvent.click(within(screen.getByText("Resident3 X").closest("tr")!).getByRole("button", { name: "Seen" }));
    fireEvent.click(screen.getByRole("button", { name: "Next unmarked" }));
    expect(document.querySelector("tr.row-selected")!.textContent).toContain("Resident4");
    fireEvent.click(within(screen.getByText("Resident4 X").closest("tr")!).getByRole("button", { name: "Seen" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Next unmarked" })).toBeNull());
  });

  it("teclado: V marca visto o residente selecionado e pula a cama livre", async () => {
    await renderSheet();
    const table = document.querySelector(".sheet-table-wrap") as HTMLElement;
    fireEvent.keyDown(table, { key: "v" });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_resident", { p_run: "run-1", p_stay: "stay-1", p_result: "seen" }));
    fireEvent.keyDown(table, { key: "n" });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_resident", { p_run: "run-1", p_stay: "stay-3", p_result: "not_seen" }));
  });

  it("B28: 'Enter check' só habilita com todos marcados", async () => {
    await renderSheet();
    const launch = screen.getByRole("button", { name: "Enter Check-In" }) as HTMLButtonElement;
    expect(launch.disabled).toBe(true);
    fireEvent.click(within(screen.getByText("Resident1 X").closest("tr")!).getByRole("button", { name: "Seen" }));
    fireEvent.click(within(screen.getByText("Resident3 X").closest("tr")!).getByRole("button", { name: "Not seen" }));
    await waitFor(() => expect(launch.disabled).toBe(false));
    fireEvent.click(launch);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("launch_room_check", { p_run: "run-1" }));
  });

  it("'Ausência' só habilita para quem tem ausência comunicada", async () => {
    sheet = [row(1, { absence_id: "abs-1" }), row(3)];
    await renderSheet();
    const absentButtons = screen.getAllByRole("button", { name: "Absence" }) as HTMLButtonElement[];
    expect(absentButtons.map((b) => b.disabled)).toEqual([false, true]);
    expect(screen.getByText("Reported absence")).toBeTruthy();
  });

  it("B05: visto durante ausência pergunta se antecipa; 'sim' registra o retorno", async () => {
    sheet = [row(1, { absence_id: "abs-1" })];
    rpcResults.mark_resident = { absence_active: true, absence_id: "abs-1" };
    await renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Seen" }));
    await waitFor(() => expect(screen.getByText("Do you want to bring forward this resident's return?")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Yes, record the return now" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("end_absence", { p_absence: "abs-1", p_returned_at: null }));
  });

  it("sem permissão no Lodge (outro Lodge / sem posto) a folha é só leitura", async () => {
    canWrite = false;
    await renderSheet();
    for (const b of screen.getAllByRole("button", { name: "Seen" }) as HTMLButtonElement[]) expect(b.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Enter Check-In" })).toBeNull();
  });
});

describe("Seen dentro do Check-In List (R20)", () => {
  async function renderAt(url: string) {
    render(<I18nProvider><MemoryRouter initialEntries={[url]}><DailySheet /></MemoryRouter></I18nProvider>);
  }
  it("a folha abre na aba Check-In e a aba Seen traz o Seen Day/Night", async () => {
    await renderSheet();
    const seenTab = screen.getByRole("tab", { name: "Seen" });
    expect(screen.getByRole("tab", { name: "Check-In" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(seenTab);
    expect(await screen.findByRole("tab", { name: "Seen Day" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Seen Night" })).toBeTruthy();
    expect(screen.queryByText("Resident1 X")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Check-In" }));
    await waitFor(() => expect(screen.getByText("Resident1 X")).toBeTruthy());
  });
  it("?view=seen&shift=night abre direto no Seen Night", async () => {
    await renderAt("/sheet?view=seen&shift=night");
    const night = await screen.findByRole("tab", { name: "Seen Night" });
    expect(night.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Seen" }).getAttribute("aria-selected")).toBe("true");
  });
  it("só um título na tela: Check-In List", async () => {
    await renderAt("/sheet?view=seen");
    await screen.findByRole("tab", { name: "Seen Day" });
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Check-In List"]);
  });
});

describe("Check-In List: régua de passos", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T18:51:00Z") }); });
  afterEach(() => { vi.useRealTimers(); });
  const step = (slot: string) => screen.getByRole("tab", { name: new RegExp(`Check-In ${slot}`) });
  const run = (slot: string, over: Partial<typeof RUN> = {}) => ({ ...RUN, id: `run-${slot}`, slot, sheet_number: `AM-20261228-${slot.replace(":", "")}`, ...over });

  it("each step shows who submitted and the real time", async () => {
    runs = [run("12:00", { status: "launched", checked_at: "2026-12-28T12:04:00Z" }), run("18:00", { checked_at: "2026-12-28T18:02:00Z" })];
    await renderSheet();
    await waitFor(() => expect(step("12:00").textContent).toContain("12:04 · Me"));
    expect(step("12:00").textContent).toContain("Entered");
    expect(step("18:00").textContent).toContain("To enter");
    expect(step("18:00").textContent).not.toContain("18:02");
    expect(step("22:00").textContent).toContain("Next");
  });
  it("the sheet shows scheduled and real time in 24 h, who did it, and the date as 28 Dec 2026", async () => {
    runs = [run("12:00", { checked_at: "2026-12-28T12:04:00Z" })];
    await renderSheet();
    const data = document.querySelector(".sheet-header") as HTMLElement;
    expect(data.textContent).toContain("28 Dec 2026");
    expect(data.textContent).toContain("Planned 12:00");
    expect(within(data).getByText("12:04")).toBeTruthy();
    expect(data.textContent).not.toMatch(/\d\s?(AM|PM)\b/);
    expect((within(data).getByLabelText("Check-In done by") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Me");
    expect(data.querySelector('.day-time input')).toBeNull();
  });
  it("a sheet never opened is late, in words", async () => {
    runs = [run("12:00", { status: "launched" })];
    await renderSheet();
    expect(step("18:00").textContent).toContain("Late");
  });
  it("choosing 18:00 opens that sheet, and a refresh keeps it chosen, with the marks", async () => {
    runs = [run("12:00", { status: "launched" }), run("18:00")];
    await renderSheet();
    fireEvent.click(step("18:00"));
    expect(await screen.findByText("Sheet no. AM-20261228-1800")).toBeTruthy();
    const sheets = () => rpc.mock.calls.filter((c) => c[0] === "room_check_sheet").length;
    await waitFor(() => expect(sheets()).toBe(2));
    runs = [run("12:00", { status: "launched" }), run("18:00"), run("22:00", { status: "launched" })];
    fireEvent.focus(window);
    await waitFor(() => expect(step("22:00").textContent).toContain("Entered"));
    expect(step("18:00").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Sheet no. AM-20261228-1800")).toBeTruthy();
    expect(sheets()).toBe(2);
  });
  it("a failed refresh keeps the sheet on screen and says so", async () => {
    await renderSheet();
    runsError = { message: "network" };
    fireEvent.focus(window);
    expect(await screen.findByText("The checks could not be loaded. Trying again soon.")).toBeTruthy();
    expect(screen.getByText("Resident1 X")).toBeTruthy();
    runsError = null;
    fireEvent.focus(window);
    await waitFor(() => expect(screen.queryByText("The checks could not be loaded. Trying again soon.")).toBeNull());
  });
  it("a first load that fails does not offer to start a sheet", async () => {
    runsError = { message: "network" };
    render(<I18nProvider><MemoryRouter><DailySheet /></MemoryRouter></I18nProvider>);
    expect(await screen.findByText("The checks could not be loaded. Trying again soon.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start entering" })).toBeNull();
  });
  it("the Check-Ins are cards: what was not entered says so, and the rest waits", async () => {
    runs = [run("12:00", { status: "launched" })];
    await renderSheet();
    expect(step("12:00").closest(".step-cards")).toBeTruthy();
    expect(step("18:00").textContent).toContain("Not entered");
    expect(step("22:00").textContent).toContain("Not due yet");
  });
  it("No Shows is a separate link, not a step", async () => {
    await renderSheet();
    expect(screen.getByRole("link", { name: "No Shows at 06:30" }).getAttribute("href")).toBe("/no-shows");
    expect(screen.getAllByRole("tab", { name: /^Check-In \d/ })).toHaveLength(3);
  });
  const hold = (name: string) => { let open = () => {}; gate = { name, until: new Promise<void>((r) => { open = r; }) }; return () => { gate = null; open(); }; };

  it("correcting the real time rereads who is on the sheet", async () => {
    runs = [run("12:00")];
    await renderSheet();
    sheet = [...sheet, row(4)];
    runs = [run("12:00", { checked_at: "2026-12-28T12:30:00Z" })];
    fireEvent.click(screen.getByRole("button", { name: "Change real time" }));
    fireEvent.change(document.querySelector('.day-time .time-input input')!, { target: { value: "12:30" } });
    expect(await screen.findByText("Resident4 X")).toBeTruthy();
  });
  it("the card follows the clock: Start appears when the time comes", async () => {
    vi.setSystemTime(new Date("2026-12-28T20:50:00Z"));
    runs = [run("12:00", { status: "launched" }), run("18:00", { status: "launched" })];
    const every = vi.spyOn(window, "setInterval");
    await renderSheet();
    fireEvent.click(step("22:00"));
    expect(await screen.findByText("This Check-In's time has not come yet.")).toBeTruthy();
    vi.setSystemTime(new Date("2026-12-28T21:01:00Z"));
    act(() => { for (const [f, ms] of every.mock.calls) if (ms === 60_000) (f as () => void)(); });
    every.mockRestore();
    expect(screen.getByRole("button", { name: "Start entering" })).toBeTruthy();
  });
  it("changing sheet never shows the marks of the other one while it loads", async () => {
    runs = [run("12:00", { status: "launched" }), run("18:00")];
    await renderSheet();
    const open = hold("room_check_sheet");
    fireEvent.click(step("18:00"));
    expect(await screen.findByText("Sheet no. AM-20261228-1800")).toBeTruthy();
    expect(screen.queryByText("Resident1 X")).toBeNull();
    open();
    expect(await screen.findByText("Resident1 X")).toBeTruthy();
  });
  it("changing day while a sheet is being opened keeps the new day", async () => {
    runs = [];
    render(<I18nProvider><MemoryRouter><DailySheet /></MemoryRouter></I18nProvider>);
    const start = await screen.findByRole("button", { name: "Start entering" });
    const open = hold("open_room_check");
    fireEvent.click(start);
    fireEvent.change(screen.getByLabelText("Operational day"), { target: { value: "2026-12-27" } });
    await act(async () => { open(); await new Promise((r) => setTimeout(r, 20)); });
    const days = rpc.mock.calls.filter((c) => c[0] === "check_slots").map((c) => c[1]?.p_day);
    expect(days.at(-1)).toBe("2026-12-27");
    expect(days.lastIndexOf("2026-12-28")).toBeLessThan(days.indexOf("2026-12-27"));
  });

  it("keeps the selected resident in view while moving with the arrow keys", async () => {
    const seen: string[] = [];
    HTMLElement.prototype.scrollIntoView = function () { seen.push(this.textContent ?? ""); };
    await renderSheet();
    const table = document.querySelector(".sheet-table-wrap") as HTMLElement;
    expect(seen).toEqual([]); // abrir a tela não rola a página
    fireEvent.keyDown(table, { key: "ArrowDown" });
    await waitFor(() => expect(seen).toHaveLength(2)); // primeiro o quadro (com o rodapé), depois a linha
    expect(seen[0]).toContain("Resident1");
    expect(seen[1]).toContain("Resident3");
    expect(seen[1]).not.toContain("Resident1");
  });
});
