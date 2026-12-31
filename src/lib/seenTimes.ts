import { supabase } from "@/lib/supabase";
import { operationalDayBounds, shiftOf } from "@/lib/time";

export type LastSeen = { source: "check" | "manual" | "check-in" | "dinner"; at: string };
const embedded = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * Última vez que cada residente foi visto, por turno ("residente|day"). As mesmas quatro provas do banco
 * (resident_evidence), que conta a origem mas não devolve a hora. Falha de leitura: a tela mostra só a origem.
 */
export async function lastSeenTimes(lodgeId: string, day: string): Promise<Map<string, LastSeen>> {
  const { start, end } = operationalDayBounds(day);
  const [from, to] = [start.toISOString(), end.toISOString()];
  const [checks, manual, arrivals, dinners] = await Promise.all([
    supabase.from("room_check_marks").select("resident_id, run:room_check_runs!inner(slot, checked_at, operational_day, lodge_id)").eq("result", "seen").eq("run.operational_day", day).eq("run.lodge_id", lodgeId),
    supabase.from("sightings").select("resident_id, seen_at").eq("lodge_id", lodgeId).gte("seen_at", from).lt("seen_at", to),
    supabase.from("stays").select("resident_id, admitted_at").eq("lodge_id", lodgeId).gte("admitted_at", from).lt("admitted_at", to),
    supabase.from("dinner_marks").select("resident_id, marked_at, service:dinner_services!inner(operational_day, lodge_id)").eq("served", true).eq("service.operational_day", day).eq("service.lodge_id", lodgeId),
  ]);
  const last = new Map<string, LastSeen>();
  const add = (resident: string, shift: "day" | "night", source: LastSeen["source"], at: string) => {
    const key = `${resident}|${shift}`;
    const known = last.get(key);
    if (!known || Date.parse(at) > Date.parse(known.at)) last.set(key, { source, at });
  };
  type Run = { slot: string; checked_at: string };
  for (const m of (checks.data ?? []) as unknown as { resident_id: string; run: Run | Run[] | null }[]) {
    const run = embedded(m.run);
    if (run) add(m.resident_id, run.slot >= "07:00" && run.slot < "19:00" ? "day" : "night", "check", run.checked_at);
  }
  for (const s of (manual.data ?? []) as { resident_id: string; seen_at: string }[]) add(s.resident_id, shiftOf(new Date(s.seen_at)), "manual", s.seen_at);
  for (const s of (arrivals.data ?? []) as { resident_id: string; admitted_at: string }[]) add(s.resident_id, shiftOf(new Date(s.admitted_at)), "check-in", s.admitted_at);
  for (const d of (dinners.data ?? []) as { resident_id: string; marked_at: string }[]) add(d.resident_id, "night", "dinner", d.marked_at);
  return last;
}
