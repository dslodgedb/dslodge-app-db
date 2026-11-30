// API local compatível com o Supabase (PostgREST + login mínimo) sobre o Postgres local.
// Serve só para tirar prints e demonstrações com dados FICTÍCIOS; nunca aponte para produção.
//   LOCAL_PG_URL=postgresql://postgres@localhost:54322/dslodge_demo node scripts/local-api.mjs
// Login: qualquer e-mail que exista em auth.users, senha = LOCAL_API_PASSWORD (padrão "Demo-2026-local").
import http from "node:http";
import { createHmac } from "node:crypto";
import pg from "pg";

const PORT = Number(process.env.LOCAL_API_PORT ?? 54321);
const DB = process.env.LOCAL_PG_URL ?? "postgresql://postgres@localhost:54322/dslodge_demo";
const PASSWORD = process.env.LOCAL_API_PASSWORD ?? "Demo-2026-local";
const SECRET = "local-demo-secret";
const pool = new pg.Pool({ connectionString: DB, max: 8 });

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const sign = (payload) => {
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64(payload);
  return `${head}.${body}.${createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
};
const decode = (token) => {
  try {
    const [h, p, s] = token.split(".");
    if (s !== createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")) return null;
    const c = JSON.parse(Buffer.from(p, "base64url").toString());
    return c.exp && c.exp < Date.now() / 1000 ? null : c;
  } catch { return null; }
};
export const anonKey = sign({ role: "anon", iss: "local", exp: 4102444800 });

const ident = (s) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) throw httpError(400, "PGRST100", `identificador inválido: ${s}`);
  return `"${s}"`;
};
const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });

// ---------- catálogo (colunas e chaves estrangeiras) ----------
let catalog;
async function loadCatalog() {
  const cols = await pool.query(`select c.relname as t, a.attname as col, format_type(a.atttypid, a.atttypmod) as type
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','v','m','p') and a.attnum > 0 and not a.attisdropped`);
  const fks = await pool.query(`select con.conname, ct.relname as from_t, rt.relname as to_t,
      (select array_agg(a.attname::text order by k.ord) from unnest(con.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum) as from_cols,
      (select array_agg(a.attname::text order by k.ord) from unnest(con.confkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum) as to_cols
    from pg_constraint con join pg_class ct on ct.oid = con.conrelid join pg_class rt on rt.oid = con.confrelid
    join pg_namespace n on n.oid = ct.relnamespace where con.contype = 'f' and n.nspname = 'public'`);
  const types = {};
  for (const r of cols.rows) (types[r.t] ??= {})[r.col] = r.type;
  catalog = { types, fks: fks.rows };
}

// ---------- select com embutidos ----------
function splitTop(s, sep = ",") {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++; else if (ch === ")") depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out;
}
function parseSelect(sel) {
  return splitTop(sel).map((raw) => {
    const item = raw.trim();
    const m = item.match(/^(?:([A-Za-z0-9_]+):)?([A-Za-z0-9_*]+)(?:!([A-Za-z0-9_]+))?(?:\((.*)\))?$/s);
    if (!m) throw httpError(400, "PGRST100", `select inválido: ${item}`);
    const [, alias, name, hint, inner] = m;
    return inner !== undefined ? { embed: true, alias: alias ?? name, table: name, hint: hint === "inner" ? undefined : hint, inner_join: hint === "inner", inner: inner.trim() === "" ? "*" : inner } : { embed: false, name, alias };
  });
}
let aliasN = 0;
function selectList(table, ref, sel, ctx) {
  const items = parseSelect(sel || "*");
  const parts = [];
  for (const it of items) {
    if (!it.embed) {
      if (it.name === "*") { for (const c of Object.keys(catalog.types[table] ?? {})) parts.push(`${ref}.${ident(c)}`); }
      else parts.push(`${ref}.${ident(it.name)}${it.alias ? ` as ${ident(it.alias)}` : ""}`);
      continue;
    }
    const to = it.table;
    if (!catalog.types[to]) throw httpError(400, "PGRST200", `relação não encontrada: ${to}`);
    const rels = [];
    for (const fk of catalog.fks) {
      if (fk.from_t === table && fk.to_t === to) rels.push({ many: false, mine: fk.from_cols, theirs: fk.to_cols, name: fk.conname });
      if (fk.from_t === to && fk.to_t === table) rels.push({ many: true, mine: fk.to_cols, theirs: fk.from_cols, name: fk.conname });
    }
    const rel = (it.hint && rels.find((r) => r.name === it.hint || r.theirs.includes(it.hint) || r.mine.includes(it.hint))) || rels[0];
    // Como o PostgREST de verdade: duas relações possíveis e nenhuma dica = erro (a tela fica vazia em produção).
    if (!it.hint && rels.length > 1) throw httpError(300, "PGRST201", `Could not embed because more than one relationship was found for '${table}' and '${to}'`);
    if (!rel) throw httpError(400, "PGRST200", `sem relação entre ${table} e ${to}`);
    const a = `e${++aliasN}`;
    let cond = rel.mine.map((c, i) => `${a}.${ident(rel.theirs[i])} = ${ref}.${ident(c)}`).join(" and ");
    // filtros sobre o embutido (ex.: stays.lodge_id=eq.X) e !inner (só pais que têm filho)
    for (const [k, v] of ctx?.query ?? []) {
      const dot = k.indexOf(".");
      if (dot > 0 && (k.slice(0, dot) === it.alias || k.slice(0, dot) === to)) cond += ` and ${oneFilter(to, a, k.slice(dot + 1), v, ctx.params)}`;
    }
    if (it.inner_join && ref === "t") ctx.inner.push(`exists (select 1 from public.${ident(to)} ${a} where ${cond})`);
    const inner = selectList(to, a, it.inner, ctx);
    parts.push(rel.many
      ? `(select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select ${inner} from public.${ident(to)} ${a} where ${cond}) x) as ${ident(it.alias)}`
      : `(select to_jsonb(x) from (select ${inner} from public.${ident(to)} ${a} where ${cond} limit 1) x) as ${ident(it.alias)}`);
  }
  return parts.join(", ");
}

