import type { PickedMention } from "@/lib/mentions";

/** Texto do Handover ainda não gravado. Fica só nesta aba (sessionStorage), por conta e por casa. */
export type HandoverDraft = {
  body: string; picked: PickedMention[]; tags: string[]; coAuthors: string[]; filledBy: string | null;
  occurredAt: string | null; // null = ainda "agora"
  reason: string; shiftStaff: string | null; savedAt: string;
};

const PREFIX = "handover.draft.";
const mainKey = (account: string, lodgeId: string) => `${PREFIX}${account}.${lodgeId}`;
const offeredKey = (account: string, lodgeId: string) => `${mainKey(account, lodgeId)}.offered`;

const isText = (v: unknown): v is string => typeof v === "string";
const orNull = (v: unknown) => v === null || isText(v);
const texts = (v: unknown) => Array.isArray(v) && v.every(isText);
function isDraft(v: unknown): v is HandoverDraft {
  if (!v || typeof v !== "object") return false;
  const d = v as Record<string, unknown>;
  return isText(d.body) && isText(d.reason) && isText(d.savedAt) && orNull(d.filledBy) && orNull(d.shiftStaff) && texts(d.tags) && texts(d.coAuthors)
    && orNull(d.occurredAt) && (d.occurredAt === null || !Number.isNaN(Date.parse(d.occurredAt as string)))
    && Array.isArray(d.picked) && d.picked.every((p: Partial<PickedMention> | null) => !!p && isText(p.kind) && isText(p.label) && !!p.target && typeof p.target === "object");
}

function read(key: string): unknown {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}
/** false = o navegador não guardou (armazenamento bloqueado ou cheio). */
function write(key: string, value: unknown): boolean {
  try { sessionStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function remove(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* sem armazenamento, nada a apagar */ }
}

export function readDraft(account: string, lodgeId: string): HandoverDraft | null {
  const d = read(mainKey(account, lodgeId));
  return isDraft(d) ? d : null;
}
export const writeDraft = (account: string, lodgeId: string, d: HandoverDraft) => write(mainKey(account, lodgeId), d);
export const clearDraft = (account: string, lodgeId: string) => remove(mainKey(account, lodgeId));

/** Rascunhos à espera de uma decisão (Restore ou Discard): de outro turno, ou de um envio que não terminou. */
export function readOffered(account: string, lodgeId: string): HandoverDraft[] {
  const list = read(offeredKey(account, lodgeId));
  return Array.isArray(list) ? list.filter(isDraft) : [];
}
export function writeOffered(account: string, lodgeId: string, list: HandoverDraft[]): boolean {
  if (list.length) return write(offeredKey(account, lodgeId), list);
  remove(offeredKey(account, lodgeId));
  return true;
}
export const sameDraft = (a: HandoverDraft, b: HandoverDraft) => a.savedAt === b.savedAt && a.body === b.body;

let epoch = 0;
/** Muda a cada saída da conta: uma tela que ainda está fechando não regrava o que foi apagado. */
export const draftEpoch = () => epoch;
export function clearAllDrafts(): void {
  epoch++;
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k); } catch { /* sem armazenamento, nada a apagar */ }
}
