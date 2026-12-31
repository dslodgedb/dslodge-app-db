import { useEffect, useRef, useState } from "react";

/**
 * Campo digitado: o texto pode estar pela metade, o valor nunca. A tela recebe só valor válido ou "" (como nos
 * campos nativos), e o texto errado continua à vista, com a mensagem.
 */
export function useTypedValue({ value, onChange, show, read, mask, check, wrong }: {
  value: string;
  onChange: (v: string) => void;
  /** Valor → texto mostrado. */
  show: (v: string) => string;
  /** Texto → valor, ou null. */
  read: (text: string) => string | null;
  /** Separadores postos enquanto a pessoa digita (o teclado numérico do celular não os tem). */
  mask: (text: string) => string;
  /** Regra além do formato (limites); devolve a mensagem. */
  check?: (v: string) => string | null;
  wrong: string;
}) {
  const [text, setText] = useState(() => show(value));
  const [left, setLeft] = useState(false); // a mensagem só aparece ao sair do campo
  const known = useRef(value); // último valor que saiu daqui ou chegou da tela
  const input = useRef<HTMLInputElement>(null);
  const showNow = useRef(show);
  showNow.current = show;

  useEffect(() => {
    if (value === known.current) return;
    known.current = value;
    setText(showNow.current(value));
  }, [value]);

  const parsed = text.trim() ? read(text) : "";
  const error = parsed === null ? wrong : (parsed && check?.(parsed)) || null;
  useEffect(() => input.current?.setCustomValidity(error ?? ""), [error]);

  const emit = (v: string) => {
    if (v === known.current) return;
    known.current = v;
    onChange(v);
  };
  const type = (raw: string) => {
    const next = raw.length > text.length ? mask(raw) : raw;
    const v = next.trim() ? read(next) : "";
    setLeft(false);
    setText(v ? show(v) : next);
    emit(v && !check?.(v) ? v : "");
  };
  return {
    error: left ? error : null,
    pick: (v: string) => { setText(show(v)); emit(v && !check?.(v) ? v : ""); },
    field: {
      ref: input, type: "text" as const, inputMode: "numeric" as const, autoComplete: "off", value: text, "data-typed": true, "aria-invalid": (left && !!error) || undefined,
      onChange: (e: { target: { value: string } }) => type(e.target.value),
      onBlur: () => setLeft(true),
      onInvalid: () => setLeft(true),
    },
  };
}
