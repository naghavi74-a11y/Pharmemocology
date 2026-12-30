// The question engine: chooses a point of the book by the exam's weights, writes the
// question in the exam's form, takes wrong options from the same class, and marks it
// with the ten rules. Works without AI; ai.js uses the same choice and the same rules.
import { db, fa } from "./data.js";
import { W, KINDS } from "./weights.js";

const pick = (list, rnd = Math.random) => list[Math.floor(rnd() * list.length)];
export const shuffle = (list, rnd = Math.random) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
/** One entry, more often the heavier ones. */
export const draw = (list, weight, rnd = Math.random) => {
  const w = list.map((x) => Math.max(0, weight(x)));
  let r = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) if ((r -= w[i]) <= 0) return list[i];
  return list[list.length - 1];
};
/** A random row that is the same for the same text (so that a question can be drawn again). */
export function seeded(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

const groupOf = (d) => db.drug[d]?.g ?? -1;
const famOf = (d) => db.groups[groupOf(d)]?.fam || "";
/** What the options are called in the question: the class, the wider family, or only "drugs". */
function classOf(drugs) {
  const g = new Set(drugs.map(groupOf));
  if (g.size === 1 && !g.has(-1)) return db.groups[[...g][0]].cls;
  const f = new Set(drugs.map(famOf));
  if (f.size === 1 && !f.has("")) return db.family[[...f][0]] || "داروهای";
  return "داروهای";
}

const RELATIVE = /کمتر|کمترین|بیشترین|نداشتن|بدون|برخلاف|نسبت به|طولانی‌ترین|کوتاه‌ترین|قوی‌تر|مناسب|در گروه|در نسل|اثر بهتر/;
const STEM = {
  ADR: [(c, p) => `کدام‌یک از ${c} زیر می‌تواند باعث ${p} شود؟`, (c, p) => `${p} از عوارض کدام‌یک از ${c} زیر است؟`, (c, p) => `احتمال بروز ${p} با مصرف کدام‌یک از ${c} زیر بیشتر است؟`],
  MOA: [(c, p) => `کدام‌یک از ${c} زیر از طریق ${p} عمل می‌کند؟`, (c, p) => `مکانیسم اثر کدام‌یک از ${c} زیر ${p} است؟`],
  USE: [(c, p) => `کدام‌یک از ${c} زیر در ${p} کاربرد دارد؟`, (c, p) => `برای ${p} کدام‌یک از ${c} زیر به کار می‌رود؟`],
  PT: [(c, p) => `مصرف کدام‌یک از ${c} زیر در ${p} منع مصرف دارد یا به احتیاط زیادی نیاز دارد؟`],
  PK: [(c, p) => `کدام‌یک از ${c} زیر ${p} دارد؟`],
  INT: [(c, p) => `${p} با کدام‌یک از ${c} زیر دیده می‌شود؟`],
  TOX: [(c, p) => `${p} با کدام‌یک از ${c} زیر مطرح است؟`],
};
const BACK = {
  ADR: (d) => `کدام‌یک از عوارض زیر با مصرف ${d} دیده می‌شود؟`,
  MOA: (d) => `مکانیسم اثر ${d} کدام است؟`,
  USE: (d) => `${d} در کدام‌یک از موارد زیر کاربرد دارد؟`,
  PT: (d) => `مصرف ${d} در کدام‌یک از شرایط زیر منع مصرف دارد؟`,
};
const NOT = {
  ADR: (c, p) => `مصرف همه‌ی ${c} زیر می‌تواند باعث ${p} شود، بجز:`,
  MOA: (c, p) => `همه‌ی ${c} زیر از طریق ${p} عمل می‌کنند، بجز:`,
  USE: (c, p) => `همه‌ی ${c} زیر در ${p} کاربرد دارند، بجز:`,
};

/** The property as it is asked: without the remark behind the comma. */
const asked = (f) => f.p.replace(/،\s*(به‌خصوص|معمولاً|با|نه|همراه|به‌صورت|به‌عنوان|از جمله|قابل|به علت|مثلاً|برخلاف|علاوه بر|حتی)\s.*$/, "").replace(f.k === "USE" ? /\s*\([^)]*\)\s*$/ : /$^/, "");

