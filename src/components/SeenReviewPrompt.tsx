import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { useLodgeState } from "@/lib/activeLodge";
import { reviewWindow, type ReviewWindow } from "@/lib/seenReview";
import { supabase } from "@/lib/supabase";
import { Dialog } from "./Dialog";

const CHECK_EVERY_MS = 30_000;
const SNOOZE_MS = 10 * 60_000;
const DONE_MS = 60 * 60_000;
const KEY = "seen.review";

type Row = { seen_day: boolean; seen_night: boolean };
type Open = { window: ReviewWindow; missing: number; key: string };

const readSnooze = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
};
const writeSnooze = (v: Record<string, number>) => {
  try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento: só não lembra o adiamento */ }
};

/**
 * Nos últimos 30 minutos de cada turno (18:30 e 06:30) abre sozinho a revisão do Seen: quantos residentes
 * ainda não foram vistos no turno e um atalho para a aba Seen do Check-In List. Quem não for visto no dia
 * alimenta a lista de No Shows.
 */
export function SeenReviewPrompt() {
  const { t } = useI18n();
  const { canWriteLodge, serverOffsetMs } = useAuth();
  const [lodgeId] = useLodgeState();
  const [open, setOpen] = useState<Open | null>(null);
  const busy = useRef(false);
  const live = useRef({ canWriteLodge, serverOffsetMs });
  live.current = { canWriteLodge, serverOffsetMs };

  const check = useCallback(async () => {
    if (!lodgeId || !live.current.canWriteLodge(lodgeId) || busy.current) return;
    const now = new Date(Date.now() + live.current.serverOffsetMs);
    const window = reviewWindow(now);
    if (!window) return setOpen(null);
    const key = `${lodgeId}:${window.day}:${window.shift}`;
    if ((readSnooze()[key] ?? 0) > now.getTime()) return setOpen(null);
    busy.current = true;
    try {
      const { data } = await supabase.rpc("seen_for_day", { p_lodge: lodgeId, p_day: window.day });
      const rows = (data ?? []) as Row[];
      const missing = rows.filter((r) => !(window.shift === "day" ? r.seen_day : r.seen_night)).length;
      setOpen(missing > 0 ? { window, missing, key } : null);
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
  const snooze = (ms: number) => {
    const s = readSnooze();
    s[open.key] = Date.now() + serverOffsetMs + ms;
    writeSnooze(s);
    setOpen(null);
  };
  const count = open.missing === 1 ? t("seenReview.one") : t("seenReview.many", { count: open.missing });
  return (
    <Dialog
      title={t("seenReview.title")}
      onClose={() => snooze(SNOOZE_MS)}
      footer={
        <>
          <button type="button" className="ghost" onClick={() => snooze(SNOOZE_MS)}>{t("seenReview.later")}</button>
          <Link className="button-link primary" to={`/sheet?view=seen&shift=${open.window.shift}`} onClick={() => snooze(DONE_MS)}>{t("seenReview.open")}</Link>
        </>
      }
    >
      <p>{t("seenReview.body", { shift: open.window.shift === "day" ? t("tasks.shiftDay") : t("tasks.shiftNight"), time: open.window.endsAtLabel, count })}</p>
      <p className="hint">{t("seenReview.hint")}</p>
    </Dialog>
  );
}
