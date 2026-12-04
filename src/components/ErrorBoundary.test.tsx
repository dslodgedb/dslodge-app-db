// @vitest-environment jsdom
// Um erro numa tela não derruba o app inteiro: mostra aviso e deixa tentar de novo.
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { ErrorBoundary } from "./ErrorBoundary";

let shouldThrow = true;
function Bomb() {
  if (shouldThrow) throw new Error("boom");
  return <p>All good</p>;
}

beforeEach(() => {
  shouldThrow = true;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const wrap = (ui: React.ReactNode) => render(<I18nProvider>{ui}</I18nProvider>);

describe("ErrorBoundary", () => {
  it("sem erro, mostra o conteúdo", () => {
    shouldThrow = false;
    wrap(<ErrorBoundary><Bomb /></ErrorBoundary>);
    expect(screen.getByText("All good")).toBeTruthy();
  });

  it("com erro, mostra o aviso em vez de tela em branco", () => {
    wrap(<ErrorBoundary><Bomb /></ErrorBoundary>);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText("All good")).toBeNull();
  });

  it("'Try again' renderiza de novo e recupera quando o problema passou", () => {
    wrap(<ErrorBoundary><Bomb /></ErrorBoundary>);
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("All good")).toBeTruthy();
  });

  it("mudar de rota (resetKey) limpa o erro sozinho", () => {
    function Host() {
      const [k, setK] = useState("a");
      return (
        <>
          <button onClick={() => { shouldThrow = false; setK("b"); }}>go</button>
          <ErrorBoundary resetKey={k}><Bomb /></ErrorBoundary>
        </>
      );
    }
    wrap(<Host />);
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByText("All good")).toBeTruthy();
  });
});
