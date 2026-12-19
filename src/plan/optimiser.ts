import type { Cover, Rain, Strength, WindDir } from '../synth/generate';
import { interval, type Prediction } from '../model/nb';
import type { Features, Model } from '../model/types';
import { gamma, mulberry32, negBin, normal, binomial, type Rng } from '../synth/rng';

export const SLOT_TIMES = ['09:30', '10:20', '11:10', '13:00', '13:50'] as const;
export const MORNING_SLOTS = 3;

export interface DriveInput { id: string; cover: Cover; released: number; available: boolean; rest: number }
export interface Conditions {
  date: string; season: number; wind_dir: WindDir; wind_strength: Strength; temp_c: number; rain: Rain; beaters: number;
}
/** Day-level share of flushed birds that are shot: Beta(a, b), fitted from history. */
export interface ShotRatio { a: number; b: number }

export interface PlanOptions { dayVar?: number; ensemble?: Model[]; holdBack?: { minP: number }; target: number; minRest?: number; sims?: number; seed?: number; timeAware: boolean; afternoonCover?: Partial<Record<Cover, number>> }

export interface Placement { slot: number; time: string; drive: DriveInput; pred: Prediction; range: [number, number]; reasons: string[] }
export interface Excluded { drive: DriveInput; reason: string }
export interface Plan {
  placements: Placement[]; excluded: Excluded[];
  pTarget: number; expectedBag: number; expectedFlush: number; bagRange: [number, number];
  orderMatters: boolean; note: string; shortOfDrives: boolean;
  holdBack: 'off' | 'applied' | 'not-possible';
}

export function fitShotRatio(days: Array<{ flushed: number; shot: number }>): ShotRatio {
  const r = days.filter((d) => d.flushed > 0).map((d) => d.shot / d.flushed);
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  // Between-day variance net of binomial noise, floored to keep Beta proper.
  const avgN = days.reduce((a, d) => a + d.flushed, 0) / days.length;
  const raw = r.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, r.length - 1);
  const v = Math.max(raw - (m * (1 - m)) / avgN, 1e-4);
  const k = Math.max((m * (1 - m)) / v - 1, 2);
  return { a: m * k, b: (1 - m) * k };
}

function features(d: DriveInput, c: Conditions, slot: number): Features {
  return {
    season: c.season, drive_id: d.id, date: c.date, start_time: SLOT_TIMES[slot]!, wind_dir: c.wind_dir,
    wind_strength: c.wind_strength, temp_c: c.temp_c, rain: c.rain, cover_type: d.cover,
    days_since_last_shot: d.rest, beaters: c.beaters, released: d.released, is_synthetic: true, cum_shot_before: 0,
  };
}

function normalSf(z: number): number {
  // 1 − Φ(z), Abramowitz–Stegun 7.1.26 via erfc
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-(z * z) / 2);
  return z >= 0 ? y / 2 : 1 - y / 2;
}

/** Normal approximation to P(bag ≥ target), used to screen candidate plans. */
export function approxP(preds: Prediction[], sr: ShotRatio, target: number, dayVar = 0): { p: number; mean: number; sd: number } {
  const m = sr.a / (sr.a + sr.b), varR = (sr.a * sr.b) / ((sr.a + sr.b) ** 2 * (sr.a + sr.b + 1));
  const M = preds.reduce((s, p) => s + p.mu, 0), V = preds.reduce((s, p) => s + p.mu + p.mu ** 2 / p.theta, 0);
  const ER2 = varR + m * m;
  // Day multiplier G (mean 1, var dayVar) scales every mean: adds dayVar·M² to Var(ΣF).
  const VF = V * (1 + dayVar) + dayVar * M * M;
  const variance = (m - ER2) * M + ER2 * VF + varR * M * M;
  const sd = Math.sqrt(variance);
  return { p: normalSf((target - 0.5 - m * M) / sd), mean: m * M, sd };
}

/** Binomial: exact for small counts, normal approximation when both tails exceed 30. */
function fastBinomial(r: Rng, n: number, p: number): number {
  if (n * p < 30 || n * (1 - p) < 30) return binomial(r, n, p);
  return Math.min(n, Math.max(0, Math.round(n * p + Math.sqrt(n * p * (1 - p)) * normal(r))));
}

function beta(r: Rng, a: number, b: number): number { const x = gamma(r, a); return x / (x + gamma(r, b)); }

/** Monte Carlo of the day's bag. Same seed for every plan, so comparisons share random numbers. */
export function simulateBag(preds: Prediction[], sr: ShotRatio, sims: number, seed: number): number[] {
  const r = mulberry32(seed);
  const out = new Array<number>(sims);
  for (let s = 0; s < sims; s++) {
    const ratio = beta(r, sr.a, sr.b);
    let bag = 0;
    for (const p of preds) bag += fastBinomial(r, negBin(r, p.mu, p.theta), ratio);
    out[s] = bag;
  }
  return out;
}

