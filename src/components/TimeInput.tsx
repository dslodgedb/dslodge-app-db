import { useId } from "react";
import { useI18n } from "@/i18n";
import { parseTime } from "@/lib/time";
import { useTypedValue } from "./useTypedValue";

/** Hora de 24 h (HH:MM), seja qual for o idioma do navegador. */
export function TimeInput({ value, onChange, required, id, disabled, "aria-label": label }: {
  value: string; onChange: (v: string) => void; required?: boolean; id?: string; disabled?: boolean; "aria-label"?: string;
}) {
  const { t } = useI18n();
  const errorId = useId();
  const { field, error } = useTypedValue({
    value, onChange, show: (v) => parseTime(v) ?? v, read: parseTime, wrong: t("app.useTime"),
    mask: (x) => x.replace(/:{2,}/g, ":").replace(/^(\d{2})$/, "$1:"),
  });
  return (
    <span className="time-input">
      <input {...field} id={id} aria-label={label} aria-describedby={error ? errorId : undefined} placeholder="HH:MM" maxLength={8} required={required} disabled={disabled} />
      {error && <small id={errorId} className="field-error" role="alert">{error}</small>}
    </span>
  );
}
