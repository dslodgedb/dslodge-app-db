import type { WarningType } from "@/components/WarningDialog";
import type { StayStatus } from "./types";
import { civilDay } from "./time";

/** Uma cama ocupada. Várias camas ligadas por transfer_from_stay_id formam uma estadia só. */
export type BedStay = {
  id: string; lodge_id: string; bed_label: string; admitted_at: string; ended_at: string | null; status: StayStatus;
  end_reason: "out" | "transfer" | null; out_reason: string | null; transfer_from_stay_id: string | null;
};
export type Episode<S extends BedStay = BedStay> = { id: string; since: string; bedSince: string; endedAt: string | null; current: boolean; beds: S[] };
export type ProfileEntry = { id: string; kind: string; body: string; occurred_at: string; status: string; lodge_id: string; report_code: string | null };
export type ProfileWarning = { id: string; type: WarningType; note: string | null; issued_at: string; active: boolean; stay_id: string; handover_entry_id: string | null };

const time = (iso: string) => new Date(iso).getTime();

/** Junta as camas em estadias, a mais nova primeiro (e, dentro dela, a cama mais nova primeiro). */
export function groupStays<S extends BedStay>(stays: S[]): Episode<S>[] {
  const byId = new Map(stays.map((s) => [s.id, s]));
  const continued = new Set(stays.map((s) => s.transfer_from_stay_id).filter(Boolean));
  return stays
    .filter((s) => !continued.has(s.id))
    .map((last) => {
      const beds: S[] = [];
      for (let s: S | undefined = last; s && !beds.includes(s); s = s.transfer_from_stay_id ? byId.get(s.transfer_from_stay_id) : undefined) beds.push(s);
      return { id: last.id, since: beds[beds.length - 1].admitted_at, bedSince: last.admitted_at, endedAt: last.ended_at, current: last.status !== "ended", beds };
    })
    .sort((a, b) => Number(b.current) - Number(a.current) || time(b.bedSince) - time(a.bedSince));
}

/** Dias civis de Dublin entre os dois instantes. */
export function lengthOfStay(since: string, until: string): number {
  const day = (iso: string) => Date.parse(`${civilDay(new Date(iso))}T00:00:00Z`) / 86_400_000;
  return Math.max(0, day(until) - day(since));
}

export type TimelineItem = {
  key: string; at: string; type: "handover" | "warning" | "admitted" | "bed" | "ended";
  text: string; code: string | null; entryId: string | null;
  warningType?: WarningType; bed?: string; voided?: boolean;
};

/**
 * Junta Handover, Warnings e estadias do mais recente ao mais antigo. O Warning que já tem o próprio registro no Handover
 * aparece uma vez; o que foi ligado a uma nota comum aparece ao lado dela. Enquanto houver páginas por carregar, corta no registro mais antigo: antes dele a lista estaria incompleta.
 */
export function buildTimeline(i: { entries: ProfileEntry[]; warnings: ProfileWarning[]; episodes: Episode[]; hasMore: boolean }): TimelineItem[] {
  const ownEntry = new Set(i.entries.filter((e) => e.kind === "warning").map((e) => e.id));
  const typeOf = new Map(i.warnings.map((w) => [w.handover_entry_id, w.type]));
  const items: TimelineItem[] = [
    ...i.entries.map((e): TimelineItem => ({ key: `e-${e.id}`, at: e.occurred_at, type: e.kind === "warning" ? "warning" : "handover", text: e.body, code: e.report_code, entryId: e.id, voided: e.status === "voided", warningType: e.kind === "warning" ? typeOf.get(e.id) : undefined })),
    ...i.warnings.filter((w) => !w.handover_entry_id || !ownEntry.has(w.handover_entry_id))
      .map((w): TimelineItem => ({ key: `w-${w.id}`, at: w.issued_at, type: "warning", text: w.note ?? "", code: null, entryId: null, warningType: w.type })),
    ...i.episodes.flatMap((ep) => [
      ...(ep.endedAt ? [{ key: `x-${ep.id}`, at: ep.endedAt, type: "ended" as const, text: ep.beds[0].out_reason ?? "", code: null, entryId: null, bed: ep.beds[0].bed_label }] : []),
      ...ep.beds.map((b, n): TimelineItem => ({ key: `b-${b.id}`, at: b.admitted_at, type: n === ep.beds.length - 1 ? "admitted" : "bed", text: "", code: null, entryId: null, bed: b.bed_label })),
    ]),
  ];
  const oldest = i.hasMore && i.entries.length ? Math.min(...i.entries.map((e) => time(e.occurred_at))) : -Infinity;
  return items.filter((x) => time(x.at) >= oldest).sort((a, b) => time(b.at) - time(a.at));
}
