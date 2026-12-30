// What the app knows about its learner. Everything is worked out from the list of
// answers, never counted by hand: after every answer, after a report and after answers
// from another device it is up to date by itself (the principle of Vomemocab 48).
//  - recent answers count most: half after 21 days (one point: 45 days)
//  - a weakness heals: right on two later days, and it is gone
//  - nothing is claimed from a handful of answers
import { db, fa } from "./data.js";
import { W, KINDS, KIND } from "./weights.js";
import { review, recall, intervalFor, paceOf, weekOf, MIN_REVIEWS } from "./fsrs.js";

export const DAY = 86400000;
const HALF = 21, HALF_POINT = 45, LATELY = 60, MIN = 8, WEEKS = 8;
const HEALED = [1, 0.5, 0.04];
const WANTED = { ADR: 85, MOA: 88, USE: 88, PT: 85, PK: 82, INT: 82, TOX: 85 };
const fade = (age, half) => Math.pow(0.5, age / half);
const upTo = (most, x, half) => most * (1 - Math.exp(-x / half));
/** Number of the local day. */
export const dayOf = (t) => { const d = new Date(t); return Math.floor((t - d.getTimezoneOffset() * 60000) / DAY); };

/**
 * An answer: { i id, t time, f point, x real question, kd kind, g group, r right drug, a chosen drug,
 *              ok, u unsure (guessed), z "don't know", m where, fm form, ms }
 */
