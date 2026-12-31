import { useState } from "react";
import { useI18n } from "@/i18n";
import { Notice } from "@/components/Notice";

/** Falha ao carregar: diz que falhou e deixa tentar de novo. Nunca, no lugar dela, uma lista vazia. */
export function LoadFailed({ onRetry, text }: { onRetry: () => unknown; text?: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  // Devolvendo a promessa da carga, o botão fica desligado até a resposta: tentar de novo e falhar também se percebe.
  const retry = async () => { setBusy(true); try { await onRetry(); } finally { setBusy(false); } };
  return <Notice kind="error">{text ?? t("app.loadFailed")} <button type="button" className="small" disabled={busy} onClick={() => void retry()}>{busy ? t("app.loading") : t("app.retry")}</button></Notice>;
}
