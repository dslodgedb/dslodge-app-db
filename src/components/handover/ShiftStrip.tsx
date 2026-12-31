import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { formatTime } from "@/lib/time";
import { staffName } from "@/lib/types";
import { onDutyFor, useOnDuty } from "@/lib/useOnDuty";
import { useStaffList } from "@/lib/useStaffList";
import { DateTimeInput } from "../DateTimeInput";
import { Dialog, DialogCancel } from "../Dialog";
import { useToast } from "../Toast";
import { FILLER_ROLES } from "./entries";

type OpenShift = { id: string; staff_id: string; opened_at: string };

/** Turno do Livro Ata (revisão 25/11): abertura com quem assume, encerramento passando o serviço. */
export function ShiftBar({ lodgeId, onChange, fn = "office" }: { lodgeId: string; onChange: (staffId: string | null) => void; fn?: "office" | "float" }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const staffList = useStaffList();
  const { posts } = useOnDuty();
  const [shift, setShift] = useState<OpenShift | null | undefined>(undefined);
  const [who, setWho] = useState("");
  const [closing, setClosing] = useState(false);
  const [handTo, setHandTo] = useState("");
  // Revisão 5: horário real de início e de término (padrão: agora).
  const [startAt, setStartAt] = useState<Date | null>(() => new Date());
  const [endAt, setEndAt] = useState<Date | null>(() => new Date());
  const [note, setNote] = useState("");
  const fillers = staffList.filter((s) => FILLER_ROLES.includes(s.role));
  const rostered = (fn === "float" ? posts.find((p) => p.function === "float") : onDutyFor(posts, lodgeId))?.staff_id ?? "";
  const nameOf = (id: string) => staffName(staffList.find((s) => s.id === id)) || "—";

  const load = useCallback(async () => {
    // Office: um por casa. Float: um só, para as duas casas.
    const q = supabase.from("handover_shifts").select("id, staff_id, opened_at").eq("function", fn).is("closed_at", null);
    const { data } = await (fn === "float" ? q : q.eq("lodge_id", lodgeId)).limit(1);
    const open = ((data ?? []) as OpenShift[])[0] ?? null;
    setShift(open);
    onChange(open?.staff_id ?? null);
  }, [lodgeId, onChange, fn]);
  useEffect(() => void load(), [load]);

  async function open() {
    setStartAt((d) => d ?? new Date());
    const { error } = await supabase.rpc("open_handover_shift", { p_lodge: lodgeId, p_staff: who || rostered, p_function: fn, p_at: (startAt ?? new Date()).toISOString() });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t("handover.shiftOpened"));
    setStartAt(new Date());
    void load();
  }
  async function close() {
    if (!shift) return;
    const { error } = await supabase.rpc("close_handover_shift", { p_shift: shift.id, p_handed_to: handTo || null, p_note: note, p_at: (endAt ?? new Date()).toISOString() });
    if (error) return toast.error(t(errorKey(error)));
    setClosing(false);
    setNote("");
    setHandTo("");
    toast.success(handTo ? t("handover.shiftHandedOver", { name: nameOf(handTo) }) : t("handover.shiftClosed"));
    void load();
  }

  if (shift === undefined) return null;
  return (
    <div className={`shift-bar${shift ? " is-open" : ""}${fn === "float" ? " is-float" : ""}`} aria-label={fn === "float" ? t("handover.floatShift") : t("handover.officeShift")}>
      <span className="shift-fn mono">{fn === "float" ? "Float" : "Office"}</span>
      {shift ? (
        <>
          <span className="shift-dot" aria-hidden="true" />
          <span><strong>{t(fn === "float" ? "handover.floatShiftOf" : "handover.shiftOf", { name: nameOf(shift.staff_id) })}</strong> <span className="mono muted">{t("today.since", { time: formatTime(shift.opened_at, locale) })}</span></span>
          <button className={fn === "float" ? "" : "primary"} onClick={() => { setEndAt(new Date()); setClosing(true); }}>{fn === "float" ? t("handover.closeFloat") : t("handover.closeShift")}</button>
        </>
      ) : (
        <>
          <span><strong>{fn === "float" ? t("handover.noFloatShift") : t("handover.noShift")}</strong> <span className="muted">{fn === "float" ? t("handover.noFloatShiftHint") : t("handover.noShiftHint")}</span></span>
          <label className="inline">
            {t("handover.takingOver")}
            <select value={who || rostered} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t("handover.chooseWhoTakesOver")}</option>
              {fillers.map((s) => <option key={s.id} value={s.id}>{staffName(s)}{s.id === rostered ? ` · ${t("handover.onRoster")}` : ""}</option>)}
            </select>
          </label>
          <label className="inline">
            {t("handover.startedAt")}
            <DateTimeInput value={startAt} onChange={setStartAt} required />
          </label>
          <button className={fn === "float" ? "" : "primary"} disabled={!(who || rostered) || !startAt} onClick={() => void open()}>{fn === "float" ? t("handover.openFloat") : t("handover.openShift")}</button>
        </>
      )}
      {closing && shift && (
        <Dialog
          title={fn === "float" ? t("handover.closeFloat") : t("handover.closeShift")}
          onClose={() => setClosing(false)}
          footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" onClick={() => void close()}>{handTo ? t("handover.handOver") : t("handover.closeOnly")}</button></>}
        >
          <div className="form">
            <p className="muted">{t("handover.closeHint", { name: nameOf(shift.staff_id) })}</p>
            <label>
              {t("handover.handTo")}
              <select value={handTo} onChange={(e) => setHandTo(e.target.value)} autoFocus>
                <option value="">{t("handover.nobodyYet")}</option>
                {fillers.filter((s) => s.id !== shift.staff_id).map((s) => <option key={s.id} value={s.id}>{staffName(s)}</option>)}
              </select>
            </label>
            <label>
              {handTo ? t("handover.handOverAt") : t("handover.endedAt")}
              <DateTimeInput value={endAt} onChange={setEndAt} required />
            </label>
            <label>{t("handover.closeNote")} <small>({t("app.optional")})</small><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
        </Dialog>
      )}
    </div>
  );
}