// ---------- filtros ----------
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function cond(table, ref, col, op, val, params) {
  const type = catalog.types[table]?.[col];
  if (!type) throw httpError(400, "42703", `coluna inexistente: ${table}.${col}`);
  const c = `${ref}.${ident(col)}`;
  const p = (v) => { params.push(v); return `$${params.length}`; };
  switch (op) {
    case "eq": return `${c} = ${p(val)}`;
    case "neq": return `${c} <> ${p(val)}`;
    case "gt": return `${c} > ${p(val)}`;
    case "gte": return `${c} >= ${p(val)}`;
    case "lt": return `${c} < ${p(val)}`;
    case "lte": return `${c} <= ${p(val)}`;
    case "like": return `${c}::text like ${p(val.replaceAll("*", "%"))}`;
    case "ilike": return `${c}::text ilike ${p(val.replaceAll("*", "%"))}`;
    case "is": return val === "null" ? `${c} is null` : val === "true" ? `${c} is true` : `${c} is false`;
    case "in": return `${c}::text = any(${p(splitTop(val.replace(/^\(|\)$/g, "")).map((s) => s.replace(/^"|"$/g, "")))}::text[])`;
    case "cs": return `${c} @> ${p(val)}::${type}`;
    case "cd": return `${c} <@ ${p(val)}::${type}`;
    case "ov": return `${c} && ${p(val)}::${type}`;
    default: throw httpError(400, "PGRST100", `operador não suportado: ${op}`);
  }
}
function oneFilter(table, ref, key, raw, params) {
  if (key === "or" || key === "and") {
    const inner = raw.replace(/^\(|\)$/g, "");
    const parts = splitTop(inner).map((c) => {
      if (/^(or|and)\(/.test(c)) return oneFilter(table, ref, c.slice(0, c.indexOf("(")), c.slice(c.indexOf("(")), params);
      const m = c.match(/^([A-Za-z0-9_]+)\.(not\.)?([a-z]+)\.(.*)$/s);
      if (!m) throw httpError(400, "PGRST100", `filtro inválido: ${c}`);
      const s = cond(table, ref, m[1], m[3], m[4], params);
      return m[2] ? `not (${s})` : s;
    });
    return `(${parts.join(key === "or" ? " or " : " and ")})`;
  }
  const m = raw.match(/^(not\.)?([a-z]+)\.(.*)$/s);
  if (!m) throw httpError(400, "PGRST100", `filtro inválido: ${key}=${raw}`);
  const s = cond(table, ref, key, m[2], m[3], params);
  return m[1] ? `not (${s})` : s;
}
function whereOf(table, ref, query, params, extra = []) {
  const out = [...extra];
  for (const [k, v] of query) if (!RESERVED.has(k) && !k.includes(".")) out.push(oneFilter(table, ref, k, v, params));
  return out.length ? ` where ${out.join(" and ")}` : "";
}
function orderOf(ref, order) {
  if (!order) return "";
  return " order by " + splitTop(order).map((o) => {
    const [col, ...mods] = o.split(".");
    return `${ref}.${ident(col)} ${mods.includes("desc") ? "desc" : "asc"}${mods.includes("nullsfirst") ? " nulls first" : mods.includes("nullslast") ? " nulls last" : ""}`;
  }).join(", ");
}

// ---------- execução com RLS ----------
async function withRole(claims, fn) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims ?? { role: "anon" })]);
    await client.query(`set local role ${claims?.role === "authenticated" ? "authenticated" : "anon"}`);
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally { client.release(); }
}