/** Monte Carlo over an ensemble: each simulated day draws one plausible model (parameter uncertainty). */
export function simulateBagMixture(predSets: Prediction[][], sr: ShotRatio, sims: number, seed: number, dayVar = 0): number[] {
  const r = mulberry32(seed);
  const out = new Array<number>(sims);
  for (let s = 0; s < sims; s++) {
    const preds = predSets[Math.floor(r() * predSets.length)]!;
    const ratio = beta(r, sr.a, sr.b);
    // Shared day multiplier, mean 1, variance dayVar (gamma).
    const g = dayVar > 1e-9 ? gamma(r, 1 / dayVar) * dayVar : 1;
    let bag = 0;
    for (const p of preds) bag += fastBinomial(r, negBin(r, p.mu * g, p.theta), ratio);
    out[s] = bag;
  }
  return out;
}

/** 80% range of one drive's flush under the ensemble (parameter + count noise). */
function mixtureRange(preds: Prediction[], seed: number, dayVar = 0, n = 4000): [number, number] {
  const r = mulberry32(seed);
  const xs = Array.from({ length: n }, () => {
    const p = preds[Math.floor(r() * preds.length)]!;
    const g = dayVar > 1e-9 ? gamma(r, 1 / dayVar) * dayVar : 1;
    return negBin(r, p.mu * g, p.theta);
  }).sort((a, b) => a - b);
  return [xs[Math.floor(0.1 * n)]!, xs[Math.floor(0.9 * n)]!];
}

function combinations<T>(xs: T[], k: number): T[][] {
  const out: T[][] = [];
  const rec = (start: number, acc: T[]) => {
    if (acc.length === k) { out.push(acc); return; }
    for (let i = start; i < xs.length; i++) rec(i + 1, [...acc, xs[i]!]);
  };
  rec(0, []);
  return out;
}

const byNum = (a: DriveInput, b: DriveInput) => +a.id.slice(1) - +b.id.slice(1);

