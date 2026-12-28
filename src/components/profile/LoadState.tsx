import { useI18n } from "@/i18n";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import type { HandoverState } from "./types";

export function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { t } = useI18n();
  return <Notice kind="error">{text} <button type="button" className="small" onClick={onRetry}>{t("app.retry")}</button></Notice>;
}
export function Loading() {
  const { t } = useI18n();
  return <Skeleton rows={4} label={t("app.loading")} />;
}
/** Rodapé das listas do Handover: carregar os anteriores, ou o erro ao tentar. */
export function EarlierEntries({ handover }: { handover: HandoverState }) {
  const { t } = useI18n();
  if (handover.failed) return <Failed text={t("profile.handoverFailed")} onRetry={handover.load} />;
  if (!handover.hasMore) return null;
  return <button type="button" className="profile-more" disabled={handover.busy} onClick={handover.load}>{t(handover.busy ? "app.loading" : "profile.earlier")}</button>;
}
