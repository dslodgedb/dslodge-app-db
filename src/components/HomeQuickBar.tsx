import { useState } from "react";
import { Link } from "react-router-dom";
import { BedDouble, ClipboardCheck, Eye, NotebookPen, Search, Users, Wrench } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";

/** Saudação conforme a hora (manhã até 12h, tarde até 18h, depois noite). */
export function greetingKey(hour: number): "today.greetMorning" | "today.greetAfternoon" | "today.greetEvening" {
  return hour < 12 ? "today.greetMorning" : hour < 18 ? "today.greetAfternoon" : "today.greetEvening";
}

/** Abertura da Home: saudação e busca rápida (abre a busca de telas). */
export function HomeQuickBar({ name, hour }: { name: string; hour: number }) {
  const { t } = useI18n();
  const first = name.split(" ")[0] || name;
  return (
    <div className="quickbar">
      <h2 className="quickbar-greet">{t(greetingKey(hour), { name: first })}</h2>
      <button type="button" className="quickbar-search" onClick={() => window.dispatchEvent(new Event("ds:palette"))}>
        <Search size={16} aria-hidden="true" />
        <span>{t("today.quickSearch")}</span>
        <kbd>Ctrl K</kbd>
      </button>
    </div>
  );
}

const ACTIONS: { to: string; label: MessageKey; icon: typeof Eye }[] = [
  { to: "/handover", label: "home.quickNewHandover", icon: NotebookPen },
  { to: "/sheet", label: "today.quickSheet", icon: ClipboardCheck },
  { to: "/sheet?view=seen", label: "today.quickSeen", icon: Eye },
  { to: "/residents", label: "today.quickAdmit", icon: Users },
  { to: "/beds", label: "home.quickBedMap", icon: BedDouble },
  { to: "/maintenance", label: "home.quickMaintenance", icon: Wrench },
];
const ALWAYS = 3;

/** Atalhos do plantão. No celular ficam os três primeiros e o botão More. */
export function QuickActions() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="home-quick">
      <h2>{t("today.quickActions")}</h2>
      <nav className={`quickbar-actions${open ? " is-open" : ""}`} aria-label={t("today.quickActions")}>
        {ACTIONS.map(({ to, label, icon: Icon }, i) => (
          <Link key={to} to={to} className={`pill-action${i >= ALWAYS ? " is-extra" : ""}`}><Icon size={15} aria-hidden="true" />{t(label)}</Link>
        ))}
        <button type="button" className="pill-action pill-more" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "home.quickLess" : "home.quickMore")}</button>
      </nav>
    </section>
  );
}
