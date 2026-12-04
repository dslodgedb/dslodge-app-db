// @vitest-environment jsdom
// Cancel Bed é definitivo e pode virar Blacklist (6 meses sem voltar, sem validação do Admin).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const rpc = vi.fn(async (_name: string, _args?: unknown): Promise<{ data: unknown; error: unknown }> => ({ data: { report_code: "AMS261204001", entry_id: "e1", blacklisted: false }, error: null }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a?: unknown) => rpc(n, a) } }));

import { I18nProvider } from "@/i18n";
import { CancelBedDialog } from "./CancelBedDialog";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); rpc.mockClear(); });

const show = (onDone = vi.fn()) => {
  render(<I18nProvider><CancelBedDialog stayId="s1" onClose={() => {}} onDone={onDone} /></I18nProvider>);
  return onDone;
};

describe("CancelBedDialog", () => {
  it("avisa que o cancelamento é definitivo e só libera o botão com o motivo", () => {
    show();
    expect(screen.getByText(/final/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Cancel Bed" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Reservation cancelled" } });
    expect((screen.getByRole("button", { name: "Cancel Bed" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("sem Blacklist: chama decide_out com p_blacklist falso e entrega o report", async () => {
    const onDone = show();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Reservation cancelled" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Bed" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("decide_out", { p_stay: "s1", p_reason: "Reservation cancelled", p_blacklist: false });
    expect(onDone.mock.calls[0][0]).toMatchObject({ report_code: "AMS261204001", blacklisted: false });
  });
  it("com Blacklist: explica os 6 meses, troca o botão e chama decide_out com p_blacklist verdadeiro", async () => {
    const onDone = show();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Threats to staff" } });
    fireEvent.click(screen.getByLabelText(/Blacklist/));
    expect(screen.getByText(/6 months/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel Bed and Blacklist" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith("decide_out", { p_stay: "s1", p_reason: "Threats to staff", p_blacklist: true });
  });
  it("mostra o erro do servidor e não conclui", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "stay_not_active" } });
    const onDone = show();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Bed" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(onDone).not.toHaveBeenCalled();
  });
});
