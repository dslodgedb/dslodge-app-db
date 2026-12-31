// @vitest-environment jsdom
// Interface v3, Entrega 4: serviços, relatórios e ajustes.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ management: true, rpc: {} as Record<string, unknown>, tables: {} as Record<string, unknown[]>, calls: [] as [string, unknown][], hold: null as Promise<void> | null }));
vi.mock("@/lib/supabase", () => {
  const query = (data: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "or", "in", "order", "limit", "is", "lte", "gt", "gte", "lt"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => void) => ok({ data, error: null });
    return q;
  };
  return { supabaseConfigured: true, supabase: {
    rpc: async (n: string, a: unknown) => { h.calls.push([n, a]); if (h.hold && n === "mark_dinner") await h.hold; return { data: h.rpc[n] ?? null, error: null }; },
    from: (n: string) => query(h.tables[n] ?? []),
  } };
});
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: true }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly", has_dinner: false, has_laundry: true }],
    post: { lodge_id: "a" }, session: { user: { email: "someone@example.com" } }, refresh: vi.fn(),
    staff: { id: "me", full_name: "Me", display_name: null, role: h.management ? "manager" : "station", home_lodge_id: "a" },
    isManagement: h.management, isStation: !h.management, serverOffsetMs: 0, canWriteLodge: () => true,
  }),
}));
import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Deliveries } from "./Deliveries";
import { Dinner } from "./Dinner";
import { Fridge } from "./Fridge";
import { Laundry } from "./Laundry";
import { PriceHistory } from "./PriceHistory";
import { Reports } from "./Reports";
import { Settings } from "./Settings";
import { Users } from "./Users";

const css = readFileSync("src/interface-v3.css", "utf8");
const show = (ui: React.ReactNode, at = "/") => render(<I18nProvider><ToastProvider><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></ToastProvider></I18nProvider>);
const called = (n: string) => h.calls.filter(([x]) => x === n);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  h.management = true; h.rpc = {}; h.tables = {}; h.calls = []; h.hold = null;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T20:00:00Z") });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Fridge", () => {
  const reading = (id: string, temperature: string, at: string, more: object = {}) => ({ id, fridge_id: "f", temperature, range_min: "0", range_max: "5", out_of_range: Number(temperature) > 5, note: null, recorded_by: "me", recorded_at: at, alert_status: null, alert_handled_by: null, ...more });
  beforeEach(() => { h.rpc.param_value = { min: 0, max: 5 }; h.tables.fridges = [{ id: "f", lodge_id: "a", name: "Kitchen fridge", sort_order: 1 }]; });

  it("a leitura normal não apaga o alerta que ninguém tratou", async () => {
    h.tables.fridge_readings = [reading("2", "3.1", "2026-12-28T18:00:00Z"), reading("1", "8.4", "2026-12-28T12:00:00Z", { alert_status: "handled" })];
    show(<Fridge />);
    const alert = await screen.findByRole("status", { name: "Fridge alert" });
    expect(alert.textContent).toMatch(/8\.4 °C/);
    expect(alert.textContent).toMatch(/no action recorded/);
  });
  it("as 24 horas contam de quando voltou à faixa, não da leitura ruim", async () => {
    h.tables.fridge_readings = [reading("2", "3.1", "2026-12-28T18:00:00Z"), reading("1", "8.4", "2026-12-27T08:00:00Z", { alert_status: "handled", alert_handled_at: "2026-12-28T18:00:00Z" })];
    show(<Fridge />);
    expect((await screen.findByRole("status", { name: "Fridge alert" })).textContent).toMatch(/8\.4 °C/);
  });
  it("alerta aberto continua à vista: leitura corrigida ainda fora da faixa, ou mais antiga que uma já tratada", async () => {
    h.tables.fridge_readings = [reading("2", "9.9", "2026-12-28T18:00:00Z", { alert_status: "handled", alert_handled_by: "me" }), reading("1", "8.5", "2026-12-26T12:00:00Z", { alert_status: "open", corrected_at: "2026-12-26T13:00:00Z" })];
    show(<Fridge />);
    expect((await screen.findByRole("status", { name: "Fridge alert" })).textContent).toMatch(/8\.5 °C/);
  });
  it("alerta tratado por alguém, ou com mais de 24 horas, não fica na tela", async () => {
    h.tables.fridge_readings = [reading("2", "3.1", "2026-12-28T18:00:00Z"), reading("1", "8.4", "2026-12-28T12:00:00Z", { alert_status: "handled", alert_handled_by: "me" }), reading("0", "9.1", "2026-12-26T12:00:00Z", { alert_status: "handled" })];
    show(<Fridge />);
    await screen.findByText("Within range");
    expect(screen.queryByRole("status", { name: "Fridge alert" })).toBeNull();
  });
  it("faixa e hora ficam na mesma linha da leitura", async () => {
    h.tables.fridge_readings = [reading("2", "3.1", "2026-12-28T18:00:00Z")];
    const { container } = show(<Fridge />);
    await screen.findByText("Within range");
    expect(container.querySelector(".temp-facts")!.textContent).toMatch(/0–5 °C.*28\/12\/2026 18:00/);
  });
});

