import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { Tabs } from "./Tabs";

export type CheckInView = "sheet" | "seen";

/** Aba ativa do Check-In List: ?view=seen abre o Seen (Day/Night); qualquer outro valor é a folha de checks. */
export function useCheckInView(): [CheckInView, (v: CheckInView) => void] {
  const [params, setParams] = useSearchParams();
  const view: CheckInView = params.get("view") === "seen" ? "seen" : "sheet";
  const set = (v: CheckInView) => {
    const next = new URLSearchParams(params);
    if (v === "seen") next.set("view", "seen");
    else { next.delete("view"); next.delete("shift"); }
    setParams(next, { replace: true });
  };
  return [view, set];
}

export function CheckInViews({ view, onChange }: { view: CheckInView; onChange: (v: CheckInView) => void }) {
  const { t } = useI18n();
  return (
    <Tabs
      label={t("sheet.views")}
      value={view}
      onChange={(v) => onChange(v as CheckInView)}
      items={[{ value: "sheet", label: t("sheet.viewCheckIn") }, { value: "seen", label: t("sheet.viewSeen") }]}
    />
  );
}
