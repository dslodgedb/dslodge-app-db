import { useI18n } from "@/i18n";
import { Notice } from "@/components/Notice";

/** Falha ao carregar: diz que falhou e deixa tentar de novo. Nunca no lugar dela, uma lista vazia. */
export function LoadFailed({ onRetry, text }: { onRetry: () => void; text?: string }) {
  const { t } = useI18n();
  return <Notice kind="error">{text ?? t("app.loadFailed")} <button type="button" className="small" onClick={onRetry}>{t("app.retry")}</button></Notice>;
}
