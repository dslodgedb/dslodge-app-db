import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { useResidentBlacklist } from "@/lib/blacklist";
import { supabase } from "@/lib/supabase";
import { formatNamedDate } from "@/lib/time";
import { residentName } from "@/lib/types";
import { useSubmit } from "@/lib/useSubmit";
import { FreeBedSelect } from "@/components/AdmitDialog";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";

export type ReadmitResident = { id: string; first_name: string; last_name: string; date_of_birth: string | null; pass_id: string | null };

/** Volta de um ex-residente: nova estadia no cadastro que já existe, sem criar outra pessoa. */
export function ReadmitDialog({ resident, lastExit, onClose, onDone }: { resident: ReadmitResident; lastExit: string | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { canWriteLodge } = useAuth();
  const blacklist = useResidentBlacklist(resident.id);
  const [bed, setBed] = useState<{ id: string; lodge: string } | null>(null);
  const [bedsLoading, setBedsLoading] = useState(true);
  // Recusado (ex.: a cama acabou de ser ocupada): relê as camas e pede outra escolha.
  const [attempt, setAttempt] = useState(0);
  const { busy, error, run } = useSubmit(onDone, () => { setBed(null); setAttempt((n) => n + 1); });
  return (
    <Dialog
      title={t("residents.readmitTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className="primary" disabled={busy || bedsLoading || !bed} onClick={() => bed && void run(() => supabase.rpc("admit_resident", { p_lodge: bed.lodge, p_bed: bed.id, p_resident_id: resident.id, p_admitted_at: null }))}>
            {t("residents.readmitConfirm")}
          </button>
        </>
      }
    >
      <BlacklistAlert rows={blacklist} />
      <dl className="details">
        <dt>{t("residents.name")}</dt><dd>{residentName(resident)}</dd>
        <dt>{t("residents.dateOfBirth")}</dt><dd>{formatNamedDate(resident.date_of_birth) || t("residents.notRecorded")}</dd>
        <dt>{t("residents.passId")}</dt><dd>{resident.pass_id || t("residents.notRecorded")}</dd>
        <dt>{t("residents.lastExit")}</dt><dd>{formatNamedDate(lastExit) || t("residents.notRecorded")}</dd>
      </dl>
      <label className="form">
        {t("residents.bed")}
        <FreeBedSelect key={attempt} value={bed?.id ?? ""} onChange={(id, lodge) => setBed({ id, lodge })} allowLodge={canWriteLodge} onLoadingChange={setBedsLoading} />
      </label>
      <p className="hint">{t("residents.readmitHint")}</p>
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
