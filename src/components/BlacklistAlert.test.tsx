// @vitest-environment jsdom
// Alerta vermelho do Blacklist (admissão e perfil): data limite e link do report.
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import { BlacklistAlert } from "./BlacklistAlert";

afterEach(cleanup);
const row = { id: "b1", resident_id: "r1", lodge_id: "l1", entry_id: "e1", report_code: "AMS261204001", reason: "Threats to staff", starts_at: "2026-12-04T10:00:00Z", valid_until: "2027-06-04T10:00:00Z" };
const show = (rows: typeof row[]) => render(<I18nProvider><MemoryRouter><BlacklistAlert rows={rows} /></MemoryRouter></I18nProvider>);

describe("BlacklistAlert", () => {
  it("não aparece sem bloqueio ativo", () => {
    show([]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("alerta vermelho com a data limite (dia/mês/ano), o motivo e o link do report", () => {
    show([row]);
    const alert = screen.getByRole("alert");
    expect(alert.className).toMatch(/blacklist-alert/);
    expect(alert.textContent).toMatch(/Blacklisted/);
    expect(alert.textContent).toMatch(/04\/06\/2027/);
    expect(alert.textContent).toMatch(/Threats to staff/);
    expect(screen.getByRole("link", { name: /AMS261204001/ }).getAttribute("href")).toBe("/handover?code=AMS261204001");
  });
});
