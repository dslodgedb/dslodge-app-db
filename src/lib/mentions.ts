// Menções no texto do Handover: @ pessoa, # quarto ou cama, ! report.
export type MentionKind = "@" | "#" | "!";
export type MentionTarget = { resident_id: string } | { staff_id: string } | { room_id: string } | { bed_id: string } | { ref_entry_id: string };
export type PickedMention = { kind: MentionKind; label: string; target: MentionTarget };
/** Linha gravada. O servidor escreve o rótulo de quarto, cama e report; o de pessoas é null. */
export type MentionRow = {
  resident_id: string | null; staff_id: string | null; room_id: string | null; bed_id: string | null; ref_entry_id: string | null; label: string | null;
};

// Só valem no início do texto ou depois de espaço, quebra de linha ou "(". "!" espera um caractere: "Careful !" é pontuação.
const TRIGGERS: [MentionKind, RegExp][] = [
  ["@", /(?:^|[\s(])@([\p{L}\p{N}'-]{0,30})$/u],
  ["#", /(?:^|[\s(])#((?:(?:Room|Apt|Apartment) )?[\p{L}\p{N}-]{0,20})$/iu],
  ["!", /(?:^|[\s(])!([\p{L}\p{N}]{1,12})$/u],
];

/** O que está sendo procurado no cursor, ou null se o menu não deve abrir. */
export function mentionTrigger(text: string, caret: number): { kind: MentionKind; query: string; start: number } | null {
  const before = text.slice(0, caret);
  for (const [kind, re] of TRIGGERS) {
    const m = re.exec(before);
    if (m) return { kind, query: m[1], start: caret - m[1].length - 1 };
  }
  return null;
}

/** Troca o que foi digitado pelo rótulo escolhido. Devolve o texto e a nova posição do cursor. */
export function insertMention(text: string, caret: number, at: { kind: MentionKind; start: number }, label: string): { text: string; caret: number } {
  const inserted = `${at.kind}${label} `;
  return { text: text.slice(0, at.start) + inserted + text.slice(caret), caret: at.start + inserted.length };
}

/** Posições do rótulo inteiro: "#1A" não está em "#1AB", nem "@Ann" em "@Ann-Marie". */
function positions(text: string, needle: string): number[] {
  const found: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    if (!/^-?[\p{L}\p{N}]/u.test(text.slice(i + needle.length))) found.push(i);
  }
  return found;
}

export type MentionRange = { start: number; end: number; kind: MentionKind; index: number };

/** Onde cada vínculo está escrito, na ordem do texto. O rótulo mais longo ganha o lugar; `index` aponta para a lista recebida. */
export function mentionRanges(text: string, picked: { kind: MentionKind; label: string | null }[]): MentionRange[] {
  const byNeedle = new Map<string, number[]>();
  picked.forEach((p, i) => { if (p.label) byNeedle.set(p.kind + p.label, [...(byNeedle.get(p.kind + p.label) ?? []), i]); });
  const found: MentionRange[] = [];
  for (const [needle, owners] of [...byNeedle].sort((a, b) => b[0].length - a[0].length)) {
    let n = 0; // pessoas de mesmo nome: uma por ocorrência; as que sobram são da última
    for (const start of positions(text, needle)) {
      const end = start + needle.length;
      if (/[\p{L}\p{N}]$/u.test(text.slice(0, start)) || found.some((r) => start < r.end && end > r.start)) continue; // e-mail, ou parte de um rótulo maior
      found.push({ start, end, kind: needle[0] as MentionKind, index: owners[Math.min(n++, owners.length - 1)] });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export function hasMention(text: string, kind: MentionKind, label: string): boolean {
  return positions(text, kind + label).length > 0;
}

/** Vínculos que continuam no texto. Rótulo desconhecido (ex.: ex-residente) é mantido. */
export function keptTargets(picked: (Omit<PickedMention, "label"> & { label: string | null })[], text: string): MentionTarget[] {
  // Do rótulo mais longo para o mais curto: "@Rafa Silva" não conta como "@Rafa".
  const needles = [...new Set(picked.flatMap((p) => (p.label === null ? [] : [p.kind + p.label])))].sort((a, b) => b.length - a.length);
  const present = new Set<string>();
  let rest = text;
  for (const needle of needles) {
    for (const i of positions(rest, needle)) {
      present.add(needle);
      rest = rest.slice(0, i) + "\u0000".repeat(needle.length) + rest.slice(i + needle.length);
    }
  }
  return picked.filter((p) => p.label === null || present.has(p.kind + p.label)).map((p) => p.target);
}

/** Rótulo do quarto no texto, igual ao que o servidor grava. */
export function placeLabel(kind: "room" | "apartment", code: string): string {
  return `${kind === "apartment" ? "Apt" : "Room"} ${code}`;
}
