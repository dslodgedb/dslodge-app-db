import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type TabStatus = "idle" | "progress" | "done" | "danger";
export type TabItem = { value: string; label: ReactNode; hint?: ReactNode; status?: TabStatus; statusLabel?: string };

/** Abas com indicador deslizante (docs/DESIGN.md). Setas ←/→ trocam de aba. */
export function Tabs({
  items,
  value,
  onChange,
  label,
  size = "md",
  variant = "segmented",
}: {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  size?: "md" | "sm";
  /** Sublinhada: seções de uma página, sem a caixa em volta. */
  variant?: "segmented" | "underline";
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  /** Marca no elemento se há abas escondidas antes/depois (a faixa rola em telas estreitas). */
  const updateMore = () => {
    const list = listRef.current;
    if (!list) return;
    const hiddenStart = list.scrollLeft > 2;
    const hiddenEnd = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
    const more = hiddenStart && hiddenEnd ? "both" : hiddenEnd ? "end" : hiddenStart ? "start" : "";
    if (more) list.setAttribute("data-more", more);
    else list.removeAttribute("data-more");
  };

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
      if (active) {
        setIndicator({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
        // Em telas estreitas a faixa rola: mantém a aba escolhida à vista, só na horizontal e só dentro da faixa.
        const left = active.offsetLeft, right = left + active.offsetWidth;
        if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 8);
        else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 8;
      }
      updateMore();
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [value, items.length]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (index + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    onChange(items[next].value);
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div ref={listRef} className={`tabs tabs-${size}${variant === "underline" ? " is-underline" : ""}`} role="tablist" aria-label={label} onScroll={updateMore}>
      <span
        className="tabs-indicator"
        aria-hidden="true"
        style={{ transform: `translateX(${indicator.left}px)`, width: indicator.width, opacity: indicator.ready ? 1 : 0 }}
      />
      {items.map((item, i) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          tabIndex={item.value === value ? 0 : -1}
          className="tab"
          onClick={() => onChange(item.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
          title={item.statusLabel}
        >
          {item.status && <span className={`status-dot is-${item.status}`} aria-hidden="true" />}
          <span>{item.label}</span>
          {item.statusLabel && <span className="sr-only">{item.statusLabel}</span>}
          {item.hint && <span className="tab-hint">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}
