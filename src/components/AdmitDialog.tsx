import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { formatCivilDate } from "@/lib/time";
import type { PassField, PassFields } from "@/lib/passScreen";
import { residentName, type BedOccupancy } from "@/lib/types";
import { useResidentBlacklist } from "@/lib/blacklist";
import { useOccupancy } from "@/lib/useOccupancy";
import { BlacklistAlert } from "./BlacklistAlert";
import { Dialog, DialogCancel } from "./Dialog";
import { DateTimeField } from "./DateTimeField";
import { Notice } from "./Notice";
import { LegalLinks } from "@/legal/Legal";
import { DateInput } from "./DateInput";
import { PassCapture } from "./residents/PassCapture";
import { PossibleFormer, type PossibleFormerRow } from "./residents/PossibleFormer";

type FormerResident = { resident_id: string; first_name: string; last_name: string; date_of_birth: string | null; pass_id: string | null; has_open_stay: boolean; last_ended_at: string | null; last_house: string | null };

type Typed = { firstName: string; lastName: string; dob: string; passId: string };
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Escolha de cama livre, agrupada por Lodge e quarto, só nos Lodges onde o usuário pode registrar. */
export function FreeBedSelect({
  value,
  onChange,
  exclude,
  allowLodge,
  onLoadingChange,
}: {
  value: string;
  onChange: (bedId: string, lodgeId: string) => void;
  exclude?: string;
  allowLodge: (lodgeId: string) => boolean;
  /** Avisa quando a lista de camas termina de carregar: antes disso o campo está vazio. */
  onLoadingChange?: (loading: boolean) => void;
}) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const { beds, loading } = useOccupancy();

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);
  const free = beds.filter((b) => (!b.stay_id || b.stay_status === "out_pending") && b.bed_status === "in_use" && b.bed_id !== exclude && allowLodge(b.lodge_id));

  return (
    <select
      required
      disabled={loading}
      value={value}
      onChange={(e) => {
        const bed = free.find((b) => b.bed_id === e.target.value);
        if (bed) onChange(bed.bed_id, bed.lodge_id);
      }}
    >
      <option value="">{t("residents.chooseBed")}</option>
      {lodges
        .filter((l) => allowLodge(l.id))
        .map((l) => (
          <optgroup key={l.id} label={l.name}>
            {free
              .filter((b) => b.lodge_id === l.id)
              .map((b: BedOccupancy) => (
                <option key={b.bed_id} value={b.bed_id}>
                  {b.bed_label}{b.stay_status === "out_pending" ? ` · ${t("beds.cancelledOf", { name: residentName(b) })}` : ""}
                </option>
              ))}
          </optgroup>
        ))}
    </select>
  );
}

