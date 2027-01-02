/** Procedures: vídeos, apostilas e guias. O banco já entrega só o que a conta pode ver. */
import { matchesText } from "@/lib/filters";

export type Audience = "porter" | "manager" | "owner";
export type Lang = "en" | "pt" | "pl";
export type Procedure = {
  id: string; code: string; audience: Audience; language: Lang; kind: "video" | "image" | "gif" | "document";
  position: number; extra: boolean; title: string; moment: string; subtitle: string; steps: string[]; reminders: string[];
  path: string; seconds: number | null; bytes: number;
};
export type LessonGroup = { moment: string; items: Procedure[] };

const AUDIENCES: Audience[] = ["porter", "manager", "owner"];
const LANGS: Lang[] = ["en", "pt", "pl"];
/** Cada idioma com o próprio nome, para quem só lê esse idioma. */
export const LANGUAGE_NAME: Record<Lang, string> = { en: "English", pt: "Português", pl: "Polski" };

const byPosition = (a: Procedure, b: Procedure) => Number(a.extra) - Number(b.extra) || a.position - b.position;
const isDocument = (i: Procedure) => i.kind === "document";

export const audiences = (items: Procedure[]): Audience[] => AUDIENCES.filter((a) => items.some((i) => i.audience === a));

/** Idiomas do material escrito; as aulas são só em inglês. */
export const languages = (items: Procedure[], audience: Audience): Lang[] => LANGS.filter((l) => items.some((i) => isDocument(i) && i.audience === audience && i.language === l));

export const documents = (items: Procedure[], audience: Audience, lang: Lang): Procedure[] =>
  items.filter((i) => isDocument(i) && i.audience === audience && i.language === lang).sort(byPosition);

/** Aulas por momento do turno, na ordem; as extras no fim. */
export function lessons(items: Procedure[], audience: Audience, query: string): LessonGroup[] {
  const groups: LessonGroup[] = [];
  for (const i of items.filter((i) => i.kind === "video" && i.audience === audience).sort(byPosition)) {
    if (!matchesText([i.title, i.moment, ...i.steps, ...i.reminders], query)) continue;
    const group = groups.find((g) => g.moment === i.moment);
    if (group) group.items.push(i); else groups.push({ moment: i.moment, items: [i] });
  }
  return groups;
}

export const clock = (seconds: number): string => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
