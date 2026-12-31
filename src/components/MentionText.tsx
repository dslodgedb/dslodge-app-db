import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { mentionRanges, type MentionKind, type MentionRow } from "@/lib/mentions";
import { reportHref } from "@/lib/reportCode";
import { MentionChips } from "./MentionChips";

const KIND_CLASS: Record<MentionKind, string> = { "@": "is-person", "#": "is-place", "!": "is-report" };
export const mentionKind = (m: MentionRow): MentionKind => (m.resident_id || m.staff_id ? "@" : m.ref_entry_id ? "!" : "#");
const hrefOf = (m: MentionRow): string | null =>
  m.resident_id ? `/residents/${m.resident_id}` : m.room_id ? `/beds?room=${m.room_id}` : m.bed_id ? `/beds?bed=${m.bed_id}` : m.ref_entry_id ? reportHref(m.label ?? "") : null;

/** Texto de um registro com os vínculos destacados onde foram escritos. O vínculo que não está no texto vira chip; no anulado, todos. */
export function MentionText({ body, mentions, nameOf, voided = false }: { body: string; mentions: MentionRow[]; nameOf: (id: string) => string; voided?: boolean }) {
  const ranges = voided ? [] : mentionRanges(body, mentions.map((m) => ({ kind: mentionKind(m), label: m.label ?? nameOf((m.resident_id ?? m.staff_id)!) })));
  const parts: ReactNode[] = [];
  let at = 0;
  for (const r of ranges) {
    const text = body.slice(r.start, r.end), className = `mention-hl ${KIND_CLASS[r.kind]}`, href = hrefOf(mentions[r.index]);
    parts.push(<Fragment key={r.start}>{body.slice(at, r.start)}{href ? <Link className={className} to={href}>{text}</Link> : <span className={className}>{text}</span>}</Fragment>);
    at = r.end;
  }
  const inText = new Set(ranges.map((r) => r.index));
  return (
    <>
      <p className="timeline-text">{parts}{body.slice(at)}</p>
      <MentionChips mentions={mentions.filter((_, i) => !inText.has(i))} nameOf={nameOf} />
    </>
  );
}

/** Camada atrás do campo de texto: o mesmo texto, só com a cor de fundo dos vínculos. */
export function MentionLayer({ text, picked }: { text: string; picked: { kind: MentionKind; label: string | null }[] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const r of mentionRanges(text, picked)) {
    parts.push(<Fragment key={r.start}>{text.slice(at, r.start)}<mark className={KIND_CLASS[r.kind]}>{text.slice(r.start, r.end)}</mark></Fragment>);
    at = r.end;
  }
  return <>{parts}{text.slice(at)}{"\n"}</>;
}
