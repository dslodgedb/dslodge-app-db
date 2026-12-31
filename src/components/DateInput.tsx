import { CalendarDays } from "lucide-react";
import { useId, useRef } from "react";
import { useI18n } from "@/i18n";
import { parseDay } from "@/lib/time";
import { useTypedValue } from "./useTypedValue";

export const dayText = (iso: string) => iso.split("-").reverse().join("/");

/** Data sempre DD/MM/YYYY, seja qual for o idioma do navegador. `value` e `onChange` usam YYYY-MM-DD, como o campo nativo. */
export function DateInput({ value, onChange, min, max, required, id, disabled, autoFocus, "aria-label": label }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; required?: boolean; id?: string; disabled?: boolean; autoFocus?: boolean; "aria-label"?: string;
}) {
  const { t } = useI18n();
  const native = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const { field, error, pick } = useTypedValue({
    value, onChange, show: dayText, read: parseDay, wrong: t("app.useDate"),
    mask: (x) => x.replace(/\/{2,}/g, "/").replace(/^(\d{2}|\d{1,2}\/\d{2})$/, "$1/"),
    check: (v) => (min && v < min ? t("app.dateMin", { date: dayText(min) }) : max && v > max ? t("app.dateMax", { date: dayText(max) }) : null),
  });
  const open = () => { try { native.current?.showPicker(); } catch { /* sem calendário neste navegador: digita-se */ } };
  return (
    <span className="date-input">
      <input {...field} id={id} aria-label={label} aria-describedby={error ? errorId : undefined} placeholder="DD/MM/YYYY" maxLength={10} required={required} disabled={disabled} autoFocus={autoFocus}
        onKeyDown={(e) => { field.onKeyDown(e); if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); open(); } }} />
      {/* Fora da leitura de tela e do Tab: a data se digita; com o teclado, Alt + seta para baixo abre o calendário. */}
      <button type="button" className="date-open" tabIndex={-1} aria-hidden="true" title={t("app.openCalendar")} disabled={disabled} onClick={open}><CalendarDays size={16} /></button>
      <input ref={native} className="date-native" type="date" tabIndex={-1} aria-hidden="true" value={value} min={min} max={max} disabled={disabled} onChange={(e) => pick(e.target.value)} />
      {error && <small id={errorId} className="field-error" role="alert">{error}</small>}
    </span>
  );
}
