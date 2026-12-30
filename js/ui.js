// The pages. Every value that comes from data, the AI or other people goes through esc().
import { load, db, fa, index } from "./data.js";
import { count, W, KINDS, KIND } from "./weights.js";
import * as E from "./engine.js";
import * as L from "./learner.js";
import * as P from "./plan.js";
import * as St from "./store.js";
import { S, cloud } from "./store.js";
import * as A from "./ai.js";
import * as Sv from "./server.js";

const $ = (s, r = document) => r.querySelector(s);
const main = $("#main");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n = (x) => Math.round(+x || 0).toLocaleString("fa-IR", { useGrouping: false });
const pc = (x) => `${n(x)}٪`;
const LET = ["الف", "ب", "ج", "د"];
const LV = { 1: "سطح ۱", 2: "سطح ۲", 3: "سطح ۳", 4: "سطح ۴" };
const slug = (d) => d.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const bySlug = (s) => db.drugs.find((d) => slug(d.en) === s);
const page = (p) => `ص ${n(p)} کتاب`;
let prof = null, run = null;
const profile = () => (prof ||= Object.assign(L.build(S.events), { seenPast: S.events.filter((e) => e.x).map((e) => e.x), madeSeen: new Map(S.events.filter((e) => e.b).map((e) => [e.b, e.t])) }));
const hidden = () => new Set(Object.keys(S.hidden));
const toast = (t) => { $("#toast").innerHTML = `<p>${esc(t)}</p>`; clearTimeout(toast.t); toast.t = setTimeout(() => ($("#toast").innerHTML = ""), 2600); };

// ------------------------------------------------------------------ navigation
const ICON = {
  today: '<path d="M4 9.5A5.5 5.5 0 0 1 9.5 4h5a5.5 5.5 0 0 1 0 11h-5A5.5 5.5 0 0 1 4 9.5zM12 4v11M6 20h12" />', practice: '<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .6-1.5 1.2-1.5 2.3M12 18.5v.1"/><circle cx="12" cy="12" r="9.2"/>',
  drugs: '<path d="M8 3h8v4H8zM6.5 7h11v12a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2zM9.5 13.5h5M12 11v5"/>', mistakes: '<path d="M4 7h12l-3-3M20 17H8l3 3"/>', progress: '<path d="M4 20V10M10 20V4M16 20v-8M21 20H3"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
function nav(at) {
  const p = profile(), all = [["today", "امروز", p.due.length], ["past", "کنکورهای قبل"], ["similar", "سؤال‌های مشابه"], ["exam", "آزمون"], ["drugs", "داروها"], ["groups", "دسته‌ها"], ["mistakes", "اشتباه‌ها", p.trouble.length], ["progress", "پیشرفت"], ["options", "تنظیم و پشتیبان"]];
  if (isOwner()) all.push(["panel", "پنل"]);
  const cur = /^(drug)-/.test(at) ? "drugs" : /^group-/.test(at) ? "groups" : at;
  $("#nav").innerHTML = all.map(([k, t, c]) => `<a href="#${k}" ${cur === k ? 'aria-current="page"' : ""}>${t}${c ? `<i>${n(c)}</i>` : ""}</a>`).join("");
  const tab = { past: "practice", similar: "practice", exam: "practice", groups: "drugs", options: "progress", panel: "progress" }[cur] || cur;
  $("#tabs").innerHTML = [["today", "امروز"], ["practice", "سؤال‌ها"], ["drugs", "داروها"], ["mistakes", "اشتباه‌ها"], ["progress", "پیشرفت"]].map(([k, t]) => `<a href="#${k}" ${tab === k ? 'aria-current="page"' : ""}>${icon(k)}${t}</a>`).join("");
  $("#sync").textContent = cloud.on ? (cloud.state === "synced" ? "ذخیره شده روی همه‌ی دستگاه‌ها" : "ذخیره روی این دستگاه؛ همگام‌سازی دوباره امتحان می‌شود") : "ذخیره روی همین دستگاه";
}
const isOwner = () => cloud.owner || (Sv.active ? !!Sv.me?.owner : !window.claude?.use);
const VIEWS = { today, practice, past, similar, exam, drugs, groups, mistakes, progress, options, panel };
let ready = false; // set when the drugs and questions are there
function route() {
  if (run || !ready) return;
  const at = location.hash.slice(1) || "today";
  document.body.classList.remove("run");
  nav(at);
  if (at.startsWith("drug-")) drugPage(at.slice(5));
  else if (at.startsWith("group-")) groupPage(+at.slice(6));
  else (VIEWS[at] || today)();
  scrollTo(0, 0);
}
const go = (h) => { if (location.hash === "#" + h) route(); else location.hash = h; };

// ------------------------------------------------------------------ parts
const pill = (s, extra = "") => `<span class="pk s${s} ${extra}"></span>`;
const pack = (ids) => { const p = profile(); return `<span class="pack mini" role="img" aria-label="${n(ids.filter((i) => L.stateOf(p, i) === 3).length)} نکته از ${n(ids.length)} تثبیت شده">${ids.map((i) => pill(L.stateOf(p, i))).join("")}</span>`; };
const askIds = (d) => db.cards[d].filter((f) => !f.n).map((f) => f.id);
const trend = (t) => (t === "up" ? "رو به بهتر شدن" : t === "down" ? "رو به ضعیف شدن" : "");
function stats(d) {
  const x = W.drug[d.en], ex = db.exam.filter((e) => e.sj?.includes(d.en));
  const parts = [];
  if (ex.length) parts.push(`${n(ex.length)} بار موضوع سؤال (${ex.map((e) => n(e.y)).join("، ")})`);
  if (x.o) parts.push(`${n(x.o)} بار بین گزینه‌ها`);
  if (d.bq) parts.push(`${n(d.bq)} بار در سؤال‌های خود کتاب`);
  if (d.key) parts.push("جزء داروهای کلیدی کتاب");
  return parts.join(" · ") || "در آزمون‌های گذشته نیامده";
}
const ORDER = ["MOA", "USE", "ADR", "PT", "INT", "PK", "TOX"];
function cardHtml(d, { test = false, h = "h2" } = {}) {
  const x = db.drug[d], g = db.groups[x.g], facts = db.cards[d] || [];
  const list = facts.slice().sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || b.w_ - a.w_);
  return `<article class="drug"><header><${h}>${esc(x.fa || x.en)}</${h}><p class="ltr" style="text-align:right">${esc(x.en)}</p><p class="quiet">${esc(stats(x))}</p></header><div class="body">
  <div class="fact"><span class="k">گروه</span><div class="x"><b><a href="#group-${x.g}">${esc(g.fa)}</a></b><p>فصل ${n(g.ch)}، ${esc(db.chapter[g.ch]?.fa || "")}</p></div><span class="pg">${x.lv <= 2 ? `<span class="tag l${x.lv}">${LV[x.lv]}</span>` : ""}</span></div>
  ${list.map((f) => `<div class="fact ${test && !f.n ? "hide" : ""}" data-f="${esc(f.id)}"><span class="k">${KIND[f.k]}</span><div class="x"><b>${esc(f.p)}</b><p>${esc(f.t)}${f.g ? " <span class='tag'>مشترک در گروه</span>" : ""}</p></div><span class="pg">${page(f.pg)}${f.n ? "" : pill(L.stateOf(profile(), f.id))}</span></div>`).join("")}</div></article>`;
}

