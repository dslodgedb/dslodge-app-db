// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { ReportCodeDialog } from "./ReportCodeDialog";
import { ReportCodeLink } from "./ReportCodeLink";

HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<I18nProvider><MemoryRouter>{ui}</MemoryRouter></I18nProvider>);

describe("ReportCodeDialog", () => {
  it("mostra o código e fecha em Done quando não pede redigitação", () => {
    const onClose = vi.fn();
    wrap(<ReportCodeDialog title="Bed cancelled" code="AMS261128001" onClose={onClose} />);
    expect(screen.getByText("AMS261128001")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });
  it("com redigitação: código errado mostra erro e não fecha; certo confirma e fecha", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn(async (typed: string) => (typed === "AMS261128001" ? null : "Wrong code"));
    wrap(<ReportCodeDialog title="Warning recorded" code="AMS261128001" retype onConfirm={onConfirm} onClose={onClose} />);
    const input = screen.getByLabelText(/Type the report code again/);
    fireEvent.change(input, { target: { value: "AMS000000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByText("Wrong code")).toBeTruthy());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "AMS261128001" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
  it("com redigitação não há como fechar sem confirmar (Esc não fecha)", () => {
    const onClose = vi.fn();
    wrap(<ReportCodeDialog title="Warning recorded" code="AMS261128001" retype onConfirm={async () => null} onClose={onClose} />);
    const dialog = document.querySelector("dialog")!;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector(".icon-button")).toBeNull();
  });
});

describe("ReportCodeLink", () => {
  it("abre o Handover pelo código", () => {
    wrap(<ReportCodeLink code="cnl261128010" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/handover?code=CNL261128010");
  });
});
