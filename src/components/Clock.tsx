import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { formatShortDate, formatTime } from "@/lib/time";

/** Relógio do topo: data e hora de Dublin, 24 h, sem segundos.
 *  Usa a hora do servidor (diferença medida ao entrar), não a do computador (B56). */
export function Clock({ offsetMs = 0 }: { offsetMs?: number }) {
  const { locale } = useI18n();
  const [now, setNow] = useState(() => new Date(Date.now() + offsetMs));

  useEffect(() => {
    const tick = () => setNow(new Date(Date.now() + offsetMs));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [offsetMs]);

  return (
    <div className="clock" aria-live="off">
      <span className="clock-date">{formatShortDate(now, locale)}</span>
      <span className="clock-time">{formatTime(now, locale)}</span>
    </div>
  );
}
