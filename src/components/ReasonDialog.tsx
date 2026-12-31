import { useState, type ReactNode } from "react";
import { useI18n } from "@/i18n";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";

/** Cancelar ou excluir com motivo obrigatório. `onConfirm` devolve o texto do erro, que fica na janela, ou null. */
export function ReasonDialog({ title, body, action, danger, onConfirm, onClose }: {
  title: string;
  body: ReactNode;
  action: string;
  danger?: boolean;
  onConfirm: (reason: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    setBusy(true);
    setError(await onConfirm(reason.trim()));
    setBusy(false);
  }
  return (
    <Dialog title={title} onClose={onClose} footer={
      <>
        <DialogCancel>{t("app.close")}</DialogCancel>
        <button type="button" className={danger ? "danger" : "primary"} disabled={busy || !reason.trim()} onClick={() => void confirm()}>{action}</button>
      </>
    }>
      <div className="form">
        <div>{body}</div>
        <label>{t("app.reason")}<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></label>
        <Notice kind="error">{error}</Notice>
      </div>
    </Dialog>
  );
}
