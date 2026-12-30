// The AI has one job: it looks at everything one learner has done and writes a short note a
// day with the overall picture, what is strong, what is weak and what to do next. It writes
// no questions (Ali's wish of December 30, 2026) and is never the source of a fact.
import { db, fa } from "./data.js";
import { KIND } from "./weights.js";
import { strongOf, dayOf, DAY } from "./learner.js";

let sample;
export const ai = { ready: null };
export async function find() {
  if (ai.ready !== null) return ai.ready;
  try { sample = window.claude?.use ? await window.claude.use("sample") : null; } catch { sample = null; }
  return (ai.ready = !!sample);
}
// Some AI services drop the Persian half-space without a word («کدامیک»), so it travels as "_".
const HALF = "\u200c";
const back = (v) => (typeof v === "string" ? v.replace(/\s*_\s*/g, HALF) : Array.isArray(v) ? v.map(back) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)])) : v);
const asJson = async (prompt) => back(await sample.json(`${prompt.replaceAll(HALF, "_")}

In all Persian text "_" stands for the half-space (nim-fasele), as in «کدام_یک» or «سابقه_ی». Write every half-space as "_" too, never leave it out.`, { modelTier: "default", cache: false }));

export const FIRST = 25, AGAIN = 10;
/** The first note after 25 answers, then one a day when at least 10 answers are new. */
export const isTime = (note, events, now = Date.now()) => (note ? dayOf(now) !== dayOf(note.at) && events.length - (note.n || 0) >= AGAIN : events.length >= FIRST);

const TREND = { up: "رو به بهتر شدن", down: "رو به ضعیف‌تر شدن" };
const line = (x) => `${x.title}${x.rate != null ? `: ${x.rate}٪ درست از ${x.n} جواب` : ""}${TREND[x.trend] ? `، ${TREND[x.trend]}` : ""}`;
const share = (list) => (list.length ? `${Math.round((100 * list.filter((e) => e.ok).length) / list.length)}٪ درست از ${list.length} جواب` : "بدون جواب");

/** What the AI gets to see: numbers and points of the book, no name and no address. */
export function picture(p, events, last) {
  const now = Date.now(), since = (a, b) => events.filter((e) => now - e.t >= a * DAY && now - e.t < b * DAY);
  const weak = p.focus.slice(0, 6).map((f) => (f.kind === "mixed" ? `داروهایی که جای هم گرفته: ${f.pairs.slice(0, 4).map((m) => `${fa(m.a)} و ${fa(m.b)}`).join("، ")}` : f.kind === "hard" ? `نکته‌هایی که چند بار غلط شده: ${f.points.slice(0, 5).map((id) => `${fa(db.fact[id].a[0])} (${db.fact[id].p})`).join("؛ ")}` : f.kind === "guess" ? `${Math.round(100 * f.share)}٪ جواب‌ها شانسی بوده` : line(f)));
  // In a question with «بجز» the right answer is the drug that does not have the point.
  const wrong = events.filter((e) => !e.ok).slice(-40).map((e) => `${KIND[e.kd] || ""} | درست: ${e.r ? fa(e.r) : db.groups[e.g]?.fa || "گزینه‌ی دیگر"} | جواب داده: ${e.z ? "نمی‌دانم" : e.a ? fa(e.a) : "یک گزینه‌ی دیگر"} | نکته: ${db.fact[e.f]?.p || db.x[e.x]?.t || ""}${e.fm === "neg" ? ` (سؤال «بجز»: ${fa(e.r)} این ویژگی را ندارد، ${e.a ? `${fa(e.a)} دارد` : "بقیه‌ی گزینه‌ها دارند"})` : ""}`);
  return `Overall: هفت روز اخیر ${share(since(0, 7))}؛ سه هفته‌ی قبل از آن ${share(since(7, 28))}؛ ${p.streak} روز پشت سر هم؛ ${Math.round(100 * p.ready)}٪ از وزن آزمون را امروز بلد است؛ ${p.due.length} نکته وقت مرورشان است.
Strong: ${strongOf(p).map(line).join("؛ ") || "nothing is certain yet"}
Weak, the most important first: ${weak.join("؛ ") || "nothing is certain yet"}
Last wrong answers:
${wrong.join("\n") || "none"}
${last?.weak?.length ? `Your last note named these weak points: ${last.weak.join("؛ ")}` : ""}`;
}

/** A note may only name drugs that the AI was shown: nothing from its own knowledge. */
const known = (text, seen) => { const low = text.toLowerCase(), has = seen.toLowerCase(); return !db.drugs.some((d) => [d.fa, d.en].some((x) => x && x.length > 3 && low.includes(x.toLowerCase()) && !has.includes(x.toLowerCase()))); };

export async function noteOn(p, events, last) {
  const seen = picture(p, events, last);
  const r = await asJson(`You are the study coach inside a Persian app for the pharmacology part of the Iranian medical residency exam. You watch over one learner's whole progress. Below is what the app knows today.

${seen}

Write today's note in informal, friendly Persian, second person singular. Be honest: no praise without a number behind it, and say it plainly when there is too little data. Look for what is behind the mistakes (for example two mechanisms that are confused, a class whose exceptions are missing), do not only repeat numbers. Name only drugs that appear above, and state no medical fact that is not above. If your last note is given, say whether those points got better.

Answer with JSON only: {"text": "2 or 3 short sentences: the overall picture and what is behind the mistakes", "good": ["1 or 2 short strong points; an empty list if nothing is certain"], "weak": ["1 to 3 short weak points, the most important first, each naming the drugs or the kind of question"], "today": "one concrete thing to do in the app today, one sentence"}`);
  const one = (x, most) => { const t = String(x || "").trim().slice(0, most); return known(t, seen) ? t : ""; };
  const list = (x, most) => (Array.isArray(x) ? x : []).map((y) => one(y, 200)).filter(Boolean).slice(0, most);
  const note = { at: Date.now(), n: events.length, text: one(r.text, 600), good: list(r.good, 2), weak: list(r.weak, 3), today: one(r.today, 250) };
  if (!note.text && !note.weak.length) throw new Error("empty note");
  return note;
}