export function build(events, now = Date.now()) {
  const today = dayOf(now), week = weekOf(today);
  const list = events.slice().sort((a, b) => a.t - b.t);
  const cell = () => ({ w: 0, v: 0, n: 0, wrong: 0, now: [0, 0], then: [0, 0], weeks: Array.from({ length: WEEKS }, () => [0, 0]) });
  const kinds = Object.fromEntries(KINDS.map((k) => [k, { id: k, ...cell() }]));
  const topics = Object.fromEntries(db.topics.map((t) => [t.id, { id: t.id, ...cell() }]));
  const chapters = {};
  const cards = {}, points = {}, reviews = [], pairs = new Map(), days = new Set();
  const guess = { n: 0, right: 0 }, idk = { n: 0 };
  let lately = 0, right = 0;
  const add = (c, age, v) => {
    const w = fade(age, HALF);
    c.w += w; c.v += w * v;
    if (age <= LATELY) { c.n++; if (v < 0.5) c.wrong++; }
    const k = Math.floor(age / 7);
    if (k < WEEKS) { c.weeks[WEEKS - 1 - k][0]++; c.weeks[WEEKS - 1 - k][1] += v; }
    const s = age <= 14 ? c.now : age <= 56 ? c.then : null;
    if (s) { s[0]++; s[1] += v; }
  };
  for (const e of list) {
    const d = dayOf(e.t), age = Math.max(0, today - d), v = e.ok ? (e.u ? 0.6 : 1) : 0;
    const f = db.fact[e.f], ch = f?.ch ?? db.x[e.x]?.ch;
    days.add(d);
    if (kinds[e.kd]) add(kinds[e.kd], age, v);
    if (ch && db.chapter[ch]) { add(topics[db.chapter[ch].t], age, v); add((chapters[ch] ||= { id: ch, ...cell() }), age, v); }
    if (age <= LATELY) { lately++; right += v; if (e.u) { guess.n++; guess.right += e.ok ? 1 : 0; } if (e.z) idk.n++; }

    // ---- when the point comes back
    if (f) {
      const g = e.ok ? (e.u ? 2 : 3) : 1;
      const c = cards[f.id];
      if (!c) cards[f.id] = { ...review(null, 0, g), day: d, n: 1, ok: e.ok };
      else if (d > c.day) {
        reviews.push({ day: d, elapsed: d - c.day, s: c.s, right: !!e.ok });
        cards[f.id] = { ...review(c, d - c.day, g), day: d, n: c.n + 1, ok: e.ok };
      } else if (!e.ok && c.ok) cards[f.id] = { ...c, ...review(c, 0, 1), ok: false }; // forgotten on the same day
      const p = (points[f.id] ||= { id: f.id, wrong: 0, last: null, good: new Set(), n: 0, miss: 0 });
      p.n++;
      if (v < 0.5) { p.wrong = p.wrong * fade(p.last ? d - dayOf(p.last.t) : 0, HALF_POINT) + 1; p.last = e; p.good = new Set(); p.miss++; }
      else if (p.last && d > dayOf(p.last.t)) p.good.add(d);
    }
    // ---- drugs taken for each other
    if (!e.ok && e.a && e.r && e.a !== e.r && db.drug[e.a] && db.drug[e.r]) {
      const key = [e.a, e.r].sort().join("|");
      const m = pairs.get(key) || pairs.set(key, { a: e.r, b: e.a, n: 0, sum: 0, t: 0, good: new Set(), f: new Set() }).get(key);
      m.n++; m.sum += fade(age, HALF_POINT); m.t = e.t; m.good = new Set(); if (e.f) m.f.add(e.f);
    } else if (e.ok && e.r) {
      for (const m of pairs.values()) if ((m.a === e.r || m.b === e.r) && d > dayOf(m.t) && (e.o?.includes(m.a) && e.o?.includes(m.b))) m.good.add(d);
    }
  }
  const pace = paceOf(reviews, week);
  for (const c of Object.values(cards)) { c.gap = intervalFor(c.s, pace); c.due = c.ok ? c.day + c.gap : c.day + 1; c.r = recall(today - c.day, c.s * pace); }

  const finish = (c) => {
    const rate = c.w ? (100 * c.v) / c.w : null;
    const a = c.now[0] >= 5 ? c.now[1] / c.now[0] : null, b = c.then[0] >= 5 ? c.then[1] / c.then[0] : null;
    return { ...c, known: c.n >= MIN, rate: rate == null ? null : Math.round(rate), trend: a != null && b != null ? (a - b > 0.08 ? "up" : b - a > 0.08 ? "down" : "") : "" };
  };
  for (const o of [kinds, topics, chapters]) for (const k of Object.keys(o)) o[k] = finish(o[k]);

  const trouble = Object.values(points).filter((p) => p.last).map((p) => ({ ...p, weight: Math.min(2, p.wrong * fade(today - dayOf(p.last.t), HALF_POINT)) * HEALED[Math.min(2, p.good.size)], healing: p.good.size > 0 })).filter((p) => p.weight >= 0.1).sort((a, b) => b.weight - a.weight);
  const mixed = [...pairs.values()].map((m) => ({ ...m, weight: Math.min(2, m.sum) * HEALED[Math.min(2, m.good.size)], healing: m.good.size > 0 })).filter((m) => m.weight >= 0.1).sort((a, b) => b.weight - a.weight || b.n - a.n);

  // ---- how much of the exam's weight is known today
  const ask = db.facts.filter((f) => !f.n), all = ask.reduce((n, f) => n + f.w_, 0);
  const seen = ask.filter((f) => cards[f.id]);
  const ready = seen.reduce((n, f) => n + f.w_ * cards[f.id].r, 0) / all;
  const p = {
    n: list.length, lately, rate: lately ? Math.round((100 * right) / lately) : null, kinds, topics, chapters, cards, points, trouble, mixed, pace, reviews: reviews.length, moreReviews: Math.max(0, MIN_REVIEWS - reviews.length),
    guess: { ...guess, share: lately >= 20 ? guess.n / lately : null }, idk: { ...idk, share: lately >= 20 ? idk.n / lately : null },
    seen: seen.length, total: ask.length, seenShare: seen.reduce((n, f) => n + f.w_, 0) / all, ready, today,
    due: Object.keys(cards).filter((id) => db.fact[id] && !db.fact[id].n && cards[id].due <= today).sort((a, b) => cards[a].r - cards[b].r),
    streak: streakOf(days, today),
  };
  p.focus = focusOf(p);
  return p;
}
function streakOf(days, today) {
  let n = 0, d = days.has(today) ? today : today - 1;
  while (days.has(d)) { n++; d--; }
  return n;
}

