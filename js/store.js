// Everything one learner has done. Kept in this browser, and in the page's database when
// there is one, so that all devices of a person have the same list of answers.
// Two devices never overwrite each other: every device has its own page per day, and the
// lists are joined by the id of each answer.
import { dayOf } from "./learner.js";

let KEY = "pharmemo.1";
const blank = () => ({ events: [], seen: {}, hidden: {}, settings: { size: "normal", names: "exam", at: 0 }, day: null, exams: [], note: null, reports: [], bank: [], extra: [], since: "" });
export const S = blank();
export const cloud = { on: false, state: "local", owner: false, uid: null, db: null };
const id = () => Math.random().toString(36).slice(2, 10);
let dev = "";
const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const tell = (what) => listeners.forEach((f) => f(what));

/** who: in the public version every account has its own list in the browser. */
export function open(who = "") {
  if (who) KEY = `pharmemo.1.${who}`;
  try {
    dev = localStorage.getItem(KEY + ".dev") || id();
    localStorage.setItem(KEY + ".dev", dev);
    const old = JSON.parse(localStorage.getItem(KEY) || "null");
    if (old) Object.assign(S, blank(), old);
  } catch { dev = dev || id(); }
}
let failed = false;
function saveLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); failed = false; } catch { if (!failed) tell("full"); failed = true; }
}
/** After every change. what: "log" | "state" | "day" (goes with the state). */
export function save(what = "state") {
  saveLocal();
  if (cloud.on) { dirty.add(what === "day" ? "state" : what); clearTimeout(timer); timer = setTimeout(push, 2500); }
}
const dirty = new Set();
let timer = 0, busy = false;

export function answer(e) {
  const x = { i: id(), t: Date.now(), ...e };
  S.events.push(x);
  save("log");
  return x;
}
export const change = (e, more) => { Object.assign(e, more, { m2: Date.now() }); save("log"); };

// ------------------------------------------------------------------ the page's database
const mine = (p) => cloud.db.doc(`data/users/${cloud.uid}/${p}`);
const pack = (o) => JSON.parse(JSON.stringify(o));

let again = 0;
export async function connect() {
  if (typeof window === "undefined" || !window.claude?.use || cloud.on) return;
  try {
    const [dbase, user] = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
    cloud.owner = user ? (await user.isOwner()) === true : false;
    tell("who");
    const uid = user && (await user.id());
    if (!dbase || !uid) return;
    Object.assign(cloud, { db: dbase, uid });
    const [log, state] = await Promise.all([dbase.news ? dbase.news(`data/users/${uid}/main/log`, S.since) : dbase.collection(`data/users/${uid}/main/log`).limit(1000).get(), mine("state").get()]);
    if (log.metadata?.fromCache && !log.size && !state.exists) { cloud.state = "wait"; }
    join(log.docs.flatMap((d) => (d.data()?.ev || []).map((e) => ({ ...e, c: Date.now() }))), state.exists ? state.data() : null);
    if (log.at) { S.since = log.at; saveLocal(); }
    cloud.on = true;
    cloud.state = "synced";
    dirty.add("log").add("state");
    await push();
    tell("synced");
    shared();
  } catch (e) {
    cloud.state = "local";
    console.warn("no database:", e?.code || e?.message);
    // Started without internet: join the answers as soon as the line is back.
    if (e?.code === "offline") { clearTimeout(again); again = setTimeout(connect, 30000); addEventListener("online", connect, { once: true }); }
  }
}
function join(events, state) {
  const all = new Map(S.events.map((e) => [e.i, e]));
  for (const e of events) { const a = all.get(e.i); if (!a || (e.m2 || 0) > (a.m2 || 0)) all.set(e.i, { ...e }); }
  S.events = [...all.values()].sort((a, b) => a.t - b.t);
  if (state) {
    for (const [d, t] of Object.entries(state.seen || {})) S.seen[d] = Math.min(S.seen[d] || Infinity, t);
    Object.assign(S.hidden, state.hidden);
    if ((state.settings?.at || 0) > (S.settings.at || 0)) S.settings = { ...state.settings };
    if ((state.note?.at || 0) > (S.note?.at || 0)) S.note = { ...state.note };
    // The day's pack goes on where the other device stopped.
    const d = state.day;
    if (d?.q && d.d === dayOf(Date.now()) && (S.day?.d !== d.d || d.at > S.day.at)) S.day = JSON.parse(JSON.stringify(d));
    const ex = new Map([...(state.exams || []), ...S.exams].map((x) => [x.t, x]));
    S.exams = [...ex.values()].sort((a, b) => a.t - b.t);
  }
  saveLocal();
}
async function push() {
  if (busy || !cloud.on) return;
  busy = true;
  const what = [...dirty];
  dirty.clear();
  try {
    if (what.includes("log")) {
      // Only the days of this device that changed.
      const days = {};
      for (const e of S.events) if (!e.c || e.m2 > e.c) (days[dayOf(e.t)] ||= []).push(e);
      for (const d of Object.keys(days)) {
        const own = S.events.filter((e) => dayOf(e.t) === +d && (!e.v || e.v === dev)).map((e) => ({ ...e, v: dev, c: undefined }));
        if (own.length) await cloud.db.doc(`data/users/${cloud.uid}/main/log/${d}-${dev}`).set({ ev: pack(own) });
        for (const e of days[d]) { e.c = Date.now(); e.v ||= dev; }
      }
      saveLocal();
      await tally();
    }
    if (what.includes("state")) await mine("state").set(pack({ seen: S.seen, hidden: S.hidden, settings: S.settings, note: S.note, exams: S.exams.slice(-60), day: S.day }));
    if (what.includes("reports")) await cloud.db.doc(`reports/${cloud.uid}`).set({ list: pack(S.reports.slice(-100)) });
    cloud.state = "synced";
  } catch (e) { what.forEach((x) => dirty.add(x)); cloud.state = "retry"; if (e?.code !== "invalid_argument") setTimeout(push, 20000); }
  busy = false;
  if (dirty.size && cloud.state === "synced") push();
}
/** How often each point was right, without names: from it the panel sees questions that are too easy or faulty. */
async function tally() {
  const n = {};
  for (const e of S.events) { const k = e.b || e.x || e.f; if (!k) continue; const x = (n[k] ||= [0, 0]); x[0]++; x[1] += e.ok ? 1 : 0; }
  await cloud.db.doc(`stats/${cloud.uid}`).set({ n });
}

