import { Component, type ErrorInfo, type ReactNode } from "react";
import { useI18n } from "../i18n";

function Fallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="notice notice-error" role="alert">
      <p>{t("app.errorBoundary.title")}</p>
      <p className="muted">{t("app.errorBoundary.body")}</p>
      <div className="row">
        <button type="button" className="primary" onClick={onRetry}>{t("app.errorBoundary.retry")}</button>
        <button type="button" onClick={() => window.location.reload()}>{t("app.errorBoundary.reload")}</button>
      </div>
    </div>
  );
}

type Props = { children: ReactNode; resetKey?: string };
type State = { failed: boolean };

// Um erro de renderização numa tela mostra um aviso (com "Try again") em vez de derrubar o app inteiro.
// Mudar `resetKey` (ex.: a rota) limpa o erro sozinho.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Render error:", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) return <Fallback onRetry={() => this.setState({ failed: false })} />;
    return this.props.children;
  }
}
