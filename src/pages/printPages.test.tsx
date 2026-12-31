// @vitest-environment jsdom
// Check-In List e Linen saem em uma única página A4 em pé (pedido de 31/12/2026).
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bed = (i: number) => ({ bed_id: "b" + i, linen_bed_id: "b" + i, bed_label: `${i}A`, room_id: "r" + i, room_code: String(i), room_kind: "room", lodge_id: "a", bed_status: "in_use",
  resident_id: "p" + i, stay_id: "s" + i, first_name: "Rowan", last_name: `Ellis ${i}`, date_of_birth: "1986-05-08", final_warning: i === 1, stay_status: "active" });
const beds = Array.from({ length: 37 }, (_, i) => bed(i + 1));
vi.mock("@/lib/useOccupancy", async (o) => ({ ...(await o<typeof import("@/lib/useOccupancy")>()), useOccupancy: () => ({ beds, loading: false, error: null, reload: vi.fn() }) }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true }] }) }));
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: {
    rpc: async (n: string) => ({ data: n === "check_slots" ? ["08:00", "18:00", "22:00"] : n === "linen_sheet" ? beds : [{ id: "w", week_start: "2026-12-28" }], error: null }),
    from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "is", "lte"]) q[m] = () => q; q.gt = async () => ({ data: [{ stay_id: "s2" }], error: null }); return q; },
  },
}));
import { I18nProvider } from "@/i18n";
import { LinenPrint } from "./LinenPrint";
import { PrintSheet } from "./PrintSheet";

beforeEach(() => { window.print = vi.fn(); });
afterEach(cleanup);
const show = (el: JSX.Element, q: string) => render(<I18nProvider><MemoryRouter initialEntries={["/x?lodge=a" + q]}>{el}</MemoryRouter></I18nProvider>);
const check = (root: HTMLElement) => {
  const page = root.querySelector<HTMLElement>(".print-page")!;
  expect(page).not.toBeNull();
  expect(page.style.getPropertyValue("--row")).toMatch(/^[\d.]+mm$/);
  expect(page.style.getPropertyValue("--font")).toMatch(/^[\d.]+pt$/);
  expect([...root.querySelectorAll("style")].map((s) => s.textContent).join()).toContain("@page{size:A4 portrait");
};

describe("folhas em uma página", () => {
  it("Check-In List: 37 camas e 5 linhas de admissão", async () => {
    const { container } = show(<PrintSheet />, "&day=2026-12-31");
    await screen.findByText("22:00");
    check(container);
    expect(container.querySelectorAll(".print-beds tbody tr")).toHaveLength(37);
    expect(container.querySelectorAll(".print-admissions tbody tr")).toHaveLength(5);
    expect(container.textContent).toContain("FW !");
    expect(screen.getByText("Rowan Ellis 2").parentElement!.textContent).toMatch(/\[.+\]/); // ausência fora do texto que pode ser cortado
  });
  it("Linen: camas e totais na mesma página", async () => {
    const { container } = show(<LinenPrint />, "&week=w");
    await screen.findByText("Rowan Ellis 1");
    check(container);
    expect(container.querySelectorAll(".print-beds tbody tr")).toHaveLength(37);
    expect(container.querySelector(".print-totals")).not.toBeNull();
  });
});
