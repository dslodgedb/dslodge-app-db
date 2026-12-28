/**
 * Texto do Notice Board com formatação simples. Guardado no mesmo campo de texto: "[b red]trecho[/]".
 * Só existem os estilos desta lista (nada de HTML), então um aviso nunca injeta conteúdo na página.
 */
export const COLORS = ["red", "orange", "green", "blue"] as const;
export const MARKS = ["yellow", "red", "green"] as const;
export interface NoticeStyle { b?: true; big?: true; color?: (typeof COLORS)[number]; mark?: (typeof MARKS)[number] }
export interface NoticeRun { text: string; style: NoticeStyle }

const TOKEN = `(?:b|big|${COLORS.join("|")}|(?:${MARKS.join("|")})-mark)`;
const TAG = `\\[(?:/|${TOKEN}(?: ${TOKEN})*)\\]`;

function styleOf(tokens: string[]): NoticeStyle {
  const s: NoticeStyle = {};
  for (const t of tokens) {
    if (t === "b" || t === "big") s[t] = true;
    else if (t.endsWith("-mark")) s.mark = t.slice(0, -5) as NoticeStyle["mark"];
    else s.color = t as NoticeStyle["color"];
  }
  return s;
}
const tokensOf = (s: NoticeStyle) => [s.b && "b", s.big && "big", s.color, s.mark && `${s.mark}-mark`].filter(Boolean).join(" ");

function merge(runs: NoticeRun[]): NoticeRun[] {
  const out: NoticeRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out[out.length - 1];
    if (last && tokensOf(last.style) === tokensOf(r.style)) last.text += r.text;
    else out.push({ text: r.text, style: styleOf(tokensOf(r.style).split(" ").filter(Boolean)) });
  }
  return out;
}

export function parseNotice(body: string): NoticeRun[] {
  const re = new RegExp(`(\\\\*)(${TAG})`, "g");
  const runs: NoticeRun[] = [];
  let style: NoticeStyle = {}, at = 0;
  for (const m of body.matchAll(re)) {
    runs.push({ text: body.slice(at, m.index), style });
    at = m.index! + m[0].length;
    // Barras antes da marca: 2 viram 1; ímpar = a marca é texto digitado pela pessoa.
    runs.push({ text: "\\".repeat(Math.floor(m[1].length / 2)), style });
    if (m[1].length % 2) runs.push({ text: m[2], style });
    else style = m[2] === "[/]" ? {} : styleOf(m[2].slice(1, -1).split(" "));
  }
  runs.push({ text: body.slice(at), style });
  return merge(runs);
}

export function serializeNotice(runs: NoticeRun[]): string {
  const literal = new RegExp(`(\\\\*)(${TAG})`, "g");
  return merge(runs).map((r) => {
    const k = tokensOf(r.style);
    const text = r.text.replace(literal, (_, bars: string, tag: string) => `${bars}${bars}\\${tag}`);
    return { k, text };
  }).map(({ k, text }, i, all) => {
    // Barras no fim do trecho ficam coladas na próxima marca nossa: dobra para não virar "escape".
    const beforeTag = k !== "" || (all[i + 1]?.k ?? "") !== "";
    const safe = beforeTag ? text.replace(/\\+$/, (b) => b + b) : text;
    return k ? `[${k}]${safe}[/]` : safe;
  }).join("");
}

export const plainNotice = (body: string) => parseNotice(body).map((r) => r.text).join("");

/** Aplica (ou desfaz, se o trecho todo já tem) um estilo entre duas posições do texto. */
export function applyStyle(runs: NoticeRun[], from: number, to: number, kind: "b" | "big" | "color" | "mark" | "clear", value?: string): NoticeRun[] {
  const parts: (NoticeRun & { hit: boolean })[] = [];
  let pos = 0;
  for (const r of runs) {
    const a = Math.min(Math.max(from - pos, 0), r.text.length), b = Math.min(Math.max(to - pos, 0), r.text.length);
    parts.push({ text: r.text.slice(0, a), style: r.style, hit: false }, { text: r.text.slice(a, b), style: r.style, hit: true }, { text: r.text.slice(b), style: r.style, hit: false });
    pos += r.text.length;
  }
  const hits = parts.filter((p) => p.hit && p.text);
  const want = kind === "b" || kind === "big" ? true : value;
  const all = kind !== "clear" && hits.length > 0 && hits.every((p) => p.style[kind] === want);
  return merge(parts.map((p) => {
    if (!p.hit) return p;
    if (kind === "clear") return { text: p.text, style: {} };
    const style: NoticeStyle = { ...p.style };
    delete style[kind];
    if (!all) {
      if (kind === "color") delete style.mark;
      if (kind === "mark") delete style.color;
      Object.assign(style, { [kind]: want });
    }
    return { text: p.text, style };
  }));
}

/** Troca o trecho por um texto novo, com o estilo do caractere anterior. */
export function spliceText(runs: NoticeRun[], from: number, to: number, insert: string): NoticeRun[] {
  let style: NoticeStyle = runs[0]?.style ?? {}, pos = 0;
  const before: NoticeRun[] = [], after: NoticeRun[] = [];
  for (const r of runs) {
    if (pos < from) style = r.style;
    before.push({ text: r.text.slice(0, Math.max(0, from - pos)), style: r.style });
    after.push({ text: r.text.slice(Math.max(0, to - pos)), style: r.style });
    pos += r.text.length;
  }
  return merge([...before, { text: insert, style }, ...after]);
}

/** Classes de um trecho (cores definidas no CSS, para os dois temas). */
export const noticeClass = (s: NoticeStyle) => [s.b && "nt-b", s.big && "nt-big", s.color && `nt-${s.color}`, s.mark && `nt-mark-${s.mark}`].filter(Boolean).join(" ");

export const TITLE_MAX = 80;
/** A primeira linha de um aviso com mais de uma linha é o título (até 80 letras). Fica no mesmo texto, sem campo novo no banco. */
export function splitNotice(body: string): { title: NoticeRun[]; text: NoticeRun[] } {
  const runs = parseNotice(body);
  const title: NoticeRun[] = [];
  for (let i = 0; i < runs.length; i++) {
    const cut = runs[i].text.indexOf("\n");
    if (cut < 0) { title.push(runs[i]); continue; }
    if (cut > 0) title.push({ ...runs[i], text: runs[i].text.slice(0, cut) });
    const text = merge([{ ...runs[i], text: runs[i].text.slice(cut + 1) }, ...runs.slice(i + 1)]);
    const line = title.map((r) => r.text).join("");
    if (line.trim() && line.length <= TITLE_MAX && text.some((r) => r.text.trim())) return { title, text };
    break;
  }
  return { title: [], text: runs };
}
export const joinNotice = (title: string, body: string) => (title.trim() ? serializeNotice([{ text: `${title.trim()}\n`, style: {} }, ...parseNotice(body)]) : body);
