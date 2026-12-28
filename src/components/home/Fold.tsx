import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const read = (id: string): string | null => { try { return window.localStorage.getItem(`home.fold.${id}`); } catch { return null; } };

/** Bloco que abre e fecha e lembra a escolha neste aparelho. O resumo continua à vista; fechado, o conteúdo nem carrega. */
export function Fold({ id, title, summary, defaultOpen = false, children }: { id: string; title: string; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(() => { const v = read(id); return v === null ? defaultOpen : v === "1"; });
  const body = useId();
  const toggle = () => {
    setOpen(!open);
    try { window.localStorage.setItem(`home.fold.${id}`, open ? "0" : "1"); } catch { /* armazenamento indisponível */ }
  };
  return (
    <section className={`home-fold${open ? " is-open" : ""}`}>
      <h2><button type="button" className="fold-toggle" aria-expanded={open} aria-controls={body} onClick={toggle}>{title}<ChevronDown size={18} aria-hidden="true" /></button></h2>
      {summary && <p className="fold-summary">{summary}</p>}
      <div id={body} hidden={!open}>{open && children}</div>
    </section>
  );
}