export function AdmitDialog({
  onClose,
  onDone,
  initialBed,
}: {
  onClose: () => void;
  onDone: (residentId: string) => void;
  initialBed?: { bedId: string; lodgeId: string };
}) {
  const { t, locale } = useI18n();
  const { canWriteLodge } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [passId, setPassId] = useState("");
  const [bedId, setBedId] = useState(initialBed?.bedId ?? "");
  const [lodgeId, setLodgeId] = useState(initialBed?.lodgeId ?? "");
  const [admittedAt, setAdmittedAt] = useState<Date | null>(null);
  const [found, setFound] = useState<FormerResident | null>(null);
  const [chosen, setChosen] = useState<FormerResident | null>(null);
  const [fromPass, setFromPass] = useState<PassFields | null>(null);
  const [reads, setReads] = useState(0);
  // O que estava digitado quando o cadastro antigo foi escolhido: completa o que falta nele e permite desfazer.
  const [typed, setTyped] = useState<Typed | null>(null);
  const [possible, setPossible] = useState<{ key: string; rows: PossibleFormerRow[]; failed: boolean } | null>(null);
  const [notSame, setNotSame] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bedsLoading, setBedsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const hasName = !!firstName.trim() && !!lastName.trim();
  const personKey = [firstName, lastName, dob].map((x) => x.trim().toLowerCase()).join("|");
  const searchKey = `${passId.trim()}|${personKey}`;

  // PASS ID já cadastrado? Avisa e pergunta se quer puxar o cadastro (ex-residente) ou bloqueia (já internado).
  // Se não está, procura pelo nome entre os ex-residentes sem PASS ID (vieram da carga do histórico).
  useEffect(() => {
    const id = passId.trim();
    if (chosen || id.length < 3) setFound(null);
    if (chosen || (id.length < 3 && !hasName)) return;
    let alive = true;
    const handle = window.setTimeout(async () => {
      const { data } = id.length < 3 ? { data: [] } : await supabase.rpc("find_former_resident", { p_pass_id: id });
      if (!alive) return;
      const row = Array.isArray(data) ? (data[0] as FormerResident | undefined) : undefined;
      setFound(row ?? null);
      if (row || !hasName) return setPossible({ key: searchKey, rows: [], failed: false });
      const names = await supabase.rpc("find_possible_former", { p_first_name: firstName.trim(), p_last_name: lastName.trim(), p_date_of_birth: dob || null });
      if (alive) setPossible({ key: searchKey, rows: (names.data ?? []) as PossibleFormerRow[], failed: !!names.error });
    }, 300);
    return () => { alive = false; window.clearTimeout(handle); };
    // searchKey resume PASS ID, nome e nascimento
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, chosen]);

  const blacklist = useResidentBlacklist(chosen?.resident_id ?? found?.resident_id);
  const searched = !hasName || possible?.key === searchKey;
  const candidates = !chosen && !found && hasName && notSame !== personKey && possible?.key === searchKey ? possible.rows : [];
  const valid = !bedsLoading && !!bedId && (!!chosen || (!!firstName.trim() && !!passId.trim() && !found && searched && candidates.length === 0));

  function fill(next: Typed) {
    setFirstName(next.firstName);
    setLastName(next.lastName);
    setDob(next.dob);
    setPassId(next.passId);
  }
  function loadFormer(r: FormerResident) {
    setTyped({ firstName, lastName, dob, passId });
    setChosen(r);
    setFound(null);
    fill({ firstName: r.first_name, lastName: r.last_name, dob: r.date_of_birth ?? dob, passId: r.pass_id || passId });
  }
  function changePassId() {
    setChosen(null);
    setFound(null);
    setFromPass(null);
    fill({ firstName: "", lastName: "", dob: "", passId: "" });
  }
  function undoChoice() {
    setChosen(null);
    if (typed) fill(typed);
  }
  function readFromPass(fields: PassFields) {
    setChosen(null);
    setFound(null);
    setNotSame(null);
    setFromPass(fields);
    setReads((n) => n + 1); // descarta também uma data digitada pela metade
    fill({ firstName: fields.firstName ?? "", lastName: fields.lastName ?? "", dob: fields.dateOfBirth ?? "", passId: fields.passId ?? "" });
  }
  /** Marca do campo: lido do print e ainda igual, ou não lido e ainda vazio. */
  function mark(field: PassField, value: string) {
    if (!fromPass || chosen) return null;
    const read = fromPass[field];
    if (read === null) return value ? null : <small className="pass-mark is-missing">{t("pass.missing")}</small>;
    return read === value ? <small className="pass-mark">{t("pass.check")}</small> : null;
  }
  const typedName = typed ? `${typed.firstName} ${typed.lastName}`.trim() : "";
  const keptName = chosen ? residentName(chosen) : "";
  const differs = !chosen || !typed ? [] : [
    ...(typedName && !sameText(typedName, keptName) ? [[typedName, keptName]] : []),
    ...(typed.dob && chosen.date_of_birth && typed.dob !== chosen.date_of_birth ? [[formatCivilDate(typed.dob, locale), formatCivilDate(chosen.date_of_birth, locale)]] : []),
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    const { data: stayId, error: rpcError } = await supabase.rpc("admit_resident", {
      p_lodge: lodgeId,
      p_bed: bedId,
      p_resident_id: chosen?.resident_id ?? null,
      p_first_name: chosen ? null : firstName.trim(),
      p_last_name: chosen ? null : lastName.trim(),
      // No cadastro antigo, PASS ID e nascimento só completam o que está vazio.
      p_date_of_birth: chosen?.date_of_birth ? null : dob || null,
      p_pass_id: chosen?.pass_id ? null : passId.trim() || null,
      p_admitted_at: admittedAt ? admittedAt.toISOString() : null,
    });
    if (rpcError) {
      setBusy(false);
      return setError(t(errorKey(rpcError)));
    }
    const { data: stay } = await supabase.from("stays").select("resident_id").eq("id", stayId as string).single();
    setBusy(false);
    onDone((stay as { resident_id: string } | null)?.resident_id ?? "");
  }

  const fullName = found ? residentName(found) : "";
  return (
    <Dialog
      title={t("residents.admitTitle")}
      onClose={onClose}
      wide
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="admit-form" className="primary" disabled={!valid || busy}>
            {busy ? t("app.saving") : t("residents.admit")}
          </button>
        </>
      }
    >
      <div className="admit-layout">
      <PassCapture onRead={readFromPass} disabled={busy} />
      <form id="admit-form" className="form" onSubmit={submit}>
        <div className="marked-field">
          <label>
            {t("residents.passId")}
            <input required value={passId} onChange={(e) => setPassId(e.target.value)} disabled={!!chosen} autoFocus autoComplete="off" />
          </label>
          {mark("passId", passId)}
        </div>

        <BlacklistAlert rows={blacklist} />
        {found && (
          <div className="notice notice-warning former-alert" role="alert">
            {found.has_open_stay ? (
              <p>{t("residents.alreadyResidentHere", { name: fullName, house: found.last_house ?? "" })}</p>
            ) : (
              <>
                <p><strong>{t("residents.formerFound")}</strong></p>
                <p>{t("residents.formerDetails", { name: fullName, dob: formatCivilDate(found.date_of_birth, locale), left: found.last_ended_at ? formatCivilDate(found.last_ended_at.slice(0, 10), locale) : "—" })}</p>
                <div className="row-actions">
                  <button type="button" className="primary" onClick={() => loadFormer(found)}>{t("residents.formerUse")}</button>
                  <button type="button" onClick={changePassId}>{t("residents.formerChange")}</button>
                </div>
              </>
            )}
          </div>
        )}
        {chosen && (
          <div className="notice notice-info former-alert">
            <p>{t("residents.formerLoaded", { name: residentName(chosen) })}</p>
            {differs.map(([mine, kept]) => <p key={kept}>{t("pass.differs", { typed: mine, record: kept })}</p>)}
            {chosen.pass_id ? <button type="button" onClick={changePassId}>{t("residents.formerChange")}</button> : <button type="button" onClick={undoChoice}>{t("pass.undo")}</button>}
          </div>
        )}
        {candidates.length > 0 && (
          <PossibleFormer
            rows={candidates}
            onUse={(row) => loadFormer({ ...row, pass_id: null, has_open_stay: false })}
            onNone={() => setNotSame(personKey)}
          />
        )}
        {!chosen && !found && hasName && possible?.key === searchKey && possible.failed && <Notice kind="warning">{t("pass.notChecked")}</Notice>}

        <div className="form-grid">
          <div className="marked-field">
            <label>
              {t("residents.firstName")}
              <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} disabled={!!chosen} />
            </label>
            {mark("firstName", firstName)}
          </div>
          <div className="marked-field">
            <label>
              {t("residents.lastName")}
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} disabled={!!chosen} />
            </label>
            {mark("lastName", lastName)}
          </div>
          <div className="marked-field">
            <label>
              {t("residents.dateOfBirth")}
              <DateInput key={reads} value={dob} onChange={setDob} disabled={!!chosen} />
            </label>
            {mark("dateOfBirth", dob)}
          </div>
        </div>

        <label>
          {t("residents.bed")}
          <FreeBedSelect value={bedId} allowLodge={canWriteLodge} onLoadingChange={setBedsLoading} onChange={(b, l) => { setBedId(b); setLodgeId(l); }} />
        </label>

        <DateTimeField label="residents.admittedAt" value={admittedAt} onChange={setAdmittedAt} />
        <p className="hint">{t("legal.admitHint")}</p>
        <LegalLinks />
        <Notice kind="error">{error}</Notice>
      </form>
      </div>
    </Dialog>
  );
}
