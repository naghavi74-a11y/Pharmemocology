// The day: what is due, a few new drugs, and exam questions where this learner is weak.
import { db } from "./data.js";
import { W } from "./weights.js";
import { choose, write, written, pastDraw, draw, askable, formsOf, shuffle } from "./engine.js";
import { needOf, rivalsOf } from "./learner.js";

export const SIZES = { light: { n: 15, drugs: 2 }, normal: { n: 25, drugs: 3 }, full: { n: 40, drugs: 5 } };

/** New drugs in the order of their importance: level 1 before level 2, topics by their share of the exam. */
export function nextDrugs(n, seen, asked = null) {
  // A drug stays new until its card was read and at least one of its points was asked.
  const left = db.drugs.filter((d) => db.cards[d.en] && (!seen[d.en] || (asked && !db.cards[d.en].some((f) => asked[f.id]))));
  const first = left.filter((d) => d.lv === 1);
  const pool = (first.length ? first : left).sort((a, b) => W.drug[b.en].w - W.drug[a.en].w);
  const out = [], tops = new Set();
  // The best ones first, but not all from one topic.
  for (const d of pool) { const t = db.chapter[db.groups[d.g].ch].t; if (out.length < n && !tops.has(t)) { out.push(d.en); tops.add(t); } }
  for (const d of pool) if (out.length < n && !out.includes(d.en)) out.push(d.en);
  return out.slice(0, n);
}

/** A point as a note: with its hand-written question when there is one that was not asked yet. */
const note = (f, p, hidden, more = {}) => {
  const m = (db.madeOf[f.id] || []).find((x) => !p.madeSeen?.has(x.id) && !hidden.has(x.id) && (!more.d || x.form === "back" || x.d === more.d));
  return m ? { t: "m", m: m.id, f: f.id, ...more } : { t: "q", f: f.id, ...more };
};

/** Today's list: { review: [...], fresh: [...], exam: [...] } of small notes that can be saved. */
export function makeDay(p, { size = "normal", seen = {}, hidden = new Set(), names }) {
  const S = SIZES[size];
  const due = p.due.filter((id) => !hidden.has(id));
  // Many due points take the places of new ones.
  const nDue = Math.min(due.length, Math.round(S.n * (due.length > S.n ? 0.75 : 0.5)));
  const nDrugs = due.length > 2 * S.n ? 0 : due.length > S.n ? 1 : S.drugs;
  const drugs = nextDrugs(nDrugs, seen, p.cards);
  const fresh = [];
  for (const d of drugs) {
    fresh.push({ t: "card", d });
    db.cards[d].filter((f) => !f.n && !p.cards[f.id] && !hidden.has(f.id)).sort((a, b) => b.w_ * (b.g ? 0.7 : 1) - a.w_ * (a.g ? 0.7 : 1)).slice(0, 2).forEach((f) => fresh.push({ t: "q", f: f.id, d: f.a.includes(d) ? d : undefined }));
  }
  const used = new Set([...due.slice(0, nDue), ...fresh.map((x) => x.f).filter(Boolean)]);
  const nExam = Math.max(4, S.n - nDue - fresh.filter((x) => x.t === "q").length);
  const nPast = Math.max(1, Math.round(nExam / 4));
  const seenPast = new Set(p.seenPast || []);
  const past = pastDraw(nPast, { skip: seenPast }).map((q) => ({ t: "x", x: q.id }));
  // Points with a hand-written question that is still new come first.
  const need = needOf(p), fresher = (f) => need(f) * ((db.madeOf[f.id] || []).some((m) => !p.madeSeen?.has(m.id)) ? 6 : 1);
  const made = choose(nExam - nPast, { skip: new Set([...used, ...hidden]), boost: fresher, most: 2 }).map((f) => note(f, p, hidden, { e: 1 }));
  return { review: due.slice(0, nDue).map((f) => ({ t: "q", f })), fresh, exam: shuffle([...past, ...made]) };
}

/** A round on one need: a pair of drugs, a kind, a chapter or the hard points. */
export function makeRound(p, focus, n = 10, { hidden = new Set() } = {}) {
  const need = needOf(p), free = askable().filter((f) => !hidden.has(f.id));
  let from = free;
  if (focus.kind === "mixed") {
    const pairs = focus.pairs, out = [];
    // Questions that ask exactly what separates the two.
    for (const m of pairs) for (const [a, b] of [[m.a, m.b], [m.b, m.a]]) out.push(...free.filter((f) => f.a.includes(a) && f.w.includes(b)).map((f) => ({ t: "q", f: f.id, d: a, v: b })));
    const first = out.filter((x, i) => out.findIndex((y) => y.f === x.f) === i);
    if (first.length >= 3) return shuffle(first).slice(0, n);
    from = free.filter((f) => pairs.some((m) => f.a.includes(m.a) || f.a.includes(m.b)));
  } else if (focus.kind === "kind") from = free.filter((f) => f.k === focus.key);
  else if (focus.kind === "chapter") from = free.filter((f) => f.ch === +focus.key);
  else if (focus.kind === "hard") from = free.filter((f) => p.trouble.some((x) => x.id === f.id));
  else if (focus.kind === "drug") from = db.cards[focus.key].filter((f) => !f.n && !hidden.has(f.id));
  else if (focus.kind === "group") from = free.filter((f) => f.gi === +focus.key);
  return choose(n, { from, boost: need, most: 3 }).map((f) => note(f, p, hidden, focus.kind === "drug" && f.a.includes(focus.key) ? { d: focus.key } : {}));
}

/** Turn a saved note into a question. What went wrong comes back in another form. */
export function ask(x, p, names) {
  if (x.t === "x") return pastDraw(1, { filter: (e) => e.id === x.x })[0];
  if (x.t === "m" && db.madeBy[x.m]) return written(db.madeBy[x.m], { names });
  const f = db.fact[x.f];
  const form = x.form || (x.again ? formsOf(f).find((k) => k !== x.was && k !== "neg") : undefined);
  const rivals = x.v ? [x.v] : rivalsOf(p, f.a);
  return write(f, { form, seed: x.s || (x.s = Math.random().toString(36).slice(2, 8)), rivals, names, drug: x.d });
}
