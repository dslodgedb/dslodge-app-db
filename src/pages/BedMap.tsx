import { LoadFailed } from "@/components/LoadFailed";
import { useEffect, useRef, useState } from "react";
import { useLodgeState } from "@/lib/activeLodge";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { roomLabel } from "@/lib/rooms";
import { formatCivilDate } from "@/lib/time";
import { residentName, type BedOccupancy } from "@/lib/types";
import { groupByRoom, summarise, useOccupancy } from "@/lib/useOccupancy";
import { Ban, BedDouble, UserRound } from "lucide-react";
import { AdmitDialog } from "@/components/AdmitDialog";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { LodgeTabs } from "@/components/LodgeTabs";
import { Skeleton } from "@/components/Skeleton";

/** Mapa de camas (s.11): cada cama ocupada, livre, fora de uso ou com Out pendente. */
export function BedMap() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement } = useAuth();
  const navigate = useNavigate();
  const [lodgeId, setLodgeId] = useLodgeState();
  const { beds, reload, loading, error: loadError } = useOccupancy(lodgeId);
  const [admitBed, setAdmitBed] = useState<BedOccupancy | null>(null);
  const [manageBed, setManageBed] = useState<BedOccupancy | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const s = summarise(beds);
  const { linked, problem } = useLinkedPlace(setLodgeId);
  const linkedRef = useRef<HTMLElement | null>(null);
  const shown = !!linked && beds.some((b) => b.bed_id === linked || b.room_id === linked);
  useEffect(() => {
    if (!shown) return;
    linkedRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    linkedRef.current?.focus({ preventScroll: true });
  }, [shown, linked]);
  /** Destaque do lugar que veio no endereço. Só mostra: não abre a cama. */
  const mark = (id: string, className = "") => (id === linked
    ? { ref: (el: HTMLElement | null) => { linkedRef.current = el; }, tabIndex: -1, className: `${className} is-linked`.trim() }
    : { className: className || undefined });

  function open(bed: BedOccupancy) {
    if (bed.resident_id && bed.stay_status !== "out_pending") return navigate(`/residents/${bed.resident_id}`);
    if (isManagement) {
      setNote("");
      return setManageBed(bed);
    }
    if (bed.bed_status === "in_use" && canWriteLodge(bed.lodge_id)) setAdmitBed(bed);
  }

  async function setBedStatus(bed: BedOccupancy, status: "in_use" | "out_of_service") {
    const { data: current } = await supabase.from("beds").select("version").eq("id", bed.bed_id).single();
    const { error: updateError } = await supabase
      .from("beds")
      .update({ status, status_note: status === "out_of_service" ? note.trim() || null : null, version: (current as { version: number } | null)?.version })
      .eq("id", bed.bed_id);
    if (updateError) return setError(t(errorKey(updateError)));
    setManageBed(null);
    await reload();
  }

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("beds.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>
      {loadError ? <LoadFailed onRetry={() => reload()} /> : <p className="muted">{t("beds.summary", { occupied: s.occupied, free: s.free, oos: s.outOfService })}</p>}
      <Notice kind="error">{error}</Notice>
      <Notice kind={problem === "beds.notOnMap" ? "info" : "error"}>{problem && t(problem)}</Notice>

      {loading && <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>}
      <div className="room-grid">
        {groupByRoom(beds).map((room) => (
          <article key={room.room_id} {...mark(room.room_id, "room-card")}>
            <h2 className="room-code">{roomLabel(t, room.room_kind, room.room_code)}</h2>
            <ul className="bed-list">
              {room.beds.map((b) => {
                const state = b.stay_id
                  ? b.stay_status === "out_pending"
                    ? "cancelled"
                    : "occupied"
                  : b.bed_status === "out_of_service"
                    ? "oos"
                    : "free";
                const Icon = state === "occupied" ? UserRound : state === "oos" ? Ban : BedDouble;
                return (
                  <li key={b.bed_id} {...mark(b.bed_id)}>
                    <button type="button" className={`bed bed-${state === "cancelled" ? "free bed-cancelled" : state}`} onClick={() => open(b)}>
                      <span className="bed-number">{b.bed_label}</span>
                      <Icon size={16} aria-hidden="true" />
                      <span className="bed-body">
                        {state === "cancelled" ? (
                          <>
                            <em>{t("beds.free")}</em>
                            <small title={residentName(b)}>{t("beds.cancelledOf", { name: residentName(b) })}</small>
                          </>
                        ) : b.resident_id ? (
                          <>
                            <span className="sr-only">{t("beds.occupied")}</span>
                            <strong title={residentName(b)}>{residentName(b)}</strong>
                            <small>
                              {b.final_warning && <span className="tag tag-danger fw-tag fw-inline">FW</span>}
                              {formatCivilDate(b.date_of_birth, locale)}
                            </small>
                          </>
                        ) : state === "oos" ? (
                          <em>{t("beds.outOfService")}</em>
                        ) : (
                          <em>{t("beds.free")}</em>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
      </div>

      {admitBed && (
        <AdmitDialog
          initialBed={{ bedId: admitBed.bed_id, lodgeId: admitBed.lodge_id }}
          onClose={() => setAdmitBed(null)}
          onDone={(residentId) => {
            setAdmitBed(null);
            void reload();
            if (residentId) navigate(`/residents/${residentId}`);
          }}
        />
      )}

      {manageBed && (
        <Dialog
          title={`${manageBed.bed_label}`}
          onClose={() => setManageBed(null)}
          footer={
            <>
              <DialogCancel>{t("app.cancel")}</DialogCancel>
              {manageBed.bed_status === "in_use" ? (
                <>
                  <button
                    onClick={() => {
                      const bed = manageBed;
                      setManageBed(null);
                      setAdmitBed(bed);
                    }}
                  >
                    {t("residents.admit")}
                  </button>
                  <button className="danger-outline" onClick={() => void setBedStatus(manageBed, "out_of_service")}>
                    {t("beds.setOutOfService")}
                  </button>
                </>
              ) : (
                <button className="primary" onClick={() => void setBedStatus(manageBed, "in_use")}>
                  {t("beds.setInUse")}
                </button>
              )}
            </>
          }
        >
          {manageBed.bed_status === "in_use" && (
            <label className="form">
              {t("beds.statusNote")} <small>({t("app.optional")})</small>
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
        </Dialog>
      )}
    </section>
  );
}

/** Endereço com ?bed= ou ?room= (vínculo do Handover): acha a casa do lugar e a abre. */
function useLinkedPlace(openHouse: (lodgeId: string) => void) {
  const [params] = useSearchParams();
  const column = params.get("bed") ? "bed_id" : "room_id";
  const id = params.get("bed") ?? params.get("room");
  const [state, setState] = useState<{ linked: string | null; problem: MessageKey | null }>({ linked: null, problem: null });
  const open = useRef(openHouse);
  open.current = openHouse;
  useEffect(() => {
    setState({ linked: null, problem: null });
    if (!id) return;
    let live = true;
    void supabase.from("bed_occupancy").select("lodge_id").eq(column, id).limit(1).then(({ data, error }) => {
      if (!live) return;
      const lodge = ((data ?? []) as { lodge_id: string }[])[0]?.lodge_id;
      if (lodge) open.current(lodge);
      setState(lodge ? { linked: id, problem: null } : { linked: null, problem: error ? errorKey(error) : "beds.notOnMap" });
    });
    return () => { live = false; };
  }, [column, id]);
  return state;
}
