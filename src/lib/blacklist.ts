import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatCivilDate } from "@/lib/time";

/** Bloqueio ativo (6 meses sem voltar). Só o servidor decide o que está ativo: a tela apenas mostra. */
export type BlacklistRow = {
  id: string;
  resident_id: string;
  lodge_id: string;
  entry_id: string;
  report_code: string | null;
  reason: string;
  starts_at: string;
  valid_until: string;
};

export async function fetchBlacklist(resident?: string | null): Promise<BlacklistRow[]> {
  const { data, error } = await supabase.rpc("active_blacklist", resident ? { p_resident: resident } : {});
  if (error) return [];
  return (data ?? []) as BlacklistRow[];
}

/** Bloqueios ativos de um residente (vazio se não houver, ou enquanto carrega). */
export function useResidentBlacklist(resident: string | null | undefined, refreshKey?: unknown): BlacklistRow[] {
  const [rows, setRows] = useState<BlacklistRow[]>([]);
  useEffect(() => {
    let alive = true;
    if (!resident) { setRows([]); return; }
    void fetchBlacklist(resident).then((r) => { if (alive) setRows(r); });
    return () => { alive = false; };
  }, [resident, refreshKey]);
  return rows;
}

/** "2027-06-04T10:00:00Z" → "04/06/2027". */
export const blacklistDate = (iso: string, locale: string) => formatCivilDate(iso.slice(0, 10), locale);
