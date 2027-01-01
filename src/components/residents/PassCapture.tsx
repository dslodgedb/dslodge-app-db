import { useEffect, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { useI18n } from "@/i18n";
import { readPass, type PassReadError } from "@/lib/passReader";
import type { PassFields } from "@/lib/passScreen";
import { Notice } from "@/components/Notice";

const ERROR = { not_image: "pass.notImage", not_pass: "pass.notPass", reader_failed: "pass.readerFailed" } as const satisfies Record<PassReadError, string>;
const firstFile = (files: FileList | File[] | null | undefined) => Array.from(files ?? [])[0];

/**
 * Print da tela do PASS: colado (Ctrl+V em qualquer ponto da janela), solto ou escolhido.
 * A imagem fica só nesta tela, para o Staff comparar, e some quando a janela fecha.
 */
export function PassCapture({ onRead, disabled = false }: { onRead: (fields: PassFields) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PassReadError | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const turn = useRef(0); // só a leitura mais nova vale
  const file = useRef<HTMLInputElement>(null);

  async function read(image: Blob) {
    const mine = ++turn.current;
    setError(null);
    setBusy(true);
    setPreview(image.type.startsWith("image/") ? URL.createObjectURL(image) : null);
    const result = await readPass(image);
    if (mine !== turn.current) return;
    setBusy(false);
    if (result.ok) return onRead(result.fields);
    setPreview(null);
    setError(result.error);
  }

  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    if (disabled) return;
    const paste = (e: ClipboardEvent) => {
      const image = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (!image) return;
      // Texto copiado com imagem junto (planilha, por exemplo): dentro de um campo, vale o texto.
      if (e.target instanceof HTMLInputElement && e.clipboardData?.getData("text/plain")) return;
      e.preventDefault();
      void latest.current(image);
    };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const dropped = firstFile(e.dataTransfer?.files);
      if (!dropped) return;
      e.preventDefault(); // sem isto o navegador sairia do sistema para abrir o arquivo
      void latest.current(dropped);
    };
    document.addEventListener("paste", paste);
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("paste", paste);
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
    };
  }, [disabled]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => { turn.current += 1; }, []);

  return (
    <div className="pass-capture">
      {!open && !preview && (
        <button type="button" className="pass-open" disabled={disabled} onClick={() => setOpen(true)}>
          <ClipboardPaste size={16} aria-hidden="true" /> {t("pass.fill")}
        </button>
      )}
      {(open || preview) && (
        <div className="pass-drop">
          <p>{t(preview ? "pass.again" : "pass.how")}</p>
          <button type="button" disabled={disabled} onClick={() => file.current?.click()}>{t("pass.choose")}</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const chosen = firstFile(e.target.files); e.target.value = ""; if (chosen) void read(chosen); }} />
        </div>
      )}
      {busy && <Notice>{t("pass.reading")}</Notice>}
      {error && <Notice kind="error">{t(ERROR[error])}</Notice>}
      {preview && <img className="pass-preview" src={preview} alt={t("pass.preview")} />}
    </div>
  );
}
