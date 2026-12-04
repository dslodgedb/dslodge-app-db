import { describe, expect, it } from "vitest";
import { urlBase64ToUint8Array } from "./push";

describe("push", () => {
  it("chave VAPID em base64url vira bytes (65 bytes, começa com 0x04)", () => {
    const key = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const bytes = urlBase64ToUint8Array(key);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(4);
    expect(urlBase64ToUint8Array("_-8")).toEqual(Uint8Array.from([0xff, 0xef]));
  });
});

// Erros do banco não podem ser engolidos: desligar o push com falha no servidor deixaria o aparelho
// "desligado" na tela e ainda cadastrado (recebendo notificações).
import { afterEach, beforeEach, vi } from "vitest";
const rpcMock = vi.fn();
vi.mock("./supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (...a: unknown[]) => rpcMock(...a) } }));

describe("disablePush", () => {
  const unsubscribe = vi.fn(async () => true);
  beforeEach(() => {
    rpcMock.mockReset();
    unsubscribe.mockClear();
    Object.defineProperty(globalThis.navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: "https://push/x", unsubscribe }) } }) },
    });
  });
  afterEach(() => { vi.resetModules(); });

  it("se o servidor falha ao remover, avisa (lança) e não cancela a inscrição local", async () => {
    rpcMock.mockResolvedValue({ error: { message: "network" } });
    const { disablePush } = await import("./push");
    await expect(disablePush()).rejects.toBeTruthy();
    expect(unsubscribe).not.toHaveBeenCalled();
  });
  it("com sucesso, remove no servidor e cancela a inscrição local", async () => {
    rpcMock.mockResolvedValue({ error: null });
    const { disablePush } = await import("./push");
    await disablePush();
    expect(rpcMock).toHaveBeenCalledWith("remove_push_subscription", { p_endpoint: "https://push/x" });
    expect(unsubscribe).toHaveBeenCalled();
  });
});