const holds = (f, d) => f.a.includes(d) || !!f.l?.includes(d);
/** Which forms a point can be asked in. */
export function formsOf(f) {
  const out = [];
  if (f.n) return out;
  out.push("drug");
  if (f.c) out.push("patient");
  if (BACK[f.k] && !f.r && !f.q?.includes("بیمار") && !RELATIVE.test(f.p) && f.p.length < 75) out.push("back");
  if (NOT[f.k] && !f.r && !RELATIVE.test(f.p) && known(f).length >= 3) out.push("neg");
  return out;
}
const known = (f) => [...f.a, ...(f.l || [])].filter((d) => db.drug[d]?.fa && db.drug[d].lv <= 3);

/** Three wrong options for an answer: what this learner mixes it up with, then the same class. */
function wrongs(f, answer, rnd, rivals = [], stem = "") {
  const seen = new Set();
  const score = (d) => (rivals.includes(d) ? 6 : 0) + (groupOf(d) === groupOf(answer) ? 2 : famOf(d) === famOf(answer) ? 1.2 : 0.5) + 0.6 * (W.drug[d]?.w || 0.1);
  // A drug that the question itself names is no option.
  const pool = f.w.filter((d) => d !== answer && !names(stem, d));
  const out = [];
  while (out.length < 3 && seen.size < pool.length) {
    const d = draw(pool.filter((x) => !seen.has(x)), score, rnd);
    seen.add(d);
    out.push(d);
  }
  return out;
}

/** Drug names appear in the exam in Persian or in Latin letters. */
const nameIn = (latin) => (d) => (latin ? db.drug[d]?.en.replace(" (cortisol)", "").replace("Imipenem-cilastatin", "Imipenem").replace(/^(\w+) insulin$/, "$1 insulin") || d : fa(d));

/**
 * Write one question about a point.
 * opts: form ("drug" | "patient" | "back" | "neg"), seed, rivals, names ("exam" | "fa" | "en"), drug (ask about this one)
 */
