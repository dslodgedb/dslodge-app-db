import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ALargeSmall, Bold, RemoveFormatting } from "lucide-react";
import { useI18n } from "@/i18n";
import { applyStyle, COLORS, MARKS, noticeClass, parseNotice, serializeNotice, spliceText, type NoticeRun, type NoticeStyle } from "@/lib/noticeText";

/** Aviso formatado (só leitura). */
export function NoticeText({ body }: { body: string }) {
  return <NoticeRuns runs={parseNotice(body)} />;
}
export function NoticeRuns({ runs }: { runs: NoticeRun[] }) {
  return <>{runs.map((r, i) => { const c = noticeClass(r.style); return c ? <span key={i} className={c}>{r.text}</span> : r.text; })}</>;
}

const tokens = (s: NoticeStyle) => JSON.stringify(s);

/** O navegador edita o DOM direto; aqui ele é lido de volta como trechos de texto + estilo da nossa lista. */
function read(root: Node): NoticeRun[] {
  const runs: NoticeRun[] = [];
  const walk = (n: Node, style: NoticeStyle) => {
    if (n.nodeType === 3) { runs.push({ text: (n.nodeValue ?? "").replace(/\u00a0/g, " ").replace(/\r/g, ""), style }); return; }
    if (n.nodeName === "BR") { if (!(n as HTMLElement).dataset.end) runs.push({ text: "\n", style }); return; }
    const s = (n as HTMLElement).dataset?.s;
    n.childNodes.forEach((c) => walk(c, s ? (JSON.parse(s) as NoticeStyle) : style));
  };
  walk(root, {});
  return runs;
}
function write(root: HTMLElement, runs: NoticeRun[]) {
  root.replaceChildren(...runs.map((r) => {
    const c = noticeClass(r.style);
    if (!c) return document.createTextNode(r.text);
    const el = document.createElement("span");
    el.className = c; el.dataset.s = tokens(r.style); el.textContent = r.text;
    return el;
  }));
  // Uma quebra no fim só aparece se houver algo depois dela.
  if (runs[runs.length - 1]?.text.endsWith("\n")) { const br = document.createElement("br"); br.dataset.end = "1"; root.append(br); }
}
function offsetOf(root: HTMLElement, node: Node, at: number) {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, at);
  return read(range.cloneContents()).reduce((n, r) => n + r.text.length, 0);
}
function select(root: HTMLElement, from: number, to: number) {
  const point = (at: number): [Node, number] => {
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let last: Node | null = null;
    for (let n = it.nextNode(); n; n = it.nextNode()) { const len = n.nodeValue!.length; if (at <= len) return [n, at]; at -= len; last = n; }
    return last ? [last, last.nodeValue!.length] : [root, 0];
  };
  const range = document.createRange();
  range.setStart(...point(from)); range.setEnd(...point(to));
  const sel = window.getSelection();
  sel?.removeAllRanges(); sel?.addRange(range);
}

