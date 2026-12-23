// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const result = (data: unknown[]) => ({ select: () => ({ eq: () => ({ order: async () => ({ data }) }), order: () => ({ limit: async () => ({ data }) }), in: () => ({ order: () => ({ limit: async () => ({ data }) }) }) }) });
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => result([]), rpc: vi.fn() } }));
vi.mock("@/components/Toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { PriceHistory } from "./PriceHistory";
import { I18nProvider } from "@/i18n";

describe("PriceHistory", () => {
  it("sem compras confirmadas mostra o estado vazio e o botão de registrar", async () => {
    render(<I18nProvider><PriceHistory /></I18nProvider>);
    expect(await screen.findByText(/No confirmed purchases yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Record purchase/ })).toBeTruthy();
  });
});
