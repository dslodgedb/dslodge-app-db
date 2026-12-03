// @vitest-environment jsdom
// Lista de residentes: abre na casa ativa (a do tema no topo); "All" continua disponível.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const bed = (id: string, lodge: string, first: string, last: string) => ({
  bed_id: id, bed_label: id, room_id: "r" + id, room_code: "1", room_kind: "room", lodge_id: lodge, resident_id: "res" + id,
  first_name: first, last_name: last, date_of_birth: null, pass_id: null, stay_id: "s" + id, stay_status: "active", admitted_at: null, final_warning: false,
});
vi.mock("@/lib/useOccupancy", () => ({
  useOccupancy: () => ({ loading: false, reload: vi.fn(), beds: [bed("1A", "a", "Aaron", "Amiens"), bed("2A", "c", "Connor", "Connolly")] }),
}));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { from: () => ({ select: () => ({ in: async () => ({ data: [] }) }) }) } }));
let active = "a";
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId: active, setActiveId: vi.fn(), lodge: undefined }) }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    isManagement: true, post: null,
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }],
  }),
}));

import { I18nProvider } from "@/i18n";
import { Residents } from "./Residents";

const show = () => render(<I18nProvider><MemoryRouter><Residents /></MemoryRouter></I18nProvider>);
afterEach(() => { cleanup(); active = "a"; });

describe("Residents: casa", () => {
  it("abre só com os residentes da casa ativa", () => {
    show();
    expect(screen.getByText("Aaron Amiens")).toBeTruthy();
    expect(screen.queryByText("Connor Connolly")).toBeNull();
  });
  it("acompanha a casa ativa quando ela é Connolly", () => {
    active = "c";
    show();
    expect(screen.getByText("Connor Connolly")).toBeTruthy();
    expect(screen.queryByText("Aaron Amiens")).toBeNull();
  });
  it("All mostra as duas casas", () => {
    show();
    fireEvent.change(screen.getByLabelText(/house/i), { target: { value: "" } });
    expect(screen.getByText("Aaron Amiens")).toBeTruthy();
    expect(screen.getByText("Connor Connolly")).toBeTruthy();
  });
});
