// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import type { Chart } from "@/lib/reportModel";
import { ChartCard } from "./ChartCard";

const show = (chart: Chart) => render(<I18nProvider><ChartCard chart={chart} /></I18nProvider>);
const x = ["01/12", "02/12", "03/12"].map((s) => ({ short: s, full: `${s}/2026` }));
const line: Chart = { key: "occupancy", title: "Occupied beds per day", kind: "line", empty: false, x, series: [{ name: "Amiens St.", tone: "amiens", values: [20, 21, 22] }, { name: "Connolly", tone: "connolly", values: [13, 12, 13] }] };
afterEach(cleanup);

describe("gráficos no tempo", () => {
  it("título, legenda e tabela com os mesmos números", () => {
    show(line);
    expect(screen.getByRole("heading", { name: "Occupied beds per day" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Legend" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Amiens St.", "Connolly"]);
    const rows = screen.getAllByRole("row", { hidden: true }).map((r) => [...r.children].map((c) => c.textContent));
    expect(rows).toEqual([["Day", "Amiens St.", "Connolly"], ["01/12/2026", "20", "13"], ["02/12/2026", "21", "12"], ["03/12/2026", "22", "13"]]);
  });
  it("uma série só não precisa de legenda", () => {
    show({ ...line, series: [line.series[0]] } as Chart);
    expect(screen.queryByRole("list", { name: "Legend" })).toBeNull();
  });
  it("pelas setas do teclado lê os valores de cada dia, e sai com Escape", () => {
    show(line);
    const plot = screen.getByRole("img", { name: /Occupied beds per day/ });
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toBe("01/12/2026" + "20Amiens St." + "13Connolly");
    fireEvent.keyDown(plot, { key: "End" });
    expect(screen.getByRole("status").textContent).toContain("03/12/2026");
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toContain("03/12/2026");
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(screen.getByRole("status").textContent).toBe("");
  });
  it("colunas: uma barra por série e dia, nada no zero", () => {
    const { container } = show({ ...line, kind: "columns", series: [{ name: "Admissions", tone: "one", values: [2, 0, 1] }, { name: "Cancelled beds", tone: "two", values: [0, 0, 3] }] } as Chart);
    expect(container.querySelectorAll("path.chart-col")).toHaveLength(3);
  });
});

it("barras: nome e valor escritos, tamanho proporcional", () => {
  const { container } = show({ key: "p", title: "By priority", kind: "ranks", empty: false, items: [{ label: "Urgent", value: 2, text: "2", tone: "one" }, { label: "Low", value: 4, text: "4", tone: "one" }] });
  expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Urgent2", "Low4"]);
  expect([...container.querySelectorAll<HTMLElement>(".rank-bar > span")].map((b) => b.style.width)).toEqual(["50%", "100%"]);
});

it("sem registros diz isso, sem eixo nem barra", () => {
  const { container } = show({ ...line, empty: true } as Chart);
  expect(screen.getByText("No records in this period")).toBeTruthy();
  expect(container.querySelector("svg")).toBeNull();
  expect(screen.queryByText("View as table")).toBeNull();
});
