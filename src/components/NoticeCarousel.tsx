import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/i18n";

const SWIPE = 40; // px
const MAX_DOTS = 10;

/** Depois de uma atualização: o mesmo aviso; se saiu, o vizinho mais próximo que ainda existe. */
function keep<T extends { id: string }>(id: string | undefined, before: T[], after: T[]): string | undefined {
  const has = (x?: T) => !!x && after.some((a) => a.id === x.id);
  const at = before.findIndex((x) => x.id === id);
  if (at < 0) return after[0]?.id;
  return (has(before[at]) ? before[at] : before.slice(at).find(has) ?? before.slice(0, at).reverse().find(has) ?? after[0])?.id;
}

/** Um aviso por vez. Lembra qual aviso está aberto (não a posição) e nunca troca sozinho. */
export function NoticeCarousel<T extends { id: string }>({ items, render, label }: { items: T[]; render: (item: T) => ReactNode; label: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ id: string | undefined; items: T[] }>({ id: items[0]?.id, items });
  const start = useRef<{ x: number; y: number } | null>(null);
  let id = state.id;
  if (items !== state.items) {
    id = keep(state.id, state.items, items);
    setState({ id, items });
  }
  const at = Math.max(0, items.findIndex((x) => x.id === id));
  const n = items.length;
  if (n === 0) return null;
  const go = (to: number) => setState({ id: items[(to + n) % n].id, items });
  const onKeyDown = (e: KeyboardEvent) => {
    if (n < 2 || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    e.preventDefault();
    go(at + (e.key === "ArrowRight" ? 1 : -1));
  };
  const onDown = (e: PointerEvent) => { start.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from || n < 2) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) go(at + (dx < 0 ? 1 : -1));
  };

  return (
    <div className={`notice-carousel${n > 1 ? " has-many" : ""}`} role="group" aria-label={label} tabIndex={n > 1 ? 0 : undefined} onKeyDown={onKeyDown}>
      <div className="notice-slide" key={items[at].id} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { start.current = null; }}>{render(items[at])}</div>
      {n > 1 && (
        <>
          <button type="button" className="notice-arrow is-prev" aria-label={t("notices.previous")} onClick={() => go(at - 1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <button type="button" className="notice-arrow is-next" aria-label={t("notices.next")} onClick={() => go(at + 1)}><ChevronRight size={20} aria-hidden="true" /></button>
          <div className="notice-nav">
            {n <= MAX_DOTS && (
              <span className="notice-dots">
                {items.map((x, i) => (
                  <button key={x.id} type="button" className="notice-dot" aria-label={t("notices.goTo", { n: i + 1, total: n })} aria-current={i === at || undefined} onClick={() => go(i)} />
                ))}
              </span>
            )}
            <span className="notice-counter" aria-live="polite">{t("notices.position", { n: at + 1, total: n })}</span>
          </div>
        </>
      )}
    </div>
  );
}
