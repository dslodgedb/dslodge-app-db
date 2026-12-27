// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import { legalReady } from "./company";
import { LegalLinks, LegalPage } from "./Legal";

afterEach(cleanup);
const open = (slug: string, preview: boolean) => render(
  <I18nProvider><MemoryRouter initialEntries={[`/legal/${slug}`]}><Routes>
    <Route path="/legal/:slug" element={<LegalPage preview={preview} />} /><Route path="/" element={<p>home</p>} />
  </Routes></MemoryRouter></I18nProvider>,
);
describe("páginas legais", () => {
  it.each(["privacy", "cookies", "terms", "accessibility"])("%s abre sem login, com um só h1", (slug) => {
    open(slug, true);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    if (!legalReady()) expect(screen.getByRole("status").textContent).toMatch(/Draft/);
  });
  it("rascunho não abre em produção nem aparece em links; endereço desconhecido volta ao início", () => {
    open("nada", true);
    expect(screen.getByText("home")).toBeTruthy();
    cleanup();
    if (legalReady()) return;
    open("privacy", false);
    expect(screen.getByText("home")).toBeTruthy();
    cleanup();
    render(<I18nProvider><MemoryRouter><LegalLinks /></MemoryRouter></I18nProvider>);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
