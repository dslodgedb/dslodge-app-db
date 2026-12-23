import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const manifest = JSON.parse(readFileSync("src/extension/tesco/manifest.json", "utf8"));
const APP = "https://ds-lodge.vercel.app";
type Listener = (m: unknown, s: unknown, r: (v: unknown) => void) => boolean | undefined;
let listener: Listener; let store: Record<string, unknown>; let create: ReturnType<typeof vi.fn>;
const popup = { id: "ext", url: "chrome-extension://ext/popup.html" };
const app = { id: "ext", url: `${APP}/price-history`, origin: APP, frameId: 0, tab: { id: 1 } };
const send = (m: unknown, s: unknown) => new Promise<unknown>((res) => { if (!listener(m, s, res)) res("ignored"); });

beforeEach(() => {
  store = {}; create = vi.fn(async () => ({}));
  const chrome = {
    runtime: { id: "ext", getURL: (p: string) => `chrome-extension://ext/${p}`, onMessage: { addListener: (l: Listener) => { listener = l; } } },
    tabs: { create },
    storage: { session: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: object) => { Object.assign(store, o); }, remove: async (k: string) => { delete store[k]; } } },
  };
  new Function("chrome", readFileSync("src/extension/tesco/background.js", "utf8"))(chrome);
});

describe("extensão: mensagens e permissões", () => {
  it("entrega o rascunho ao app e só apaga depois da confirmação de recebimento", async () => {
    await send({ type: "send-draft", draft: { a: 1 } }, popup);
    expect(create).toHaveBeenCalledWith({ url: `${APP}/price-history` });
    const got = (await send({ type: "get-draft" }, app)) as { id: string; draft: unknown };
    expect(got.draft).toEqual({ a: 1 });
    await send({ type: "ack-draft", id: "other" }, app);
    expect(await send({ type: "get-draft" }, app)).toMatchObject({ draft: { a: 1 } });
    await send({ type: "ack-draft", id: got.id }, app);
    expect(await send({ type: "get-draft" }, app)).toBeNull();
  });
  it("recusa remetentes errados", async () => {
    await send({ type: "send-draft", draft: { a: 1 } }, popup);
    for (const s of [{ ...app, origin: "https://www.tesco.ie" }, { ...app, origin: `${APP}.evil.com` }, { ...app, frameId: 3 }, { ...app, id: "x" }, popup]) expect(await send({ type: "get-draft" }, s)).toBe("ignored");
    expect(await send({ type: "send-draft", draft: { b: 1 } }, app)).toBe("ignored");
    expect(await send({ type: "other" }, app)).toBe("ignored");
  });
  it("rascunho velho expira", async () => {
    await send({ type: "send-draft", draft: { a: 1 } }, popup);
    (store.pending as { at: number }).at -= 3 * 3600_000;
    expect(await send({ type: "get-draft" }, app)).toBeNull();
  });
  it("manifest: permissões mínimas, sem acesso permanente ao Tesco", () => {
    expect([...manifest.permissions].sort()).toEqual(["activeTab", "scripting", "storage"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts.flatMap((c: { matches: string[] }) => c.matches)).toEqual([`${APP}/*`]);
  });
  it("nenhum arquivo clica, envia formulário, navega no Tesco, lê cookies ou chama a rede", () => {
    for (const f of ["capture.js", "diagnose.js", "bridge.js", "background.js", "popup.js"]) {
      const src = readFileSync(`src/extension/tesco/${f}`, "utf8");
      expect(src, f).not.toMatch(/\.click\(|\.submit\(|document\.cookie|fetch\(|XMLHttpRequest|innerHTML|eval\(|localStorage/);
    }
  });
});
