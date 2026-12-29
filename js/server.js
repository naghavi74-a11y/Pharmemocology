// The public version: accounts, saved answers and the AI through the app's own server.
// It gives the page the same four tools that claude.ai gives the artifact (db, user,
// sample, downloads), so that the rest of the code does not know where it runs.
import { CFG } from "./config.js";

export const active = !!CFG.url && typeof window !== "undefined" && !window.claude?.use;
const KEY = "pharmemo.login";
export let me = null; // {id, name, email, owner, status, key, ai}
let ses = null;
try { ses = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* no storage */ }
const keep = (s) => { ses = s; try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* no storage */ } };
const fault = (code, more) => Object.assign(new Error(code), { code, ...more });

async function call(url, opt = {}) {
  let r;
  try { r = await fetch(CFG.url + url, { ...opt, headers: { apikey: CFG.key, ...(opt.body ? { "content-type": "application/json" } : {}), ...opt.headers } }); } catch { throw fault("offline"); }
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) throw fault(j?.error_code || j?.code || "failed", { status: r.status });
  return j;
}
const signed = (j) => keep({ ...(ses || {}), access: j.access_token, refresh: j.refresh_token, until: Date.now() + (j.expires_in || 3600) * 1000 });
let fresh = null;
async function token() {
  if (!ses) throw fault("login");
  if (Date.now() < ses.until - 60000) return ses.access;
  // One refresh at a time, also when several pages of the app are open.
  fresh ||= (async () => {
    const work = async () => {
      try { const other = JSON.parse(localStorage.getItem(KEY) || "null"); if (other && other.until > ses.until) ses = other; } catch { /* no storage */ }
      if (Date.now() < ses.until - 60000) return;
      try { signed(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: ses.refresh }) })); } catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 429) { keep(null); throw fault("login"); } throw e; }
    };
    await (navigator.locks ? navigator.locks.request(KEY, work) : work());
  })().finally(() => { fresh = null; });
  await fresh;
  return ses.access;
}
const rest = async (path, opt = {}) => call(`/rest/v1/${path}`, { ...opt, headers: { authorization: `Bearer ${await token()}`, ...opt.headers } });
/** The server function. It always answers 200; a fault is in the answer. */
export async function ask(action, more = {}, open = false) {
  const j = await call("/functions/v1/api", { method: "POST", body: JSON.stringify({ action, ...more }), headers: open ? {} : { authorization: `Bearer ${await token()}` } });
  if (!j || j.error) throw fault(j?.error || "failed");
  return j;
}

// ------------------------------------------------------------------ coming in
export async function login(email, password) {
  signed(await call("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase(), password }) }));
}
export const join = (name, email, password) => ask("join", { name, email, password }, true);
export const newPassword = async (password) => call("/auth/v1/user", { method: "PUT", body: JSON.stringify({ password }), headers: { authorization: `Bearer ${await token()}` } });
export async function logout() {
  try { await call("/auth/v1/logout?scope=local", { method: "POST", headers: { authorization: `Bearer ${await token()}` } }); } catch { /* logged out here anyway */ }
  keep(null);
}
/** "login", "wait" (not let in yet), "off" (closed by the owner) or "in". Without internet the last answer counts. */
export async function enter() {
  if (!ses) return "login";
  try {
    me = await rest("rpc/me", { method: "POST", body: "{}" });
    if (!me) { keep(null); return "login"; }
    keep({ ...ses, me });
  } catch (e) {
    if (e.code === "login" || !ses) return "login";
    if (!ses.me) throw e;
    me = ses.me;
  }
  if (me.status !== "ok") return me.status;
  window.claude = { use };
  return "in";
}
/** The drugs, points and questions: one locked file, whose key only people with an account get. */
export async function content() {
  const r = await fetch("data.bin");
  if (!r.ok) throw fault("content");
  const raw = new Uint8Array(await r.arrayBuffer()), key = Uint8Array.from(atob(me.key), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const open = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, k, raw.slice(12));
  return JSON.parse(await new Response(new Blob([open]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

// ------------------------------------------------------------------ the page's tools
const snap = (id, v) => ({ id, exists: v != null, data: () => v ?? undefined, metadata: { fromCache: false } });
const last = (p) => p.slice(p.lastIndexOf("/") + 1);
async function list(prefix, since = "") {
  const out = [];
  for (;;) {
    const q = `docs?select=path,data,at&path=like.${encodeURIComponent(prefix)}/*&order=path&limit=400&offset=${out.length}${since ? `&at=gt.${encodeURIComponent(since)}` : ""}`;
    const got = await rest(q);
    out.push(...got);
    if (got.length < 400) return out;
  }
}
const db = {
  doc: (path) => ({
    get: async () => snap(last(path), (await rest(`docs?select=data&path=eq.${encodeURIComponent(path)}`))[0]?.data),
    set: (data) => rest("docs?on_conflict=path", { method: "POST", body: JSON.stringify({ path, data }), headers: { prefer: "resolution=merge-duplicates,return=minimal" } }),
    delete: () => rest(`docs?path=eq.${encodeURIComponent(path)}`, { method: "DELETE" }),
  }),
  collection: (path) => { const o = { limit: () => o, get: async () => { const l = await list(path); return { docs: l.map((d) => snap(last(d.path), d.data)), size: l.length, metadata: { fromCache: false } }; } }; return o; },
  /** Only what is new since the last time, so that a long history is not loaded again and again. */
  news: async (path, since) => {
    const l = await list(path, since ? new Date(Date.parse(since) - 120000).toISOString() : "");
    return { docs: l.map((d) => snap(last(d.path), d.data)), size: l.length, metadata: { fromCache: false }, at: l.reduce((a, d) => (d.at > a ? d.at : a), since || "") };
  },
};
const sample = async (prompt) => { try { return { text: (await ask("ai", { prompt })).text, truncated: false }; } catch (e) { throw e.code === "no_key" ? fault("not_granted") : e; } };
sample.json = async (prompt) => { const { text } = await sample(prompt); const a = text.indexOf("{"), b = text.lastIndexOf("}"); try { return JSON.parse(text.slice(a, b + 1)); } catch { throw fault("ai: no JSON"); } };
async function use(name) {
  if (name === "db") return db;
  if (name === "user") return { id: async () => me.id, isOwner: async () => me.owner };
  if (name === "sample") return me.ai ? sample : null;
  return null;
}

// ------------------------------------------------------------------ for the owner's panel
export const people = () => rest("people?select=id,name,email,role,status,made,seen&order=made.desc&limit=1000");
export const joinMode = async () => (await rest("settings?select=v&k=eq.join"))[0]?.v || "ask";
