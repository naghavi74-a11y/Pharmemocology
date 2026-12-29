// What the 90 real questions say about the examiner. Nothing here is typed in by
// hand: every share is counted from data/exam.json, so a new exam changes it by itself.
import { db } from "./data.js";

export const KINDS = ["ADR", "MOA", "USE", "PT", "PK", "INT", "TOX"];
export const KIND = {
  ADR: "عارضه", MOA: "مکانیسم و اثر", USE: "کاربرد", PT: "بیمار خاص", PK: "فارماکوکینتیک", INT: "تداخل", TOX: "مسمومیت و پادزهر",
};
export const RECENT = 5; // the last five exams count double: their style is the newest

export let W = null;

/** Count all shares again (after loading, and after a new exam was entered). */
export function count() {
  const X = db.exam;
  const last = Math.max(...X.map((e) => e.y));
  const of = (e) => (e.y > last - RECENT ? 2 : 1);
  const all = X.reduce((n, e) => n + of(e), 0);
  const share = (test) => X.reduce((n, e) => n + (test(e) ? of(e) : 0), 0) / all;

  const kinds = Object.fromEntries(KINDS.map((k) => [k, share((e) => e.kd === k)]));
  const inList = X.filter((e) => db.chapter[e.ch]);
  const allIn = inList.reduce((n, e) => n + of(e), 0);
  const topics = Object.fromEntries(db.topics.map((t) => [t.id, inList.reduce((n, e) => n + (t.ch.includes(e.ch) ? of(e) : 0), 0) / allIn]));
  const recent = X.filter((e) => e.y > last - RECENT);
  const forms = {
    drug: share((e) => e.d_), // property -> drug
    patient: recent.filter((e) => e.c).length / recent.length, // a patient in the question, last five years
    neg: share((e) => e.neg),
  };
  // Where the point of a question stands in the book: A its own questions, T a table, X only the text.
  const src = { A: share((e) => e.s === "A"), T: share((e) => e.s === "T"), X: share((e) => e.s === "X") };
  const bank = { A: 0, T: 0, X: 0 };
  for (const f of db.facts) if (!f.n) bank[f.s]++;
  const total = bank.A + bank.T + bank.X;
  const lift = Object.fromEntries(Object.keys(src).map((k) => [k, src[k] / Math.max(0.02, bank[k] / total)]));

  // Importance of a group. Tried on 1396 to 1405, each year with the years before it:
  // the book's own questions predict best, past exams add a little, and a group that
  // was asked last year hardly ever comes back the next year (3 of 78).
  const asked = db.groups.map((_, i) => X.filter((e) => e.g === i).length);
  const lastYear = new Set(X.filter((e) => e.y === last).map((e) => e.g));
  const book = db.groups.map((g) => g.d.reduce((n, d) => n + (db.drug[d]?.bq || 0), 0));
  const maxA = Math.max(...asked), maxB = Math.max(...book);
  const group = db.groups.map((_, i) => (0.02 + 0.3 * Math.sqrt(asked[i] / maxA) + Math.sqrt(book[i] / maxB)) * (lastYear.has(i) ? 0.4 : 1));

  // Importance of a drug: subject of a question (last five years double), only an option, the book's questions, its list of key drugs.
  const drug = {};
  for (const d of db.drugs) {
    const s = X.reduce((n, e) => n + (e.sj?.includes(d.en) ? of(e) : 0), 0);
    const o = X.reduce((n, e) => n + (!e.sj?.includes(d.en) && e.d?.includes(d.en) ? 1 : 0), 0);
    drug[d.en] = { s, o, w: 0.15 + 0.35 * Math.min(1, s / 4) + 0.1 * Math.min(1, o / 3) + 0.3 * Math.sqrt(Math.min(1, d.bq / 20)) + (d.key ? 0.1 : 0) };
  }
  const latin = share((e) => e.o.filter((o) => /^[A-Za-z]/.test(o)).length >= 3);
  W = { latin, last, kinds, topics, forms, src, lift, group, drug, asked, n: X.length };
  // The weight of every point of the bank.
  const perKind = Object.fromEntries(KINDS.map((k) => [k, db.facts.filter((f) => f.k === k && !f.n).length]));
  for (const f of db.facts) {
    const g = f.g ? db.groups.findIndex((x) => x.en === f.o) : db.drug[f.o].g;
    const d = Math.max(...f.a.map((a) => drug[a]?.w || 0.1));
    f.w_ = (kinds[f.k] / perKind[f.k]) * d * (0.25 + group[g]) * Math.min(1.8, Math.max(0.5, lift[f.s])) * 1000;
    f.gi = g;
    f.ch = db.groups[g].ch;
    f.tp = db.chapter[f.ch].t;
  }
  return W;
}