/** Editor do aviso: o que se vê é como vai aparecer. Colar traz só o texto. */
export function NoticeEditor({ value, onChange, label, focus = true }: { value: string; onChange: (v: string) => void; label: string; focus?: boolean }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const sel = useRef<[number, number]>([0, 0]);
  const body = useRef(value);
  const undo = useRef<string[]>([]);
  const [active, setActive] = useState<NoticeStyle>({});

  const runsNow = () => parseNotice(body.current);
  /** Posição atual do cursor. O aviso do navegador (selectionchange) atrasa; antes de agir, lê na hora. */
  const sync = () => {
    const el = ref.current, s = window.getSelection();
    if (!el || !s?.rangeCount) return false;
    const r = s.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return false;
    sel.current = [offsetOf(el, r.startContainer, r.startOffset), offsetOf(el, r.endContainer, r.endOffset)];
    return true;
  };
  const target = (): [number, number] => {
    const [a, b] = sel.current;
    if (a !== b) return [a, b];
    // Nada selecionado: vale para a linha toda.
    const text = runsNow().map((r) => r.text).join("");
    const end = text.indexOf("\n", a);
    return [text.lastIndexOf("\n", a - 1) + 1, end < 0 ? text.length : end];
  };
  const refresh = () => {
    const [a, b] = target();
    let pos = 0;
    const hit = runsNow().filter((r) => { const s = pos; pos += r.text.length; return pos > a && s < b; }).map((r) => r.style);
    const same = <K extends keyof NoticeStyle>(k: K) => (hit.length && hit.every((s) => s[k] === hit[0][k]) ? hit[0][k] : undefined);
    setActive({ b: same("b"), big: same("big"), color: same("color"), mark: same("mark") });
  };
  const commit = (next: string) => {
    if (next === body.current) return;
    undo.current = [...undo.current.slice(-99), body.current];
    body.current = next;
    onChange(next);
  };
  const render = (from: number, to: number) => {
    const el = ref.current!;
    write(el, runsNow());
    el.focus();
    select(el, from, to);
    sel.current = [from, to];
    refresh();
  };
  const insert = (text: string) => {
    sync();
    const [a, b] = sel.current;
    commit(serializeNotice(spliceText(runsNow(), a, b, text)));
    render(a + text.length, a + text.length);
  };
  const style = (kind: "b" | "big" | "color" | "mark" | "clear", v?: string) => {
    sync();
    const [a, b] = target();
    const keep = sel.current;
    commit(serializeNotice(applyStyle(runsNow(), a, b, kind, v)));
    render(...keep);
  };

  useEffect(() => {
    const el = ref.current!;
    write(el, runsNow());
    const end = runsNow().reduce((n, r) => n + r.text.length, 0);
    sel.current = [end, end];
    refresh();
    const onSelect = () => { if (sync()) refresh(); };
    document.addEventListener("selectionchange", onSelect);
    if (!focus) return () => document.removeEventListener("selectionchange", onSelect);
    // A janela abre depois deste efeito e escolhe quem recebe o foco: sem isto seria o botão de fechar.
    el.setAttribute("autofocus", "");
    const frame = requestAnimationFrame(() => { el.focus(); select(el, end, end); });
    return () => { cancelAnimationFrame(frame); document.removeEventListener("selectionchange", onSelect); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
    if (e.key === "Enter") { e.preventDefault(); insert("\n"); }
    else if (mod && key === "b") { e.preventDefault(); style("b"); }
    else if (mod && (key === "i" || key === "u" || key === "y")) e.preventDefault();
    else if (mod && key === "z") {
      e.preventDefault();
      const prev = undo.current.pop();
      if (prev === undefined) return;
      body.current = prev; onChange(prev);
      const n = runsNow().reduce((x, r) => x + r.text.length, 0);
      render(Math.min(sel.current[1], n), Math.min(sel.current[1], n));
    }
  };

  const btn = (name: string, on: boolean, run: () => void, child: ReactNode, cls = "") => (
    <button type="button" className={`icon-btn fmt-btn ${cls}`} aria-label={name} title={name} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}>{child}</button>
  );
  return (
    <div className="notice-editor">
      <div className="fmt-bar" role="toolbar" aria-label={t("notices.format")}>
        {btn(t("notices.bold"), !!active.b, () => style("b"), <Bold size={16} aria-hidden="true" />)}
        {btn(t("notices.larger"), !!active.big, () => style("big"), <ALargeSmall size={18} aria-hidden="true" />)}
        <span className="fmt-group" role="group" aria-label={t("notices.color")}>
          {COLORS.map((c) => <span key={c}>{btn(t("notices.colorName", { name: t(`notices.${c}`) }), active.color === c, () => style("color", c), <span className={`nt-b nt-${c}`} aria-hidden="true">A</span>)}</span>)}
        </span>
        <span className="fmt-group" role="group" aria-label={t("notices.highlight")}>
          {MARKS.map((c) => <span key={c}>{btn(t("notices.highlightName", { name: t(`notices.${c}`) }), active.mark === c, () => style("mark", c), <span className={`nt-mark-${c}`} aria-hidden="true">A</span>)}</span>)}
        </span>
        {btn(t("notices.clear"), false, () => style("clear"), <RemoveFormatting size={16} aria-hidden="true" />)}
      </div>
      <div ref={ref} className="notice-input notice-body" role="textbox" aria-multiline="true" aria-label={label} contentEditable suppressContentEditableWarning spellCheck
        onInput={() => { commit(serializeNotice(read(ref.current!))); refresh(); }}
        onKeyDown={onKeyDown}
        onPaste={(e) => { e.preventDefault(); insert(e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n")); }}
        onDrop={(e) => e.preventDefault()} />
    </div>
  );
}
