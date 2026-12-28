import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export type RowMenuItem = { key: string; label: string; onSelect: () => void; danger?: boolean };

/** Menu "···": setas, Enter e Esc; o foco volta ao botão. Fica fora da tabela para não ser cortado por ela. */
export function RowMenu({ label, items, text }: { label: string; items: RowMenuItem[]; text?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const b = button.current.getBoundingClientRect(), m = menu.current.getBoundingClientRect();
    const below = b.bottom + 4 + m.height <= window.innerHeight;
    setPos({ top: below ? b.bottom + 4 : Math.max(8, b.top - 4 - m.height), left: Math.max(8, Math.min(b.right - m.width, window.innerWidth - m.width - 8)) });
    menu.current.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    const shut = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", shut, true);
    window.addEventListener("resize", shut);
    return () => { document.removeEventListener("pointerdown", outside); window.removeEventListener("scroll", shut, true); window.removeEventListener("resize", shut); };
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  function onKeyDown(e: KeyboardEvent) {
    const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") setOpen(false);
  }

  return (
    // O clique no menu (mesmo no portal) não pode abrir o perfil pela linha.
    <span className="row-menu" onClick={(e) => e.stopPropagation()}>
      <button ref={button} type="button" className={text ? "" : "icon-btn"} aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
        {text}<MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={menu} className="row-menu-pop" role="menu" aria-label={label} style={pos} onKeyDown={onKeyDown}>
          {items.map((i) => (
            <button key={i.key} type="button" role="menuitem" tabIndex={-1} className={`row-menu-item${i.danger ? " is-danger" : ""}`} onClick={() => { close(); i.onSelect(); }}>{i.label}</button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
