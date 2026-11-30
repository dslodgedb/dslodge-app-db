import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Copy } from "lucide-react";
import { useI18n } from "@/i18n";
import { reportHref } from "@/lib/reportCode";
import { Dialog } from "./Dialog";
import { Notice } from "./Notice";

/**
 * Mostra o código do report que a ação acabou de gerar (copiar, abrir o fato).
 * Com `retype`, a pessoa precisa digitar o código de novo: sem botão de fechar, Esc ou clique fora.
 * `onConfirm` devolve uma mensagem de erro, ou null quando deu certo.
 */
export function ReportCodeDialog({
  title,
  code,
  summary,
  retype,
  onConfirm,
  onClose,
}: {
  title: string;
  code: string;
  summary?: ReactNode;
  retype?: boolean;
  onConfirm?: (typed: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const message = onConfirm ? await onConfirm(typed) : null;
    setBusy(false);
    if (message) return setError(message);
    onClose();
  }

  return (
    <Dialog
      title={title}
      onClose={onClose}
      locked={retype}
      footer={
        retype ? (
          <button type="submit" form="report-code-form" className="primary" disabled={busy || !typed.trim()}>{t("report.confirm")}</button>
        ) : (
          <>
            <Link className="button-link ghost" to={reportHref(code)} onClick={onClose}>{t("report.open")}</Link>
            <button type="button" className="primary" onClick={onClose}>{t("report.done")}</button>
          </>
        )
      }
    >
      <form id="report-code-form" className="form" onSubmit={submit}>
        {summary && <div className="report-summary">{summary}</div>}
        <p className="hint">{t("report.recorded")}</p>
        <div className="report-code-big" role="status" aria-label={t("report.codeLabel")}>
          <code>{code}</code>
          <button type="button" className="small ghost" onClick={() => void copy()} aria-label={t("report.copy")}>
            <Copy size={14} aria-hidden="true" /> {copied ? t("report.copied") : t("report.copy")}
          </button>
        </div>
        {retype && (
          <label>
            {t("report.retypeLabel")}
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </label>
        )}
        {retype && <p className="hint">{t("report.retypeHint")}</p>}
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}