// ------------------------------------------------------------------ today
function dayList() {
  const t = L.dayOf(Date.now());
  if (S.day?.d !== t || S.day.size !== S.settings.size) {
    const p = profile(), m = P.makeDay(p, { size: S.settings.size, seen: S.seen, hidden: hidden() });
    S.day = { d: t, size: S.settings.size, at: 0, q: [...m.review.map((x) => ({ ...x, r: 0 })), ...m.fresh.map((x) => ({ ...x, r: 1 })), ...m.exam.map((x) => ({ ...x, r: 2 }))] };
    St.save("day");
  }
  return S.day;
}
function today() {
  const p = profile(), day = dayList(), rows = [["مرور", 0], ["داروی تازه", 1], ["کنکوری", 2]], left = day.q.length - day.at, done = left <= 0;
  const mark = (x, i) => pill(x.done === undefined ? 0 : x.t === "card" ? 3 : x.done ? 3 : 1, `${x.t === "card" ? "round" : ""} ${i === day.at ? "now" : ""}`);
  const note = S.note && Date.now() - S.note.at < 7 * L.DAY ? S.note : null;
  main.innerHTML = `<section class="hero"><div class="row between"><h1>${done ? "بسته‌ی امروز تمام شد" : "بسته‌ی امروز"}</h1><p class="quiet">${p.streak > 1 ? `${n(p.streak)} روز پشت سر هم` : "روز اول"}</p></div>
  <div class="pks">${rows.map(([t, r]) => { const list = day.q.map((x, i) => [x, i]).filter(([x]) => (x.r || 0) === r); return list.length ? `<div class="r"><b>${t}</b><div class="pack">${list.map(([x, i]) => mark(x, i)).join("")}</div></div>` : ""; }).join("")}</div>
  <div class="row"><button class="btn" id="start">${done ? "ده سؤال دیگر" : day.at ? `ادامه (${n(left)} مانده)` : `شروع (${n(day.q.length)} قرص)`}</button><p class="quiet">${done ? `فردا ${n(dueOn(p, 1))} نکته برای مرور داری.` : day.at ? "" : `${n(day.q.filter((x) => x.t === "card").length)} داروی تازه، ${n(day.q.filter((x) => x.t !== "card").length)} سؤال`}</p></div></section>
  ${note ? `<section class="card"><h2>پشت اشتباه‌هایت چیست؟</h2><p style="margin-top:6px">${esc(note.text)}</p>${note.watch?.length ? `<ul>${note.watch.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</section>` : ""}
  ${p.n ? `<section><h2>الان روی چه چیزی کار کنی</h2>${needs(p)}</section>` : `<section><h2>برنامه چطور کار می‌کند</h2><div class="grid" style="margin-top:12px">${[["کارت دارو", `هر روز چند داروی تازه، از مهم‌ترین‌ها برای آزمون. هر کارت همه‌ی چیزهایی را دارد که آزمون از یک دارو می‌پرسد، با شماره‌ی صفحه‌ی کتاب.`], ["سؤال به سبک آزمون", `${n(db.exam.length)} سؤال واقعی و سؤال‌هایی که از نکته‌های کتاب با همان قالب ساخته می‌شوند.`], ["شناخت تو", "از هر جواب یاد می‌گیرد کدام داروها را جای هم می‌گیری و کدام نوع سؤال برایت سخت است، و سؤال‌های روز بعد را به همان سمت می‌برد."]].map(([t, s]) => `<div class="card"><h3>${t}</h3><p class="quiet">${s}</p></div>`).join("")}</div></section>`}
  <section class="grid"${p.n ? "" : " hidden"}>${stat(pc(100 * p.ready), "از وزن آزمون را امروز بلدی", "هر نکته به اندازه‌ی اهمیتش در آزمون و احتمال یادآوری امروز تو حساب شده.")}${stat(`${n(Object.keys(S.seen).length)} از ${n(Object.keys(db.cards).length)}`, "دارو را خوانده‌ای", "اول داروهای سطح ۱، یعنی آن‌هایی که خودشان موضوع سؤال آزمون بوده‌اند.")}${stat(n(p.due.length), "نکته الان وقت مرورشان است", p.moreReviews ? `بعد از ${n(p.moreReviews)} مرور دیگر، فاصله‌ها با سرعت فراموشی خودت تنظیم می‌شوند.` : `سرعت فراموشی تو: فاصله‌ها ${pc(100 * p.pace)} حالت معمول.`)}</section>`;
  $("#start").onclick = () => (done ? start("extra", P.makeRound(p, { kind: "any" }, 10, { hidden: hidden() }), "ده سؤال دیگر") : startDay());
  bindNeeds(p);
}
const stat = (b, t, s) => `<div class="stat"><b>${b}</b><h3>${t}</h3><p class="quiet">${s}</p></div>`;
const dueOn = (p, d) => Object.entries(p.cards).filter(([id, c]) => db.fact[id] && !db.fact[id].n && c.due <= p.today + d).length;
function needs(p, most = 3) {
  const first = p.focus.filter((f, i) => p.focus.findIndex((x) => x.kind === f.kind) === i), list = [...first, ...p.focus.filter((f) => !first.includes(f))].slice(0, most);
  if (!list.length) return `<p class="quiet" style="margin-top:6px">${p.n < 30 ? `هنوز ${n(p.n)} جواب داده‌ای. بعد از حدود ${n(30)} جواب، ضعف‌هایت این‌جا می‌آیند و سؤال‌های روزانه به همان سمت می‌روند.` : "فعلاً ضعف مشخصی دیده نمی‌شود. همین‌طور ادامه بده."}</p>`;
  return `<div class="grid" style="margin-top:12px">${list.map((f) => `<div class="card need"><div><h3>${esc(f.title)}</h3><p class="quiet">${f.kind === "mixed" ? f.pairs.slice(1, 3).map((m) => `${esc(fa(m.a))} و ${esc(fa(m.b))}`).join("، ") || `${n(f.pairs[0].n)} بار` : f.rate != null ? `${pc(f.rate)} درست از ${n(f.n)} جواب${trend(f.trend) ? `، ${trend(f.trend)}` : ""}` : f.kind === "hard" ? f.points.slice(0, 2).map((id) => esc(`${fa(db.fact[id].a[0])}: ${db.fact[id].p}`)).join("؛ ") : `${pc(100 * f.share)} جواب‌های درستت را شانسی زده‌ای. کارت همان داروها را یک بار بخوان.`}</p></div>${f.kind === "guess" ? "" : `<div><button class="btn small" data-need="${p.focus.indexOf(f)}">تمرین کن</button></div>`}</div>`).join("")}</div>`;
}
function bindNeeds(p) { main.querySelectorAll("[data-need]").forEach((b) => (b.onclick = () => { const f = p.focus[+b.dataset.need]; start("need", P.makeRound(p, f, 10, { hidden: hidden() }), f.title); })); }

// ------------------------------------------------------------------ a round of questions
function startDay() {
  const d = dayList(), t = d.d;
  // What was answered elsewhere today (another device, a practice) is not asked twice.
  const did = new Map(S.events.filter((e) => L.dayOf(e.t) === t).map((e) => [e.x || e.f, e.ok]));
  d.q.slice(d.at).forEach((x) => { if (x.done === undefined && !x.again) { if (x.t !== "card" && did.has(x.x || x.f)) x.done = did.get(x.x || x.f); } });
  while (d.q[d.at]?.done !== undefined) d.at++;
  run = { mode: "today", title: "بسته‌ی امروز", list: d.q, at: d.at, day: d, back: "today", got: [] }; next(); }
function start(mode, list, title, more = {}) {
  if (!list?.length) return toast("برای این انتخاب سؤالی پیدا نشد.");
  run = { mode, title, list: list.map((x) => ({ ...x })), at: 0, back: location.hash.slice(1) || "today", got: [], ...more };
  next();
}
function leave() { const b = run?.back || "today"; run = null; prof = null; go(b); }
function next() {
  const r = run, x = r.list[r.at];
  document.body.classList.add("run");
  if (!x) return finish();
  if (x.done !== undefined && run.day) { run.at++; return next(); }
  if (x.t === "card") return showCard(x);
  const q = x.q0 || (x.q0 = x.ai ? mixed(x.ai) : P.ask(x, profile(), S.settings.names === "exam" ? undefined : S.settings.names));
  if (!q || (q.f && S.hidden[q.f]) || (q.m && S.hidden[q.m])) { x.done = 1; r.at++; return next(); }
  showQuestion(x, q);
}
const topBar = () => `<div class="top"><button class="link" id="quit">خروج</button><div class="pack mini" aria-hidden="true">${run.list.slice(Math.max(0, run.at - 14), run.at + 16).map((x) => pill(x.done === undefined || run.mode === "exam" ? (x.pick !== undefined ? 2 : 0) : x.done ? 3 : 1, x === run.list[run.at] ? "now" : "")).join("")}</div><span class="quiet">${n(run.at + 1)} از ${n(run.list.length)}</span></div>`;
function bindTop() { $("#quit").onclick = leave; main.focus({ preventScroll: true }); scrollTo(0, 0); }
function step(x) { run.at++; if (run.day) { S.day = run.day; run.day.at = run.at; run.day.q = run.list.map(({ q0, ...y }) => y); St.save("day"); } prof = null; next(); }

/** A question from the bank with its options in a new order. */
function mixed(q) { const at = E.shuffle(q.o.map((_, i) => i)); return { ...q, o: at.map((i) => q.o[i]), k: q.k.map((i) => at.indexOf(i)) }; }
function showCard(x) {
  main.innerHTML = `<div class="quiz">${topBar()}${cardHtml(x.d, { h: "h1" })}<div class="foot fix"><button class="btn" id="ok">خواندم</button></div></div>`;
  bindTop();
  main.querySelectorAll(".drug a").forEach((a) => a.replaceWith(a.textContent));
  $("#ok").onclick = () => { S.seen[x.d] ||= L.dayOf(Date.now()); x.done = 1; St.save("state"); step(x); };
  $("#ok").focus({ preventScroll: true });
}

const head = (q) => `<p class="quiet">${esc(db.chapter[q.ch]?.fa || "خارج از فصل‌های فعلی")} · ${KIND[q.kd]}</p>`;
const optHtml = (q, cls = () => "", off = false) => `<div class="opts">${q.o.map((o, i) => `<button class="opt ${cls(i)}" data-i="${i}" ${off ? "disabled" : ""}><i>${LET[i]}</i><span dir="auto">${esc(o.t)}</span></button>`).join("")}</div>`;

function showQuestion(x, q) {
  if (run.mode === "exam") return examQuestion(x, q);
  const t0 = Date.now();
  main.innerHTML = `<div class="quiz">${topBar()}<p class="stem">${esc(q.q)}</p>${optHtml(q)}<div class="foot"><button class="link" id="idk">نمی‌دانم</button></div></div>`;
  bindTop();
  const done = (i) => { const e = record(q, i, Date.now() - t0); x.done = e.ok; run.got.push({ q, i, e, x }); feedback(x, q, i, e); };
  main.querySelectorAll(".opt").forEach((b) => (b.onclick = () => done(+b.dataset.i)));
  $("#idk").onclick = () => done(-1);
}
/** Every answer counts, wherever it was given. */
function record(q, i, ms, more = {}) {
  const ok = q.k.includes(i) ? 1 : 0;
  return St.answer({ f: q.f, x: q.x, b: q.m, kd: q.kd, g: q.g, r: q.d, a: i >= 0 ? q.o[i].d : undefined, o: q.o.map((o) => o.d).filter(Boolean), ok, z: i < 0 ? 1 : undefined, m: run?.mode, fm: q.form, ms: Math.min(ms, 180000), ...more });
}
/** What the book says about the option that was chosen: the difference to the right one. */
function otherSide(q, i) {
  if (i < 0 || !q.o[i].d) return "";
  if (q.form === "back") { const f = db.fact[q.o[i].f]; return f ? `<div class="other"><b>«${esc(q.o[i].t)}»</b> درباره‌ی ${esc(f.a.map(fa).join(" یا "))} است (${page(f.pg)}).</div>` : ""; }
  const d = q.o[i].d, list = db.cards[d] || [], f = list.find((y) => y.k === q.kd && y.id !== q.f) || list.find((y) => y.id !== q.f);
  return f && db.drug[d] ? `<div class="other"><b>${esc(fa(d))}:</b> ${esc(f.p)}. <span class="quiet">${KIND[f.k]}، ${page(f.pg)}</span></div>` : "";
}
const originOf = (q) => (q.m ? "سؤال استاندارد به سبک آزمون" : q.x ? `آزمون دستیاری ${n(q.y)}، سؤال ${n(q.n)}` : `سؤال مشابه، نمره‌ی سبک ${n(q.score)} از ${n(10)}`);
function feedback(x, q, i, e) {
  const right = q.k.map((k) => `${LET[k]}) ${q.o[k].t}`).join(" و ");
  const last = run.at === run.list.length - 1;
  main.innerHTML = `<div class="quiz">${topBar()}<p class="stem">${esc(q.q)}</p>${optHtml(q, (k) => (q.k.includes(k) ? "yes" : k === i ? "no" : ""), true)}
  <div class="tell" role="status"><h3>${e.ok ? "درست است" : i < 0 ? `جواب: ${esc(right)}` : `نه؛ جواب ${esc(right)} است`}</h3><p>${esc(q.t)}</p>${e.ok ? "" : otherSide(q, i)}<p class="quiet">${page(q.pg)} · ${KIND[q.kd]} · ${originOf(q)}</p>
  ${e.ok ? `<div><button class="chipish link" id="luck" aria-pressed="false">شانسی زدم</button></div>` : ""}</div>
  <div class="foot fix"><button class="btn" id="on">${last ? "پایان" : "بعدی"}</button><button class="link" id="flaw">این سؤال اشکال دارد</button></div></div>`;
  bindTop();
  $(".tell").scrollIntoView({ block: "nearest" });
  const luck = $("#luck");
  if (luck) luck.onclick = () => { St.change(e, { u: e.u ? 0 : 1 }); luck.textContent = e.u ? "ثبت شد: شانسی بود. زودتر دوباره می‌پرسم" : "شانسی زدم"; luck.setAttribute("aria-pressed", !!e.u); };
  $("#flaw").onclick = (ev) => flaw(q, ev.target);
  $("#on").onclick = () => {
    // What went wrong comes once more at the end of the round, in another form.
    if (!e.ok && !x.again && q.f && !S.hidden[q.f] && run.mode !== "past") run.list.push({ t: "q", f: q.f, again: 1, was: q.form, r: x.r });
    step(x);
  };
  $("#on").focus({ preventScroll: true });
}
function flaw(q, b) {
  const box = document.createElement("div");
  box.className = "card";
  box.style.flexBasis = "100%";
  box.innerHTML = `<h3>چه اشکالی دارد؟</h3><div class="chips" style="margin-top:8px">${["جواب غلط است", "دو گزینه درست است", "با کتاب جور نیست", "نامفهوم است"].map((t) => `<button>${t}</button>`).join("")}</div>`;
  b.replaceWith(box);
  box.querySelectorAll("button").forEach((c) => (c.onclick = () => { St.report({ key: q.m || q.f || q.x, f: q.x ? undefined : q.f, x: q.x, why: c.textContent, q: q.q, o: q.o.map((o) => o.t), k: q.k, pg: q.pg }); box.innerHTML = `<p>گزارش ثبت شد${q.x ? "" : " و دیگر پرسیده نمی‌شود"}.</p>`; }));
}
function finish() {
  const g = run.got, ok = g.filter((x) => x.e.ok).length, bad = g.filter((x) => !x.e.ok), mode = run.mode, r = run;
  if (mode === "exam") return examResult();
  prof = null;
  const p = profile();
  main.innerHTML = `<div class="quiz"><h1>${g.length ? `${n(ok)} از ${n(g.length)} درست` : "تمام شد"}</h1><div class="pack">${g.map((x) => pill(x.e.ok ? 3 : 1, "pop")).join("")}</div>
  <p>${mode === "today" ? `فردا ${n(dueOn(p, 1))} نکته برای مرور داری.` : "جواب‌ها در شناخت تو و زمان مرورها حساب شدند."}</p>
  ${bad.length ? `<section><h2>این‌ها را یک بار دیگر ببین</h2><div class="list" style="margin-top:10px">${bad.filter((x, i) => bad.findIndex((y) => y.q.f === x.q.f && y.q.x === x.q.x) === i).map(({ q }) => `<div style="grid-template-columns:1fr"><b>${esc(q.o[q.k[0]].t)}</b><span>${esc(q.t)}</span><span class="quiet">${page(q.pg)}</span></div>`).join("")}</div></section>` : ""}
  <div class="foot"><button class="btn" id="home">برگشت</button>${p.focus[0] && p.focus[0].kind !== "guess" ? `<button class="btn line" id="more">تمرین: ${esc(p.focus[0].title)}</button>` : ""}</div></div>`;
  $("#home").onclick = leave;
  const more = $("#more");
  if (more) more.onclick = () => { const b = r.back; run = null; start("need", P.makeRound(p, p.focus[0], 10, { hidden: hidden() }), p.focus[0].title, { back: b }); };
  coach();
}

// ------------------------------------------------------------------ practice pages
function practice() {
  main.innerHTML = `<h1>سؤال‌ها</h1><div class="grid">${[["past", "کنکورهای قبل", `${n(db.exam.length)} سؤال واقعی، ${n(Math.min(...db.exam.map((e) => e.y)))} تا ${n(W.last)}`], ["similar", "سؤال‌های مشابه", `${n(db.made.length)} سؤال استاندارد و سؤال‌های ساخته‌شده از نکته‌های کتاب`], ["exam", "آزمون", `${n(6)} یا ${n(30)} سؤال با سهم واقعی مبحث‌ها`]].map(([h, t, s]) => `<a class="card" href="#${h}" style="text-decoration:none;color:inherit"><h2>${t}</h2><p class="quiet">${s}</p></a>`).join("")}</div>`;
}
const asPast = (qs) => qs.map((q) => ({ t: "x", x: q.id }));
function past() {
  const p = profile(), done = new Map();
  for (const e of S.events) if (e.x) done.set(e.x, e.ok);
  const years = [...new Set(db.exam.map((e) => e.y))].sort((a, b) => b - a), wrong = [...done].filter(([, ok]) => !ok).map(([x]) => x);
  main.innerHTML = `<div><h1>کنکورهای قبل</h1><p class="quiet">سؤال‌های پنج سال اخیر دو برابر بیشتر می‌آیند، چون سبک آن‌ها به آزمون بعدی نزدیک‌تر است. سال هر سؤال بعد از جواب نشان داده می‌شود.</p></div>
  <section class="card row between"><div><h2>تصادفی</h2><p class="quiet">${n(done.size)} از ${n(db.exam.length)} سؤال را زده‌ای${done.size ? `، ${n([...done.values()].filter(Boolean).length)} درست` : ""}.</p></div><div class="row"><button class="btn" id="r10">${n(10)} سؤال تصادفی</button>${wrong.length ? `<button class="btn line" id="wr">${n(wrong.length)} سؤالی که غلط زدی</button>` : ""}</div></section>
  <section><h2>یک سال کامل</h2><div class="grid" style="margin-top:12px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${years.map((y) => { const l = db.exam.filter((e) => e.y === y); return `<button class="card" data-y="${y}" style="text-align:start;padding:16px 18px"><h3>${n(y)}</h3><span class="pack mini">${l.map((e) => pill(done.has(e.id) ? (done.get(e.id) ? 3 : 1) : 0)).join("")}</span></button>`; }).join("")}</div></section>`;
  $("#r10").onclick = () => start("past", asPast(E.pastDraw(10, { skip: new Set(done.keys()) })), "کنکورهای قبل");
  if (wrong.length) $("#wr").onclick = () => start("past", E.shuffle(wrong).slice(0, 15).map((x) => ({ t: "x", x })), "دوباره");
  main.querySelectorAll("[data-y]").forEach((b) => (b.onclick = () => start("past", db.exam.filter((e) => e.y === +b.dataset.y).sort((a, c) => a.n - c.n).map((e) => ({ t: "x", x: e.id })), `آزمون ${n(b.dataset.y)}`)));
}
const pickS = { ch: "", g: "", k: "", form: "", n: 10 };
function similar() {
  const free = E.askable().filter((f) => !S.hidden[f.id]), fit = () => free.filter((f) => (!pickS.ch || f.ch === +pickS.ch) && (!pickS.g || f.gi === +pickS.g) && (!pickS.k || f.k === pickS.k) && (!pickS.form || E.formsOf(f).includes(pickS.form)));
  const chs = db.chapters.filter((c) => free.some((f) => f.ch === c.n)), gs = db.groups.map((g, i) => [g, i]).filter(([g, i]) => free.some((f) => f.gi === i) && (!pickS.ch || g.ch === +pickS.ch));
  const list = fit(), ai = S.bank.filter((q) => list.some((f) => f.id === q.f));
  const sel = (id, label, opts) => `<label class="f">${label}<select id="${id}"><option value="">همه</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(pickS[id]) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  main.innerHTML = `<div><h1>سؤال‌های مشابه</h1><p class="quiet">نکته از کتاب می‌آید و قالب از آزمون: گزینه‌های غلط هم‌خانواده‌اند و هر سؤال فقط یک نکته را می‌سنجد.</p></div>
  ${madeCard()}
  <section class="card"><h2>با انتخاب خودت</h2><div class="grid" style="margin-top:12px">${sel("ch", "فصل", chs.map((c) => [c.n, `${n(c.n)}. ${c.fa}`]))}${sel("g", "دسته‌ی دارویی", gs.map(([g, i]) => [i, g.fa]))}${sel("k", "نوع سؤال", KINDS.map((k) => [k, KIND[k]]))}${sel("form", "قالب", [["drug", "از ویژگی به دارو"], ["patient", "بیمارمحور"], ["back", "از دارو به ویژگی"], ["neg", "منفی (بجز)"]])}</div>
  <div class="row between" style="margin-top:18px"><p>${n(list.length)} نکته با این انتخاب${ai.length ? ` و ${n(ai.length)} سؤال نوشته‌ی AI` : ""}</p><button class="btn" id="go" ${list.length ? "" : "disabled"}>${n(Math.min(10, list.length))} سؤال</button></div></section>
  <section><h2>سهم هر نوع سؤال</h2><p class="quiet">سؤال‌ها با همین سهم ساخته می‌شوند. سهم‌ها از روی ${n(W.n)} سؤال واقعی حساب شده‌اند و پنج سال اخیر دو برابر حساب می‌شوند.</p><div style="margin-top:10px">${KINDS.map((k) => bar(KIND[k], W.kinds[k], pc(100 * W.kinds[k]), 0.35)).join("")}</div></section>`;
  bindMade();
  for (const id of ["ch", "g", "k", "form"]) $("#" + id).onchange = (e) => { pickS[id] = e.target.value; if (id === "ch") pickS.g = ""; similar(); $("#" + id).focus(); };
  $("#go").onclick = () => {
    const p = profile(), qs = E.choose(10, { from: fit(), boost: L.needOf(p), most: 3 }).map((f) => { const m = (db.madeOf[f.id] || []).find((x) => !p.madeSeen.has(x.id) && !S.hidden[x.id] && (!pickS.form || x.form === pickS.form)); return m ? { t: "m", m: m.id, f: f.id } : { t: "q", f: f.id, form: pickS.form || undefined }; });
    // Questions written by the AI for the same points take part too.
    for (const q of E.shuffle(ai).slice(0, 3)) if (qs.length) qs[qs.findIndex((x) => x.f === q.f) >= 0 ? qs.findIndex((x) => x.f === q.f) : qs.length - 1] = { t: "q", f: q.f, ai: q };
    start("similar", qs, "سؤال‌های مشابه");
  };
}
/** The hand-written questions: how many are done, ten more, and the ones that went wrong. */
function madeCard() {
  if (!db.made.length) return "";
  const last = new Map(S.events.filter((e) => e.b).map((e) => [e.b, e.ok])), wrong = [...last.values()].filter((x) => !x).length;
  return `<section class="card row between"><div style="flex:1 1 300px"><h2>${n(db.made.length)} سؤال استاندارد</h2><p class="quiet">یک‌به‌یک از روی کتاب نوشته شده‌اند، با همان سهم مبحث، نوع سؤال و قالب ${n(W.n)} سؤال واقعی. ${last.size ? `${n(last.size)} تا را زده‌ای، ${n(last.size - wrong)} درست.` : ""}</p></div><div class="row"><button class="btn" id="made10">${last.size < db.made.length ? `${n(10)} سؤال تازه` : `${n(10)} سؤال`}</button>${wrong ? `<button class="btn line" id="madewr">${n(wrong)} سؤالی که غلط زدی</button>` : ""}</div></section>`;
}
function bindMade() {
  if (!$("#made10")) return;
  const last = new Map(S.events.filter((e) => e.b).map((e) => [e.b, e.ok])), open = db.made.filter((m) => !S.hidden[m.id] && !S.hidden[m.f]), asNote = (l) => l.map((m) => ({ t: "m", m: m.id, f: m.f }));
  $("#made10").onclick = () => { const p = profile(), done = p.madeSeen, qs = E.madeExam(10, { skip: hidden(), done }) || []; start("made", qs.map((q) => ({ t: "m", m: q.m, f: q.f })), "سؤال‌های استاندارد"); };
  if ($("#madewr")) $("#madewr").onclick = () => start("made", asNote(E.shuffle(open.filter((m) => last.get(m.id) === 0)).slice(0, 15)), "سؤال‌های استاندارد");
}
const bar = (t, v, s, max = 1) => `<div class="bar"><span>${esc(t)}</span><i><u style="width:${Math.min(100, (100 * v) / max)}%"></u></i><span class="quiet">${s}</span></div>`;

// ------------------------------------------------------------------ exam
function exam() {
  const last = S.exams.slice(-8).reverse();
  main.innerHTML = `<div><h1>آزمون</h1><p class="quiet">سؤال‌ها از ${n(db.made.length)} سؤال استاندارد می‌آیند، اول آن‌هایی که ندیده‌ای. سهم مبحث‌ها، نوع سؤال‌ها و سؤال‌های بیمارمحور مثل آزمون واقعی است. جواب‌ها در پایان نشان داده می‌شوند.</p></div>
  <section class="grid"><button class="card" data-n="6" style="text-align:start"><h2>${n(6)} سؤال</h2><p class="quiet">به اندازه‌ی بخش فارماکولوژی یک آزمون</p></button><button class="card" data-n="30" style="text-align:start"><h2>${n(30)} سؤال</h2><p class="quiet">به اندازه‌ی پنج سال آزمون</p></button></section>
  ${last.length ? `<section><h2>آزمون‌های قبلی تو</h2><div class="list" style="margin-top:12px">${last.map((x) => `<div style="grid-template-columns:1fr auto auto"><span>${new Date(x.t).toLocaleDateString("fa-IR", { day: "numeric", month: "long" })}</span><b>${n(x.ok)} از ${n(x.n)}</b><span class="quiet">${n(Math.max(1, x.ms / 60000))} دقیقه</span></div>`).join("")}</div></section>` : ""}`;
  main.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => {
    const o = { skip: hidden(), names: S.settings.names === "exam" ? undefined : S.settings.names }, qs = E.madeExam(+b.dataset.n, { ...o, done: profile().madeSeen }) || E.exam(+b.dataset.n, o);
    start("exam", qs.map((q) => ({ t: "q", f: q.f, q0: q })), "آزمون", { t0: Date.now() });
  }));
}
function examQuestion(x, q) {
  const open = run.list.filter((y) => y.pick === undefined).length;
  x.t1 = Date.now();
  main.innerHTML = `<div class="quiz">${topBar()}<p class="stem">${esc(q.q)}</p>${optHtml(q, (i) => (x.pick === i ? "pick" : ""))}<div class="foot fix"><button class="btn" id="on">${run.at === run.list.length - 1 ? "پایان آزمون" : "بعدی"}</button><button class="btn line" id="prev" ${run.at ? "" : "disabled"}>قبلی</button></div><p class="quiet" id="say">${open ? `${n(open)} سؤال بی‌جواب` : "همه جواب داده شده"}</p></div>`;
  bindTop();
  const spent = () => (x.ms = (x.ms || 0) + Date.now() - x.t1);
  main.querySelectorAll(".opt").forEach((b) => (b.onclick = () => { const i = +b.dataset.i; x.pick = x.pick === i ? undefined : i; main.querySelectorAll(".opt").forEach((c) => c.classList.toggle("pick", +c.dataset.i === x.pick)); }));
  $("#prev").onclick = () => { spent(); run.at--; next(); };
  $("#on").onclick = () => {
    spent();
    const left = run.list.filter((y) => y.pick === undefined).length;
    if (run.at === run.list.length - 1 && left && !run.sure) { run.sure = 1; $("#say").textContent = `${n(left)} سؤال بی‌جواب مانده. برای پایان دوباره بزن.`; return; }
    run.at++; next();
  };
}
function examResult() {
  const r = run, list = r.list.map((x) => { const i = x.pick ?? -1, e = record(x.q0, i, x.ms || 0); return { q: x.q0, i, e }; });
  const ok = list.filter((x) => x.e.ok).length;
  S.exams.push({ t: Date.now(), n: list.length, ok, ms: Date.now() - r.t0 });
  St.save("state");
  prof = null;
  const by = (key, name) => { const m = {}; for (const x of list) { const k = key(x.q); (m[k] ||= [0, 0])[0]++; m[k][1] += x.e.ok; } return Object.entries(m).sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => bar(name(k), v[1] / v[0], `${n(v[1])} از ${n(v[0])}`)).join(""); };
  main.innerHTML = `<h1>${n(ok)} از ${n(list.length)} درست</h1><section class="grid"><div><h2>مبحث‌ها</h2>${by((q) => db.chapter[q.ch].t, (k) => db.topic[k].fa)}</div><div><h2>نوع سؤال</h2>${by((q) => q.kd, (k) => KIND[k])}</div></section>
  <section class="quiz" style="max-width:none"><h2>سؤال‌ها</h2>${list.map((x, j) => `<div class="card"><p><b>${n(j + 1)}.</b> ${esc(x.q.q)}</p><p style="margin-top:6px;color:var(--${x.e.ok ? "good" : "bad"})">${x.i < 0 ? "بی‌جواب" : `جواب تو: ${esc(x.q.o[x.i].t)}`}${x.e.ok ? " (درست)" : `، جواب درست: ${esc(x.q.o[x.q.k[0]].t)}`}</p><p class="quiet">${esc(x.q.t)} (${page(x.q.pg)})</p></div>`).join("")}</section><div class="foot"><button class="btn" id="home">برگشت</button></div>`;
  document.body.classList.remove("run");
  $("#home").onclick = leave;
  scrollTo(0, 0);
  coach();
}

// ------------------------------------------------------------------ drugs and groups
const find = { q: "", lv: 0, t: "" };
function drugs() {
  const norm = (s) => s.toLowerCase().replace(/[\u200c\s-]/g, "").replace(/ي/g, "ی").replace(/ك/g, "ک");
  const draw = () => {
    const q = norm(find.q);
    const list = db.drugs.filter((d) => (find.lv ? d.lv === find.lv : q ? true : d.lv <= 2) && (!find.t || db.chapter[db.groups[d.g].ch].t === find.t) && (!q || norm(d.en + "|" + d.fa + "|" + db.groups[d.g].fa).includes(q))).sort((a, b) => a.lv - b.lv || W.drug[b.en].w - W.drug[a.en].w);
    $("#found").textContent = `${n(list.length)} دارو`;
    $("#dl").innerHTML = list.slice(0, 260).map((d) => db.cards[d.en] ? `<a href="#drug-${slug(d.en)}"><span><b>${esc(d.fa)}</b> <span class="quiet ltr">${esc(d.en)}</span></span><span class="g quiet">${esc(db.groups[d.g].fa)}</span><span class="tag l${d.lv}">${LV[d.lv]}</span>${pack(askIds(d.en))}</a>` : `<a href="#group-${d.g}"><span><b>${esc(d.fa || d.en)}</b> ${d.fa ? `<span class="quiet ltr">${esc(d.en)}</span>` : ""}</span><span class="g quiet">${esc(db.groups[d.g].fa)}</span><span class="tag">${LV[d.lv]}</span><span class="quiet">کارت در مرحله‌ی بعد</span></a>`).join("") || "<p style='padding:16px 0'>دارویی با این مشخصات نیست.</p>";
  };
  const c = (lv) => db.drugs.filter((d) => d.lv === lv).length;
  main.innerHTML = `<div class="row between"><h1>داروها</h1><a class="btn small line" href="#groups">دسته‌ها</a></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))"><label class="f">جست‌وجو<input id="q" type="search" value="${esc(find.q)}" placeholder="مثلاً پروپرانولول یا beta" autocomplete="off"></label><label class="f">مبحث<select id="t"><option value="">همه</option>${db.topics.map((t) => `<option value="${t.id}" ${find.t === t.id ? "selected" : ""}>${esc(t.fa)}</option>`).join("")}</select></label></div>
  <div><div class="chips" role="group" aria-label="سطح اهمیت">${[[0, "سطح ۱ و ۲"], [1, `سطح ۱ (${n(c(1))})`], [2, `سطح ۲ (${n(c(2))})`], [3, `سطح ۳ (${n(c(3))})`], [4, `سطح ۴ (${n(c(4))})`]].map(([v, t]) => `<button data-lv="${v}" aria-pressed="${find.lv === v}">${t}</button>`).join("")}</div>
  <p class="quiet" style="margin-top:8px">سطح ۱ خودش موضوع سؤال آزمون بوده؛ سطح ۲ بین گزینه‌ها آمده؛ سطح ۳ در داروهای کلیدی یا سؤال‌های کتاب هست؛ سطح ۴ بقیه‌ی داروهای فصل‌هاست. <span id="found"></span></p></div><div class="list" id="dl"></div>`;
  draw();
  $("#q").oninput = (e) => { find.q = e.target.value; draw(); };
  $("#t").onchange = (e) => { find.t = e.target.value; draw(); };
  main.querySelectorAll("[data-lv]").forEach((b) => (b.onclick = () => { find.lv = +b.dataset.lv; main.querySelectorAll("[data-lv]").forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); }));
}
function drugPage(s) {
  const d = bySlug(s);
  if (!d || !db.cards[d.en]) return drugs();
  const ex = db.exam.filter((e) => e.sj?.includes(d.en) || e.d?.includes(d.en)), g = db.groups[d.g], mates = g.d.filter((x) => x !== d.en && db.cards[x]);
  const mixed = profile().mixed.filter((m) => m.a === d.en || m.b === d.en);
  let test = false;
  const paint = () => {
    main.innerHTML = `<div class="row between"><a href="#drugs">همه‌ی داروها</a><div class="row"><button class="btn small line" id="test" aria-pressed="${test}">${test ? "نشان دادن همه" : "خودت را امتحان کن"}</button><button class="btn small" id="ask">سؤال از این دارو</button></div></div>${cardHtml(d.en, { test, h: "h1" })}
    ${mixed.length ? `<section class="card"><h2>با این‌ها قاطی‌اش کرده‌ای</h2><div class="chips" style="margin-top:10px">${mixed.map((m) => { const o = m.a === d.en ? m.b : m.a; return db.cards[o] ? `<a class="btn small line" href="#drug-${slug(o)}">${esc(fa(o))}</a>` : `<span class="tag">${esc(fa(o))}</span>`; }).join("")}</div></section>` : ""}
    ${mates.length ? `<section><h2>هم‌خانواده‌ها</h2><div class="chips" style="margin-top:10px">${mates.map((x) => `<a class="btn small line" href="#drug-${slug(x)}">${esc(fa(x))}</a>`).join("")}<a class="btn small line" href="#group-${d.g}">جدول مقایسه</a></div></section>` : ""}
    ${ex.length ? `<section><h2>در آزمون‌های گذشته</h2><div class="list" style="margin-top:12px">${ex.map((e) => `<div style="grid-template-columns:auto 1fr"><b>${n(e.y)}</b><span>${esc(e.q)}</span></div>`).join("")}</div></section>` : ""}`;
    $("#test").onclick = () => { test = !test; paint(); };
    $("#ask").onclick = () => start("drug", P.makeRound(profile(), { kind: "drug", key: d.en }, 8, { hidden: hidden() }).map((x) => ({ ...x, d: db.fact[x.f].a.includes(d.en) ? d.en : undefined })), fa(d.en));
    // Flashcard: a covered line is uncovered, then the learner says whether it was known.
    main.querySelectorAll(".fact.hide").forEach((row) => {
      const f = db.fact[row.dataset.f], b = document.createElement("button");
      b.className = "btn small line"; b.textContent = "نشان بده"; $(".pg", row).prepend(b);
      b.onclick = () => {
        row.classList.remove("hide");
        const box = document.createElement("span"); box.className = "row"; box.style.gap = "6px";
        box.innerHTML = '<button class="btn small">بلد بودم</button><button class="btn small line">نه</button>';
        b.replaceWith(box);
        [...box.children].forEach((c, i) => (c.onclick = () => { St.answer({ f: f.id, kd: f.k, g: f.gi, r: d.en, ok: i ? 0 : 1, m: "card", fm: "card" }); prof = null; box.replaceWith(Object.assign(document.createElement("span"), { className: "quiet", textContent: i ? "زودتر می‌پرسم" : "ثبت شد" })); }));
      };
    });
  };
  paint();
}
function groups() {
  const p = profile(), order = db.groups.map((g, i) => [g, i]).sort((a, b) => W.group[b[1]] - W.group[a[1]]);
  main.innerHTML = `<div><h1>دسته‌ها</h1><p class="quiet">به ترتیب اهمیت برای آزمون بعدی. سؤال‌های خود کتاب بیشترین وزن را دارند، سابقه‌ی آزمون کمک می‌کند و دسته‌ای که سال قبل سؤال داشته پایین‌تر می‌آید، چون به‌ندرت دو سال پشت سر هم تکرار می‌شود.</p></div>
  <div class="list gl">${order.map(([g, i]) => { const ids = db.facts.filter((f) => f.gi === i && !f.n).map((f) => f.id); return `<a href="#group-${i}"><b>${esc(g.fa)}</b><span class="g quiet">${n(g.d.length)} دارو${W.asked[i] ? `، ${n(W.asked[i])} سؤال آزمون` : ""}</span><span class="quiet">فصل ${n(g.ch)}</span>${ids.length ? pack(ids.slice(0, 12)) : `<span class="quiet">مرحله‌ی بعد</span>`}</a>`; }).join("")}</div>`;
}
function groupPage(i) {
  const g = db.groups[i];
  if (!g) return groups();
  const own = g.d.filter((d) => db.cards[d]), common = db.facts.filter((f) => f.g && f.o === g.en), kinds = ORDER.filter((k) => own.some((d) => db.cards[d].some((f) => !f.g && f.k === k)));
  const ex = db.exam.filter((e) => e.g === i);
  main.innerHTML = `<div class="row between"><a href="#groups">همه‌ی دسته‌ها</a>${db.facts.some((f) => f.gi === i && !f.n) ? '<button class="btn small" id="ask">سؤال از این دسته</button>' : ""}</div><div><h1>${esc(g.fa)}</h1><p class="quiet">فصل ${n(g.ch)}، ${esc(db.chapter[g.ch].fa)} · ${W.asked[i] ? `${n(W.asked[i])} سؤال در آزمون‌ها (${ex.map((e) => n(e.y)).join("، ")})` : "بدون سؤال در آزمون‌های گذشته"}</p></div>
  ${common.length ? `<section class="card"><h2>مشترک در همه</h2>${common.map((f) => `<div class="fact"><span class="k">${KIND[f.k]}</span><div class="x"><b>${esc(f.p)}</b><p>${esc(f.t)}</p></div><span class="pg">${page(f.pg)}</span></div>`).join("")}</section>` : ""}
  ${own.length ? `<section><h2>فرق‌هایشان</h2><p class="quiet">سؤال‌های آزمون همین فرق‌ها را می‌پرسند.</p><div class="scroll" style="margin-top:12px"><table><thead><tr><th>دارو</th>${kinds.map((k) => `<th>${KIND[k]}</th>`).join("")}</tr></thead><tbody>${own.map((d) => `<tr><td style="min-width:120px"><a href="#drug-${slug(d)}"><b>${esc(fa(d))}</b></a></td>${kinds.map((k) => `<td style="min-width:170px">${db.cards[d].filter((f) => !f.g && f.k === k).map((f) => esc(f.p)).join("<br>")}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>` : ""}
  <section><h2>همه‌ی داروهای این دسته</h2><div class="chips" style="margin-top:10px">${g.d.map((d) => (db.cards[d] ? `<a class="btn small line" href="#drug-${slug(d)}">${esc(fa(d))}</a>` : `<span class="tag">${esc(fa(d))}</span>`)).join("")}</div></section>`;
  const a = $("#ask");
  if (a) a.onclick = () => start("group", P.makeRound(profile(), { kind: "group", key: i }, 10, { hidden: hidden() }), g.fa);
}

// ------------------------------------------------------------------ mistakes
function mistakes() {
  const p = profile(), mix = p.mixed.slice(0, 12), bad = p.trouble.filter((x) => db.fact[x.id] && !db.fact[x.id].n).slice(0, 30);
  const side = (a, b) => { const f = (db.cards[a] || []).find((x) => x.a.includes(a) && x.w.includes(b)); return f ? `<p><b>${esc(fa(a))}:</b> ${esc(f.p)} <span class="quiet">(${KIND[f.k]}، ${page(f.pg)})</span></p>` : ""; };
  main.innerHTML = `<div><h1>اشتباه‌ها</h1><p class="quiet">هر اشتباه وقتی از این‌جا می‌رود که در دو روز دیگر درست جواب داده شود.</p></div>
  ${mix.length ? `<section><div class="row between"><h2>داروهایی که جای هم می‌گیری</h2><button class="btn small" id="mix">تمرین همین فرق‌ها</button></div><div class="grid" style="margin-top:12px">${mix.map((m) => `<div class="card"><div class="pair"><b>${esc(fa(m.a))}</b>و<b>${esc(fa(m.b))}</b><span class="quiet">${n(m.n)} بار${m.healing ? "، رو به رفع شدن" : ""}</span></div><div style="margin-top:8px">${side(m.a, m.b)}${side(m.b, m.a)}</div></div>`).join("")}</div></section>` : ""}
  ${bad.length ? `<section><div class="row between"><h2>نکته‌هایی که غلط زدی</h2><button class="btn small" id="bad">تمرین این نکته‌ها</button></div><div class="list" style="margin-top:12px">${bad.map((x) => { const f = db.fact[x.id]; return `<div style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(f.g ? db.groups[f.gi].fa : fa(f.o))}:</b> ${esc(f.p)}<br><span class="quiet">${KIND[f.k]}، ${page(f.pg)}، ${n(x.miss)} بار غلط${x.healing ? "، یک روز درست" : ""}</span></span>${pill(L.stateOf(p, x.id))}</div>`; }).join("")}</div></section>` : ""}
  ${!mix.length && !bad.length ? `<section class="card"><h2>هنوز اشتباهی ثبت نشده</h2><p class="quiet">بعد از چند سؤال، داروهایی که جای هم می‌گیری و نکته‌های غلط این‌جا می‌آیند.</p><div style="margin-top:14px"><a class="btn" href="#today">بسته‌ی امروز</a></div></section>` : ""}`;
  if (mix.length) $("#mix").onclick = () => start("mixed", P.makeRound(p, { kind: "mixed", pairs: mix }, 10, { hidden: hidden() }), "فرق داروها");
  if (bad.length) $("#bad").onclick = () => start("hard", E.shuffle(bad).slice(0, 10).map((x) => ({ t: "q", f: x.id })), "نکته‌های غلط");
}

// ------------------------------------------------------------------ progress
function progress() {
  const p = profile(), free = E.askable();
  const cell = (t, k) => { const l = free.filter((f) => f.tp === t && f.k === k); if (!l.length) return null; const s = l.reduce((a, f) => a + (p.cards[f.id]?.r || 0) * f.w_, 0) / l.reduce((a, f) => a + f.w_, 0); return s; };
  const days = Array.from({ length: 14 }, (_, d) => Object.entries(p.cards).filter(([id, c]) => db.fact[id] && !db.fact[id].n && (d ? c.due === p.today + d : c.due <= p.today)).length), top = Math.max(1, ...days);
  const covered = db.exam.filter((e) => e.f).length, inList = db.exam.filter((e) => db.chapter[e.ch]).length;
  main.innerHTML = `<div class="row between"><h1>پیشرفت</h1><div class="row"><a class="btn small line" href="#options">تنظیم و پشتیبان</a>${isOwner() ? '<a class="btn small line" href="#panel">پنل</a>' : ""}</div></div>
  <section class="grid">${stat(pc(100 * p.ready), "از وزن آزمون را امروز بلدی", `${n(p.seen)} نکته از ${n(p.total)} نکته پرسیده شده.`)}${stat(p.rate == null ? "–" : pc(p.rate), "جواب درست در ۶۰ روز اخیر", `${n(p.lately)} جواب${p.guess.share ? `، ${pc(100 * p.guess.share)} شانسی` : ""}`)}${stat(p.moreReviews ? "–" : pc(100 * p.pace), "سرعت فراموشی تو", p.moreReviews ? `${n(p.moreReviews)} مرور دیگر لازم است تا فاصله‌ها شخصی شوند.` : p.pace < 0.95 ? "زودتر از حد معمول فراموش می‌کنی؛ مرورها نزدیک‌تر شده‌اند." : p.pace > 1.05 ? "دیرتر از حد معمول فراموش می‌کنی؛ مرورها دورتر شده‌اند." : "مثل حد معمول.")}</section>
  <section><h2>نقشه‌ی مبحث و نوع سؤال</h2><p class="quiet">هر خانه می‌گوید امروز چند درصد نکته‌های آن را یادت هست. مبحث‌ها به ترتیب سهمشان در آزمون‌اند.</p><div class="card" style="margin-top:12px;padding:16px"><div class="heat"><span></span>${KINDS.map((k) => `<span class="h">${KIND[k]}</span>`).join("")}${db.topics.slice().sort((a, b) => W.topics[b.id] - W.topics[a.id]).map((t) => `<span>${esc(t.fa)}</span>${KINDS.map((k) => { const v = cell(t.id, k); return v == null ? '<span class="c" style="background:none">·</span>' : `<span class="c" style="background:color-mix(in oklab,var(--pill) ${Math.round(v * 100)}%,var(--foil2));color:${v > 0.72 ? "light-dark(#fff,#1a1026)" : "inherit"}">${n(100 * v)}</span>`; }).join("")}`).join("")}</div></div></section>
  <section class="grid"><div><h2>نوع سؤال</h2>${KINDS.map((k) => { const c = p.kinds[k]; return bar(KIND[k], c.known ? c.rate / 100 : 0, c.known ? `${pc(c.rate)}${c.trend === "up" ? " ↑" : c.trend === "down" ? " ↓" : ""}` : `${n(c.n)} جواب`); }).join("")}</div><div><h2>مرورهای دو هفته‌ی بعد</h2><div style="display:flex;align-items:end;gap:5px;height:150px;margin-top:12px" role="img" aria-label="تعداد مرور هر روز">${days.map((v, d) => `<div style="flex:1;display:grid;justify-items:center;align-content:end;height:100%;gap:3px"><span class="quiet" style="font-size:12.5px">${v ? n(v) : ""}</span><span style="width:100%;max-width:24px;height:${(105 * v) / top}px;background:var(--${d ? "pill" : "hot"});border-radius:7px 7px 2px 2px"></span><span class="quiet" style="font-size:12.5px;line-height:1.3">${d ? n(d) : "امروز"}</span></div>`).join("")}</div></div></section>
  <section><h2>نیازهای تو به ترتیب اهمیت</h2>${needs(p, 6)}</section>
  <section class="card"><h2>بانک برنامه و آزمون‌های واقعی</h2><p>${n(inList)} سؤال از ${n(db.exam.length)} سؤال آزمون در فصل‌های فعلی است و نکته‌ی ${n(covered)} تای آن‌ها در کارت‌ها هست. این عدد پیش‌بینی آزمون بعدی نیست، چون کارت‌ها با دیدن همین سؤال‌ها انتخاب شده‌اند. عدد واقعی بعد از آزمون بعدی و واردکردن سؤال‌های آن معلوم می‌شود.</p></section>`;
  bindNeeds(p);
}
/** Once a day at most, after enough new answers. */
async function coach() {
  const p = profile();
  if (S.events.length < 40 || (S.note && (Date.now() - S.note.at < 0.8 * L.DAY || S.events.length - (S.note.n || 0) < 30)) || !(await A.find())) return;
  try { S.note = await A.noteOn(p, S.events); St.save("state"); } catch { /* tomorrow again */ }
}

// ------------------------------------------------------------------ options and backup
function options() {
  const chip = (key, list) => `<div class="chips" role="group">${list.map(([v, t]) => `<button data-set="${key}" data-v="${v}" aria-pressed="${S.settings[key] === v}">${t}</button>`).join("")}</div>`;
  main.innerHTML = `<h1>تنظیم و پشتیبان</h1>${Sv.active ? `<section class="card"><div class="row between"><div><h2>حساب</h2><p class="quiet"><bdi>${esc(Sv.me.email)}</bdi></p></div><button class="btn small line" id="out">خروج</button></div><form id="pw" class="row" style="margin-top:12px;align-items:end"><label class="f" style="flex:1 1 220px">رمز تازه<input name="p" type="password" dir="ltr" autocomplete="new-password"></label><button class="btn small line">عوض‌کردن رمز</button></form></section>` : ""}<section class="card"><h2>اندازه‌ی بسته‌ی روزانه</h2><div style="margin-top:10px">${chip("size", [["light", `سبک، حدود ${n(15)} سؤال`], ["normal", `معمولی، حدود ${n(25)}`], ["full", `فشرده، حدود ${n(40)}`]])}</div></section>
  <section class="card"><h2>نام داروها در سؤال</h2><div style="margin-top:10px">${chip("names", [["exam", "مثل آزمون، گاهی لاتین"], ["fa", "همیشه فارسی"], ["en", "همیشه لاتین"]])}</div></section>
  <section class="card"><h2>پشتیبان</h2><p class="quiet">${n(S.events.length)} جواب ثبت شده. ${cloud.on ? "جواب‌ها روی همه‌ی دستگاه‌هایی که با همین حساب باز می‌کنی یکی می‌شوند. صاحب برنامه جواب‌های تو را نمی‌بیند؛ فقط تعداد درست و غلط هر نکته، بدون نام، به پنل می‌رسد تا سؤال‌های خراب پیدا شوند." : "جواب‌ها فقط در همین مرورگر هستند؛ گاهی پشتیبان بگیر."}</p><div class="row" style="margin-top:12px"><button class="btn small" id="save">گرفتن فایل پشتیبان</button><label class="btn small line">برگرداندن از فایل<input id="file" type="file" accept=".json,application/json" hidden></label></div></section>
  ${Object.keys(S.hidden).length ? `<section class="card"><h2>نکته‌های کنار گذاشته</h2><p class="quiet">${n(Object.keys(S.hidden).length)} نکته بعد از گزارش اشکال دیگر پرسیده نمی‌شوند.</p><div style="margin-top:10px"><button class="btn small line" id="unhide">برگرداندن همه</button></div></section>` : ""}
  <p class="quiet">این برنامه برای آمادگی آزمون دستیاری است، نه برای تجویز دارو. مرجع همه‌ی نکته‌ها کتاب Katzung & Trevor's Pharmacology Examination and Board Review، ویرایش ۱۳ است.</p>`;
  main.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => { S.settings = { ...S.settings, [b.dataset.set]: b.dataset.v, at: Date.now() }; if (b.dataset.set === "size" && !S.day?.at) S.day = null; St.save("state"); options(); toast("ذخیره شد"); }));
  if (Sv.active) {
    $("#out").onclick = async (e) => { const b = e.target; b.disabled = true; if (!(await St.leave()) && !b.dataset.sure) { b.disabled = false; b.dataset.sure = 1; b.textContent = "جواب‌ها هنوز فرستاده نشده؛ باز هم خروج"; return; } await Sv.logout(); location.hash = ""; location.reload(); };
    $("#pw").onsubmit = async (e) => { e.preventDefault(); try { if (e.target.p.value.length < 8) throw { code: "password" }; await Sv.newPassword(e.target.p.value); e.target.reset(); toast("رمز عوض شد"); } catch (x) { toast(why(x)); } };
  }
  $("#save").onclick = async () => {
    const data = St.backup(), filename = "Pharmemocology backup.json";
    try { const d = window.claude?.use && (await window.claude.use("downloads")); if (d) await d.save({ filename, data: new Blob([data], { type: "application/json" }) }); else { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data], { type: "application/json" })), download: filename }); a.click(); } } catch { toast("فایل ذخیره نشد."); }
  };
  $("#file").onchange = async (e) => { try { const c = St.restore(await e.target.files[0].text()); prof = null; options(); toast(`${n(c)} جواب برگشت`); } catch { toast("این فایل پشتیبان برنامه نیست."); } };
  const u = $("#unhide");
  if (u) u.onclick = () => { S.hidden = {}; St.save("state"); options(); };
}

