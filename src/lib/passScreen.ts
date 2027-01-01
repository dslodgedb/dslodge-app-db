import { parseDay } from "./time";

/** Palavra lida do print, com a posição em pixels. */
export type OcrWord = { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number };
export type PassField = "firstName" | "lastName" | "passId" | "dateOfBirth";
/** null = não foi lido com segurança. dateOfBirth em AAAA-MM-DD. */
export type PassFields = Record<PassField, string | null>;

// Só estes quatro. O PPSN também está na tela e nunca é devolvido.
const LABELS: Record<PassField, string[]> = {
  firstName: ["first", "name"],
  lastName: ["last", "name"],
  passId: ["pass", "id"],
  dateOfBirth: ["date", "of", "birth"],
};
const MIN_CONFIDENCE = 60;
const NAME = /^\p{L}[\p{L}\p{M}'’. -]*$/u;

const key = (text: string) => text.toLowerCase().replace(/[:;.]/g, "");
const middle = (w: OcrWord) => (w.y0 + w.y1) / 2;
const sameLine = (a: OcrWord, b: OcrWord) => Math.abs(middle(a) - middle(b)) < Math.max(a.y1 - a.y0, b.y1 - b.y0) * 0.7;

/** Palavras à direita de `from` na mesma linha, da esquerda para a direita. */
const rightOf = (words: OcrWord[], from: OcrWord) => words.filter((w) => w !== from && w.x0 > from.x0 && sameLine(w, from)).sort((a, b) => a.x0 - b.x0);

function findLabel(words: OcrWord[], label: string[]): OcrWord[] | null {
  for (const first of words) {
    if (key(first.text) !== label[0]) continue;
    const found = [first, ...rightOf(words, first).slice(0, label.length - 1)];
    if (found.length === label.length && found.every((w, i) => key(w.text) === label[i]) && /[:;.]$/.test(found[found.length - 1].text)) return found;
  }
  return null;
}

/** O valor é a linha logo abaixo do rótulo (no PASS, a 2,0–2,4 alturas de letra; o rótulo seguinte, a 5,4), sem invadir a coluna ao lado. */
function valueUnder(words: OcrWord[], label: OcrWord[]): OcrWord[] {
  const [first] = label;
  const last = label[label.length - 1];
  const height = Math.max(...label.map((w) => w.y1 - w.y0));
  const nextColumn = rightOf(words, last)[0]?.x0 ?? Infinity;
  const below = words
    .filter((w) => w.y0 > first.y0 + height / 2 && middle(w) - middle(first) <= height * 3.5 && w.x0 >= first.x0 - height / 2 && w.x0 < nextColumn - height / 2)
    .sort((a, b) => a.y0 - b.y0);
  return below.filter((w) => sameLine(w, below[0])).sort((a, b) => a.x0 - b.x0);
}

/** null quando a imagem não é a tela "Booking Details" do PASS (menos de 3 dos 4 rótulos). */
export function parsePassScreen(words: OcrWord[], today: string): PassFields | null {
  const fields = Object.keys(LABELS) as PassField[];
  const labels = fields.map((f) => findLabel(words, LABELS[f]));
  if (labels.filter(Boolean).length < 3) return null;
  const read = (field: PassField) => {
    const label = labels[fields.indexOf(field)];
    const value = label ? valueUnder(words, label) : [];
    return value.length === 0 || value.some((w) => w.confidence < MIN_CONFIDENCE) ? null : value.map((w) => w.text).join(" ");
  };
  const name = (text: string | null) => (text && NAME.test(text) ? text : null);
  const pass = read("passId");
  const typed = read("dateOfBirth");
  const day = typed && /^\d{2}\/\d{2}\/\d{4}$/.test(typed) ? parseDay(typed) : null;
  return {
    firstName: name(read("firstName")),
    lastName: name(read("lastName")),
    passId: pass && /^\d+$/.test(pass) ? pass : null,
    dateOfBirth: day && day >= "1900-01-01" && day <= today ? day : null,
  };
}
