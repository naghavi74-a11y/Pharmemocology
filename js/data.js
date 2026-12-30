// Loads the data files and makes them easy to look up.
export const db = { ready: false };

const read = async (name, base) => {
  if (typeof window === "undefined") {
    const fs = await import("node:fs");
    return JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  }
  const r = await fetch(`${base}data/${name}.json`);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.json();
};

/** ready: all files in one object, as the public version has them. */
export async function load(base = "", ready = null) {
  const names = ["facts", "drugs", "groups", "exam", "chapters", "topics", "families", "extra", "made"];
  const got = ready ? names.map((n) => ready[n] || []) : await Promise.all(names.map((n) => read(n, base)));
  names.forEach((n, i) => (db[n] = got[i]));
  index();
  db.ready = true;
  return db;
}

export function index() {
  db.fact = Object.fromEntries(db.facts.map((f) => [f.id, f]));
  db.drug = Object.fromEntries(db.drugs.map((d) => [d.en, d]));
  db.chapter = Object.fromEntries(db.chapters.map((c) => [c.n, c]));
  db.topic = Object.fromEntries(db.topics.map((t) => [t.id, t]));
  db.family = Object.fromEntries(db.families.map((f) => [f.k, f.cls]));
  db.other = Object.fromEntries(db.extra.map((x) => [x.en, x.fa]));
  db.x = Object.fromEntries(db.exam.map((e) => [e.id, e]));
  // The points on the card of a drug: its own, then those of its group.
  db.cards = {};
  for (const d of db.drugs) {
    const g = db.groups[d.g].en;
    const list = db.facts.filter((f) => (f.g ? f.o === g && !f.w.includes(d.en) && !f.x?.includes(d.en) : f.o === d.en));
    if (list.length && d.lv <= 2) db.cards[d.en] = list;
  }
  // The questions written by hand for the points of the bank.
  db.madeBy = Object.fromEntries(db.made.map((m) => [m.id, m]));
  db.madeOf = {};
  for (const m of db.made) (db.madeOf[m.f] ||= []).push(m);
  for (const e of db.exam) e.d_ = e.d1 ?? e.p2d;
}

/** Persian name when there is one. */
export const fa = (en) => db.drug[en]?.fa || db.other?.[en] || en;