export function plan(drives: DriveInput[], c: Conditions, model: Model, sr: ShotRatio, opts: PlanOptions): Plan {
  const minRest = opts.minRest ?? 7, sims = opts.sims ?? 20000, seed = opts.seed ?? 1;
  const excluded: Excluded[] = [];
  for (const d of [...drives].sort(byNum)) {
    if (!d.available) excluded.push({ drive: d, reason: 'Marked not available' });
    else if (d.rest < minRest) excluded.push({ drive: d, reason: `Rested ${d.rest} days (minimum ${minRest})` });
  }
  const eligible = drives.filter((d) => d.available && d.rest >= minRest).sort(byNum);
  const k = Math.min(SLOT_TIMES.length, eligible.length);
  const predCache = new Map<string, Prediction>();
  const pred = (d: DriveInput, slot: number) => {
    const key = `${d.id}|${slot >= MORNING_SLOTS ? 'pm' : 'am'}`;
    let p = predCache.get(key);
    if (!p) { p = model.predict(features(d, c, slot)); predCache.set(key, p); }
    return p;
  };

  // Candidates: which drives, and (if the model knows time of day) which go after lunch.
  type Cand = { order: DriveInput[]; preds: Prediction[]; score: number };
  const cands: Cand[] = [];
  for (const set of combinations(eligible, k)) {
    const morningSets = opts.timeAware ? combinations(set, Math.min(MORNING_SLOTS, k)) : [set.slice(0, Math.min(MORNING_SLOTS, k))];
    for (const am of morningSets) {
      const order = [...am, ...set.filter((d) => !am.includes(d))];
      const preds = order.map((d, i) => pred(d, i));
      const a = approxP(preds, sr, opts.target, opts.dayVar ?? 0);
      cands.push({ order, preds, score: a.p + 1e-9 * a.mean });
    }
  }
  cands.sort((x, y) => y.score - x.score);
  const ens = opts.ensemble ?? [];
  const ensCache = new Map<string, Prediction>();
  const ensPred = (b: number, d: DriveInput, slot: number) => {
    const key = `${b}|${d.id}|${slot >= MORNING_SLOTS ? 'pm' : 'am'}`;
    let p = ensCache.get(key);
    if (!p) { p = ens[b]!.predict(features(d, c, slot)); ensCache.set(key, p); }
    return p;
  };
  const mc = (cd: Cand) => {
    const bags = ens.length || opts.dayVar
      ? simulateBagMixture(ens.length ? ens.map((_, b) => cd.order.map((d, i) => ensPred(b, d, i))) : [cd.preds], sr, sims, seed, opts.dayVar ?? 0)
      : simulateBag(cd.preds, sr, sims, seed);
    const p = bags.filter((b) => b >= opts.target).length / sims;
    const mean = bags.reduce((a, b) => a + b, 0) / sims;
    const sd = Math.sqrt(bags.reduce((a, b) => a + (b - mean) ** 2, 0) / sims);
    return { ...cd, p, mean, sd, bags };
  };
  // Refine the leading candidates with Monte Carlo on common random numbers.
  const finalists = cands.slice(0, 12).map(mc);
  finalists.sort((x, y) => y.p - x.p || x.sd - y.sd);
  let best = finalists[0];
  let holdBack: Plan['holdBack'] = 'off';
  if (best && opts.holdBack) {
    // Hold back: the plan that spends the fewest expected birds while still meeting the
    // confidence level. Screen by approximation (with margin), confirm by Monte Carlo.
    const flush = (cd: Cand) => cd.preds.reduce((a, p) => a + p.mu, 0);
    const pool = cands.filter((cd) => cd.score >= opts.holdBack!.minP - 0.05).sort((x, y) => flush(x) - flush(y));
    holdBack = 'not-possible';
    for (const cd of pool.slice(0, 40)) {
      const m = mc(cd);
      if (m.p >= opts.holdBack.minP) { best = m; holdBack = 'applied'; break; }
    }
  }
  if (!best) {
    return { placements: [], excluded, pTarget: 0, expectedBag: 0, expectedFlush: 0, bagRange: [0, 0], orderMatters: false, note: 'No drives can be shot today.', shortOfDrives: true, holdBack: 'off' };
  }
  const chosen = new Set(best.order.map((d) => d.id));
  const maxChosenMu = Math.max(...best.preds.map((p) => p.mu));
  for (const d of eligible) {
    if (chosen.has(d.id)) continue;
    const strong = holdBack === 'applied' && pred(d, 0).mu >= maxChosenMu * 0.8;
    excluded.push({ drive: d, reason: strong ? 'Held back: target reachable without it' : 'Lower chance of reaching the target' });
  }
  excluded.sort((a, b) => byNum(a.drive, b.drive));

  // Display order: by model when time-aware; otherwise the shoot's usual order (drive number).
  const order = opts.timeAware ? best.order : [...best.order].sort(byNum);
  const preds = order.map((d, i) => (opts.timeAware ? best.preds[i]! : pred(d, i)));
  const maxMu = Math.max(...preds.map((p) => p.mu));
  const cv = (p: Prediction) => Math.sqrt(p.mu + p.mu ** 2 / p.theta) / p.mu;
  const minCv = Math.min(...preds.map(cv));
  const placements: Placement[] = order.map((d, i) => {
    const p = preds[i]!;
    const reasons: string[] = [];
    if (opts.timeAware) {
      const other = pred(d, i < MORNING_SLOTS ? MORNING_SLOTS : 0);
      const gain = p.mu / other.mu - 1;
      if (Math.abs(gain) >= 0.03) reasons.push(`${d.cover} ${gain > 0 ? 'better' : 'worse'} ${i < MORNING_SLOTS ? 'in the morning' : 'after lunch'} (${gain > 0 ? '+' : '−'}${Math.round(Math.abs(gain) * 100)}%)`);
    }
    if (p.mu === maxMu) reasons.push('highest expected flush');
    else if (cv(p) === minCv) reasons.push('most reliable');
    reasons.push(`rested ${d.rest} days`);
    return { slot: i + 1, time: SLOT_TIMES[i]!, drive: d, pred: p, range: ens.length || opts.dayVar ? mixtureRange(ens.length ? ens.map((_, b) => ensPred(b, d, i)) : [p], seed + i, opts.dayVar ?? 0) : interval(p), reasons: reasons.slice(0, 2) };
  });
  const sorted = [...best.bags].sort((a, b) => a - b);
  return {
    placements, excluded,
    pTarget: best.p, expectedBag: best.mean, expectedFlush: preds.reduce((a, p) => a + p.mu, 0),
    bagRange: [sorted[Math.floor(0.1 * sims)]!, sorted[Math.floor(0.9 * sims)]!],
    orderMatters: opts.timeAware,
    note: opts.timeAware ? 'Order set by time of day: each drive is placed in the slot where the model expects it to flush best.'
      : 'Order makes no measurable difference with the baseline model. Shown in the usual drive order.',
    shortOfDrives: k < SLOT_TIMES.length,
    holdBack,
  };
}
