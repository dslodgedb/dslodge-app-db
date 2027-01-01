import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useLodgeState } from "@/lib/activeLodge";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { useSuppliers, type Supplier } from "./Deliveries";

type Bed = { id: string; number: number; label: string; active: boolean; status: "in_use" | "out_of_service" };
type Room = { id: string; code: string; kind: "room" | "apartment"; active: boolean; sort_order: number; beds: Bed[] };
type Fridge = { id: string; code: string; name: string; active: boolean };
type Machine = { id: string; code: string; label: string; kind: "wash" | "dry"; active: boolean };
type Tab = "rooms" | "fridges" | "laundry" | "suppliers" | "houses";
const TABS: Tab[] = ["rooms", "fridges", "laundry", "suppliers", "houses"];

/**
 * Cadastros (Admin): quartos e camas, geladeiras, máquinas, fornecedores e dados das casas.
 * "Remover" desativa; o histórico fica. `embedded`: aparece em Settings > Registers (sub-aba na chave `reg`).
 */
export function Structure({ embedded = false }: { embedded?: boolean }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const key = embedded ? "reg" : "tab";
  const raw = params.get(key) ?? "";
  const tab = (TABS.includes(raw as Tab) ? raw : "rooms") as Tab;
  const [lodgeId, setLodgeId] = useLodgeState();
  const change = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === "rooms") next.delete(key); else next.set(key, v);
    setParams(next, { replace: true });
  };
  const body = (
    <>
      <Tabs label={t("structure.title")} value={tab} onChange={change}
        items={[
          { value: "rooms", label: t("structure.tabRooms") }, { value: "fridges", label: t("structure.tabFridges") },
          { value: "laundry", label: t("structure.tabLaundry") }, { value: "suppliers", label: t("structure.tabSuppliers") },
          { value: "houses", label: t("structure.tabHouses") },
        ]} />
      {tab === "rooms" && <Rooms lodgeId={lodgeId} />}
      {tab === "fridges" && <Fridges lodgeId={lodgeId} />}
      {tab === "laundry" && <Laundry lodgeId={lodgeId} />}
      {tab === "suppliers" && <Suppliers />}
      {tab === "houses" && <Houses />}
    </>
  );
  if (embedded) return <div className="registers">{body}</div>;
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("structure.eyebrow")}</span>
          <h1>{t("structure.title")}</h1>
        </div>
        {tab !== "houses" && tab !== "suppliers" && <LodgeTabs value={lodgeId} onChange={setLodgeId} />}
      </header>
      {body}
    </section>
  );
}

/** Chama a função do banco; erro vira mensagem clara; sucesso recarrega. */
function useAction(reload: () => Promise<void>) {
  const { t } = useI18n();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (name: string, args: Record<string, unknown>, ok?: MessageKey) => {
    setError(null);
    const { error: e } = await supabase.rpc(name, args);
    if (e) { setError(t(errorKey(e))); return false; }
    if (ok) toast.success(t(ok));
    await reload();
    return true;
  }, [reload, t, toast]);
  return { run, error };
}

function Removed({ count, children }: { count: number; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <div className="removed-block">
      <button type="button" className="small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t("structure.removed", { n: count })}</button>
      {open && children}
    </div>
  );
}

function SimpleDialog({ title, submit, onClose, onSave, children, ready }: {
  title: string; submit: string; onClose: () => void; onSave: () => Promise<boolean>; children: ReactNode; ready: boolean;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    if (await onSave()) onClose();
    setBusy(false);
  }
  return (
    <Dialog title={title} onClose={onClose}
      footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="submit" form="structure-form" className="primary" disabled={busy || !ready}>{submit}</button></>}>
      <form id="structure-form" className="form" onSubmit={(e) => void go(e)}>{children}</form>
    </Dialog>
  );
}

