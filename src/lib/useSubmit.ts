import { useState } from "react";
import { useI18n } from "@/i18n";
import { errorKey } from "./errors";

/** Envio de formulário: um por vez, com o motivo da recusa na tela. */
export function useSubmit(onDone: (data?: unknown) => void, onError?: () => void) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => PromiseLike<{ data?: unknown; error: unknown }>) {
    setBusy(true);
    setError(null);
    const { data, error: e } = await fn();
    setBusy(false);
    if (e) { setError(t(errorKey(e))); onError?.(); } else onDone(data);
  }
  return { busy, error, run };
}
