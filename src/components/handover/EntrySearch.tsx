import { useI18n } from "@/i18n";
import type { FilterDef, FilterValues } from "@/lib/filters";
import { REPORT_CODE_RE, normalizeReportCode } from "@/lib/reportCode";
import { FilterBar } from "../FilterBar";
import { DateInput } from "@/components/DateInput";

/** Busca dos registros: um código de report inteiro abre o report; qualquer outro texto procura nos registros. O resto fica em Filter. */
export function EntrySearch({ defs, values, onChange, onClear, count, day, onDay, onCode, codeError }: {
  defs: FilterDef[];
  values: FilterValues;
  onChange: (patch: FilterValues) => void;
  onClear: () => void;
  count?: number;
  day: string;
  onDay: (day: string) => void;
  onCode: (code: string) => void;
  codeError: string | null;
}) {
  const { t } = useI18n();
  return (
    <div className="entry-search">
      <FilterBar defs={defs} values={values} onClear={onClear} count={count} moreLabel={t("handover.filter")}
        extra={<DateInput value={day} onChange={(v) => v && onDay(v)} aria-label={t("handover.date")} />}
        onChange={(patch) => {
          onChange(patch);
          if (patch.q && REPORT_CODE_RE.test(normalizeReportCode(patch.q))) onCode(patch.q);
        }} />
      {codeError && <p className="small-text warn-text" role="alert">{codeError}</p>}
    </div>
  );
}
