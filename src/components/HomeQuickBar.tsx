import { Link } from "react-router-dom";
import { ClipboardCheck, Eye, NotebookPen, Search, Users } from "lucide-react";
import { useI18n } from "@/i18n";

/** Saudação conforme a hora (manhã até 12h, tarde até 18h, depois noite). */
export function greetingKey(hour: number): "today.greetMorning" | "today.greetAfternoon" | "today.greetEvening" {
  return hour < 12 ? "today.greetMorning" : hour < 18 ? "today.greetAfternoon" : "today.greetEvening";
}

/** Abertura da Home: saudação, busca rápida (abre a busca de telas) e atalhos das ações mais usadas. */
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
      <nav className="quickbar-actions" aria-label={t("today.quickActions")}>
        <Link to="/handover" className="pill-action"><NotebookPen size={15} aria-hidden="true" />{t("today.quickHandover")}</Link>
        <Link to="/sheet" className="pill-action"><ClipboardCheck size={15} aria-hidden="true" />{t("today.quickSheet")}</Link>
        <Link to="/sheet?view=seen" className="pill-action"><Eye size={15} aria-hidden="true" />{t("today.quickSeen")}</Link>
        <Link to="/residents" className="pill-action"><Users size={15} aria-hidden="true" />{t("today.quickAdmit")}</Link>
      </nav>
    </div>
  );
}
