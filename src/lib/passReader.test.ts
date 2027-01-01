import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openImage = vi.fn(async (_image: Blob): Promise<unknown> => "canvas");
const terminate = vi.fn(async () => undefined);
const recognize = vi.fn(async (_c: unknown): Promise<unknown[]> => []);
const startReader = vi.fn(async (): Promise<unknown> => ({ recognize, terminate }));
vi.mock("./ocrEngine", () => ({ openImage: (b: Blob) => openImage(b), startReader: () => startReader() }));
const db = vi.fn();
vi.mock("./supabase", () => ({ supabase: { rpc: db, from: db } }));
import { readPass, readScale } from "./passReader";

const line = (text: string, x: number, y: number) => text.split(" ").map((w, i) => ({ text: w, confidence: 90, x0: x + i * 60, y0: y, x1: x + i * 60 + 50, y1: y + 14 }));
const pass = [...line("First Name:", 30, 100), ...line("Rowan", 30, 124), ...line("Last Name:", 30, 164), ...line("Ellis", 30, 188),
  ...line("PASS ID:", 30, 228), ...line("900123", 30, 252), ...line("Date of Birth:", 419, 228), ...line("08/05/1986", 419, 252)];
const png = () => new Blob(["x"], { type: "image/png" });
const logs = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => {
  vi.useRealTimers();
  logs.forEach((l) => expect(l).not.toHaveBeenCalled());
  expect(db).not.toHaveBeenCalled();
});

describe("readScale", () => {
  it.each([[600, 2], [1192, 1], [5000, 0.5]])("largura %i → %f", (w, s) => expect(readScale(w)).toBe(s));
});

describe("readPass", () => {
  it("devolve os campos e encerra o leitor", async () => {
    recognize.mockResolvedValueOnce(pass);
    expect(await readPass(png())).toEqual({ ok: true, fields: { firstName: "Rowan", lastName: "Ellis", passId: "900123", dateOfBirth: "1986-05-08" } });
    expect(terminate).toHaveBeenCalledTimes(1);
  });
  it("arquivo que não é imagem, ou grande demais, nem carrega o leitor", async () => {
    expect(await readPass(new Blob(["x"], { type: "text/plain" }))).toEqual({ ok: false, error: "not_image" });
    expect(await readPass({ type: "image/png", size: 10 * 1024 * 1024 + 1 } as Blob)).toEqual({ ok: false, error: "not_image" });
    expect(startReader).not.toHaveBeenCalled();
  });
  it("imagem que o navegador não abre", async () => {
    openImage.mockRejectedValueOnce(new Error("decode"));
    expect(await readPass(png())).toEqual({ ok: false, error: "not_image" });
    expect(startReader).not.toHaveBeenCalled();
  });
  it("imagem que não é do PASS", async () => {
    expect(await readPass(png())).toEqual({ ok: false, error: "not_pass" });
    expect(terminate).toHaveBeenCalledTimes(1);
  });
  it("leitor que não carrega ou falha no meio", async () => {
    startReader.mockRejectedValueOnce(new Error("offline"));
    expect(await readPass(png())).toEqual({ ok: false, error: "reader_failed" });
    recognize.mockRejectedValueOnce(new Error("wasm"));
    expect(await readPass(png())).toEqual({ ok: false, error: "reader_failed" });
    expect(terminate).toHaveBeenCalledTimes(1);
  });
  it("leitor que nunca responde: desiste em 45 segundos e encerra", async () => {
    vi.useFakeTimers();
    recognize.mockReturnValueOnce(new Promise(() => undefined));
    const result = readPass(png());
    await vi.advanceTimersByTimeAsync(44_000);
    expect(terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toEqual({ ok: false, error: "reader_failed" });
    expect(terminate).toHaveBeenCalledTimes(1);
  });
  it("leitor que só fica pronto depois do limite também é encerrado", async () => {
    vi.useFakeTimers();
    let ready!: (r: unknown) => void;
    startReader.mockReturnValueOnce(new Promise((r) => { ready = r; }));
    const result = readPass(png());
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await result).toEqual({ ok: false, error: "reader_failed" });
    ready({ recognize, terminate });
    await vi.advanceTimersByTimeAsync(0);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(recognize).not.toHaveBeenCalled();
  });
});
