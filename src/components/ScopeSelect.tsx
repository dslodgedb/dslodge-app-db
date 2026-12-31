import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { houseOf, useActiveLodge } from "@/lib/activeLodge";

/** Casa ativa no topo. Só a gestão escolhe; os demais veem o nome parado. Fora da Home, trocar a casa não muda a visão da Home. */
export function ScopeSelect() {
  const { t } = useI18n();
  const { lodges, isManagement } = useAuth();
  const { activeId, setActiveId, scope, setScope, lodge } = useActiveLodge();
  const navigate = useNavigate();
  const home = useLocation().pathname === "/";
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!isManagement || lodges.length < 2) return <span className="house-chip topbar-house"><span className="house-dot" aria-hidden="true" />{lodge?.name}</span>;

  const options = [{ id: "all", name: t("home.management"), house: "" }, ...lodges.map((l) => ({ id: l.id, name: l.name, house: houseOf(l) }))];
  const value = home ? scope : activeId;
  const current = options.find((o) => o.id === value) ?? options[0];
  const close = () => { setOpen(false); button.current?.focus(); };
  const pick = (id: string) => {
    close();
    if (id === "all") { setScope("all"); if (!home) navigate("/"); }
    else if (home) setScope(id);
    else setActiveId(id);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...(list.current?.children ?? [])] as HTMLElement[];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => items[(n + items.length) % items.length]?.focus();
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Escape") close();
    else if (e.key === "Enter" || e.key === " ") { if (at >= 0) pick(options[at].id); }
    else return;
    e.preventDefault();
  };
  return (
    <span className="scope-select" ref={box}>
      <button ref={button} type="button" className="scope-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${t("nav.activeHouse")}: ${current.name}`} onClick={() => setOpen((o) => !o)}>
        {current.house && <span className="house-dot" aria-hidden="true" />}
        <span className="scope-name">{current.name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul ref={list} className="scope-pop" role="listbox" aria-label={t("nav.activeHouse")} onKeyDown={onKeyDown}>
          {options.map((o) => (
            <li key={o.id} role="option" tabIndex={-1} aria-selected={o.id === current.id} onClick={() => pick(o.id)}>
              {o.name}{o.id === current.id && <Check size={16} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
