// @vitest-environment jsdom
// Telas da Fase 3: Compras, Distribuição, Rota, Horas, Férias e Relatório mensal.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = true;
const rpcResult: Record<string, unknown> = {};
const rpc = vi.fn(async (name: string, _args?: unknown) => ({ data: rpcResult[name] ?? null, error: null }));
function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "limit", "in", "is", "lt", "gt"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: result, error: null });
  return q;
}
const tables: Record<string, unknown[]> = {};
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: (t: string) => query(tables[t] ?? []) },
}));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [
      { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: false },
      { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly", has_dinner: false, has_laundry: true },
    ],
    post: null,
    staff: { id: "me", full_name: "Me", display_name: null, role: management ? "manager" : "porter", home_lodge_id: "a" },
    isManagement: management,
    serverOffsetMs: 0,
    canWriteLodge: () => true,
  }),
}));

import { I18nProvider } from "@/i18n";
import { Rota } from "./Rota";
import { Hours } from "./Hours";
import { Vacations } from "./Vacations";
import { Reports } from "./Reports";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  // Relógio fixo no meio da semana: perto das 07:00 de segunda o dia operacional ainda é o domingo (semana anterior).
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-25T12:00:00Z") });
  management = true;
  for (const k of Object.keys(rpcResult)) delete rpcResult[k];
  for (const k of Object.keys(tables)) delete tables[k];
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  rpc.mockClear();
});
const wrap = (ui: React.ReactNode) => render(<I18nProvider><MemoryRouter>{ui}</MemoryRouter></I18nProvider>);

describe("Rota", () => {
  it("R20: a semana vai de segunda 07:00 a segunda 07:00 (cobertura, horas e publicação)", async () => {
    tables.rota_shifts = [{ id: "d1", staff_id: "s1", lodge_id: "a", function: "office", starts_at: "2026-11-24T07:00:00Z", ends_at: "2026-11-24T19:00:00Z", status: "draft", planned_starts_at: null, planned_ends_at: null }];
    rpcResult.publish_rota = { published: 1, gaps: 0 };
    wrap(<Rota />);
    const win = { p_from: "2026-11-23T07:00:00.000Z", p_to: "2026-11-30T07:00:00.000Z" };
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("coverage_gaps", win));
    expect(rpc).toHaveBeenCalledWith("staff_hours", win);
    fireEvent.click(screen.getByRole("button", { name: /Publish week/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("publish_rota", win));
    delete rpcResult.publish_rota;
    delete tables.rota_shifts;
  });

  it("R20: turno que começa na segunda antes das 07:00 pertence ao domingo da semana anterior (data primeiro, depois a hora)", async () => {
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }];
    tables.rota_shifts = [{ id: "n1", staff_id: "s1", lodge_id: "a", function: "office", starts_at: "2026-11-30T03:00:00Z", ends_at: "2026-11-30T09:00:00Z", status: "published", planned_starts_at: "2026-11-30T03:00:00Z", planned_ends_at: "2026-11-30T09:00:00Z" }];
    wrap(<Rota />);
    const shift = (await screen.findByText("03:00–09:00")).closest(".rota-day") as HTMLElement;
    expect(within(shift).getByText("29/11/2026")).toBeTruthy();
    delete tables.rota_shifts;
  });

  it("equipe vê só a escala, sem publicar, adicionar nem buracos de cobertura", async () => {
    management = false;
    wrap(<Rota />);
    expect(await screen.findByText("You see the published Roster.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Publish week/ })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /New Shift/ })).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalledWith("coverage_gaps", expect.anything());
  });

  it("turno Night termina no dia seguinte; buracos aparecem como 'not covered'", async () => {
    rpcResult.coverage_gaps = [{ lodge_id: "a", lodge_code: "AMIENS", kind: "night", starts_at: new Date().toISOString(), ends_at: new Date().toISOString() }];
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }];
    wrap(<Rota />);
    expect(await screen.findByText(/Not covered/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /New Shift/ })[0]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Night 19–07/ }));
    fireEvent.change(within(dialog).getByLabelText("Person"), { target: { value: "s1" } });
    fireEvent.change(dialog.querySelector(".date-input input")!, { target: { value: "20/11/2026" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("save_rota_shift", {
      p_id: null, p_staff: "s1", p_lodge: "a", p_function: "office",
      p_start: "2026-11-20T19:00:00.000Z", p_end: "2026-11-21T07:00:00.000Z",
    }));
  });

  it("Beta: saída antecipada às 12h coberta por outra pessoa; horas da semana previstas × trabalhadas", async () => {
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }, { id: "s2", full_name: "Bia Porter", display_name: null, role: "porter" }];
    const start = new Date();
    start.setUTCHours(7, 0, 0, 0);
    const end = new Date(start.getTime() + 12 * 3_600_000);
    tables.rota_shifts = [{ id: "sh1", staff_id: "s1", lodge_id: "a", function: "office", starts_at: start.toISOString(), ends_at: end.toISOString(), status: "published", planned_starts_at: start.toISOString(), planned_ends_at: end.toISOString() }];
    rpcResult.staff_hours = [{ staff_id: "s1", full_name: "Ana Porter", role: "porter", planned_minutes: 720, effective_minutes: 300 }];
    wrap(<Rota />);
    expect(await screen.findByText("Hours this week")).toBeTruthy();
    expect(screen.getByText("−7 h 00")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Ana Porter/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Left at"), { target: { value: "12:00" } });
    fireEvent.change(within(dialog).getByLabelText("Covered by"), { target: { value: "s2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Split shift" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("split_rota_shift", expect.objectContaining({ p_shift: "sh1", p_cover: "s2" })));
    const call = rpc.mock.calls.find((c) => c[0] === "split_rota_shift")!;
    expect(new Date((call[1] as { p_at: string }).p_at).getTime()).toBe(start.getTime() + 5 * 3_600_000);
    delete tables.rota_shifts;
  });

  it("Float não tem Lodge e só aceita cargos permitidos", async () => {
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }, { id: "s2", full_name: "Cleo Cleaner", display_name: null, role: "cleaner" }];
    wrap(<Rota />);
    fireEvent.click((await screen.findAllByRole("button", { name: /New Shift/ }))[0]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Float" }));
    expect(within(dialog).queryByLabelText("Lodge")).toBeNull();
    const options = Array.from(within(dialog).getByLabelText("Person").querySelectorAll("option")).map((o) => o.textContent);
    expect(options).toContain("Ana Porter");
    expect(options).not.toContain("Cleo Cleaner");
  });
});