export function write(f, opts = {}) {
  const seed = opts.seed || Math.random().toString(36).slice(2, 9);
  const rnd = seeded(f.id + seed);
  const can = formsOf(f);
  if (!can.length) return null;
  let form = opts.form && can.includes(opts.form) ? opts.form : null;
  if (!form) {
    const F = W.forms;
    const share = { patient: F.patient, neg: F.neg, back: 1 - F.drug, drug: F.drug - F.patient * 0.75 };
    form = draw(can, (x) => share[x], rnd);
  }
  const latin = opts.names === "en" || (opts.names !== "fa" && rnd() < W.latin);
  const name = nameIn(latin);
  const q = { id: `${f.id}~${seed}${form[0]}`, f: f.id, kd: f.k, form, t: f.t, pg: f.pg, ch: f.ch, g: f.gi };

  if (form === "back") {
    const answer = opts.drug && f.a.includes(opts.drug) ? opts.drug : draw(f.a, (d) => W.drug[d]?.w || 0.1, rnd);
    // Wrong here: what is true of other drugs and, by the book, not of this one.
    const own = db.facts.filter((x) => holds(x, answer)).map((x) => x.p);
    const others = db.facts.filter((x) => x.k === f.k && x.id !== f.id && !x.r && x.w.includes(answer) && !RELATIVE.test(x.p) && x.p.length < 75 && !own.includes(x.p));
    const alike = (a, b) => { const A = new Set(a.split(" ")), B = b.split(" "); return B.filter((w) => A.has(w) && w.length > 2).length / Math.min(A.size, B.length) > 0.45; };
    const near = (x) => (x.gi === f.gi ? 3 : db.groups[x.gi].fam === db.groups[f.gi].fam ? 2 : 1) * (Math.abs(x.p.length - f.p.length) < 25 ? 1.5 : 1);
    const got = [];
    while (got.length < 3) {
      const left = others.filter((x) => !alike(f.p, x.p) && !got.some((y) => y.o === x.o || alike(y.p, x.p)));
      if (!left.length) break;
      got.push(draw(left, near, rnd));
    }
    if (got.length < 3) return write(f, { ...opts, form: "drug", seed });
    const o = shuffle([{ t: asked(f), d: answer, f: f.id }, ...got.map((x) => ({ t: asked(x), d: x.a[0], f: x.id }))], rnd);
    return finish({ ...q, q: BACK[f.k](name(answer)), o, k: [o.findIndex((x) => x.f === f.id)], d: answer });
  }

  if (form === "neg") {
    const yes = shuffle(known(f), rnd).slice(0, 3);
    const no = draw(f.w, (d) => (groupOf(d) === groupOf(yes[0]) ? 3 : famOf(d) === famOf(yes[0]) ? 2 : 0.5), rnd);
    const o = shuffle([no, ...yes], rnd).map((d) => ({ t: name(d), d }));
    return finish({ ...q, q: NOT[f.k](classOf([no, ...yes]), asked(f)), o, k: [o.findIndex((x) => x.d === no)], d: no, t: `${fa(no)} این ویژگی را ندارد. ${f.t}` });
  }

  const answer = opts.drug && f.a.includes(opts.drug) ? opts.drug : draw(f.a, (d) => W.drug[d]?.w || 0.1, rnd);
  const o = shuffle([answer, ...wrongs(f, answer, rnd, opts.rivals, form === "patient" ? f.c : f.q)], rnd).map((d) => ({ t: name(d), d }));
  const c = classOf(o.map((x) => x.d));
  const stem = form === "patient" ? f.c : f.q || pick(f.k === "ADR" && /مصرف/.test(f.p) ? STEM.ADR.slice(0, 2) : STEM[f.k], rnd)(c, asked(f));
  return finish({ ...q, q: stem, o, k: [o.findIndex((x) => x.d === answer)], d: answer });
}
const finish = (q) => ({ ...q, ...mark(q) });

// ------------------------------------------------------------------ the ten rules
export const RULES = [
  "نکته در کتاب هست و شماره‌ی صفحه دارد", "فقط یک گزینه درست است", "حل دوباره بدون دیدن کلید به همان جواب می‌رسد",
  "فقط یک نکته را می‌سنجد", "گزینه‌ها از یک جنس‌اند", "گزینه‌های غلط هم‌خانواده یا هم‌کاربردند",
  "طول سؤال به اندازه‌ی آزمون است", "عبارت سؤال به شکل رایج آزمون است", "محاسبه یا عدد دوز نمی‌خواهد", "ویژگی، دارو را از بقیه جدا می‌کند و صورت سؤال اسم هیچ گزینه‌ای را نمی‌برد",
];
export const PASS = 7;
export const words = (s) => s.split(/[\s]+/).filter(Boolean).length;
const names = (text = "", d) => { const plain = (x) => x.toLowerCase().replace(/[\u200c\s-]/g, ""); const t = plain(text); return [d, fa(d)].some((x) => x && t.includes(plain(x))); };
/** Points out of ten; the first three rules and the last one must hold. solved: what a second solver answered without the key. */
export function mark(q, solved) {
  const f = db.fact[q.f];
  const drugs = q.form === "back" ? [] : q.o.map((x) => x.d);
  const n = words(q.q);
  const right = q.form === "neg" ? drugs.filter((d) => f && !holds(f, d)) : drugs.filter((d) => f && holds(f, d));
  const wrong = drugs.filter((_, i) => !q.k.includes(i));
  const answer = q.d;
  const ok = [
    !!f && f.pg > 0,
    q.o.length === 4 && q.k.length === 1 && new Set(q.o.map((x) => x.t)).size === 4 && (q.form === "back" || (right.length === 1 && wrong.every((d) => (q.form === "neg" ? holds(f, d) : f.w.includes(d))))),
    solved === undefined ? !!f?.v || q.src !== "ai" : q.k.includes(solved),
    (q.q.match(/[؟?]/g) || []).length <= 1,
    q.form === "back" ? q.o.every((x) => x.f) : q.o.every((x) => x.d),
    q.form === "back" || wrong.filter((d) => famOf(d) === famOf(answer) || db.fact[q.f]?.w.includes(d)).length >= 2,
    q.form === "patient" ? n >= 14 && n <= 42 : n >= 6 && n <= 27,
    /کدام|چیست|بجز/.test(q.q),
    !/(mg|میلی‌گرم|دوز .* چند|محاسبه)/.test(q.q),
    q.form === "back" || !!f && f.w.length >= 3 && !drugs.some((d) => names(q.q, d)),
  ];
  const score = ok.filter(Boolean).length;
  return { score, fails: ok.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0), good: ok[0] && ok[1] && ok[2] && ok[9] && score >= PASS };
}

