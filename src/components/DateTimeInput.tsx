import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n";
import { fromDublinInputValue, toDublinInputValue } from "@/lib/time";
import { DateInput } from "./DateInput";
import { TimeInput } from "./TimeInput";

type Common = { required?: boolean; id?: string; "aria-label"?: string };

/** Data e hora juntas, no formato "YYYY-MM-DDTHH:MM". Meio valor não é valor: a tela recebe "". */
export function DayTimeInput({ value, onChange, required, id, "aria-label": label }: Common & { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const [day, setDay] = useState(value.slice(0, 10));
  const [time, setTime] = useState(value.slice(11, 16));
  const known = useRef(value);
  useEffect(() => {
    if (value === known.current) return;
    known.current = value;
    setDay(value.slice(0, 10));
    setTime(value.slice(11, 16));
  }, [value]);
  const put = (d: string, h: string) => {
    setDay(d);
    setTime(h);
    const v = d && h ? `${d}T${h}` : "";
    if (v === known.current) return;
    known.current = v;
    onChange(v);
  };
  return (
    <span className="day-time">
      <DateInput id={id} aria-label={label} required={required || !!time} value={day} onChange={(d) => put(d, time)} />
      <TimeInput aria-label={label ? t("app.timeOf", { label }) : t("app.time")} required={required || !!day} value={time} onChange={(h) => put(day, h)} />
    </span>
  );
}

/** Campo de data e hora sempre no horário de Dublin. */
export function DateTimeInput({ value, onChange, ...rest }: Common & { value: Date | null; onChange: (d: Date | null) => void }) {
  return <DayTimeInput {...rest} value={value ? toDublinInputValue(value) : ""} onChange={(v) => onChange(fromDublinInputValue(v))} />;
}