describe("Food Delivery", () => {
  it("trocar de fornecedor muda o que está marcado como Required", async () => {
    h.tables.suppliers = [
      { id: "t", name: "Tesco", require_batch: false, require_best_before: false, require_temperature: false, links_order: true, active: true },
      { id: "r", name: "Ripley's", require_batch: true, require_best_before: true, require_temperature: false, links_order: false, active: true },
    ];
    show(<Deliveries />);
    fireEvent.click(await screen.findByRole("button", { name: "New Delivery" }));
    const dialog = within(screen.getByRole("dialog"));
    await dialog.findByRole("option", { name: "Ripley's" });
    fireEvent.change(dialog.getByLabelText(/Supplier/), { target: { value: "r" } });
    expect(dialog.getByText(/Batch code/).textContent).toMatch(/Required/);
    expect(dialog.getByText(/Temperature/).textContent).toMatch(/optional/);
    fireEvent.change(dialog.getByLabelText(/Supplier/), { target: { value: "t" } });
    expect(dialog.getByText(/Batch code/).textContent).toMatch(/optional/);
  });
});

describe("Dinner", () => {
  const row = (id: string, first: string, served: boolean | null) => ({ stay_id: id, resident_id: id, first_name: first, last_name: "Walsh", room_kind: "room", room_code: "1", room_sort: 1, bed_number: 1, bed_label: `1${id}`, served, marked_by: null, final_warning: false });
  beforeEach(() => { h.rpc.dinner_sheet = [row("A", "Ahmed", null), row("B", "Emeka", true)]; h.rpc.dinner_summary = [{ closed_at: null }]; });

  it("dois toques rápidos gravam uma vez e não desfazem a marca", async () => {
    let release = () => {};
    h.hold = new Promise<void>((r) => { release = r; });
    show(<Dinner />);
    const name = "Received — Ahmed Walsh";
    fireEvent.click(await screen.findByRole("button", { name }));
    fireEvent.click(screen.getByRole("button", { name }));
    release();
    await waitFor(() => expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("true"));
    expect(called("mark_dinner")).toHaveLength(1);
    // Depois de gravar, outro toque desmarca.
    await waitFor(() => expect(called("dinner_summary")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name }));
    expect(called("mark_dinner")).toHaveLength(2);
  });
  it("Pending mostra só quem ainda não recebeu", async () => {
    show(<Dinner />);
    await screen.findByText("Emeka Walsh");
    fireEvent.click(screen.getByRole("tab", { name: /Pending/ }));
    expect(screen.queryByText("Emeka Walsh")).toBeNull();
    expect(screen.getByText("Ahmed Walsh")).toBeTruthy();
  });
  it("enquanto carrega, os totais não mostram zero", () => {
    const { container } = show(<Dinner />);
    expect(container.querySelector(".stat-row")!.textContent).not.toMatch(/0/);
  });
});

describe("Laundry", () => {
  it("cada máquina tem uma ação, com o nome da máquina, e o toque duplo grava uma vez", async () => {
    h.rpc.laundry_status = [{ machine_id: "m", label: "A · Wash", kind: "wash", use_id: "u", started_at: "2026-12-28T18:42:00Z", resident_id: null }];
    show(<Laundry />);
    const finish = await screen.findByRole("button", { name: "Finish A · Wash" });
    fireEvent.click(finish);
    fireEvent.click(finish);
    await waitFor(() => expect(called("finish_laundry")).toHaveLength(1));
  });
});

describe("Price history", () => {
  const line = (more: object) => ({ line_id: "l", purchase_id: "p", purchased_on: "2026-12-01", supplier_code: "TSC", currency: "EUR", item_id: null, description: "Bread", pack_label: null, price_basis: "line_net", quantity: 1, net_cents: 150, created_at: "2026-12-01T10:00:00Z", external_ref: null, ...more });
  it("embalagem sem registro diz Not recorded; o gráfico tem escala em euros", async () => {
    h.tables.shop_price_history = [line({}), line({ line_id: "l2", purchased_on: "2026-12-08", net_cents: 250 })];
    const { container } = show(<PriceHistory />);
    expect((await screen.findAllByText("Not recorded")).length).toBeGreaterThan(0);
    const scale = [...container.querySelectorAll(".price-chart .chart-scale span")].map((x) => x.textContent);
    expect(scale).toEqual(["€2.50", "€1.50"]);
  });
});

