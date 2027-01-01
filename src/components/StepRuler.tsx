import { Link } from "react-router-dom";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { AlertTriangle, Check, Circle, CircleDot, CircleHelp, Clock } from "lucide-react";

export type StepState = "done" | "next" | "current" | "late" | "upcoming" | "unknown";
export type Step = { key: string; label: string; kicker?: string; state: StepState; stateLabel: string; hint?: string; link?: { to: string; label: string } };

const ICONS = { done: Check, next: Clock, current: CircleDot, late: AlertTriangle, upcoming: Circle, unknown: CircleHelp };

/** Régua de passos. Sem `onChange` é só leitura; com `onChange`, cada passo é uma aba (setas trocam). O estado tem ícone e texto, nunca só cor. `pills`: tudo numa linha, com link no que pede ação. `cards`: um cartão por passo, com a hora em destaque. */
export function StepRuler({ label, steps, value, onChange, pills = false, cards = false }: { pills?: boolean; cards?: boolean; label: string; steps: Step[]; value?: string; onChange?: (key: string) => void }) {
  const row = useRef<HTMLElement | null>(null);
  const current = onChange ? value : steps.find((s) => s.state === "current" || s.state === "next")?.key;

  // No celular a faixa rola de lado: traz o passo atual para a vista, sem mexer na página.
  useLayoutEffect(() => {
    const list = row.current, el = list?.querySelector<HTMLElement>("[data-current]");
    if (list && el) list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
  }, [current, steps.length]);

  const body = (s: Step) => {
    const Icon = ICONS[s.state];
    return (
      <>
        <span className="step-dot" aria-hidden="true"><Icon size={14} /></span>
        <span className="step-label">{s.label}</span>
        <span className="step-state">{s.stateLabel}</span>
        {s.hint && <span className="step-hint">{s.hint}</span>}
      </>
    );
  };

  // Os espaços entre as partes são lidos pelo leitor de tela; na grade do cartão eles não aparecem.
  const card = (s: Step) => {
    const Icon = ICONS[s.state];
    return (
      <>
        <span className="step-label">{s.kicker && <span className="step-kicker">{s.kicker} </span>}<span className="step-time">{s.label}</span></span>{" "}
        <span className="step-state"><Icon size={14} aria-hidden="true" />{s.stateLabel}</span>{" "}
        {s.hint && <span className="step-hint">{s.hint}</span>}
      </>
    );
  };

  const pill = (s: Step) => {
    const text = (
      <>
        {s.state === "done" && <Check size={14} aria-hidden="true" />}
        {s.state === "late" && <AlertTriangle size={14} aria-hidden="true" />}
        <span className="step-label">{s.label}</span>
        <span className={s.link ? undefined : "sr-only"}> {s.stateLabel}</span>
        {s.hint && <span className="step-hint"> {s.hint}</span>}
      </>
    );
    return s.link ? <Link to={s.link.to}>{text}<span className="sr-only">. {s.link.label}</span></Link> : <span>{text}</span>;
  };

  if (!onChange) {
    return (
      <ol className={pills ? "step-pills" : "step-ruler"} aria-label={label} ref={(el) => { row.current = el; }}>
        {steps.map((s) => (
          <li key={s.key} className={`step is-${s.state}`} aria-current={s.key === current ? "step" : undefined} data-current={s.key === current || undefined}>{pills ? pill(s) : body(s)}</li>
        ))}
      </ol>
    );
  }
  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const to = (i + (e.key === "ArrowRight" ? 1 : -1) + steps.length) % steps.length;
    onChange(steps[to].key);
    row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  const stop = Math.max(0, steps.findIndex((s) => s.key === value));
  return (
    <div className={cards ? "step-cards" : "step-ruler is-selectable"} role="tablist" aria-label={label} ref={(el) => { row.current = el; }}>
      {steps.map((s, i) => (
        <button key={s.key} type="button" role="tab" className={`step is-${s.state}`} aria-selected={s.key === value} tabIndex={i === stop ? 0 : -1}
          data-current={s.key === current || undefined} onClick={() => onChange(s.key)} onKeyDown={(e) => move(e, i)}>{cards ? card(s) : body(s)}</button>
      ))}
    </div>
  );
}
