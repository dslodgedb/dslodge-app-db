import { openImage, startReader, type Reader } from "./ocrEngine";
import { parsePassScreen, type PassFields } from "./passScreen";
import { civilDay } from "./time";

export type PassReadError = "not_image" | "not_pass" | "reader_failed";
export type PassReadResult = { ok: true; fields: PassFields } | { ok: false; error: PassReadError };

const MAX_BYTES = 10 * 1024 * 1024;
/** Bloqueado ou sem internet, o leitor pode ficar calado para sempre: o cadastro à mão não espera mais que isto. */
const LIMIT_MS = 45_000;

/** Letra pequena demais ou foto enorme: leva a largura para a faixa em que o leitor acerta. */
export const readScale = (width: number) => (width < 900 ? 2 : width > 2500 ? 2500 / width : 1);

/** Lê o print do PASS neste computador. Nunca rejeita, e nada do que foi lido vai para log ou rede. */
export async function readPass(image: Blob): Promise<PassReadResult> {
  if (!image.type.startsWith("image/") || image.size > MAX_BYTES) return { ok: false, error: "not_image" };
  let canvas: HTMLCanvasElement;
  try {
    canvas = await openImage(image, readScale);
  } catch {
    return { ok: false, error: "not_image" };
  }
  let reader: Reader | null = null;
  let over = false;
  let timer: number | undefined;
  const stop = (r: Reader | null) => void r?.terminate().catch(() => undefined);
  try {
    const words = await Promise.race([
      startReader().then((r) => {
        if (over) { stop(r); return []; }
        reader = r;
        return r.recognize(canvas);
      }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), LIMIT_MS) as unknown as number; }),
    ]);
    const fields = parsePassScreen(words, civilDay(new Date()));
    return fields ? { ok: true, fields } : { ok: false, error: "not_pass" };
  } catch {
    return { ok: false, error: "reader_failed" };
  } finally {
    over = true;
    clearTimeout(timer);
    stop(reader);
  }
}
