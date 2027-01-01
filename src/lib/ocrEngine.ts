import type { OcrWord } from "./passScreen";

// O leitor de texto (Tesseract) fica em /public/ocr e roda neste computador: a imagem nunca é enviada.
type Word = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } };
type Worker = { recognize: (image: HTMLCanvasElement) => Promise<{ data: { words: Word[] } }>; terminate: () => Promise<unknown> };
type Tesseract = { createWorker: (language: string, mode: number, options: Record<string, unknown>) => Promise<Worker> };
export type Reader = { recognize: (image: HTMLCanvasElement) => Promise<OcrWord[]>; terminate: () => Promise<unknown> };

/** Imagem em um canvas de fundo branco, no tamanho bom de ler. Rejeita se o navegador não souber abrir. */
export async function openImage(image: Blob, scaleFor: (width: number) => number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  const scale = scaleFor(bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no_canvas");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export async function startReader(): Promise<Reader> {
  // Arquivo de /public, só baixado no primeiro uso: fica fora do pacote do app.
  const url = new URL("/ocr/tesseract.esm.min.js", window.location.origin).href;
  const { default: tesseract } = (await import(/* @vite-ignore */ url)) as { default: Tesseract };
  const worker = await tesseract.createWorker("eng", 1, {
    workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false, errorHandler: () => undefined,
  });
  return {
    recognize: async (image) => (await worker.recognize(image)).data.words.map((w) => ({ text: w.text, confidence: w.confidence, ...w.bbox })),
    terminate: () => worker.terminate(),
  };
}
