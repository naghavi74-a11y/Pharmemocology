// The AI half of the engine. The AI is never the source of a fact: it gets one point of
// the book that is in the bank already and writes it in the style of the exam. A second
// request solves the question without the key, with only the book's points at hand.
import { db, fa } from "./data.js";
import { W, KIND } from "./weights.js";
import { mark, RULES, PASS, draw, choose, shuffle } from "./engine.js";

let sample;
export const ai = { ready: null };
export async function find() {
  if (ai.ready !== null) return ai.ready;
  try { sample = window.claude?.use ? await window.claude.use("sample") : null; } catch { sample = null; }
  return (ai.ready = !!sample);
}
const L = ["الف", "ب", "ج", "د"];
// Some AI services drop the Persian half-space without a word («کدامیک»), so it travels as "_".
const HALF = "\u200c";
const back = (v) => (typeof v === "string" ? v.replace(/\s*_\s*/g, HALF) : Array.isArray(v) ? v.map(back) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)])) : v);
const asJson = async (prompt, tier = "default") => back(await sample.json(`${prompt.replaceAll(HALF, "_")}

In all Persian text "_" stands for the half-space (nim-fasele), as in «کدام_یک» or «سابقه_ی». Write every half-space as "_" too, never leave it out.`, { modelTier: tier, cache: false }));

/** Real questions as examples: same kind and form, the last five years first. */
function examples(f, patient) {
  const near = (e) => (e.kd === f.k ? 3 : 1) * (!!e.c === patient ? 2 : 1) * (e.y > W.last - 5 ? 2 : 1);
  const out = [];
  while (out.length < 3) { const e = draw(db.exam.filter((x) => !out.includes(x) && x.f !== f.id), near); out.push(e); }
  return out.map((e) => `«${e.q}» ${e.o.map((o, i) => `${L[i]}) ${o}`).join("  ")}`).join("\n");
}
const latinish = () => Math.random() < W.latin;

export async function writeOne(f, step = () => {}) {
  const patient = Math.random() < Math.max(0.3, W.forms.patient);
  const answer = draw(f.a, (d) => W.drug[d]?.w || 0.1);
  const latin = latinish();
  const name = (d) => (latin ? d : fa(d));
  const facts = `نکته (ص ${f.pg} کتاب): ${fa(answer)} (${answer}) — ${KIND[f.k]}: ${f.p}. ${f.t}`;
  let wish = "", q = null;
  for (let round = 1; round <= 2; round++) {
    step(round === 1 ? "نوشتن سؤال" : "اصلاح سؤال");
    const r = await asJson(`You write multiple-choice questions for the pharmacology part of the Iranian medical residency exam. Write ONE question in Persian about exactly this point and nothing else. Do not add any medical fact that is not in the point.

${facts}

The right answer is ${name(answer)}. Choose exactly 3 wrong options from this list only, those that a student would confuse most with it: ${f.w.map(name).join("، ")}.

Style of the real exam (three real questions):
${examples(f, patient)}

Rules: one point per question; ${patient ? "a short patient case, 20 to 40 words" : "no patient, 10 to 25 words"}; usual exam wording («کدام‌یک از داروهای زیر…»); no calculation, no doses; the stem must not name the answer or give it away; natural, correct Persian; no detail may contradict another one, and every detail leads to this point; write drug names exactly as they are written here.${wish}

Answer with JSON only: {"q": "the question", "options": ["4 drug names in random order"], "answer": "the right drug name"}`);
    const of = (n) => [answer, ...f.w].find((d) => name(d) === String(n).trim() || d === String(n).trim() || fa(d) === String(n).trim());
    // The AI likes to put the right answer second.
    const o = shuffle(r.options || []).map((n) => ({ t: String(n).trim(), d: of(n) }));
    q = { id: `ai-${f.id.replace(/[^a-z0-9.]/g, "")}-${Date.now().toString(36)}`, src: "ai", f: f.id, kd: f.k, form: patient ? "patient" : "drug", q: String(r.q || "").trim(), o, k: [o.findIndex((x) => x.d === answer)], d: answer, t: f.t, pg: f.pg, ch: f.ch, g: f.gi, at: Date.now() };
    if (o.some((x) => !x.d) || q.k[0] < 0) { wish = "\nThe last attempt used an option that is not in the list."; q = null; continue; }

    step("حل دوباره بدون کلید");
    const about = o.map((x) => `${x.t}: ${(db.cards[x.d] || []).filter((y) => y.k === f.k || y.id === f.id).map((y) => y.p).join(" / ") || (f.w.includes(x.d) ? `«${f.p}» درباره‌ی این دارو در کتاب نیامده است` : "")}`).join("\n");
    const s = await asJson(`Solve this exam question. Use only the points of the book below, not your own knowledge.

Points of the book:
${shuffle(about.split("\n")).join("\n")}

${q.q}
${o.map((x, i) => `${i + 1}) ${x.t}`).join("\n")}

Answer with JSON only: {"answer": the number of the right option, "also": [numbers of other options that are right too], "clear": true or false, "problem": "why it is not clear, in a few words"}
clear is false when the question contradicts itself, can be read in two ways, or its Persian is wrong or unnatural.`);
    const solved = (Number(s.answer) || 0) - 1;
    const many = (Array.isArray(s.also) ? s.also : []).filter((x) => Number(x) - 1 !== q.k[0]).length > 0 || s.clear === false;
    Object.assign(q, mark(q, many ? -1 : solved));
    if (q.good) return q;
    wish = `\nThe last attempt was: «${q.q}». It failed these rules: ${q.fails.map((i) => RULES[i]).join("؛ ")}.${s.clear === false && s.problem ? ` A reader said: ${String(s.problem).slice(0, 200)}.` : ""} Write a better one.`;
  }
  return q ? { ...q, good: false } : null;
}

/** Points for new questions: by the weights of the exam, the ones with few AI questions first. */
export const pickPoints = (n, bank) => {
  const have = {};
  for (const q of bank) have[q.f] = (have[q.f] || 0) + 1;
  return choose(n, { boost: (f) => Math.pow(0.25, have[f.id] || 0) });
};

/** Once a day at most: what is behind the mistakes, in a few plain sentences. */
export async function noteOn(p, events) {
  const wrong = events.filter((e) => !e.ok).slice(-60).map((e) => `${KIND[e.kd] || ""} | درست: ${fa(e.r)} | جواب داده: ${e.z ? "نمی‌دانم" : fa(e.a || "")} | نکته: ${db.fact[e.f]?.p || ""}`);
  const nums = Object.values(p.kinds).filter((k) => k.known).map((k) => `${KIND[k.id]} ${k.rate}٪ از ${k.n}`).join("، ");
  const r = await asJson(`You are the study coach inside a Persian pharmacology exam app. Below are one learner's results. Find what is behind the mistakes (for example two mechanisms that are confused, a class whose exceptions are missing), not a list of numbers.

Results by kind of question: ${nums}
Last wrong answers:
${wrong.join("\n")}

Write JSON only: {"text": "3 short sentences in informal, friendly Persian, second person singular: the pattern, why it happens, one concrete thing to do in the app today", "watch": ["up to 3 short Persian reminders, each naming the drugs and the difference, only from the points above"]}`, "default");
  return { at: Date.now(), n: events.length, text: String(r.text || "").slice(0, 600), watch: (r.watch || []).slice(0, 3).map((x) => String(x).slice(0, 200)) };
}