describe("Reports", () => {
  it("Purchases diz que soma as duas casas, também no papel", async () => {
    h.rpc.report_period = {}; h.rpc.report_purchases = { orders: 1, placed: 1, by_status: {}, items: 2, total: 10, lines_without_price: 0, by_category: [], top_items: [] };
    show(<Reports />);
    fireEvent.click(screen.getByRole("tab", { name: "Purchases" }));
    const text = await screen.findByText("Both houses combined");
    expect(text.closest(".no-print")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Connolly" })).toBeNull();
    expect(screen.getByText(/01\/12\/2026/).closest(".no-print")).toBeNull();
  });
});

describe("People", () => {
  it("Deactivate fica separado das outras ações e pede confirmação com o nome", async () => {
    h.tables.staff = [{ id: "s", full_name: "Aidan Kelly", display_name: null, role: "porter", active: true, user_id: null, email: null, home_lodge_id: null }];
    const { container } = show(<Users />);
    const off = await screen.findByRole("button", { name: "Deactivate" });
    expect(off.closest(".action-apart")).toBeTruthy();
    expect(container.querySelector(".state-cell")!.textContent).toBe("Active");
    fireEvent.click(off);
    expect(screen.getByRole("dialog").textContent).toMatch(/Aidan Kelly/);
    expect(called("set_active")).toHaveLength(0);
  });
});

describe("Settings", () => {
  const params = [["records.correction_window_hours", 24], ["presence.no_show_monthly_alert", 3], ["delivery.expiry_alert_days", 2], ["fridge.range_celsius", { min: 0, max: 5 }]]
    .map(([key, value]) => ({ key, value, valid_from: "2026-01-01T00:00:00Z", lodge_id: null }));

  it("My account: Appearance vem logo depois do perfil, antes da senha", async () => {
    show(<Settings />);
    const titles = screen.getAllByRole("heading", { level: 2 }).map((x) => x.textContent);
    expect(titles).toEqual(["Profile", "Appearance", "Password", "Sessions"]);
  });
  it("System: Save só acende na seção mudada, grava só ela e guarda o que falta salvar nas outras", async () => {
    h.tables.parameters = params;
    show(<Settings />, "/settings?tab=system");
    const days = await screen.findByLabelText(/Best before alert/) as HTMLInputElement;
    const deliveries = within(days.closest("section")!), fridges = within((screen.getByLabelText(/Fridge minimum/)).closest("section")!);
    expect((deliveries.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Fridge minimum/), { target: { value: "1" } });
    fireEvent.change(days, { target: { value: "4" } });
    fireEvent.click(deliveries.getByRole("button", { name: "Save" }));
    await waitFor(() => expect((deliveries.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true));
    expect(called("set_system_parameter").map(([, a]) => a)).toEqual([{ p_key: "delivery.expiry_alert_days", p_value: 4 }]);
    expect((screen.getByLabelText(/Fridge minimum/) as HTMLInputElement).value).toBe("1");
    expect((fridges.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("System: a unidade aparece ao lado do campo", async () => {
    h.tables.parameters = params;
    show(<Settings />, "/settings?tab=system");
    const days = await screen.findByLabelText(/Best before alert/);
    expect(days.parentElement!.querySelector(".unit")!.textContent).toBe("days");
  });
  it("Registers: a casa vem junto do título e as camas removidas ficam num bloco com Restore", async () => {
    h.tables.rooms = [{ id: "r", code: "1", kind: "room", active: true, sort_order: 1, beds: [
      { id: "b1", number: 1, label: "1A", active: true, status: "in_use" }, { id: "b2", number: 2, label: "1B", active: false, status: "in_use" }] }];
    h.tables.bed_occupancy = [{ bed_id: "b1", stay_id: "s" }];
    const { container } = show(<Settings />, "/settings?tab=registers");
    await screen.findByText("1A");
    expect(container.querySelector(".page-header")!.textContent).toMatch(/Amiens St\./);
    expect(screen.queryByRole("button", { name: "Remove bed 1A" })).toBeNull();
    expect(screen.queryByText("1B")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Removed (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore bed 1B" }));
    await waitFor(() => expect(called("set_bed_active")[0]?.[1]).toEqual({ p_bed: "b2", p_active: true }));
  });
});

describe("medidas da folha de estilo", () => {
  it.each([
    ["Fridge: número 24/30", /\.temp-tile \.big-number \{[^}]*font-size:1\.5rem;line-height:1\.875rem/],
    ["Fridge: alerta de 44 px", /\.fridge-alert \{[^}]*min-height:44px/],
    ["Dinner: totais em 48 px", /\.dinner-totals \{[^}]*min-height:48px/],
    ["Dinner: Received de 44 px", /\.took-btn \{[^}]*min-height:44px/],
    ["Price history: gráfico de 220 px", /\.price-chart svg \{[^}]*height:220px/],
    ["Reports: módulos a partir de 288 px", /\.report-grid \{[^}]*minmax\(min\(100%,288px\),1fr\)/],
    ["Reports: números 22/28", /\.report-metric dd[^{]*\{[^}]*font-size:1\.375rem;line-height:1\.75rem/],
    ["Ajustes: linha de 56 px", /\.settings-group \.switch-row \{[^}]*min-height:56px/],
    ["Ajustes: lista até 720 px", /\.settings-list \{[^}]*max-width:720px/],
    ["System: campo de 120 px", /\.unit-field input \{[^}]*width:120px/],
  ])("%s", (_n, rule) => expect(css).toMatch(rule));
});
