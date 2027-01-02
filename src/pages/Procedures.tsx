import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ExternalLink, FileText, Play, Search, X } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { LANGUAGE_NAME, audiences, clock, documents, languages, lessons, type Audience, type Procedure } from "@/lib/procedures";
import { LoadFailed } from "@/components/LoadFailed";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";

const AUDIENCE_LABEL: Record<Audience, MessageKey> = { porter: "procedures.porter", manager: "procedures.manager", owner: "procedures.owner" };
const LINK_SECONDS = 3600;
const RENEW_MS = 50 * 60_000; // antes de o endereço vencer

async function signedUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("procedures").createSignedUrl(path, LINK_SECONDS);
  return error ? null : data.signedUrl;
}

/** Procedures: cada função vê o próprio material. Aulas só em inglês; apostila e guia nos idiomas da função. */
export function Procedures() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Procedure[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("procedures").select("id, code, audience, language, kind, position, extra, title, moment, subtitle, steps, reminders, path, seconds, bytes").order("position");
    setFailed(!!error);
    if (!error) setItems((data ?? []) as Procedure[]);
  }, []);
  useEffect(() => void load(), [load]);

  // O idioma fica no endereço, não no computador: a recepção é compartilhada.
  const change = (next: Record<string, string | null>) => setParams((old) => {
    const p = new URLSearchParams(old);
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true });

  const all = items ?? [];
  const who = audiences(all);
  const audience = who.find((a) => a === params.get("for")) ?? who[0];
  const langs = audience ? languages(all, audience) : [];
  const lang = langs.find((l) => l === params.get("lang")) ?? langs[0];
  const groups = useMemo(() => (items && audience ? lessons(items, audience, query) : []), [items, audience, query]);
  const open = all.find((i) => i.kind === "video" && i.audience === audience && i.code === params.get("open"));

  return (
    <div className="page procedures">
      <header className="page-header">
        <div><h1>{t("procedures.title")}</h1><span className="hint">{t("procedures.subtitle")}</span></div>
      </header>
      {failed ? <LoadFailed onRetry={load} /> : items === null ? (
        <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>
      ) : !audience ? (
        <div className="card empty-state"><p className="muted">{t("procedures.empty")}</p></div>
      ) : (
        <>
          {who.length > 1 && <Tabs variant="underline" label={t("procedures.materialFor")} value={audience} onChange={(v) => { setQuery(""); change({ for: v, open: null }); }} items={who.map((a) => ({ value: a, label: t(AUDIENCE_LABEL[a]) }))} />}
          {open && <Player key={open.id} lesson={open} onClose={() => change({ open: null })} />}
          {lang && (
            <section className="card proc-written" aria-labelledby="proc-written">
              <div className="proc-head">
                <h2 id="proc-written">{t("procedures.written")}</h2>
                {langs.length > 1 && <Tabs size="sm" label={t("procedures.language")} value={lang} onChange={(v) => change({ lang: v })} items={langs.map((l) => ({ value: l, label: <span lang={l}>{LANGUAGE_NAME[l]}</span> }))} />}
              </div>
              <Documents key={`${audience}-${lang}`} items={documents(all, audience, lang)} />
            </section>
          )}
          <section className="proc-lessons" aria-labelledby="proc-lessons">
            <div className="proc-head">
              <h2 id="proc-lessons">{t("procedures.lessons")}</h2>
              <label className="filter-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" value={query} placeholder={t("procedures.search")} aria-label={t("procedures.search")} onChange={(e) => setQuery(e.target.value)} />
              </label>
            </div>
            {groups.length === 0 && <p className="muted">{t(query ? "procedures.noMatch" : "procedures.empty")}</p>}
            {groups.map((g) => (
              <div key={g.moment} className="proc-group">
                <h3>{g.moment}</h3>
                <ul>
                  {g.items.map((i) => (
                    <li key={i.id}>
                      <button type="button" className="proc-card" aria-current={i.id === open?.id ? "true" : undefined} onClick={() => change({ open: i.code })}>
                        <span className="proc-play" aria-hidden="true"><Play size={16} /></span>
                        <span className="proc-name">{i.title}</span>
                        {i.seconds != null && <span className="proc-time">{clock(i.seconds)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

/** Links já assinados: o clique abre a aba na hora, sem bloqueio de pop-up. */
function Documents({ items }: { items: Procedure[] }) {
  const { t } = useI18n();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const signedAt = useRef(0);
  const paths = items.map((i) => i.path).join("\n");

  const renew = useCallback(async () => {
    const list = paths.split("\n");
    const links = await Promise.all(list.map(signedUrl));
    const ok = links.every(Boolean);
    setFailed(!ok);
    if (!ok) return;
    signedAt.current = Date.now();
    setUrls(Object.fromEntries(list.map((p, n) => [p, links[n]!])));
  }, [paths]);
  useEffect(() => {
    void renew();
    const due = () => { if (!document.hidden && Date.now() - signedAt.current >= RENEW_MS) void renew(); };
    const timer = setInterval(due, 60_000);
    document.addEventListener("visibilitychange", due); // o computador pode ter dormido
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", due); };
  }, [renew]);

  if (failed) return <LoadFailed onRetry={renew} text={t("procedures.filesFailed")} />;
  return (
    <ul className="proc-docs">
      {items.map((i) => (
        <li key={i.id}>
          <a className="proc-doc" lang={i.language} hrefLang={i.language} href={urls[i.path]} target="_blank" rel="noopener noreferrer" aria-disabled={!urls[i.path] || undefined}>
            <FileText size={20} aria-hidden="true" />
            <span className="proc-doc-text"><b>{i.title}</b><small>{i.subtitle}</small></span>
            <ExternalLink size={16} aria-hidden="true" />
            <span className="sr-only" lang="en">{t("procedures.newTab")}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Player({ lesson, onClose }: { lesson: Procedure; onClose: () => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLElement>(null);
  const resumeAt = useRef(0);
  const retriedAt = useRef<number | null>(null);

  const sign = useCallback(async () => {
    const link = await signedUrl(lesson.path);
    setFailed(!link);
    setUrl(link);
  }, [lesson.path]);
  useEffect(() => { void sign(); }, [sign]);
  useEffect(() => { box.current?.scrollIntoView?.({ block: "start" }); box.current?.focus({ preventScroll: true }); }, []);

  // O endereço vence em 1 h: o primeiro erro pede outro e continua de onde parou; erro repetido avisa.
  function onError(video: HTMLVideoElement) {
    if (retriedAt.current !== null && Date.now() - retriedAt.current < RENEW_MS) { setUrl(null); setFailed(true); return; }
    retriedAt.current = Date.now();
    resumeAt.current = video.currentTime;
    void sign();
  }

  return (
    <section ref={box} tabIndex={-1} className="card proc-player" aria-labelledby="proc-open">
      <div className="proc-head">
        <div><h2 id="proc-open">{lesson.title}</h2>{lesson.subtitle && <span className="hint">{lesson.subtitle}</span>}</div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t("app.close")}><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="proc-stage">
        <div className="proc-video">
          {failed ? <LoadFailed onRetry={() => { retriedAt.current = null; return sign(); }} text={t("procedures.videoFailed")} /> : url ? (
            <video src={url} controls autoPlay muted playsInline preload="auto" aria-label={lesson.title}
              onLoadedMetadata={(e) => { if (resumeAt.current) e.currentTarget.currentTime = resumeAt.current; }} onError={(e) => onError(e.currentTarget)} />
          ) : <Skeleton rows={3} label={t("app.loading")} />}
        </div>
        <div className="proc-text">
          {lesson.steps.length > 0 && <><h3>{t("procedures.steps")}</h3><ol>{lesson.steps.map((s) => <li key={s}>{s}</li>)}</ol></>}
          {lesson.reminders.length > 0 && <div className="proc-remember"><h3>{t("procedures.remember")}</h3><ul>{lesson.reminders.map((s) => <li key={s}>{s}</li>)}</ul></div>}
        </div>
      </div>
    </section>
  );
}
