import { useCallback, useEffect, useRef, useState } from "react";
import { clearDraft, draftEpoch, readDraft, readOffered, sameDraft, writeDraft, writeOffered, type HandoverDraft } from "@/lib/handoverDraft";

const WAIT_MS = 400;
export type DraftContent = Omit<HandoverDraft, "shiftStaff" | "savedAt">;

// Envios em andamento nesta página: o texto continua guardado, mas não é oferecido enquanto não se sabe se foi gravado.
const sending = new Set<string>();
const CHANGED = "handover-drafts";

/**
 * Guarda o que está sendo escrito no Handover e decide o que volta para o campo.
 * `shift`: quem está no turno aberto desta casa (null = ninguém, undefined = ainda não se sabe).
 */
export function useHandoverDraft({ account, lodgeId, shift, content, fill, keepAuthor }: {
  account: string; lodgeId: string; shift: string | null | undefined; content: DraftContent; fill: (d: DraftContent | null) => void; keepAuthor: (id: string) => void;
}) {
  const visible = useCallback(() => readOffered(account, lodgeId).filter((d) => !sending.has(d.savedAt)), [account, lodgeId]);
  const [offered, setOffered] = useState(visible);
  const [status, setStatus] = useState<"none" | "saved" | "blocked">("none");
  const [epoch] = useState(draftEpoch);
  const owner = useRef<string | null>(null); // de quem é o texto que está no campo
  const settled = useRef(false); // já se decidiu o que fazer com o rascunho encontrado ao abrir
  const busy = useRef(false);
  const recovered = useRef(false); // o texto do campo veio de um rascunho
  const mounted = useRef(true);
  const pending = useRef(false);
  const text = JSON.stringify(content);
  const last = useRef(text);
  const latest = useRef(content);
  latest.current = content;
  const fillRef = useRef(fill);
  fillRef.current = fill;

  const stamp = (d: DraftContent): HandoverDraft => ({ ...d, shiftStaff: owner.current, savedAt: new Date().toISOString() });
  /** Troca a lista guardada; se o navegador não guarda, ela vale ao menos enquanto a tela estiver aberta. */
  const offer = useCallback((change: (list: HandoverDraft[]) => HandoverDraft[]) => {
    if (epoch !== draftEpoch()) return;
    const ok = writeOffered(account, lodgeId, change(readOffered(account, lodgeId)));
    if (ok) window.dispatchEvent(new Event(CHANGED));
    else setOffered((l) => change(l));
  }, [account, lodgeId, epoch]);

  const save = useCallback(() => {
    pending.current = false;
    if (busy.current || epoch !== draftEpoch()) return;
    const d = latest.current;
    last.current = JSON.stringify(d);
    const empty = !d.body.trim();
    if (!settled.current) {
      if (empty) return; // nada foi escrito: o rascunho guardado continua à espera
      const found = readDraft(account, lodgeId);
      settled.current = true;
      if (found) offer((l) => [...l, found]);
    }
    if (empty) { clearDraft(account, lodgeId); setStatus("none"); }
    else setStatus(writeDraft(account, lodgeId, stamp(d)) ? "saved" : "blocked");
  }, [account, lodgeId, epoch, offer]);

  /** Volta ao campo com a hora em que foi escrito: "agora" era a de quem escreveu, não a de quem restaura. */
  const back = (d: HandoverDraft): DraftContent => ({ ...d, occurredAt: d.occurredAt ?? d.savedAt });
  /** Põe um rascunho (ou nada) no campo e guarda isso já. */
  const put = useCallback((d: DraftContent | null) => {
    recovered.current = !!d;
    fillRef.current(d);
    if (d) setStatus(writeDraft(account, lodgeId, stamp(d)) ? "saved" : "blocked");
    else { clearDraft(account, lodgeId); setStatus("none"); }
  }, [account, lodgeId]);

  useEffect(() => {
    if (text === last.current) return;
    pending.current = true;
    const id = window.setTimeout(save, WAIT_MS);
    return () => window.clearTimeout(id);
  }, [text, save]);

  // Sair da tela ou recarregar antes dos 400 ms também guarda.
  useEffect(() => {
    mounted.current = true;
    const flush = () => { if (pending.current) save(); };
    const refresh = () => setOffered(visible());
    window.addEventListener("pagehide", flush);
    window.addEventListener(CHANGED, refresh);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", flush);
      window.removeEventListener(CHANGED, refresh);
      flush();
    };
  }, [save, visible]);

  useEffect(() => {
    if (shift === undefined) return;
    const written = !!latest.current.body.trim();
    if (!settled.current) {
      settled.current = true;
      owner.current = shift;
      const found = readDraft(account, lodgeId);
      if (!found) return;
      if (!written && found.shiftStaff === shift) { recovered.current = true; fillRef.current(back(found)); setStatus("saved"); return; }
      clearDraft(account, lodgeId);
      offer((l) => [...l, found]);
      return;
    }
    if (shift === null || shift === owner.current) return; // turno fechado: quem escrevia ainda pode terminar
    const before = owner.current;
    // Outra pessoa assumiu com a tela aberta: o texto da anterior não pode sair no nome dela.
    if (before && written && !busy.current) { const d = stamp(latest.current); offer((l) => [...l, d]); put(null); }
    else if (before && !written) fillRef.current(null); // autor e colegas eram da pessoa anterior
    owner.current = shift;
  }, [shift, account, lodgeId, offer, put]);

  function restore() {
    const d = offered[0];
    if (!d) return;
    const mine = latest.current.body.trim() ? stamp(latest.current) : null;
    offer((l) => [...l.filter((x) => !sameDraft(x, d)), ...(mine ? [mine] : [])]);
    put({ ...back(d), filledBy: d.filledBy ?? d.shiftStaff }); // a autoria continua de quem escreveu
  }
  const drop = () => { const d = offered[0]; if (d) offer((l) => l.filter((x) => !sameDraft(x, d))); };

  /** Envio: o texto fica guardado até o servidor responder. A função devolvida recebe se deu certo. */
  function send(author: string | null) {
    const d = stamp(latest.current);
    const by = owner.current;
    busy.current = true;
    sending.add(d.savedAt);
    clearDraft(account, lodgeId);
    offer((l) => [...l, d]);
    return (ok: boolean) => {
      sending.delete(d.savedAt);
      busy.current = false;
      if (!ok && mounted.current && by && owner.current !== by) {
        // O turno passou para outra pessoa durante o envio: o texto espera por uma decisão, não sai no nome dela.
        const now = { ...stamp(latest.current), shiftStaff: by };
        offer((l) => [...l.filter((x) => !sameDraft(x, d)), now]);
        put(null);
        return;
      }
      if (ok || mounted.current) offer((l) => l.filter((x) => !sameDraft(x, d)));
      else window.dispatchEvent(new Event(CHANGED));
      if (!ok && mounted.current) save();
      if (ok && mounted.current) {
        const next = recovered.current ? null : author; // o autor de um rascunho não passa para a próxima anotação
        put(null);
        if (next) keepAuthor(next);
      }
    };
  }

  return { offered, status, restore, drop, discard: () => put(null), send };
}