async function rest(req, url, body, claims) {
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  const prefer = String(req.headers.prefer ?? "");
  const wantsObject = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
  const q = [...url.searchParams.entries()];
  const get = (k) => url.searchParams.get(k);

  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    const args = req.method === "GET" ? Object.fromEntries(q) : (body ?? {});
    const cands = (await pool.query(`select p.oid, p.proargnames as names, p.proargtypes::oid[] as types, p.pronargdefaults as nd, p.proretset as isset, p.prorettype = 'void'::regtype as isvoid
      from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn])).rows;
    const keys = Object.keys(args);
    let pick;
    for (const c of cands.sort((a, b) => (a.names?.length ?? 0) - (b.names?.length ?? 0))) {
      const names = c.names ?? [];
      const n = c.types.length;
      const required = names.slice(0, n - c.nd);
      if (keys.every((k) => names.slice(0, n).includes(k)) && required.every((k) => keys.includes(k))) { pick = c; break; }
    }
    if (!pick) throw httpError(404, "PGRST202", `função não encontrada: ${fn}(${keys.join(", ")})`);
    const typeNames = (await pool.query("select format_type(unnest($1::oid[]), null) as t", [pick.types])).rows.map((r) => r.t);
    const params = [], parts = [];
    keys.forEach((k) => {
      const t = typeNames[(pick.names ?? []).indexOf(k)];
      let v = args[k];
      if (v !== null && typeof v === "object" && !(Array.isArray(v) && !/json/.test(t))) v = JSON.stringify(v);
      params.push(v);
      parts.push(`${ident(k)} => $${params.length}::${t}`);
    });
    const call = `public.${ident(fn)}(${parts.join(", ")})`;
    return withRole(claims, async (c) => {
      if (pick.isset) return { rows: (await c.query(`select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) as j from ${call} f`, params)).rows[0].j, status: 200 };
      if (pick.isvoid) { await c.query(`select ${call}`, params); return { rows: null, status: 204 }; }
      return { rows: (await c.query(`select to_jsonb(r.v) as j from (select ${call} as v) r`, params)).rows[0].j, status: 200 };
    });
  }

  const table = path.split("/")[0];
  if (!catalog.types[table]) throw httpError(404, "PGRST205", `tabela não encontrada: ${table}`);
  const T = `public.${ident(table)}`;
  const sel = get("select") ?? "*";

  if (req.method === "GET" || req.method === "HEAD") {
    return withRole(claims, async (c) => {
      const params = [];
      const ctx = { query: q, params, inner: [] };
      const list = selectList(table, "t", sel, ctx);
      const where = whereOf(table, "t", q, params, ctx.inner);
      let sql = `select ${list} from ${T} t${where}${orderOf("t", get("order"))}`;
      if (get("limit")) sql += ` limit ${Number(get("limit")) | 0}`;
      if (get("offset")) sql += ` offset ${Number(get("offset")) | 0}`;
      const rows = (await c.query(`select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (${sql}) r`, params)).rows[0].j;
      let total = null;
      if (/count=/.test(prefer)) {
        const p2 = [];
        const ctx2 = { query: q, params: p2, inner: [] };
        selectList(table, "t", sel, ctx2);
        total = Number((await c.query(`select count(*)::int as n from ${T} t${whereOf(table, "t", q, p2, ctx2.inner)}`, p2)).rows[0].n);
      }
      return { rows, status: 200, total, offset: Number(get("offset") ?? 0) };
    });
  }

  const returning = /return=representation/.test(prefer);
  const bodies = Array.isArray(body) ? body : [body];
  return withRole(claims, async (c) => {
    const params = [];
    let cte;
    if (req.method === "POST") {
      const cols = [...new Set(bodies.flatMap((b) => Object.keys(b)))];
      params.push(JSON.stringify(bodies));
      const conflict = get("on_conflict");
      const merge = /resolution=merge-duplicates/.test(prefer) && conflict;
      const sets = merge ? ` on conflict (${conflict.split(",").map(ident).join(", ")}) do update set ${cols.filter((x) => !conflict.split(",").includes(x)).map((x) => `${ident(x)} = excluded.${ident(x)}`).join(", ")}` : "";
      cte = `insert into ${T} (${cols.map(ident).join(", ")}) select ${cols.map(ident).join(", ")} from jsonb_populate_recordset(null::${T}, $1::jsonb)${sets} returning *`;
    } else if (req.method === "PATCH") {
      const cols = Object.keys(body ?? {});
      params.push(JSON.stringify(body));
      const where = whereOf(table, T, q, params);
      cte = `update ${T} set ${cols.map((k) => `${ident(k)} = (jsonb_populate_record(null::${T}, $1::jsonb)).${ident(k)}`).join(", ")}${where} returning *`;
    } else if (req.method === "DELETE") {
      cte = `delete from ${T}${whereOf(table, T, q, params)} returning *`;
    } else throw httpError(405, "PGRST117", "método não suportado");
    const out = (await c.query(`with w as (${cte}) select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as j from (select ${selectList(table, "t", sel, { query: [], params, inner: [] })} from w t) r`, params)).rows[0].j;
    return { rows: returning ? out : null, status: returning ? (req.method === "POST" ? 201 : 200) : (req.method === "POST" ? 201 : 204) };
  });
}

// ---------- login mínimo ----------
async function session(userRow) {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: userRow.id, aud: "authenticated", role: "authenticated", email: userRow.email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
  const claims = { sub: userRow.id, email: userRow.email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 86400, amr: [{ method: "password", timestamp: now }], session_id: userRow.id };
  return { access_token: sign(claims), token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: sign({ rt: userRow.id, exp: now + 86400 * 30 }), user };
}
async function auth(req, url, body) {
  const route = url.pathname.replace(/^\/auth\/v1/, "");
  if (route === "/token") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const r = await pool.query("select id, email from auth.users where lower(email) = lower($1)", [body.email ?? ""]);
      if (!r.rows[0] || body.password !== PASSWORD) return { status: 400, body: { error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" } };
      return { status: 200, body: await session(r.rows[0]) };
    }
    if (grant === "refresh_token") {
      const c = decode(body.refresh_token ?? "");
      const r = c && (await pool.query("select id, email from auth.users where id = $1", [c.rt])).rows[0];
      return r ? { status: 200, body: await session(r) } : { status: 400, body: { error: "invalid_grant", error_description: "Invalid Refresh Token" } };
    }
  }
  if (route === "/user") {
    const claims = decode(String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
    if (!claims?.sub) return { status: 401, body: { message: "invalid JWT" } };
    const r = (await pool.query("select id, email from auth.users where id = $1", [claims.sub])).rows[0];
    return { status: 200, body: (await session(r)).user };
  }
  if (route === "/logout") return { status: 204, body: null };
  if (route === "/otp" || route === "/verify") return { status: 200, body: {} };
  return { status: 404, body: { message: "não suportado no modo local" } };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept, accept-profile, content-profile, range",
  "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS",
  "access-control-expose-headers": "content-range",
};
const send = (res, status, body, extra = {}) => {
  const data = body === null || body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { ...CORS, "content-type": "application/json", ...extra });
  res.end(data);
};

await loadCatalog();
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
  try {
    if (url.pathname.startsWith("/auth/v1/")) { const r = await auth(req, url, body ?? {}); return send(res, r.status, r.body); }
    if (url.pathname.startsWith("/rest/v1/")) {
      const claims = decode(String(req.headers.authorization ?? "").replace(/^Bearer /, "")) ?? { role: "anon" };
      const r = await rest(req, url, body, claims);
      const extra = {};
      let rows = r.rows;
      if (r.total !== null && r.total !== undefined) extra["content-range"] = `${rows.length ? `${r.offset}-${r.offset + rows.length - 1}` : "*"}/${r.total}`;
      if (req.method === "HEAD") { res.writeHead(200, { ...CORS, ...extra }); return res.end(); }
      if (String(req.headers.accept ?? "").includes("vnd.pgrst.object") && Array.isArray(rows)) {
        if (rows.length !== 1) return send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null });
        rows = rows[0];
      }
      return send(res, r.status, r.status === 204 ? null : rows, extra);
    }
    if (url.pathname.startsWith("/functions/v1/")) return send(res, 404, { message: "funções de borda não existem no modo local" });
    return send(res, 404, { message: "não encontrado" });
  } catch (e) {
    const status = e.status ?? (e.code === "42501" ? 403 : e.code === "23505" ? 409 : 400);
    console.error(`${req.method} ${url.pathname}${url.search.slice(0, 160)} -> ${e.code} ${e.message}`);
    send(res, status, { code: e.code ?? "PGRST000", message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
  }
}).listen(PORT, () => console.log(`API local em http://localhost:${PORT} (banco ${DB.replace(/\/\/.*@/, "//")})`));
console.log("anon key:", anonKey);
