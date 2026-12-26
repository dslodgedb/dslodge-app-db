import { describe, expect, it } from "vitest";
import { hoursByRole, hoursTotal } from "./hoursTotals";

const rows = [
  { role: "cleaner", planned_minutes: 47 * 60, effective_minutes: 73 * 60 },
  { role: "staff", planned_minutes: 36 * 60 + 45, effective_minutes: 72 * 60 + 30 },
  { role: "cleaner", planned_minutes: 30 * 60, effective_minutes: 20 * 60 },
];
describe("totais de horas", () => {
  it("soma planejado, trabalhado e diferença em minutos", () => {
    expect(hoursTotal(rows)).toEqual({ people: 3, planned: 6825, effective: 9930, difference: 3105 });
    expect(hoursTotal([])).toEqual({ people: 0, planned: 0, effective: 0, difference: 0 });
  });
  it("subtotais por perfil fecham com o total", () => {
    const by = hoursByRole(rows);
    expect(by.map((r) => [r.role, r.people, r.planned, r.effective, r.difference])).toEqual([["cleaner", 2, 4620, 5580, 960], ["staff", 1, 2205, 4350, 2145]]);
    expect(by.reduce((n, r) => n + r.effective, 0)).toBe(hoursTotal(rows).effective);
  });
});