// ------------------------------------------------------------------ choosing points
export const askable = () => db.facts.filter((f) => !f.n);

/** Points by weight. boost(f): how much more this learner needs it; no group more than `most` times. */
export function choose(n, { from = askable(), boost = () => 1, skip = new Set(), most = 1, rnd = Math.random } = {}) {
  const out = [], used = {};
  let list = from.filter((f) => !f.n && !skip.has(f.id));
  while (out.length < n && list.length) {
    const f = draw(list, (x) => x.w_ * boost(x) * ((used[x.gi] || 0) >= most ? 0.02 : 1), rnd);
    out.push(f);
    used[f.gi] = (used[f.gi] || 0) + 1;
    list = list.filter((x) => x !== f);
  }
  return out;
}

/** An exam with the real shares of topics, kinds and forms. Returns questions. */
export function exam(n, { skip = new Set(), names, rnd = Math.random, seed = "" } = {}) {
  const tops = db.topics.map((t) => t.id), used = { t: {}, k: {}, g: {} }, out = [];
  const list = askable().filter((f) => !skip.has(f.id));
  const patients = Math.max(1, Math.round(n * W.forms.patient + (rnd() - 0.5)));
  const negs = n >= 30 ? 1 : rnd() < n * W.forms.neg ? 1 : 0;
  const backs = Math.round(n * (1 - W.forms.drug));
  for (let i = 0; i < n; i++) {
    // Whatever has had its share already becomes less likely.
    const less = (map, key, share) => share * Math.pow(0.35, Math.max(0, (map[key] || 0) - share * n + 0.5));
    const t = draw(tops, (x) => less(used.t, x, W.topics[x]), rnd);
    const k = draw(KINDS, (x) => less(used.k, x, W.kinds[x]) * (list.some((f) => f.tp === t && f.k === x && !used.g[f.gi]) ? 1 : 0.0001), rnd);
    let pool = list.filter((f) => f.tp === t && f.k === k && !out.some((q) => q.f === f.id) && (n > 10 ? (used.g[f.gi] || 0) < 2 : !used.g[f.gi]));
    if (!pool.length) pool = list.filter((f) => f.tp === t && !out.some((q) => q.f === f.id));
    if (!pool.length) pool = list.filter((f) => !out.some((q) => q.f === f.id));
    const have = (x) => out.filter((q) => q.form === x).length;
    let form = have("patient") < patients ? "patient" : have("neg") < negs ? "neg" : have("back") < backs ? "back" : "drug";
    const fit = pool.filter((f) => formsOf(f).includes(form));
    if (fit.length) pool = fit; else form = "drug";
    const f = draw(pool, (x) => x.w_, rnd);
    out.push(write(f, { form, names, seed: seed ? seed + i : undefined }));
    used.t[t] = (used.t[t] || 0) + 1; used.k[f.k] = (used.k[f.k] || 0) + 1; used.g[f.gi] = (used.g[f.gi] || 0) + 1;
  }
  return shuffle(out, rnd);
}