// ------------------------------------------------------------------ what all users share
async function shared() {
  try {
    const [bank, extra] = await Promise.all([cloud.db.collection("bank").limit(1000).get(), cloud.db.collection("newexam").limit(300).get()]);
    S.bank = bank.docs.map((d) => ({ ...d.data(), id: d.id }));
    S.extra = extra.docs.map((d) => ({ ...d.data() }));
    saveLocal();
    tell("shared");
  } catch { /* the page works without it */ }
}
export async function putBank(q) {
  S.bank = [...S.bank.filter((x) => x.id !== q.id), q];
  saveLocal();
  if (cloud.db && cloud.owner) await cloud.db.doc(`bank/${q.id}`).set(pack(q));
}
export async function dropBank(qid) {
  S.bank = S.bank.filter((x) => x.id !== qid);
  saveLocal();
  if (cloud.db && cloud.owner) await cloud.db.doc(`bank/${qid}`).delete();
}
export async function putExam(e) {
  S.extra = [...S.extra.filter((x) => x.id !== e.id), e];
  saveLocal();
  if (cloud.db && cloud.owner) await cloud.db.doc(`newexam/${e.id}`).set(pack(e));
}
export function report(r) {
  S.reports.push({ i: id(), t: Date.now(), ...r });
  if (r.f) S.hidden[r.key] = 1;
  save("state");
  if (cloud.on) { dirty.add("reports"); clearTimeout(timer); timer = setTimeout(push, 1500); }
}
/** For the panel: reports and results of all users. */
export async function everybody() {
  if (!cloud.db || !cloud.owner) return { reports: S.reports, stats: null };
  const [r, s] = await Promise.all([cloud.db.collection("reports").limit(1000).get(), cloud.db.collection("stats").limit(1000).get()]);
  const stats = {};
  for (const d of s.docs) for (const [k, v] of Object.entries(d.data()?.n || {})) { const x = (stats[k] ||= [0, 0]); x[0] += v[0]; x[1] += v[1]; }
  const by = Object.fromEntries(s.docs.map((d) => [d.id, Object.values(d.data()?.n || {}).reduce((a, v) => [a[0] + v[0], a[1] + v[1]], [0, 0])]));
  return { by, reports: r.docs.flatMap((d) => d.data()?.list || []).sort((a, b) => b.t - a.t), stats, users: s.size };
}

/** Before logging out: send what is open, then leave nothing on this device. */
export async function leave() {
  clearTimeout(timer);
  await push();
  if (cloud.on && !dirty.size && cloud.state === "synced") { try { localStorage.removeItem(KEY); } catch { /* no storage */ } return true; }
  return false;
}

// ------------------------------------------------------------------ backup
export const backup = () => JSON.stringify({ app: "Pharmemocology", at: new Date().toISOString(), events: S.events, seen: S.seen, hidden: S.hidden, settings: S.settings, exams: S.exams, note: S.note });
export function restore(text) {
  const o = JSON.parse(text);
  if (o.app !== "Pharmemocology" || !Array.isArray(o.events)) throw new Error("not a backup");
  join(o.events.map((e) => ({ ...e, c: undefined })), o);
  save("log"); save("state");
  return o.events.length;
}
