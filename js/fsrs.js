// Memory model (FSRS-5, published default weights) and the pace of one learner.
// Same maths as Vomemocab 48. Ratings: 1 wrong, 2 lucky or unsure, 3 right, 4 easy.
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5, FACTOR = 19 / 81, RETENTION = 0.9, MAX = 365;
const clampD = (d) => Math.min(10, Math.max(1, d));
const initD = (g) => clampD(W[4] - Math.exp((g - 1) * W[5]) + 1);

/** Probability of recall t days after the last review, with stability s (days). */
export const recall = (t, s) => (s > 0 ? Math.pow(1 + (FACTOR * Math.max(0, t)) / s, DECAY) : 0);
export const intervalFor = (s, pace = 1) => Math.min(MAX, Math.max(1, Math.round(((s * pace) / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1))));

/** One review. card: null (first time) or { s, d }. */
export function review(card, days, g) {
  if (!card) return { s: Math.max(W[g - 1], 0.1), d: initD(g) };
  const r = recall(days, card.s);
  const d = clampD(W[7] * initD(4) + (1 - W[7]) * (card.d + (-W[6] * (g - 3) * (10 - card.d)) / 9));
  const s = g === 1
    ? Math.min(W[11] * Math.pow(card.d, -W[12]) * (Math.pow(card.s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]), card.s)
    : card.s * (1 + Math.exp(W[8]) * (11 - card.d) * Math.pow(card.s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
  return { s, d };
}

// ---- how fast THIS learner forgets: 1 = as expected, 0.8 = memories last 80% as long.
// Needs 40 reviews, moves at most 8% a week, is worked out from the answers alone.
export const MIN_REVIEWS = 40;
const STEP = 0.08, LOW = 0.6, HIGH = 1.6, FADE = Math.pow(0.5, 1 / 26), PATIENCE = 0.35, LUCK = 0.25;
const GRID = Array.from({ length: 41 }, (_, i) => Math.exp(Math.log(0.45) + (i * Math.log(1.9 / 0.45)) / 40));
const PRIOR = GRID.map((k) => -Math.pow(Math.log(k), 2) / (2 * PATIENCE * PATIENCE));
const chance = (r) => Math.min(0.985, Math.max(0.03, LUCK + (1 - LUCK) * r));
export const weekOf = (day) => Math.floor((day + 3) / 7);

/** reviews: [{ day, elapsed, s, right }], week: the week of today. */
export function paceOf(reviews, week) {
  const list = reviews.filter((r) => r.elapsed > 0 && weekOf(r.day) < week).sort((a, b) => a.day - b.day);
  if (!list.length) return 1;
  const sums = GRID.map(() => 0);
  let weight = 0, k = 1, i = 0;
  for (let w = weekOf(list[0].day); w < week; w++) {
    for (let j = 0; j < GRID.length; j++) sums[j] *= FADE;
    weight *= FADE;
    for (; i < list.length && weekOf(list[i].day) === w; i++) {
      const r = list[i];
      weight++;
      for (let j = 0; j < GRID.length; j++) {
        const p = chance(recall(r.elapsed, r.s * GRID[j]));
        sums[j] += Math.log(r.right ? p : 1 - p);
      }
    }
    if (weight < MIN_REVIEWS) continue;
    let at = 0;
    for (let j = 1; j < GRID.length; j++) if (sums[j] + PRIOR[j] > sums[at] + PRIOR[at]) at = j;
    k += Math.max(-STEP, Math.min(STEP, Math.min(HIGH, Math.max(LOW, GRID[at])) - k));
  }
  return Math.round(k * 100) / 100;
}