/** One of the hand-written questions, with its options in a new order. */
export function written(m, { names, rnd = Math.random } = {}) {
  const f = db.fact[m.f], at = shuffle([0, 1, 2, 3], rnd), t = (o) => (o.d && names ? (names === "en" ? o.d : fa(o.d)) : o.t);
  return { id: m.id, m: m.id, f: m.f, kd: f.k, form: m.form, q: m.q, o: at.map((i) => ({ ...m.o[i], t: t(m.o[i]) })), k: m.k.map((i) => at.indexOf(i)), d: m.d, t: m.t || f.t, pg: f.pg, ch: f.ch, g: f.gi, score: 10, good: true };
}
/** An exam of hand-written questions: first those not answered yet, with the shares of the real exams. */
export function madeExam(n, { skip = new Set(), done = new Map(), names, rnd = Math.random } = {}) {
  const all = db.made.filter((m) => !skip.has(m.id) && !skip.has(m.f));
  let list = all.filter((m) => !done.has(m.id));
  if (list.length < n) list = [...list, ...all.filter((m) => done.has(m.id)).sort((a, b) => done.get(a.id) - done.get(b.id)).slice(0, 2 * n)];
  if (list.length < n) return null;
  const used = { t: {}, k: {}, g: {} }, out = [], F = (m) => db.fact[m.f];
  const less = (map, key, share) => share * Math.pow(0.2, Math.max(0, (map[key] || 0) - share * n + 0.5));
  const patients = Math.max(1, Math.round(n * W.forms.patient)), negs = Math.max(1, Math.round(n * W.forms.neg));
  while (out.length < n) {
    const fresh = (m) => (done.has(m.id) ? 0.05 : 1), left = list.filter((m) => !out.includes(m));
    const cases = out.filter((m) => m.c).length, no = out.filter((m) => m.form === "neg").length;
    out.push(draw(left, (m) => fresh(m) * less(used.t, F(m).tp, W.topics[F(m).tp]) * less(used.k, F(m).k, W.kinds[F(m).k]) * Math.pow(n > 10 ? 0.25 : 0.02, used.g[F(m).gi] || 0) * (m.c ? (cases < patients ? 1 : 0.1) : 1) * (m.form === "neg" ? (no < negs ? 1 : 0.02) : 1), rnd));
    const f = F(out.at(-1)); used.t[f.tp] = (used.t[f.tp] || 0) + 1; used.k[f.k] = (used.k[f.k] || 0) + 1; used.g[f.gi] = (used.g[f.gi] || 0) + 1;
  }
  return shuffle(out, rnd).map((m) => written(m, { names, rnd }));
}

/** A real question in the same shape as the written ones. */
export function real(e) {
  return { id: e.id, x: e.id, f: e.f, kd: e.kd, form: "exam", q: e.q, o: e.o.map((t, i) => ({ t, d: e.d?.[i] || "" })), k: e.k, d: e.d?.[e.k[0]] || "", t: e.t, pg: e.pg, ch: e.ch, g: e.g, y: e.y, n: e.n };
}
/** Real questions at random; those of the last five years come twice as often. */
export function pastDraw(n, { skip = new Set(), filter = () => true, rnd = Math.random } = {}) {
  let list = db.exam.filter((e) => filter(e) && !skip.has(e.id));
  if (list.length < n) list = db.exam.filter(filter);
  const out = [];
  while (out.length < n && list.length) {
    const e = draw(list, (x) => (x.y > W.last - 5 ? 2 : 1), rnd);
    out.push(real(e));
    list = list.filter((x) => x !== e);
  }
  return out;
}
