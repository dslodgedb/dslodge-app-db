// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

let offset = 0;
let authState: { lodges: unknown[]; post: unknown; isManagement: boolean } = {
  lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }],
  post: { function: "office", lodge_id: "a" },
  isManagement: false,
};
let activeId = "a";
const rpc = vi.fn(async () => ({
  data: { complete: false, pending_slots: ["18:00"], without_evidence: [{ stay_id: "s1", resident_id: "r1", first_name: "Ana", last_name: "X", room_kind: "room", room_code: "4", bed_number: 2 }] },
  error: null,
}));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (...a: unknown[]) => rpc(...(a as [])) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ ...authState, serverOffsetMs: offset }),
}));
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId }) }));

import { I18nProvider } from "@/i18n";
import { PresenceAlertCard } from "./PresenceAlertCard";

afterEach(() => {
  cleanup();
  rpc.mockClear();
});

function renderCard(at: string) {
  offset = new Date(at).getTime() - Date.now();
  render(
    <I18nProvider>
      <MemoryRouter>
        <PresenceAlertCard />
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe("Aviso das 18h30", () => {
  it("antes das 18h30 não aparece e não consulta", () => {
    renderCard("2026-11-20T15:00:00Z");
    expect(screen.queryByText(/18:30 alert/)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("depois das 18h30 lista quem está sem evidência e avisa checks por lançar", async () => {
    renderCard("2026-11-20T18:45:00Z");
    await waitFor(() => expect(screen.getByText("Ana X")).toBeTruthy());
    expect(screen.getByText(/Check-Ins to enter today: 18:00/)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("presence_alert", { p_lodge: "a" });
  });

  const BOTH = [
    { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" },
    { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" },
  ];

  it("equipe sem posto de escritório vê só a casa ativa, nunca as duas", async () => {
    authState = { lodges: BOTH, post: null, isManagement: false };
    activeId = "c";
    renderCard("2026-11-20T18:45:00Z");
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("presence_alert", { p_lodge: "c" });
    expect(screen.queryByText("Amiens")).toBeNull();
  });

  it("a gestão continua vendo as duas casas", async () => {
    authState = { lodges: BOTH, post: null, isManagement: true };
    activeId = "c";
    renderCard("2026-11-20T18:45:00Z");
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  });
  const only = { lodges: BOTH.slice(0, 1), post: { function: "office", lodge_id: "a" }, isManagement: false };
  it("relê os dados: quem foi visto depois sai da lista", async () => {
    authState = only;
    renderCard("2026-11-20T18:45:00Z");
    await screen.findByText("Ana X");
    rpc.mockResolvedValueOnce({ data: { complete: true, pending_slots: [], without_evidence: [] }, error: null });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(screen.queryByText("Ana X")).toBeNull());
  });
  it("falha diz qual casa não pôde ser verificada, em vez de lista vazia", async () => {
    authState = only;
    rpc.mockResolvedValueOnce({ data: null, error: { message: "network" } } as never);
    renderCard("2026-11-20T18:45:00Z");
    expect(await screen.findByText(/Amiens could not be checked/)).toBeTruthy();
  });
});
