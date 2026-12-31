import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut } from "lucide-react";
import { useI18n } from "@/i18n";
import { LegalLinks } from "@/legal/Legal";
import { initials } from "./StaffPicker";

/** Menu da conta (topo): avatar com as iniciais; abre um cartão com nome, função e Sign out. */
export function UserMenu({ name, role, onSignOut }: { name: string; role: string; onSignOut: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${initials(name)}, ${t("nav.account")}`} onClick={() => setOpen((o) => !o)}>
        <span className="avatar" aria-hidden="true">{initials(name)}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="user-menu-pop" role="menu">
          <div className="user-menu-who"><strong>{name}</strong><span className="muted">{role}</span></div>
          <LegalLinks />
          <button type="button" role="menuitem" className="user-menu-out" onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" /> {t("auth.signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