// ------------------------------------------------------------------ the owner's panel
async function panel() {
  if (!isOwner()) return today();
  const all = E.askable();
  main.innerHTML = `<h1>پنل</h1>${Sv.active ? `
  <section><h2>کاربران</h2><div id="users" style="margin-top:10px"><p class="quiet">در حال خواندن…</p></div></section>
  <section class="card"><h2>کلید AI</h2><p class="quiet">کلید فقط روی سرور ذخیره می‌شود و دیگر نشان داده نمی‌شود. موتور ساخت سؤال و یادداشت روزانه‌ی کاربران با آن کار می‌کنند.</p><form id="aikey" class="grid" style="margin-top:12px"><label class="f">نشانی سرویس<input name="url" dir="ltr" autocomplete="off"></label><label class="f">مدل<input name="model" dir="ltr" autocomplete="off"></label><label class="f">کلید<input name="key" type="password" dir="ltr" autocomplete="off"></label><div style="align-self:end" class="row"><button class="btn">ذخیره و امتحان</button><span class="quiet" id="keysay" role="status"></span></div></form></section>` : ""}
  <section class="card" id="eng"><h2>موتور ساخت سؤال</h2><p class="quiet">نکته را با وزن آزمون از بانک کتاب برمی‌دارد، AI آن را به سبک سه سؤال واقعی می‌نویسد، بعد یک بار دیگر بدون دیدن کلید و فقط با نکته‌های کتاب حل می‌شود. نمره‌ی کمتر از ${n(E.PASS)} یا جواب دوم متفاوت، سؤال را رد می‌کند.</p><div class="row" style="margin-top:12px"><button class="btn" id="make" disabled>در حال پیدا کردن AI…</button><span id="log" class="quiet" role="status"></span></div><div id="made" class="quiz" style="max-width:none;margin-top:16px"></div></section>
  <section><h2>بانک</h2><div class="grid" style="margin-top:10px">${stat(n(db.facts.length), "نکته از کتاب", `${n(all.length)} تای آن‌ها سؤال می‌شوند و بقیه فقط روی کارت می‌آیند.`)}${stat(n(all.reduce((a, f) => a + E.formsOf(f).length, 0)), "سؤال در چهار قالب", "هر بار با گزینه‌ها و ترتیب تازه.")}${stat(n(db.made.length), "سؤال استاندارد", "یک‌به‌یک نوشته و با کتاب کنترل شده؛ در آزمون، بسته‌ی روزانه و سؤال‌های مشابه.")}${stat(n(S.bank.length), "سؤال نوشته‌ی AI", "بعد از قبولی در کنترل، وارد «سؤال‌های مشابه» می‌شوند.")}</div></section>
  <section><h2>گزارش‌های اشکال</h2><div id="rep"><p class="quiet">در حال خواندن…</p></div></section>
  <section><h2>سؤال‌هایی که باید نگاهشان کرد</h2><div id="odd"></div></section>
  <section><h2>وزن‌هایی که برنامه با آن‌ها کار می‌کند</h2><p class="quiet">همه از روی ${n(W.n)} سؤال واقعی حساب می‌شوند؛ پنج سال اخیر دو برابر.</p><div class="grid" style="margin-top:10px"><div class="card"><h3>مبحث</h3>${db.topics.slice().sort((a, b) => W.topics[b.id] - W.topics[a.id]).map((t) => bar(t.fa, W.topics[t.id], pc(100 * W.topics[t.id]), 0.3)).join("")}</div><div class="card"><h3>نوع سؤال</h3>${KINDS.map((k) => bar(KIND[k], W.kinds[k], pc(100 * W.kinds[k]), 0.35)).join("")}</div><div class="card"><h3>قالب و جای نکته در کتاب</h3>${bar("از ویژگی به دارو", W.forms.drug, pc(100 * W.forms.drug))}${bar("بیمارمحور، پنج سال اخیر", W.forms.patient, pc(100 * W.forms.patient))}${bar("منفی (بجز)", W.forms.neg, pc(100 * W.forms.neg))}${bar("سؤال‌های خود کتاب", W.src.A, pc(100 * W.src.A))}${bar("جدول‌های کتاب", W.src.T, pc(100 * W.src.T))}${bar("فقط متن کتاب", W.src.X, pc(100 * W.src.X))}</div></div></section>
  <section class="card"><details><summary>واردکردن سؤال آزمون جدید</summary><p class="quiet">بعد از هر آزمون شش سؤال را وارد کن. وزن‌ها همان لحظه دوباره حساب می‌شوند.</p><form id="new" class="grid" style="margin-top:12px"><label class="f">سال<input name="y" id="ny" inputmode="numeric" required value="${W.last + 1}"></label><label class="f">شماره‌ی سؤال<input name="n" id="nn" inputmode="numeric" required></label><label class="f" style="grid-column:1/-1">متن سؤال<textarea name="q" id="nq" rows="3" required></textarea></label>${LET.map((l, i) => `<label class="f">گزینه‌ی ${l}<input name="o${i}" id="no${i}" required></label>`).join("")}<label class="f">گزینه‌ی درست<select name="k" id="nk">${LET.map((l, i) => `<option value="${i}">${l}</option>`).join("")}</select></label><label class="f">نوع سؤال<select name="kd" id="nkd">${KINDS.map((k) => `<option value="${k}">${KIND[k]}</option>`).join("")}</select></label><label class="f">داروی موضوع سؤال (لاتین)<input name="d" id="nd" list="dls" required><datalist id="dls">${db.drugs.map((d) => `<option value="${esc(d.en)}">`).join("")}</datalist></label><label class="f">بیمارمحور است؟<select name="c" id="nc"><option value="">نه</option><option value="1">بله</option></select></label><div style="align-self:end"><button class="btn">ذخیره‌ی سؤال</button></div></form></details></section>`;
  const mk = $("#make");
  A.find().then((ok) => { if (!mk.isConnected) return; mk.disabled = !ok; mk.textContent = ok ? `${n(3)} سؤال تازه بساز` : "AI در این نسخه وصل نیست"; });
  mk.onclick = async () => {
    mk.disabled = true;
    for (const f of A.pickPoints(3, S.bank)) {
      try {
        const q = await A.writeOne(f, (s) => ($("#log") ? ($("#log").textContent = `${fa(f.a[0])}، ${KIND[f.k]}: ${s}…`) : 0));
        if (q?.good) await St.putBank(q);
        if (q && $("#made")) $("#made").insertAdjacentHTML("afterbegin", aiHtml(q));
      } catch (e) { if ($("#log")) $("#log").textContent = e?.code === "rate_limited" ? "فعلاً به سقف مصرف رسیده؛ کمی بعد دوباره امتحان کن." : (Sv.active ? why(e) : "AI جواب نداد؛ دوباره امتحان کن."); mk.disabled = false; return; }
    }
    if ($("#log")) { $("#log").textContent = "تمام شد."; mk.disabled = false; bindAi(); }
  };
  if (S.bank.length) { $("#made").innerHTML = S.bank.slice().sort((a, b) => b.at - a.at).slice(0, 6).map(aiHtml).join(""); bindAi(); }
  $("#new").onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target)), num = (s) => +String(s).replace(/[۰-۹]/g, (c) => "۰۱۲۳۴۵۶۷۸۹".indexOf(c)), d = db.drug[v.d];
    if (!d) return toast("نام دارو را از فهرست انتخاب کن.");
    const o = [v.o0, v.o1, v.o2, v.o3], en = (t) => db.drugs.find((x) => x.fa === t.trim() || x.en.toLowerCase() === t.trim().toLowerCase())?.en || "";
    const f = (db.cards[v.d] || []).find((x) => x.k === v.kd && x.a.includes(v.d));
    await St.putExam({ id: `x${num(v.y)}-${num(v.n)}`, y: num(v.y), n: num(v.n), q: v.q, o, k: [+v.k], t: f ? f.t : "", pg: f?.pg || 0, ch: db.groups[d.g].ch, kd: v.kd, g: d.g, d: o.map(en), s: f?.s || "X", sj: [v.d], c: v.c ? 1 : undefined, p2d: o.filter((x) => en(x)).length >= 3 ? 1 : undefined, f: f?.id });
    addExtra(); prof = null; toast("سؤال ذخیره شد و وزن‌ها دوباره حساب شدند"); panel();
  };
  if (Sv.active) keyPanel();
  let ev;
  try { ev = await St.everybody(); } catch { ev = { reports: S.reports, stats: null }; }
  if (Sv.active) usersPanel(ev);
  if (!$("#rep")) return;
  $("#rep").innerHTML = ev.reports.length ? `<div class="list" style="margin-top:10px">${ev.reports.slice(0, 40).map((r) => `<div style="grid-template-columns:1fr"><b>${esc(r.why)}</b><span>${esc(r.q)}</span><span class="quiet">جواب برنامه: ${esc(r.o?.[r.k?.[0]])} · ${page(r.pg)} · ${esc(r.key)}</span></div>`).join("")}</div><div style="margin-top:12px"><button class="btn small line" id="copy">کپی برای Claude</button></div>` : `<p class="quiet">گزارشی نیست.</p>`;
  const cp = $("#copy");
  if (cp) cp.onclick = () => navigator.clipboard.writeText("Pharmemocology reports\n" + ev.reports.map((r) => `- ${r.key} | ${r.why} | ${r.q} | ${(r.o || []).join(" / ")} | key ${r.o?.[r.k?.[0]]} | p${r.pg}`).join("\n")).then(() => toast("کپی شد"), () => toast("کپی نشد"));
  const odd = Object.entries(ev.stats || {}).filter(([k, v]) => v[0] >= 12 && (db.fact[k] || db.madeBy[k])).map(([k, v]) => [k, v[1] / v[0], v[0]]).filter(([, r]) => r > 0.97 || r < 0.3).sort((a, b) => a[1] - b[1]).slice(0, 15);
  $("#odd").innerHTML = odd.length ? `<div class="list" style="margin-top:10px">${odd.map(([k, r, c]) => `<div style="grid-template-columns:1fr auto"><span>${db.madeBy[k] ? esc(db.madeBy[k].q) : `${esc(fa(db.fact[k].a[0]))}: ${esc(db.fact[k].p)}`}</span><span class="quiet">${pc(100 * r)} درست از ${n(c)}</span></div>`).join("")}</div>` : `<p class="quiet">سؤال‌هایی که تقریباً همه درست یا تقریباً همه غلط می‌زنند این‌جا می‌آیند، وقتی دست‌کم ${n(12)} جواب داشته باشند.</p>`;
}
const aiHtml = (q) => `<div class="card" style="background:var(--bg)"><p>${esc(q.q)}</p><p style="margin-top:6px">${q.o.map((o, i) => `<span ${q.k.includes(i) ? 'style="color:var(--good);font-weight:700"' : ""}>${LET[i]}) ${esc(o.t)}</span>`).join("  ")}</p><div class="row between" style="margin-top:8px"><span class="quiet">${q.good ? "قبول" : `رد شد: ${esc((q.fails || []).map((i) => E.RULES[i]).join("؛ "))}`} · نمره‌ی ${n(q.score)} از ${n(10)} · ${page(q.pg)}</span>${q.good ? `<button class="link" data-drop="${esc(q.id)}">حذف</button>` : ""}</div></div>`;
function bindAi() { main.querySelectorAll("[data-drop]").forEach((b) => (b.onclick = async () => { await St.dropBank(b.dataset.drop); b.closest(".card").remove(); toast("حذف شد"); })); }
function addExtra() { for (const e of S.extra) { const i = db.exam.findIndex((x) => x.id === e.id); if (i >= 0) db.exam[i] = e; else db.exam.push(e); } index(); count(); }