describe("Horas", () => {
  it("mostra planejado × efetivo e o ajuste do Assumir Posto exige motivo", async () => {
    rpcResult.staff_hours = [{ staff_id: "s1", full_name: "Ana Porter", role: "porter", planned_minutes: 720, effective_minutes: 690 }];
    rpcResult.staff_work_log = [{ source: "post", id: "post1", lodge_id: "a", function: "office", starts_at: "2026-11-10T07:10:00Z", ends_at: "2026-11-10T18:40:00Z", note: null }];
    wrap(<Hours />);
    const row = (await screen.findByText("Ana Porter")).closest("tr")!;
    expect(within(row).getByText("−0 h 30")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Work log" }));
    fireEvent.click(await screen.findByRole("button", { name: "Adjust" }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Forgot to take post" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("adjust_work_interval", expect.objectContaining({ p_post: "post1", p_reason: "Forgot to take post" })));
  });
  it("Revisão 25/11: turnos do Handover ao lado do Roster; os que batem são confirmados em lote, a diferença usa o Roster ou o Handover", async () => {
    rpcResult.staff_hours = [];
    rpcResult.shift_hours_review = [
      { shift_id: "a1", lodge_id: "a", staff_id: "s1", full_name: "Ana Porter", opened_at: "2026-11-24T07:02:00Z", closed_at: "2026-11-24T19:05:00Z", rota_shift_id: "r1", rota_starts_at: "2026-11-24T07:00:00Z", rota_ends_at: "2026-11-24T19:00:00Z", mismatch: false, hours_status: "pending", confirmed_start: null, confirmed_end: null },
      { shift_id: "b1", lodge_id: "a", staff_id: "s2", full_name: "Bia Porter", opened_at: "2026-11-24T07:00:00Z", closed_at: "2026-11-24T12:00:00Z", rota_shift_id: "r2", rota_starts_at: "2026-11-24T07:00:00Z", rota_ends_at: "2026-11-24T19:00:00Z", mismatch: true, hours_status: "pending", confirmed_start: null, confirmed_end: null },
    ];
    wrap(<Hours />);
    expect(await screen.findByText("Shifts to confirm (2)")).toBeTruthy();
    expect(screen.getByText("differs from Roster")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm the 1 that match the Roster" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("confirm_shift_hours", { p_shift: "a1", p_start: "2026-11-24T07:02:00Z", p_end: "2026-11-24T19:05:00Z" }));
    expect(rpc).not.toHaveBeenCalledWith("confirm_shift_hours", expect.objectContaining({ p_shift: "b1" }));
  });
});

describe("Manager edita turnos e horas", () => {
  const shift = { shift_id: "b1", lodge_id: "a", staff_id: "s2", full_name: "Bia Porter", opened_at: "2026-11-23T19:00:00Z", closed_at: "2026-11-24T12:00:00Z", rota_shift_id: "r2", rota_starts_at: "2026-11-23T19:00:00Z", rota_ends_at: "2026-11-24T07:00:00Z", mismatch: true, hours_status: "pending", confirmed_start: null, confirmed_end: null };
  async function openLog(item: Record<string, unknown>) {
    rpcResult.staff_hours = [{ staff_id: "s1", full_name: "Ana Porter", role: "porter", planned_minutes: 720, effective_minutes: 690 }];
    rpcResult.staff_work_log = [{ lodge_id: "a", function: null, starts_at: "2026-11-10T19:00:00Z", ends_at: "2026-11-11T07:00:00Z", note: null, ...item }];
    wrap(<Hours />);
    fireEvent.click(await screen.findByRole("button", { name: "Work log" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    return screen.findByRole("dialog");
  }
  const setTimes = (dialog: HTMLElement, start: string, end: string) => {
    [start, end].forEach((at, i) => {
      const [day, time] = dialog.querySelectorAll(".day-time")[i].querySelectorAll<HTMLInputElement>("input[data-typed]");
      fireEvent.change(day, { target: { value: at.slice(0, 10).split("-").reverse().join("/") } });
      fireEvent.change(time, { target: { value: at.slice(11) } });
    });
  };

  it("um turno a confirmar aceita horas digitadas, inclusive virando a meia-noite", async () => {
    rpcResult.staff_hours = [];
    rpcResult.shift_hours_review = [shift];
    wrap(<Hours />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Hours" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Start") as HTMLInputElement).value).toBe("23/11/2026");
    setTimes(dialog, "2026-11-23T19:15", "2026-11-24T06:45");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("confirm_shift_hours", { p_shift: "b1", p_start: "2026-11-23T19:15:00.000Z", p_end: "2026-11-24T06:45:00.000Z" }));
  });
  it("um turno já confirmado pode ser corrigido e abre com as horas em vigor", async () => {
    rpcResult.staff_hours = [];
    rpcResult.shift_hours_review = [{ ...shift, hours_status: "confirmed", confirmed_start: "2026-11-23T19:00:00Z", confirmed_end: "2026-11-24T07:00:00Z", rota_ends_at: "2026-11-24T06:00:00Z" }];
    wrap(<Hours />);
    expect(await screen.findByText("Confirmed shifts, last 60 days (1)")).toBeTruthy();
    expect(screen.queryByText(/Shifts to confirm/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit Hours" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("End") as HTMLInputElement).value).toBe("24/11/2026");
    setTimes(dialog, "2026-11-23T19:00", "2026-11-24T08:00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("confirm_shift_hours", { p_shift: "b1", p_start: "2026-11-23T19:00:00.000Z", p_end: "2026-11-24T08:00:00.000Z" }));
  });
  it("mais de 24 horas ou fim antes do início não salva e explica", async () => {
    rpcResult.staff_hours = [];
    rpcResult.shift_hours_review = [shift];
    wrap(<Hours />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Hours" }));
    const dialog = await screen.findByRole("dialog");
    for (const end of ["2026-11-25T19:00", "2026-11-23T18:00"]) {
      setTimes(dialog, "2026-11-23T18:59", end);
      expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(dialog).getByText("The end must be after the start, up to 24 hours later.")).toBeTruthy();
    }
  });
  it("o turno do Roster é editado no próprio Work log, com a mesma pessoa, casa e função", async () => {
    const dialog = await openLog({ source: "roster", id: "r9", function: "office" });
    setTimes(dialog, "2026-11-10T19:00", "2026-11-11T05:30");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("save_rota_shift", { p_id: "r9", p_staff: "s1", p_lodge: "a", p_function: "office", p_start: "2026-11-10T19:00:00.000Z", p_end: "2026-11-11T05:30:00.000Z" }));
  });
  it("horas extras podem ser editadas", async () => {
    const dialog = await openLog({ source: "manual", id: "w1", note: "Stayed late" });
    setTimes(dialog, "2026-11-10T19:00", "2026-11-10T21:00");
    fireEvent.change(within(dialog).getByLabelText("Lodge"), { target: { value: "c" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("update_work_interval", { p_id: "w1", p_lodge: "c", p_start: "2026-11-10T19:00:00.000Z", p_end: "2026-11-10T21:00:00.000Z", p_note: "Stayed late" }));
  });
  it("horas extras podem ser apagadas, com confirmação", async () => {
    const dialog = await openLog({ source: "manual", id: "w1", note: "Stayed late" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Entry" }));
    expect(rpc).not.toHaveBeenCalledWith("delete_work_interval", expect.anything());
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm Delete" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_work_interval", { p_id: "w1" }));
  });
  it("Roster: turno que começa de madrugada mantém o dia ao salvar", async () => {
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }];
    tables.rota_shifts = [{ id: "sh1", staff_id: "s1", lodge_id: "a", function: "office", starts_at: "2026-11-26T00:00:00Z", ends_at: "2026-11-26T07:00:00Z", status: "published", planned_starts_at: null, planned_ends_at: null }];
    wrap(<Rota />);
    fireEvent.click(await screen.findByRole("button", { name: /Ana Porter/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("save_rota_shift", expect.objectContaining({ p_id: "sh1", p_start: "2026-11-26T00:00:00.000Z", p_end: "2026-11-26T07:00:00.000Z" })));
  });
});

describe("Horas por período (revisão 14)", () => {
  const lastHours = () => { const c = rpc.mock.calls.filter((x) => x[0] === "staff_hours").at(-1)?.[1] as { p_from: string; p_to: string } | undefined; return c; };
  async function openAt(day: string) {
    rpcResult.staff_hours = [{ staff_id: "s1", full_name: "Ana Porter", role: "porter", planned_minutes: 720, effective_minutes: 690 }];
    wrap(<Hours />);
    await screen.findByText("Ana Porter");
    fireEvent.change(screen.getByLabelText("Reference day"), { target: { value: day } });
  }
  it("Day, Week, Fortnight e Month pedem o intervalo certo (dia operacional começa às 07:00)", async () => {
    await openAt("2026-11-26");
    fireEvent.click(screen.getByRole("tab", { name: "Day" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-26T07:00:00.000Z", p_to: "2026-11-27T07:00:00.000Z" }));
    fireEvent.click(screen.getByRole("tab", { name: "Week" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-23T07:00:00.000Z", p_to: "2026-11-30T07:00:00.000Z" }));
    fireEvent.click(screen.getByRole("tab", { name: "Fortnight" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-16T07:00:00.000Z", p_to: "2026-11-30T07:00:00.000Z" }));
    fireEvent.click(screen.getByRole("tab", { name: "Month" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-01T07:00:00.000Z", p_to: "2026-12-01T07:00:00.000Z" }));
  });
  it("o padrão é o mês; as setas andam um período e o intervalo aparece escrito", async () => {
    await openAt("2026-11-26");
    expect(screen.getByRole("tab", { name: "Month" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("01/11/2026 → 30/11/2026")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Week" }));
    expect(await screen.findByText("23/11/2026 → 29/11/2026")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next period" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-30T07:00:00.000Z", p_to: "2026-12-07T07:00:00.000Z" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous period" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous period" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2026-11-16T07:00:00.000Z", p_to: "2026-11-23T07:00:00.000Z" }));
  });
  it("Export CSV baixa o período escolhido: nome, perfil, planejado, trabalhado e diferença", async () => {
    let text = "";
    Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { const fr = new FileReader(); fr.onload = () => { text = String(fr.result); }; fr.readAsText(b); return "blob:x"; }), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await openAt("2026-11-26");
    fireEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    await waitFor(() => expect(text).toContain("Name,Profile,Planned,Worked,Difference"));
    expect(text).toContain("Ana Porter,Staff (Porter or Float),12:00,11:30,-0:30");
    expect(text).toContain("01/11/2026 → 30/11/2026");
    click.mockRestore();
  });
  it("o dia, no passo do mês, não pula meses curtos (31 de janeiro → fevereiro)", async () => {
    await openAt("2027-01-31");
    fireEvent.click(screen.getByRole("button", { name: "Next period" }));
    await waitFor(() => expect(lastHours()).toEqual({ p_from: "2027-02-01T07:00:00.000Z", p_to: "2027-03-01T07:00:00.000Z" }));
  });
});

describe("Férias", () => {
  it("registra e avisa quando há conflito com a Rota", async () => {
    tables.staff = [{ id: "s1", full_name: "Ana Porter", display_name: null, role: "porter" }];
    rpcResult.register_vacation = { id: "v1", conflicts: 2 };
    wrap(<Vacations />);
    fireEvent.click(await screen.findByRole("button", { name: "New Holiday" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Person"), { target: { value: "s1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Conflict: 2 Roster shift(s) in this period.")).toBeTruthy();
  });
});

describe("Holidays — calendário anual (Beta)", () => {
  it("equipe vê o status do dia sem nomes e não edita; Admin abre o dia, vê o nome e aprova", async () => {
    management = false;
    rpcResult.holiday_calendar = [
      { day: "2026-03-03", status: "under_review", people: null },
      { day: "2026-12-24", status: "locked", people: null },
    ];
    wrap(<Vacations />);
    const day = await screen.findByRole("button", { name: /3 March 2026 · Under review/ });
    expect((day as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: /24 December 2026 · Locked dates/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New Holiday" })).toBeNull();
    cleanup();
    management = true;
    rpcResult.holiday_calendar = [{ day: "2026-03-03", status: "under_review", people: { names: [{ name: "Ana Porter", status: "under_review", vacation_id: "v9" }], lock_note: null } }];
    wrap(<Vacations />);
    fireEvent.click(await screen.findByRole("button", { name: /3 March 2026 · Under review/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Ana Porter")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_vacation_status", { p_id: "v9", p_status: "approved" }));
  });
});

describe("Reports (Beta: período e casa)", () => {
  const report = {
    order: ["occupancy", "dinner", "laundry", "hours"],
    occupancy: { beds_total: 44, occupied: 40, admissions: 3 },
    dinner: null,
    laundry: { uses: 12 },
    hours: { planned_minutes: 1440, effective_minutes: 1500 },
  };
  it("blocos na ordem, sem Dinner quando o Lodge não tem; número abre os registros", async () => {
    rpcResult.report_period = report;
    rpcResult.report_details_period = [{ ref_id: "x", label: "Ana X — bed 4/1", at: "2026-11-03T15:00:00Z", extra: null, lodge_id: "a" }];
    wrap(<Reports />);
    const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    await screen.findByText("Average occupied");
    expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "Occupancy" }));
    expect(headings()).toEqual(["Occupied beds per day", "Bed occupancy"]);
    fireEvent.click(screen.getByRole("tab", { name: "Services" }));
    expect(headings()).toEqual(["Laundry"]);
    fireEvent.click(screen.getByRole("tab", { name: "Hours & Roster" }));
    expect(screen.getAllByText("24 h 00").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: "Occupancy" }));
    fireEvent.click(screen.getByRole("button", { name: /^admissions: 3$/i }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("report_details_period", expect.objectContaining({ p_metric: "occupancy.admissions" })));
    expect(await screen.findByText("Ana X — bed 4/1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /44/ })).toBeNull();
  });

  it("Revisão 25/11: categoria Compras mostra pedidos, gasto e gasto por categoria", async () => {
    rpcResult.report_period = report;
    rpcResult.report_purchases = { orders: 2, placed: 1, items: 40, total: 123.45, lines_without_price: 3, by_category: [{ category: "Dairy & Chilled", total: 80, items: 20 }], top_items: [{ name: "Milk", qty: 18, total: 23.22 }] };
    wrap(<Reports />);
    fireEvent.click(await screen.findByRole("tab", { name: "Purchases" }));
    expect(await screen.findByText("Spent by category")).toBeTruthy();
    expect(screen.getByText("Dairy & Chilled")).toBeTruthy();
    expect(screen.getByText(/3 line\(s\) without a price/)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("report_purchases", expect.objectContaining({ p_from: expect.any(String) }));
  });

  it("Overview: os seis números abrem os registros; Warnings junta os dois tipos", async () => {
    rpcResult.report_period = { ...report, warnings: { warning: 2, final_warning: 1 } };
    rpcResult.report_details_period = [{ ref_id: "x", label: "Ana X", at: "2026-11-03T15:00:00Z", extra: null, lodge_id: "a" }];
    wrap(<Reports />);
    fireEvent.click(await screen.findByRole("button", { name: "Warnings: 3" }));
    await waitFor(() => expect(rpc.mock.calls.filter((c) => c[0] === "report_details_period").map((c) => (c[1] as { p_metric: string }).p_metric)).toEqual(["warnings.warning", "warnings.final_warning"]));
    expect((await screen.findAllByText("Ana X")).length).toBe(2);
  });

  it("pede a série do período e o resumo dos mesmos dias do período anterior", async () => {
    rpcResult.report_period = report;
    wrap(<Reports />);
    await screen.findByText("Average occupied");
    // 25/11: mês em andamento, compara com 01/10 a 25/10
    expect(rpc).toHaveBeenCalledWith("report_series", { p_lodges: ["a", "c"], p_from: "2026-11-01", p_to: "2026-12-01" });
    expect(rpc).toHaveBeenCalledWith("report_period", { p_lodges: ["a", "c"], p_from: "2026-10-01", p_to: "2026-10-26" });
    expect(screen.getAllByText("Same as previous").length).toBeGreaterThan(0);
    expect(screen.getByText("Previous: 01/10/2026 to 25/10/2026.")).toBeTruthy();
    expect(screen.getAllByText("No records in this period").length).toBe(2);
  });

  it("Export PDF junta todas as abas num arquivo com o nome do período; se falhar, avisa", async () => {
    rpcResult.report_period = report;
    rpcResult.report_purchases = { orders: 2, placed: 1, items: 40, total: 123.45, lines_without_price: 0, by_category: [], top_items: [] };
    const saved: { name: string; blob: Blob }[] = [];
    let last: Blob;
    URL.createObjectURL = (b) => { last = b as Blob; return "blob:x"; };
    URL.revokeObjectURL = () => {};
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: last }); });
    wrap(<Reports />);
    await screen.findByText("Average occupied");
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("report-both-houses-2026-11-01-to-2026-11-30.pdf");
    expect(saved[0].blob.type).toBe("application/pdf");
    expect(rpc).toHaveBeenCalledWith("report_purchases", expect.anything());
    URL.createObjectURL = () => { throw new Error("x"); };
    fireEvent.click(await screen.findByRole("button", { name: "Export PDF" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The PDF could not be created");
    click.mockRestore();
  });

  it("Export PDF pede as compras do período da tela, mesmo depois de trocar o período noutra aba", async () => {
    rpcResult.report_period = report;
    rpcResult.report_purchases = { orders: 2, placed: 1, items: 40, total: 1, lines_without_price: 0, by_category: [], top_items: [] };
    URL.createObjectURL = () => "blob:x";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    wrap(<Reports />);
    fireEvent.click(await screen.findByRole("tab", { name: "Purchases" }));
    await screen.findByText("Spent by category");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.click(screen.getByRole("tab", { name: "Day" }));
    await screen.findByText("Average occupied");
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(rpc.mock.calls.filter((c) => c[0] === "report_purchases").at(-1)![1]).toEqual({ p_from: "2026-11-25", p_to: "2026-11-26" });
    click.mockRestore();
  });

  it("semana e casa: pede o período certo e só a casa escolhida; nas duas casas mostra o número de cada uma", async () => {
    rpcResult.report_period = report;
    wrap(<Reports />);
    await screen.findByText("Average occupied");
    expect(screen.getAllByText(/Amiens 3 · Connolly 3/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: "Week" }));
    await waitFor(() => {
      const call = rpc.mock.calls.filter((c) => c[0] === "report_period").at(-1)![1] as { p_from: string; p_to: string };
      expect(new Date(`${call.p_from}T12:00:00Z`).getUTCDay()).toBe(1);
      expect((new Date(call.p_to).getTime() - new Date(call.p_from).getTime()) / 86_400_000).toBe(7);
    });
    fireEvent.click(screen.getByRole("tab", { name: "Amiens St." }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("report_period", expect.objectContaining({ p_lodges: ["a"] })));
  });
});
