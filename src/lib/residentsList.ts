import type { BedOccupancy } from "./types";
import { summarise } from "./useOccupancy";

export type StayWarnings = { total: number; final: boolean };
/** Por estadia; null = não foi possível carregar (diferente de "ninguém tem Warning"). */
export type WarningMap = Map<string, StayWarnings> | null;
export type WarningFilter = "" | "any" | "final";
export type ResidentFilters = { lodge: string; term: string; room: string; warnings: WarningFilter };
export type OccupiedBed = BedOccupancy & { resident_id: string };

/** Minúsculas, sem acentos e sem espaços repetidos. */
export function plain(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** "Room 4" e "Apt 4" são o quarto exato; "4A" é a cama exata; "4" acha o quarto 4; o resto procura no nome e no PASS ID. */
export function residentMatches(b: BedOccupancy, term: string): boolean {
  const q = plain(term);
  if (!q) return true;
  const room = /^(room|apt|apartment) (\S+)$/.exec(q);
  if (room) return plain(b.room_code) === room[2] && (b.room_kind === "room") === (room[1] === "room");
  if (plain(b.bed_label) === q || plain(b.room_code) === q) return true;
  return plain(`${b.first_name ?? ""} ${b.last_name ?? ""}`).includes(q) || plain(b.pass_id).includes(q);
}

const isOccupied = (b: BedOccupancy): b is OccupiedBed => !!b.resident_id;
const warned = (w: Map<string, StayWarnings>, b: BedOccupancy) => (b.stay_id ? w.get(b.stay_id) : undefined);
/** final_warning vale para a pessoa: inclui um Final Warning ativo de estadia anterior ou da outra casa. */
const hasFinal = (w: Map<string, StayWarnings>, b: BedOccupancy) => !!warned(w, b)?.final || !!b.final_warning;
const hasAny = (w: Map<string, StayWarnings>, b: BedOccupancy) => !!warned(w, b) || !!b.final_warning;

export function filterResidents(beds: BedOccupancy[], f: ResidentFilters, w: WarningMap): OccupiedBed[] {
  return beds
    .filter(isOccupied)
    .filter((b) => !f.lodge || b.lodge_id === f.lodge)
    .filter((b) => !f.room || b.room_id === f.room)
    .filter((b) => !w || !f.warnings || (f.warnings === "final" ? hasFinal(w, b) : hasAny(w, b)))
    .filter((b) => residentMatches(b, f.term));
}

export function residentTotals(beds: BedOccupancy[], lodge: string, w: WarningMap): { current: number; free: number; withWarnings: number | null; final: number | null } {
  const here = beds.filter((b) => !lodge || b.lodge_id === lodge);
  const people = here.filter(isOccupied);
  return {
    current: people.length,
    free: summarise(here).free,
    withWarnings: w && people.filter((b) => hasAny(w, b)).length,
    final: w && people.filter((b) => hasFinal(w, b)).length,
  };
}
