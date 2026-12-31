import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { useLodgeState } from "@/lib/activeLodge";
import { supabase } from "@/lib/supabase";
import type { Shift } from "@/lib/time";
import { SeenReviewDialog } from "./seen/SeenReviewDialog";

const CHECK_EVERY_MS = 30_000;
const SNOOZE_MS = 10 * 60_000;
const SHIFT_MS = 12 * 60 * 60_000;
const KEY = "seen.review";

type Pending = { operational_day: string; shift: Shift };
type Open = Pending & { lodgeId: string; key: string };

const readSnooze = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
};
const writeSnooze = (v: Record<string, number>) => {
  try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento: só não lembra o adiamento */ }
};

/**
 * Às 18:30 e às 06:30 abre sozinha a revisão do Seen do turno; o banco diz o que falta confirmar. Na conta da
 * casa ela volta a cada 10 minutos até alguém confirmar; a gestão pode deixar com o turno.
 */
export function SeenReviewPrompt() {
  const { t } = useI18n();
  const { canWriteLodge, isManagement } = useAuth();
  const [lodgeId] = useLodgeState();
  const [open, setOpen] = useState<Open | null>(null);
  const busy = useRef(false);
  const live = useRef({ canWriteLodge, open });
  live.current = { canWriteLodge, open };

  const check = useCallback(async () => {
    // Aberta, a janela só fecha por quem a usa: depois do Seen da noite ela ainda mostra os No Shows.
    if (!lodgeId || !live.current.canWriteLodge(lodgeId) || busy.current || live.current.open) return;
    busy.current = true;
    try {
      const { data } = await supabase.rpc("pending_seen_reviews", { p_lodge: lodgeId });
      const snoozed = readSnooze();
      const next = ((data ?? []) as Pending[])
        .map((p) => ({ ...p, lodgeId, key: `${lodgeId}:${p.operational_day}:${p.shift}` }))
        .find((p) => (snoozed[p.key] ?? 0) <= Date.now());
      if (next && !live.current.open) setOpen(next);
    } catch {
      /* sem rede: tenta de novo no próximo ciclo */
    } finally {
      busy.current = false;
    }
  }, [lodgeId]);

  useEffect(() => {
    void check();
    const id = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(id);
  }, [check]);

  if (!open) return null;
  return (
    <SeenReviewDialog
      key={open.key}
      lodgeId={open.lodgeId}
      day={open.operational_day}
      shift={open.shift}
      closeLabel={t(isManagement ? "seenReview.leave" : "seenReview.later")}
      onClose={() => { writeSnooze({ ...readSnooze(), [open.key]: Date.now() + (isManagement ? SHIFT_MS : SNOOZE_MS) }); setOpen(null); }}
      onDone={() => setOpen(null)}
    />
  );
}
