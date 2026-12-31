import { useI18n, type MessageKey } from "@/i18n";
import { DateTimeInput } from "./DateTimeInput";

/** Data e hora sempre digitadas e mostradas no horário de Dublin. Vazio = agora (hora do servidor). */
export function DateTimeField({
  label,
  value,
  onChange,
}: {
  label: MessageKey;
  value: Date | null;
  onChange: (value: Date | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="field">
      <span>{t(label)}</span>
      <div className="inline">
        <label className="inline-check">
          <input type="checkbox" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : new Date())} />
          {t("residents.admittedNow")}
        </label>
        {value !== null && (
          <DateTimeInput aria-label={t(label)} value={value} onChange={(d) => d && onChange(d) /* pela metade não é "agora": fica a última hora válida */} required />
        )}
      </div>
    </div>
  );
}