/** What is weak now, the most important first; a weakness counts more where the exam asks more. */
function focusOf(p) {
  const out = [];
  const add = (kind, key, score, data) => score >= 6 && out.push({ kind, key, score: Math.round(score), ...data });
  const mix = p.mixed.filter((m) => m.n >= 2 || m.weight >= 0.9).slice(0, 6);
  if (mix.length) add("mixed", "mixed", upTo(56, mix.reduce((n, m) => n + m.weight, 0), 2.2), { pairs: mix, title: `${fa(mix[0].a)} و ${fa(mix[0].b)} را جای هم می‌گیری` });
  for (const k of KINDS) {
    const c = p.kinds[k];
    if (!c.known) continue;
    const lack = WANTED[k] - c.rate;
    if (lack > 3) add("kind", k, 1.6 * lack * (c.w / (c.w + 4)) * (0.6 + 2 * W.kinds[k]) * (c.trend === "up" ? 0.8 : c.trend === "down" ? 1.15 : 1), { title: `سؤال‌های «${KIND[k]}»`, rate: c.rate, n: c.n, trend: c.trend });
  }
  for (const c of Object.values(p.chapters)) {
    if (!c.known) continue;
    const lack = 85 - c.rate, t = db.chapter[c.id].t;
    if (lack > 5) add("chapter", c.id, 1.4 * lack * (c.w / (c.w + 4)) * (0.6 + 1.6 * W.topics[t]), { title: `فصل ${db.chapter[c.id].fa}`, rate: c.rate, n: c.n, trend: c.trend });
  }
  const hard = p.trouble.filter((x) => x.miss >= 2 && x.weight >= 0.5);
  if (hard.length) add("hard", "hard", 8 + 4 * Math.min(6, hard.length), { points: hard.slice(0, 8).map((x) => x.id), title: hard.length === 1 ? "نکته‌ای که چند بار اشتباه شده" : `${hard.length.toLocaleString("fa")} نکته که چند بار اشتباه شده‌اند` });
  if (p.guess.share >= 0.2) add("guess", "guess", 60 * (p.guess.share - 0.1), { title: "جواب‌های شانسی زیادند", share: p.guess.share });
  return out.sort((a, b) => b.score - a.score);
}

/** What is strong now: kinds and chapters with enough answers, the ones the exam asks most first. */
export function strongOf(p) {
  const good = (c) => c.known && c.rate >= 80 && c.trend !== "down";
  return [
    ...KINDS.filter((k) => good(p.kinds[k])).map((k) => ({ title: `سؤال‌های «${KIND[k]}»`, w: W.kinds[k], ...p.kinds[k] })),
    ...Object.values(p.chapters).filter(good).map((c) => ({ title: `فصل ${db.chapter[c.id].fa}`, w: W.topics[db.chapter[c.id].t] / 2, ...c })),
  ].sort((a, b) => b.w * b.rate - a.w * a.rate).slice(0, 4).map(({ title, rate, n, trend }) => ({ title, rate, n, trend }));
}

/** How much more this learner needs a point: weak kinds, weak chapters, trouble, mixed-up drugs. */
export function needOf(p) {
  const kind = Object.fromEntries(KINDS.map((k) => [k, p.kinds[k].known ? 1 + Math.max(0, WANTED[k] - p.kinds[k].rate) / 40 : 1]));
  const ch = Object.fromEntries(Object.values(p.chapters).map((c) => [c.id, c.known ? 1 + Math.max(0, 85 - c.rate) / 50 : 1]));
  const bad = Object.fromEntries(p.trouble.map((x) => [x.id, x.weight]));
  const mix = new Set(p.mixed.filter((m) => m.weight >= 0.3).flatMap((m) => [m.a, m.b]));
  return (f) => {
    const c = p.cards[f.id];
    return kind[f.k] * (ch[f.ch] || 1) * (1 + (bad[f.id] || 0)) * (f.a.some((d) => mix.has(d)) ? 1.5 : 1) * (c && c.ok && c.due > p.today ? 0.25 : 1);
  };
}
/** Drugs this learner takes for one of these. */
export const rivalsOf = (p, drugs) => p.mixed.filter((m) => m.weight >= 0.3 && (drugs.includes(m.a) || drugs.includes(m.b))).map((m) => (drugs.includes(m.a) ? m.b : m.a));

/** 0 new, 1 wrong or forgotten, 2 learning, 3 firm: the state of a point for the pills. */
export function stateOf(p, id) {
  const c = p.cards[id];
  if (!c) return 0;
  if (!c.ok || c.r < 0.7) return 1;
  return c.s >= 14 && c.n >= 2 ? 3 : 2;
}