// ------------------------------------------------------------------ keys and start
addEventListener("keydown", (e) => {
  if (!run || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const i = "1234۱۲۳۴".indexOf(e.key) % 4;
  if (i >= 0 && e.key.length === 1) { const b = main.querySelectorAll(".opt:not([disabled])")[i]; if (b) { e.preventDefault(); b.click(); } }
});
addEventListener("hashchange", () => { if (run) { if (run.mode === "exam" && run.at < run.list.length) return; run = null; prof = null; } route(); });
St.onChange((w) => {
  if (w === "full") return toast("حافظه‌ی مرورگر پر است؛ از تنظیمات پشتیبان بگیر.");
  if (w === "shared") addExtra();
  prof = null;
  if (!run) route();
});
/** Every step of coming in: log in, wait for the owner's yes, then load the locked file. */
async function gate() {
  document.body.classList.add("out");
  for (;;) {
    const at = await Sv.enter();
    if (at === "in") break;
    await (at === "login" ? loginPage() : waitPage(at));
  }
  document.body.classList.remove("out");
  main.innerHTML = '<p class="wait">در حال آماده‌کردن داروها…</p>';
}
const FAULT = { invalid_credentials: "ایمیل یا رمز درست نیست.", exists: "با این ایمیل قبلاً حساب ساخته شده. وارد شو.", email: "ایمیل را کامل بنویس، مثل name@gmail.com.", password: "رمز باید ۸ تا ۷۲ حرف باشد و حدس‌زدنش آسان نباشد.", weak_password: "رمز باید دست‌کم ۸ حرف باشد و حدس‌زدنش آسان نباشد.", same_password: "این همان رمز قبلی است. یک رمز تازه بنویس.", busy: "الان ثبت‌نام زیاد است. یک ساعت دیگر دوباره امتحان کن.", offline: "اینترنت وصل نیست یا سرور جواب نمی‌دهد.", over_request_rate_limit: "تعداد تلاش‌ها زیاد شد. چند دقیقه صبر کن.", login: "دوباره وارد شو.", rate_limited: "سهم امروز AI تمام شده.", no_key: "اول کلید AI را بنویس.", url: "نشانی باید با https شروع شود." };
const why = (e) => FAULT[e?.code] || (String(e?.code || "").startsWith("ai: ") ? `AI جواب نداد: ${e.code.slice(4)}` : "انجام نشد. دوباره امتحان کن.");
function loginPage() {
  return new Promise((done) => {
    let make = false, email = "";
    const paint = (say = "") => {
      main.innerHTML = `<section class="door"><div class="pack" aria-hidden="true">${[3, 3, 1, 3, 2, 0, 0].map((s) => pill(s)).join("")}</div><h1>Pharmemocology</h1><p>تمرین فارماکولوژی آزمون دستیاری: ۱۸۴ کارت دارو، ۹۰ سؤال واقعی و مروری که با اشتباه‌های خودت تنظیم می‌شود.</p>
      <form class="card" novalidate><h2>${make ? "ساخت حساب" : "ورود"}</h2>${make ? '<label class="f">نام<input name="name" id="lname" autocomplete="name" maxlength="60"></label>' : ""}<label class="f">ایمیل<input name="email" id="lmail" type="email" dir="ltr" autocomplete="username" inputmode="email" value="${esc(email)}"></label><label class="f">رمز${make ? "، دست‌کم ۸ حرف" : ""}<input name="password" id="lpass" type="password" dir="ltr" autocomplete="${make ? "new-password" : "current-password"}"></label><p class="bad" role="alert">${esc(say)}</p><button class="btn">${make ? "ساختن حساب" : "ورود"}</button><button type="button" class="link" id="swap">${make ? "حساب دارم، وارد می‌شوم" : "حساب ندارم، یکی می‌سازم"}</button>${make ? "" : '<p class="quiet">رمزت را فراموش کرده‌ای؟ از صاحب برنامه رمز تازه بگیر.</p>'}</form></section>`;
      $("#swap").onclick = () => { email = $("#lmail").value; make = !make; paint(); };
      $("form").onsubmit = async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.target)), b = $("form .btn");
        email = v.email;
        b.disabled = true; b.textContent = "لطفاً صبر کن…";
        try { if (make) await Sv.join(v.name, v.email, v.password); await Sv.login(v.email, v.password); done(); } catch (x) { if (x.code === "exists") make = false; paint(why(x)); $("#lpass").focus(); }
      };
    };
    paint();
  });
}
function waitPage(at) {
  return new Promise((done) => {
    main.innerHTML = `<section class="door"><h1>${at === "wait" ? "حسابت ساخته شد" : "حساب بسته است"}</h1><p>${at === "wait" ? "صاحب برنامه باید ورودت را تأیید کند. بعد از تأیید، همین‌جا «دوباره بررسی کن» را بزن." : "صاحب برنامه این حساب را بسته است. برای بازکردن آن با خودش صحبت کن."}</p><p class="quiet ltr">${esc(Sv.me?.email)}</p><div class="row"><button class="btn" id="again">دوباره بررسی کن</button><button class="link" id="out">خروج</button></div></section>`;
    $("#again").onclick = done;
    $("#out").onclick = async () => { await Sv.logout(); done(); };
  });
}
/** The owner's part of the public version: who may come in, and the key of the AI. */
async function usersPanel(ev) {
  const box = $("#users");
  if (!box) return;
  let list, mode;
  try { [list, mode] = await Promise.all([Sv.people(), Sv.joinMode()]); } catch (e) { box.innerHTML = `<p>${why(e)}</p>`; return; }
  if (!box.isConnected) return;
  const ST = { wait: "منتظر تأیید", ok: "فعال", off: "بسته" };
  box.innerHTML = `<div class="chips" role="group" aria-label="ثبت‌نام"><button data-m="ask" aria-pressed="${mode !== "open"}">ورود با تأیید من</button><button data-m="open" aria-pressed="${mode === "open"}">ورود آزاد برای همه</button></div><div class="list" style="margin-top:12px">${list.sort((a, b) => (b.status === "wait") - (a.status === "wait")).map((u) => { const c = ev?.by?.[u.id]; return `<div class="user" data-u="${esc(u.id)}"><span><b>${esc(u.name || u.email)}</b>${u.role === "owner" ? ' <span class="tag">صاحب برنامه</span>' : u.status === "ok" ? "" : ` <span class="tag hot">${ST[u.status]}</span>`}<br><span class="quiet"><bdi>${esc(u.email)}</bdi>${c?.[0] ? `، ${n(c[0])} جواب، ${pc((100 * c[1]) / c[0])} درست` : ""}${u.seen ? `، آخرین ورود ${new Date(u.seen).toLocaleDateString("fa-IR", { day: "numeric", month: "long" })}` : ""}</span></span>${u.role === "owner" ? "" : `<span class="row" style="gap:6px"><button class="btn small ${u.status === "ok" ? "line" : ""}" data-do="status" data-v="${u.status === "ok" ? "off" : "ok"}">${u.status === "ok" ? "بستن" : u.status === "wait" ? "تأیید" : "بازکردن"}</button><button class="btn small line" data-do="new_password">رمز تازه</button><button class="btn small line" data-do="delete">حذف</button></span>`}</div>`; }).join("")}</div>`;
  box.querySelectorAll("[data-m]").forEach((b) => (b.onclick = async () => { try { await Sv.ask("join_set", { mode: b.dataset.m }); usersPanel(ev); } catch (e) { toast(why(e)); } }));
  box.querySelectorAll("[data-do]").forEach((b) => (b.onclick = async () => {
    const row = b.closest(".user"), what = b.dataset.do;
    if (what === "delete" && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = "حذف حساب و همه‌ی جواب‌ها"; b.classList.add("hot"); b.classList.remove("line"); return; }
    b.disabled = true;
    try {
      const r = await Sv.ask(what, { id: row.dataset.u, status: b.dataset.v });
      if (what !== "new_password") return usersPanel(ev);
      const p = document.createElement("p"); p.style.gridColumn = "1/-1"; p.append("رمز تازه، فقط همین یک بار دیده می‌شود: ", Object.assign(document.createElement("b"), { dir: "ltr", textContent: r.password })); row.append(p); b.remove();
    } catch (e) { toast(why(e)); b.disabled = false; }
  }));
}
async function keyPanel() {
  const f = $("#aikey");
  if (!f) return;
  try { const k = await Sv.ask("ai_get"); if (!f.isConnected) return; f.url.value = k.url || "https://api.gapgpt.ir/v1"; f.model.value = k.model || "claude-haiku-5-5"; f.key.placeholder = k.key ? `ذخیره شده: ${k.key}` : ""; } catch (e) { $("#keysay").textContent = why(e); }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $(".btn", f), say = $("#keysay");
    b.disabled = true; say.textContent = "در حال امتحان با AI…";
    try { await Sv.ask("ai_set", { url: f.url.value, model: f.model.value, key: f.key.value }); f.key.value = ""; say.textContent = "ذخیره شد و AI جواب داد. صفحه را یک بار تازه کن."; Sv.me.ai = true; A.ai.ready = null; panel(); } catch (x) { say.textContent = why(x); b.disabled = false; }
  };
}
if (Sv.active && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

try {
  if (Sv.active) await gate();
  await load("", Sv.active ? await Sv.content() : null);
  St.open(Sv.active ? Sv.me.id : "");
  count();
  if (S.extra.length) addExtra();
  ready = true;
  route();
  St.connect();
} catch (e) {
  console.error(e);
  document.body.classList.remove("out");
  main.innerHTML = `<div class="card"><h2>داده‌های برنامه باز نشد</h2><p>اینترنت را بررسی کن و صفحه را دوباره باز کن.</p></div>`;
}
