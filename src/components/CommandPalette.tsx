import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, type LucideIcon } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { Dialog } from "./Dialog";

export type PaletteItem = { to: string; label: MessageKey; icon: LucideIcon };

/** Filtra por trecho do nome (sem acento e sem diferenciar maiúsculas). */
export function filterItems<T extends { text: string }>(items: T[], q: string): T[] {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const n = norm(q.trim());
  return n ? items.filter((i) => norm(i.text).includes(n)) : items;
}

/** Busca rápida de telas (Ctrl/⌘ + K): digite, use ↑ ↓ e Enter. */
export function CommandPalette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = useMemo(() => filterItems(items.map((it) => ({ ...it, text: t(it.label) })), q), [items, q, t]);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const go = (to: string) => { onClose(); navigate(to); };
  return (
    <Dialog title={t("nav.search")} onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Search size={16} aria-hidden="true" />
          <input ref={ref} value={q} placeholder={t("nav.searchPlaceholder")} aria-label={t("nav.search")} role="combobox" aria-expanded="true" aria-controls="palette-list"
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, list.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
              else if (e.key === "Enter" && list[i]) { e.preventDefault(); go(list[i].to); }
            }} />
        </label>
        <ul className="palette-list" id="palette-list" role="listbox">
          {list.map((it, k) => (
            <li key={it.to} role="option" aria-selected={k === i} className={k === i ? "is-active" : ""} onMouseEnter={() => setI(k)} onClick={() => go(it.to)}>
              <it.icon size={16} strokeWidth={1.8} aria-hidden="true" /> {it.text}
            </li>
          ))}
          {list.length === 0 && <li className="palette-empty">{t("nav.searchEmpty")}</li>}
        </ul>
      </div>
    </Dialog>
  );
}
