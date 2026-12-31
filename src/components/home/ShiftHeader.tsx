import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { shiftOf } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import type { OnDutyPost } from "@/lib/useOnDuty";
import { useRefresh } from "@/lib/useRefresh";
import { useStaffNames } from "@/lib/useStaffList";

/** Título da Home da casa: o turno, o horário e quem está de serviço (turno aberto no Handover; sem ele, a escala). */
export function ShiftHeader({ lodgeId, now, duty, preview }: { lodgeId: string; now: Date; duty: { posts: OnDutyPost[]; loading: boolean; failed?: boolean }; preview: boolean }) {
  const { t } = useI18n();
  const names = useStaffNames();
  const latest = useLatestRequest();
  const [open, setOpen] = useState<{ lodgeId: string; staffId: string | null } | null>(null); // null = ainda não se sabe
  const [shiftFailed, setShiftFailed] = useState(false);
  const load = useCallback(() => {
    const isLatest = latest();
    void (async () => {
      const { data, error } = await supabase.from("handover_shifts").select("staff_id").eq("function", "office").eq("lodge_id", lodgeId).is("closed_at", null).limit(1);
      if (!isLatest()) return;
      setShiftFailed(!!error);
      setOpen(error ? null : { lodgeId, staffId: ((data ?? []) as { staff_id: string }[])[0]?.staff_id ?? null });
    })().catch(() => { if (isLatest()) { setShiftFailed(true); setOpen(null); } });
  }, [lodgeId, latest]);
  useRefresh(load);

  const shift = open?.lodgeId === lodgeId ? open : null;
  const rostered = (fn: OnDutyPost["function"], lodge?: string) => {
    const post = duty.posts.find((p) => p.function === fn && (!lodge || p.lodge_id === lodge));
    return post ? staffName(post.staff) : duty.loading ? t("app.loading") : t(duty.failed || (fn === "office" && shiftFailed) ? "today.dutyUnknown" : "today.nobody");
  };
  const office = (shift?.staffId && names.get(shift.staffId)) || rostered("office", lodgeId);
  const night = shiftOf(now) === "night";
  return (
    <header className="page-title shift-header">
      <div>
        <h1>{t(night ? "today.shiftNight" : "today.shiftDay")}</h1>
        <p className="shift-meta">
          <span>{night ? "19:00 – 07:00" : "07:00 – 19:00"}</span>
          <span className="shift-who">{t("home.onDuty")} · {office}</span>
          <span>{t("post.float")} · {rostered("float")}</span>
        </p>
      </div>
      {!preview && shift && !shift.staffId && <Link className="button-link primary" to="/handover">{t("handover.openShift")}</Link>}
    </header>
  );
}
