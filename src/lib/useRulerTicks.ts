import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { supabase } from "./supabase";
import { rulerTicks, type RulerTick } from "./shiftRuler";
import { operationalDay } from "./time";
import { useLatestRequest } from "./useLatestRequest";
import { useRefresh } from "./useRefresh";

export type RulerRow = { lodgeId: string; name: string; ticks: RulerTick[] };
type Raw = { key: string; day: string; rounds: string[]; byLodge: { checks: string[]; launched: string[]; recorded: string[] }[] };
type Res<T> = { data: T | null; error: unknown };

/** Agora no relógio do servidor, atualizado a cada minuto. */
export function useServerNow(): Date {
  const { serverOffsetMs = 0 } = useAuth();
  const [now, setNow] = useState(() => new Date(Date.now() + serverOffsetMs));
  useEffect(() => {
    const tick = () => setNow(new Date(Date.now() + serverOffsetMs));
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);
  return now;
}

/** Check-Ins e Welfare Checks do dia operacional de cada casa. O estado acompanha o relógio; os registros são relidos a cada 2 minutos. */
export function useRulerTicks(lodgeIds: string[]): { rows: RulerRow[] | null; error: boolean; day: string; now: Date } {
  const { lodges } = useAuth();
  const now = useServerNow();
  const day = operationalDay(now);
  const key = lodgeIds.join(",");
  const latest = useLatestRequest();
  const [raw, setRaw] = useState<Raw | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    const isLatest = latest();
    const ids = key ? key.split(",") : [];
    const ok = <T,>(r: Res<T>): T => { if (r.error) throw r.error; return (r.data ?? []) as T; };
    void (async () => {
      const [rounds, ...perLodge] = await Promise.all([
        supabase.rpc("round_slots"),
        ...ids.map((id) =>
          Promise.all([
            supabase.rpc("check_slots", { p_lodge: id, p_day: day }),
            supabase.from("room_check_runs").select("slot, status").eq("lodge_id", id).eq("operational_day", day),
            supabase.from("handover_entries").select("round_slot").eq("lodge_id", id).eq("operational_day", day).eq("kind", "round"),
          ]),
        ),
      ]);
      const next: Raw = {
        key, day, rounds: ok(rounds as Res<string[]>),
        byLodge: (perLodge as unknown as [Res<string[]>, Res<{ slot: string; status: string }[]>, Res<{ round_slot: string }[]>][]).map(([slots, runs, entries]) => ({
          checks: ok(slots),
          launched: ok(runs).filter((r) => r.status === "launched").map((r) => r.slot),
          recorded: ok(entries).map((e) => e.round_slot),
        })),
      };
      if (isLatest()) { setRaw(next); setError(false); }
    })().catch(() => { if (isLatest()) setError(true); });
  }, [key, day, latest]);
  useRefresh(load);

  // Dados de outro dia ou de outra casa não valem: melhor carregar de novo do que mostrar horário errado.
  const rows = useMemo(() => {
    if (!raw || raw.key !== key || raw.day !== day) return null;
    return (key ? key.split(",") : []).map((id, i) => ({
      lodgeId: id,
      name: lodges.find((l) => l.id === id)?.short_name ?? "",
      ticks: rulerTicks({ day, now, checkSlots: raw.byLodge[i].checks, launchedChecks: raw.byLodge[i].launched, roundSlots: raw.rounds, recordedRounds: raw.byLodge[i].recorded }),
    }));
  }, [raw, key, day, now, lodges]);
  return { rows, error, day, now };
}
