import { useCallback, useState } from "react";
import type { Dashboard, LodgeStats } from "@/components/HomeDashboard";
import type { PendingCounts } from "./pending";
import { supabase } from "./supabase";
import { useServerNow } from "./useRulerTicks";
import { operationalDay } from "./time";
import { useLatestRequest } from "./useLatestRequest";
import { useRefresh } from "./useRefresh";

/** Números de hoje de uma casa. Uma falha ao atualizar mantém os últimos e marca `failed`. */
export function useHouseStats(lodgeId: string): { stats: LodgeStats | null; maintenance: number | null; tasks: number | null; failed: boolean } {
  const day = operationalDay(useServerNow());
  const latest = useLatestRequest();
  const [state, setState] = useState<{ lodgeId: string; day: string; stats: LodgeStats; maintenance: number; tasks: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    const isLatest = latest();
    void (async () => {
      const [dash, counts] = await Promise.all([supabase.rpc("home_dashboard", { p_from: day, p_to: day }), supabase.rpc("pending_counts", { p_lodge: lodgeId })]);
      const stats = ((dash.data as Dashboard | null)?.lodges ?? []).find((l) => l.lodge_id === lodgeId);
      if (dash.error || counts.error || !stats || !counts.data) throw dash.error ?? counts.error ?? new Error("no_data");
      if (isLatest()) { setState({ lodgeId, day, stats, maintenance: (counts.data as PendingCounts).maintenance, tasks: (counts.data as PendingCounts).tasks }); setFailed(false); }
    })().catch(() => { if (isLatest()) setFailed(true); });
  }, [lodgeId, day, latest]);
  useRefresh(load);
  // Números de ontem não valem como os de hoje.
  const mine = state?.lodgeId === lodgeId && state.day === day ? state : null;
  return { stats: mine?.stats ?? null, maintenance: mine?.maintenance ?? null, tasks: mine?.tasks ?? null, failed };
}

/** Residentes e camas livres pela mesma regra da tela Residents: cama com cancelamento decidido já conta como livre. */
export function houseNumbers(s: LodgeStats): { residents: number; free: number } {
  return { residents: s.present ?? s.occupied, free: Math.max(0, s.beds_total - s.occupied - s.out_of_use) };
}