function Rooms({ lodgeId }: { lodgeId: string }) {
  const { t } = useI18n();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [occupied, setOccupied] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Room | null>(null);
  const [renamingBed, setRenamingBed] = useState<Bed | null>(null);

  const load = useCallback(async () => {
    const [{ data: r, error: e1 }, { data: o, error: e2 }] = await Promise.all([
      supabase.from("rooms").select("id, code, kind, active, sort_order, beds(id, number, label, active, status)").eq("lodge_id", lodgeId).order("sort_order"),
      supabase.from("bed_occupancy").select("bed_id, stay_id").eq("lodge_id", lodgeId),
    ]);
    setFailed(!!(e1 || e2));
    if (e1 || e2) return setRooms(null);
    setRooms(((r ?? []) as Room[]).map((x) => ({ ...x, beds: [...x.beds].sort((a, b) => a.number - b.number) })));
    setOccupied(new Set(((o ?? []) as { bed_id: string; stay_id: string | null }[]).filter((x) => x.stay_id).map((x) => x.bed_id)));
  }, [lodgeId]);
  useEffect(() => { setRooms(null); void load(); }, [load]);
  const { run, error } = useAction(load);

  if (failed) return <LoadFailed onRetry={() => load()} />;
  if (!rooms) return <div className="card"><Skeleton rows={5} label={t("app.loading")} /></div>;
  const label = (r: Room) => t(r.kind === "apartment" ? "structure.apartmentN" : "structure.roomN", { code: r.code });
  const active = rooms.filter((r) => r.active);
  const gone = rooms.filter((r) => !r.active);
  const goneBeds = active.flatMap((r) => r.beds.filter((b) => !b.active).map((b) => ({ ...b, room: r })));
  const beds = active.reduce((n, r) => n + r.beds.filter((b) => b.active).length, 0);
  return (
    <>
      <div className="toolbar">
        <span className="muted">{t("structure.summary", { rooms: active.length, beds })}</span>
        <button type="button" className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> {t("structure.addRoom")}</button>
      </div>
      <Notice kind="error">{error}</Notice>
      <div className="structure-grid">
        {active.map((r) => (
          <article className="card structure-room" key={r.id}>
            <header>
              <h3>{label(r)}</h3>
              <div className="inline">
                <button type="button" className="small" onClick={() => void run("add_bed", { p_room: r.id })}>{t("structure.addBed")}</button>
                <button type="button" className="small" onClick={() => setRenaming(r)}>{t("structure.rename")}</button>
                <button type="button" className="small danger-outline" onClick={() => void run("set_room_active", { p_room: r.id, p_active: false })}>{t("structure.removeRoom")}</button>
              </div>
            </header>
            <ul className="bed-list">
              {r.beds.filter((b) => b.active).map((b) => (
                <li key={b.id}>
                  <span>{b.label}</span>
                  {occupied.has(b.id) && <span className="tag">{t("structure.occupied")}</span>}
                  <button type="button" className="small" aria-label={t("structure.renameBed", { n: b.label })} onClick={() => setRenamingBed(b)}>{t("structure.rename")}</button>
                  <span className="bed-slot">
                    {!occupied.has(b.id) && (
                      <button type="button" className="chip-x" aria-label={t("structure.removeBed", { n: b.label })} onClick={() => void run("set_bed_active", { p_bed: b.id, p_active: false })}>×</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <Removed count={gone.length + goneBeds.length}>
        <ul className="removed-list">
          {goneBeds.map((b) => (
            <li key={b.id}>
              <span>{t("structure.bedOf", { bed: b.label, room: label(b.room) })}</span>
              <button type="button" className="small" aria-label={t("structure.restoreBed", { n: b.label })} onClick={() => void run("set_bed_active", { p_bed: b.id, p_active: true })}>{t("structure.restore")}</button>
            </li>
          ))}
          {gone.map((r) => (
            <li key={r.id}>
              <span>{label(r)}</span>
              <button type="button" className="small" aria-label={t("structure.restoreRoom", { code: r.code })} onClick={() => void run("set_room_active", { p_room: r.id, p_active: true })}>{t("structure.restore")}</button>
            </li>
          ))}
        </ul>
      </Removed>
      {adding && <AddRoom lodgeId={lodgeId} onClose={() => setAdding(false)} run={run} />}
      {renaming && <RenameRoom room={renaming} onClose={() => setRenaming(null)} run={run} />}
      {renamingBed && <RenameBed bed={renamingBed} onClose={() => setRenamingBed(null)} run={run} />}
    </>
  );
}

function AddRoom({ lodgeId, onClose, run }: { lodgeId: string; onClose: () => void; run: ReturnType<typeof useAction>["run"] }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"room" | "apartment">("room");
  const [beds, setBeds] = useState("1");
  return (
    <SimpleDialog title={t("structure.addRoom")} submit={t("structure.addRoom")} onClose={onClose} ready={code.trim() !== ""}
      onSave={() => run("add_room", { p_lodge: lodgeId, p_code: code, p_kind: kind, p_beds: Number(beds) }, "structure.saved")}>
      <label>{t("structure.room")}<input required value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} autoFocus /></label>
      <label>{t("structure.type")}
        <select value={kind} onChange={(e) => setKind(e.target.value as "room" | "apartment")}>
          <option value="room">{t("structure.kindRoom")}</option>
          <option value="apartment">{t("structure.kindApartment")}</option>
        </select>
      </label>
      <label>{t("structure.beds")}<input type="number" min={1} max={12} value={beds} onChange={(e) => setBeds(e.target.value)} /></label>
    </SimpleDialog>
  );
}

function RenameRoom({ room, onClose, run }: { room: Room; onClose: () => void; run: ReturnType<typeof useAction>["run"] }) {
  const { t } = useI18n();
  const [code, setCode] = useState(room.code);
  return (
    <SimpleDialog title={t("structure.rename")} submit={t("app.save")} onClose={onClose} ready={code.trim() !== ""} onSave={() => run("rename_room", { p_room: room.id, p_code: code }, "structure.saved")}>
      <label>{t("structure.room")}<input required value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} autoFocus /></label>
    </SimpleDialog>
  );
}

function RenameBed({ bed, onClose, run }: { bed: Bed; onClose: () => void; run: ReturnType<typeof useAction>["run"] }) {
  const { t } = useI18n();
  const [label, setLabel] = useState(bed.label);
  return (
    <SimpleDialog title={t("structure.renameBed", { n: bed.label })} submit={t("app.save")} onClose={onClose} ready={label.trim() !== ""} onSave={() => run("rename_bed", { p_bed: bed.id, p_label: label }, "structure.saved")}>
      <label>{t("structure.bedName")}<input required value={label} maxLength={12} onChange={(e) => setLabel(e.target.value)} autoFocus /></label>
    </SimpleDialog>
  );
}

function Fridges({ lodgeId }: { lodgeId: string }) {
  const { t } = useI18n();
  const [list, setList] = useState<Fridge[] | null>(null);
  const [dialog, setDialog] = useState<null | "add" | Fridge>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from("fridges").select("id, code, name, active, sort_order").eq("lodge_id", lodgeId).order("sort_order");
    setFailed(!!e);
    setList(e ? null : (data ?? []) as Fridge[]);
  }, [lodgeId]);
  useEffect(() => { setList(null); void load(); }, [load]);
  const { run, error } = useAction(load);
  if (failed) return <LoadFailed onRetry={() => load()} />;
  if (!list) return <div className="card"><Skeleton rows={3} label={t("app.loading")} /></div>;
  const active = list.filter((f) => f.active);
  const gone = list.filter((f) => !f.active);
  return (
    <>
      <div className="toolbar"><span className="muted">{t("structure.fridgesCount", { n: active.length })}</span><button type="button" className="primary" onClick={() => setDialog("add")}><Plus size={16} aria-hidden="true" /> {t("structure.addFridge")}</button></div>
      <Notice kind="error">{error}</Notice>
      <ul className="item-list">
        {active.map((f) => (
          <li key={f.id} className="card">
            <span><strong>{f.name}</strong> <span className="muted">{f.code}</span></span>
            <span className="inline">
              <button type="button" className="small" onClick={() => setDialog(f)}>{t("structure.rename")}</button>
              <button type="button" className="small danger-outline" aria-label={t("structure.removeNamed", { name: f.name })} onClick={() => void run("set_fridge_active", { p_fridge: f.id, p_active: false })}>{t("structure.remove")}</button>
            </span>
          </li>
        ))}
      </ul>
      <Removed count={gone.length}>
        <ul className="removed-list">
          {gone.map((f) => (
            <li key={f.id}><span>{f.name}</span><button type="button" className="small" aria-label={t("structure.restoreNamed", { name: f.name })} onClick={() => void run("set_fridge_active", { p_fridge: f.id, p_active: true })}>{t("structure.restore")}</button></li>
          ))}
        </ul>
      </Removed>
      {dialog && <NamedDialog title={dialog === "add" ? t("structure.addFridge") : t("structure.rename")} submit={dialog === "add" ? t("structure.addFridge") : t("app.save")} initial={dialog === "add" ? "" : dialog.name}
        onClose={() => setDialog(null)} onSave={(name) => (dialog === "add" ? run("add_fridge", { p_lodge: lodgeId, p_name: name }, "structure.saved") : run("rename_fridge", { p_fridge: dialog.id, p_name: name }, "structure.saved"))} />}
    </>
  );
}

function NamedDialog({ title, submit, initial, onClose, onSave, kind }: {
  title: string; submit: string; initial: string; onClose: () => void; onSave: (name: string, kind: "wash" | "dry") => Promise<boolean>; kind?: boolean;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [k, setK] = useState<"wash" | "dry">("wash");
  return (
    <SimpleDialog title={title} submit={submit} onClose={onClose} ready={name.trim() !== ""} onSave={() => onSave(name, k)}>
      <label>{t("structure.name")}<input required value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      {kind && (
        <label>{t("structure.type")}
          <select value={k} onChange={(e) => setK(e.target.value as "wash" | "dry")}>
            <option value="wash">{t("structure.wash")}</option>
            <option value="dry">{t("structure.dry")}</option>
          </select>
        </label>
      )}
    </SimpleDialog>
  );
}

function Laundry({ lodgeId }: { lodgeId: string }) {
  const { t } = useI18n();
  const [list, setList] = useState<Machine[] | null>(null);
  const [dialog, setDialog] = useState<null | "add" | Machine>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from("laundry_machines").select("id, code, label, kind, active, sort_order").eq("lodge_id", lodgeId).order("sort_order");
    setFailed(!!e);
    setList(e ? null : (data ?? []) as Machine[]);
  }, [lodgeId]);
  useEffect(() => { setList(null); void load(); }, [load]);
  const { run, error } = useAction(load);
  if (failed) return <LoadFailed onRetry={() => load()} />;
  if (!list) return <div className="card"><Skeleton rows={3} label={t("app.loading")} /></div>;
  const active = list.filter((m) => m.active);
  const gone = list.filter((m) => !m.active);
  return (
    <>
      <div className="toolbar"><span className="muted">{t("structure.machinesCount", { n: active.length })}</span><button type="button" className="primary" onClick={() => setDialog("add")}><Plus size={16} aria-hidden="true" /> {t("structure.addMachine")}</button></div>
      <Notice kind="error">{error}</Notice>
      <ul className="item-list">
        {active.map((m) => (
          <li key={m.id} className="card">
            <span><strong>{m.label}</strong> <span className="tag">{t(m.kind === "wash" ? "structure.wash" : "structure.dry")}</span></span>
            <span className="inline">
              <button type="button" className="small" onClick={() => setDialog(m)}>{t("structure.rename")}</button>
              <button type="button" className="small danger-outline" aria-label={t("structure.removeNamed", { name: m.label })} onClick={() => void run("set_laundry_machine_active", { p_machine: m.id, p_active: false })}>{t("structure.remove")}</button>
            </span>
          </li>
        ))}
      </ul>
      <Removed count={gone.length}>
        <ul className="removed-list">
          {gone.map((m) => (
            <li key={m.id}><span>{m.label}</span><button type="button" className="small" aria-label={t("structure.restoreNamed", { name: m.label })} onClick={() => void run("set_laundry_machine_active", { p_machine: m.id, p_active: true })}>{t("structure.restore")}</button></li>
          ))}
        </ul>
      </Removed>
      {dialog && <NamedDialog kind={dialog === "add"} title={dialog === "add" ? t("structure.addMachine") : t("structure.rename")} submit={dialog === "add" ? t("structure.addMachine") : t("app.save")} initial={dialog === "add" ? "" : dialog.label}
        onClose={() => setDialog(null)}
        onSave={(name, kind) => (dialog === "add" ? run("add_laundry_machine", { p_lodge: lodgeId, p_kind: kind, p_label: name }, "structure.saved") : run("rename_laundry_machine", { p_machine: dialog.id, p_label: name }, "structure.saved"))} />}
    </>
  );
}

type HouseRow = { id: string; name: string; short_name: string; has_dinner: boolean; has_laundry: boolean; active: boolean; report_prefix: string; linen_weekday?: number };

function Houses() {
  const { t } = useI18n();
  const { refresh } = useAuth();
  const toast = useToast();
  const [houses, setHouses] = useState<HouseRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from("lodges").select("id, name, short_name, has_dinner, has_laundry, active, report_prefix, linen_weekday").order("created_at");
    setFailed(!!e);
    setHouses(e ? null : (data ?? []) as HouseRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function setActive(h: HouseRow, active: boolean) {
    setError(null);
    const { error: e } = await supabase.rpc("set_lodge_active", { p_lodge: h.id, p_active: active });
    if (e) return setError(t(errorKey(e)));
    await refresh?.();
    toast.success(t("structure.saved"));
    await load();
  }

  if (failed) return <LoadFailed onRetry={() => load()} />;
  if (!houses) return <div className="card"><Skeleton rows={3} label={t("app.loading")} /></div>;
  return (
    <>
      <div className="toolbar"><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> {t("structure.addHouse")}</button></div>
      <Notice kind="error">{error}</Notice>
      <div className="settings-grid">
        {houses.map((h) => (
          <div key={h.id}>
            <HouseForm lodge={h} action={<button type="button" className="ghost" onClick={() => void setActive(h, !h.active)}>{h.active ? t("structure.deactivateHouse") : t("structure.reactivateHouse")}</button>} />
          </div>
        ))}
      </div>
      {adding && <AddHouse onClose={() => setAdding(false)} onDone={async () => { setAdding(false); await refresh?.(); await load(); }} />}
    </>
  );
}

function AddHouse({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const { t } = useI18n();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [dinner, setDinner] = useState(false);
  const [laundry, setLaundry] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = code.toUpperCase().replace(/[^A-Z_]/g, "");
  async function save() {
    setError(null);
    const { error: e } = await supabase.rpc("add_lodge", { p_code: clean, p_name: name, p_short: short, p_has_dinner: dinner, p_has_laundry: laundry });
    if (e) return setError(t(errorKey(e)));
    toast.success(t("structure.saved"));
    await onDone();
  }
  return (
    <Dialog title={t("structure.addHouse")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" disabled={clean.length < 2 || !name.trim() || !short.trim()} onClick={() => void save()}>{t("app.save")}</button></>}>
      <label className="form">{t("structure.houseCode")}<input value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} /></label>
      <label className="form">{t("structure.name")}<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      <label className="form">{t("structure.shortName")}<input value={short} maxLength={20} onChange={(e) => setShort(e.target.value)} /></label>
      <label className="switch-row"><span>{t("structure.dinner")}</span><input type="checkbox" role="switch" checked={dinner} onChange={(e) => setDinner(e.target.checked)} aria-label={t("structure.dinner")} /></label>
      <label className="switch-row"><span>{t("structure.laundry")}</span><input type="checkbox" role="switch" checked={laundry} onChange={(e) => setLaundry(e.target.checked)} aria-label={t("structure.laundry")} /></label>
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}

function HouseForm({ lodge, action }: { action: ReactNode; lodge: { id: string; name: string; short_name: string; has_dinner: boolean; has_laundry: boolean; report_prefix?: string; linen_weekday?: number } }) {
  const { t } = useI18n();
  const { refresh } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(lodge.name);
  const [short, setShort] = useState(lodge.short_name);
  const [dinner, setDinner] = useState(lodge.has_dinner);
  const [laundry, setLaundry] = useState(lodge.has_laundry);
  const [prefix, setPrefix] = useState(lodge.report_prefix ?? "");
  const [linenDay, setLinenDay] = useState(String(lodge.linen_weekday ?? 3));
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setError(null);
    if (lodge.report_prefix !== undefined && prefix !== lodge.report_prefix) {
      const { error: pe } = await supabase.rpc("set_lodge_report_prefix", { p_lodge: lodge.id, p_prefix: prefix });
      if (pe) return setError(t(errorKey(pe)));
    }
    if (lodge.linen_weekday !== undefined && Number(linenDay) !== lodge.linen_weekday) {
      const { error: le } = await supabase.rpc("set_linen_weekday", { p_lodge: lodge.id, p_weekday: Number(linenDay) });
      if (le) return setError(t(errorKey(le)));
    }
    const { error: e } = await supabase.rpc("update_lodge", { p_lodge: lodge.id, p_name: name, p_short_name: short, p_has_dinner: dinner, p_has_laundry: laundry });
    if (e) return setError(t(errorKey(e)));
    await refresh?.();
    toast.success(t("structure.saved"));
  }
  return (
    <article className="card system-section">
      <h2 className="section-title">{lodge.short_name}</h2>
      <div className="system-fields">
        <label className="filter-field"><span>{t("structure.name")}</span><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
        <label className="filter-field"><span>{t("structure.shortName")}</span><input value={short} maxLength={30} onChange={(e) => setShort(e.target.value)} /></label>
        {lodge.report_prefix !== undefined && (
          <label className="filter-field"><span>{t("report.prefix")}</span><input value={prefix} maxLength={3} onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} aria-describedby="prefix-hint" /><small id="prefix-hint" className="hint">{t("report.prefixHint")}</small></label>
        )}
        {lodge.linen_weekday !== undefined && (
          <label className="filter-field"><span>{t("structure.linenDay")}</span>
            <select value={linenDay} onChange={(e) => setLinenDay(e.target.value)} aria-label={t("structure.linenDay")} aria-describedby="linen-hint">
              {(["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const).map((d, i) => <option key={d} value={i + 1}>{t(`linen.${d}`)}</option>)}
            </select>
            <small id="linen-hint" className="hint">{t("structure.linenDayHint")}</small>
          </label>
        )}
      </div>
      <label className="switch-row"><span>{t("structure.dinner")}</span><input type="checkbox" role="switch" checked={dinner} onChange={(e) => setDinner(e.target.checked)} aria-label={t("structure.dinner")} /></label>
      <label className="switch-row"><span>{t("structure.laundry")}</span><input type="checkbox" role="switch" checked={laundry} onChange={(e) => setLaundry(e.target.checked)} aria-label={t("structure.laundry")} /></label>
      <Notice kind="error">{error}</Notice>
      <div className="button-row"><button type="button" className="primary" onClick={() => void save()}>{t("app.save")}</button>{action}</div>
    </article>
  );
}


function Suppliers() {
  const { t } = useI18n();
  const { suppliers, failed, reload } = useSuppliers(false);
  const [dialog, setDialog] = useState<null | "add" | Supplier>(null);
  const { run, error } = useAction(reload);
  if (failed) return <LoadFailed onRetry={() => reload()} />;
  if (!suppliers) return <div className="card"><Skeleton rows={3} label={t("app.loading")} /></div>;
  const active = suppliers.filter((s) => s.active);
  const gone = suppliers.filter((s) => !s.active);
  const flags = (s: Supplier) => [s.require_batch && t("suppliers.fBatch"), s.require_best_before && t("suppliers.fBestBefore"), s.require_temperature && t("suppliers.fTemperature"), s.links_order && t("suppliers.fLinksOrder")].filter(Boolean) as string[];
  const save = (s: Supplier | null, f: SupplierForm) => (s
    ? run("update_supplier", { p_id: s.id, p_name: f.name, p_batch: f.batch, p_best_before: f.bestBefore, p_temperature: f.temperature, p_links_order: f.linksOrder, p_active: s.active }, "structure.saved")
    : run("add_supplier", { p_name: f.name, p_batch: f.batch, p_best_before: f.bestBefore, p_temperature: f.temperature, p_links_order: f.linksOrder }, "structure.saved"));
  return (
    <>
      <div className="toolbar"><span className="muted">{t("suppliers.hint")}</span><button type="button" className="primary" onClick={() => setDialog("add")}><Plus size={16} aria-hidden="true" /> {t("suppliers.add")}</button></div>
      <Notice kind="error">{error}</Notice>
      <ul className="item-list">
        {active.map((s) => (
          <li key={s.id} className="card">
            <span className="supplier-main"><strong>{s.name}</strong> {flags(s).map((f) => <span key={f} className="tag">{f}</span>)}</span>
            <span className="inline">
              <button type="button" className="small" aria-label={t("structure.editNamed", { name: s.name })} onClick={() => setDialog(s)}>{t("structure.edit")}</button>
              <button type="button" className="small danger-outline" aria-label={t("structure.removeNamed", { name: s.name })} onClick={() => void run("update_supplier", { p_id: s.id, p_name: s.name, p_batch: s.require_batch, p_best_before: s.require_best_before, p_temperature: s.require_temperature, p_links_order: s.links_order, p_active: false })}>{t("structure.remove")}</button>
            </span>
          </li>
        ))}
      </ul>
      <Removed count={gone.length}>
        <ul className="removed-list">
          {gone.map((s) => (
            <li key={s.id}><span>{s.name}</span><button type="button" className="small" aria-label={t("structure.restoreNamed", { name: s.name })} onClick={() => void run("update_supplier", { p_id: s.id, p_name: s.name, p_batch: s.require_batch, p_best_before: s.require_best_before, p_temperature: s.require_temperature, p_links_order: s.links_order, p_active: true })}>{t("structure.restore")}</button></li>
          ))}
        </ul>
      </Removed>
      {dialog && <SupplierDialog initial={dialog === "add" ? null : dialog} onClose={() => setDialog(null)} onSave={(f) => save(dialog === "add" ? null : dialog, f)} />}
    </>
  );
}

type SupplierForm = { name: string; batch: boolean; bestBefore: boolean; temperature: boolean; linksOrder: boolean };

function SupplierDialog({ initial, onClose, onSave }: { initial: Supplier | null; onClose: () => void; onSave: (f: SupplierForm) => Promise<boolean> }) {
  const { t } = useI18n();
  const [f, setF] = useState<SupplierForm>({ name: initial?.name ?? "", batch: initial?.require_batch ?? false, bestBefore: initial?.require_best_before ?? false, temperature: initial?.require_temperature ?? false, linksOrder: initial?.links_order ?? false });
  return (
    <SimpleDialog title={initial ? t("suppliers.edit") : t("suppliers.add")} submit={initial ? t("app.save") : t("suppliers.add")} onClose={onClose} ready={f.name.trim().length > 0} onSave={() => onSave(f)}>
      <label>{t("suppliers.name")}<input value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></label>
      <p className="hint">{t("suppliers.requiredHint")}</p>
      <label className="switch-row"><span>{t("suppliers.fBatch")}</span><input type="checkbox" role="switch" checked={f.batch} onChange={(e) => setF({ ...f, batch: e.target.checked })} aria-label={t("suppliers.fBatch")} /></label>
      <label className="switch-row"><span>{t("suppliers.fBestBefore")}</span><input type="checkbox" role="switch" checked={f.bestBefore} onChange={(e) => setF({ ...f, bestBefore: e.target.checked })} aria-label={t("suppliers.fBestBefore")} /></label>
      <label className="switch-row"><span>{t("suppliers.fTemperature")}</span><input type="checkbox" role="switch" checked={f.temperature} onChange={(e) => setF({ ...f, temperature: e.target.checked })} aria-label={t("suppliers.fTemperature")} /></label>
      <label className="switch-row"><span>{t("suppliers.fLinksOrder")}</span><input type="checkbox" role="switch" checked={f.linksOrder} onChange={(e) => setF({ ...f, linksOrder: e.target.checked })} aria-label={t("suppliers.fLinksOrder")} /></label>
    </SimpleDialog>
  );
}
