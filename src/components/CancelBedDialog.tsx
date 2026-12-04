import { useState } from "react";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";

/** Cancel Bed: definitivo (a estadia termina na hora). Com Blacklist, o residente não volta por 6 meses (regra do PASS System). */
export function CancelBedDialog({ stayId, onClose, onDone }: { stayId: string; onClose: () => void; onDone: (data?: unknown) => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [blacklist, setBlacklist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("decide_out", { p_stay: stayId, p_reason: reason, p_blacklist: blacklist });
    setBusy(false);
    if (e) setError(t(errorKey(e)));
    else onDone(data);
  }
  return (
    <Dialog
      title={t("residents.decideOutTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className="danger" disabled={busy || !reason.trim()} onClick={() => void run()}>
            {blacklist ? t("residents.decideBlacklist") : t("residents.decideOut")}
          </button>
        </>
      }
    >
      <p>{t("residents.decideOutIntro")}</p>
      <label className="form">
        {t("residents.outReason")}
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={blacklist} onChange={(e) => setBlacklist(e.target.checked)} />
        {t("residents.blacklistLabel")}
      </label>
      {blacklist && <Notice kind="error">{t("residents.blacklistHint")}</Notice>}
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
