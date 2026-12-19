import { WIND_DIRS } from './wind';
import { solveSPD } from './linalg';
import { fitTheta, nbLogPmf } from './nb';
import type { Features, Model } from './types';
import type { HRow } from './history';

/**
 * Ridge-penalised negative binomial GLM (NB2, log link).
 * Minimises  −loglik(β; θ) + (λ/2)·Σ_{j≥1} β_j²  on standardised columns,
 * by penalised Fisher scoring, alternating with ML updates of θ.
 * The model knows nothing of the generator: drive-specific wind response is learned
 * as cos/sin of wind direction per drive; rest and season shape are generic.
 */

export interface Design { names: string[]; encode(x: Features): number[] }

const DAY = 86_400_000;
/** Slot from the planned start time: after the lunch break is afternoon. */
export const isAfternoon = (x: Features) => x.start_time >= '12:00';
const progress = (x: Features) => (Date.parse(x.date) - Date.parse(`${x.season}-10-01`)) / DAY / 123;

export function makeDesign(drives: string[]): Design {
  const names = [
    'intercept', 'log_released',
    ...drives.map((d) => `drive_${d}`),
    ...drives.flatMap((d) => [`wind_cos_${d}`, `wind_sin_${d}`]),
    'log_rest', 'rest_under_7',
    'progress_kale', 'progress_maize', 'progress_woodland',
    'depletion', 'rain_light', 'rain_heavy', 'log_beaters', 'temp_c',
    'afternoon_kale', 'afternoon_maize', 'afternoon_woodland',
  ];
  return {
    names,
    encode(x) {
      const ang = (WIND_DIRS.indexOf(x.wind_dir) * Math.PI) / 4;
      const blows = x.wind_strength === 'calm' ? 0 : 1;
      const p = progress(x);
      return [
        1, Math.log(x.released),
        ...drives.map((d) => (x.drive_id === d ? 1 : 0)),
        ...drives.flatMap((d) => (x.drive_id === d ? [blows * Math.cos(ang), blows * Math.sin(ang)] : [0, 0])),
        Math.log(Math.min(Math.max(x.days_since_last_shot, 1), 35)), x.days_since_last_shot < 7 ? 1 : 0,
        x.cover_type === 'kale' ? p : 0, x.cover_type === 'maize' ? p : 0, x.cover_type === 'woodland' ? p : 0,
        (x.cum_shot_before ?? 0) / x.released,
        x.rain === 'light' ? 1 : 0, x.rain === 'heavy' ? 1 : 0,
        Math.log(x.beaters), x.temp_c,
        ...(['kale', 'maize', 'woodland'] as const).map((c) => (isAfternoon(x) && x.cover_type === c ? 1 : 0)),
      ];
    },
  };
}

export interface RidgeFit extends Model {
  lambda: number; theta: number; names: string[];
  beta: number[];   // on standardised scale
  mean: number[]; sd: number[];
  iterations: number;
  /** Multiplicative effect of changing column j by `delta` raw units. */
  effect(name: string, delta?: number): number;
  design: Design;
}

export interface FitOptions { lambda: number; theta?: number; maxIter?: number; tol?: number }

export function fitRidgeNB(train: HRow[], design: Design, opts: FitOptions): RidgeFit {
  const Xraw = train.map((r) => design.encode(r));
  const y = train.map((r) => r.birds_flushed);
  const n = Xraw.length, p = design.names.length;
  const mean = new Array<number>(p).fill(0), sd = new Array<number>(p).fill(1);
  for (let j = 1; j < p; j++) {
    const col = Xraw.map((r) => r[j]!);
    const m = col.reduce((a, b) => a + b, 0) / n;
    const v = col.reduce((a, b) => a + (b - m) ** 2, 0) / n;
    mean[j] = m; sd[j] = v > 1e-12 ? Math.sqrt(v) : 1;
  }
  const X = Xraw.map((r) => r.map((v, j) => (j === 0 ? 1 : (v - mean[j]!) / sd[j]!)));
  const ybar = y.reduce((a, b) => a + b, 0) / n;
  let beta = new Array<number>(p).fill(0); beta[0] = Math.log(Math.max(ybar, 0.5));
  let theta = opts.theta ?? 10;
  const maxIter = opts.maxIter ?? 100, tol = opts.tol ?? 1e-9;
  let it = 0;
  const objective = (b: number[], th: number) => {
    let ll = 0;
    for (let i = 0; i < n; i++) { let eta = 0; for (let j = 0; j < p; j++) eta += X[i]![j]! * b[j]!; ll += nbLogPmf(y[i]!, Math.exp(eta), th); }
    let pen = 0; for (let j = 1; j < p; j++) pen += b[j]! ** 2;
    return -ll + (opts.lambda / 2) * pen;
  };
  for (let outer = 0; outer < 25; outer++) {
    let prev = objective(beta, theta);
    for (let inner = 0; inner < maxIter; inner++, it++) {
      const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
      const rhs = new Array<number>(p).fill(0);
      for (let i = 0; i < n; i++) {
        const xi = X[i]!;
        let eta = 0; for (let j = 0; j < p; j++) eta += xi[j]! * beta[j]!;
        const mu = Math.exp(eta);
        const w = mu / (1 + mu / theta);
        const z = eta + (y[i]! - mu) / mu;
        for (let j = 0; j < p; j++) {
          const wx = w * xi[j]!;
          rhs[j] = rhs[j]! + wx * z;
          const Aj = A[j]!;
          for (let k = 0; k <= j; k++) Aj[k] = Aj[k]! + wx * xi[k]!;
        }
      }
      for (let j = 0; j < p; j++) { for (let k = 0; k < j; k++) A[k]![j] = A[j]![k]!; if (j > 0) A[j]![j] = A[j]![j]! + opts.lambda; }
      let next = solveSPD(A, rhs);
      // Step-halving guards against overshoot on the first iterations.
      let obj = objective(next, theta);
      for (let h = 0; h < 20 && obj > prev + 1e-12; h++) { next = next.map((v, j) => (v + beta[j]!) / 2); obj = objective(next, theta); }
      const change = Math.max(...next.map((v, j) => Math.abs(v - beta[j]!)));
      beta = next;
      // Converge on coefficients; stop on the objective only when no progress is possible.
      if (change < tol || obj >= prev) { prev = obj; break; }
      prev = obj;
    }
    if (opts.theta !== undefined) break;
    const mus = X.map((xi) => Math.exp(xi.reduce((a, v, j) => a + v * beta[j]!, 0)));
    const th = fitTheta(y, mus);
    if (Math.abs(Math.log(th / theta)) < 1e-6) { theta = th; break; }
    theta = th;
  }
  const predictMu = (x: Features) => {
    const raw = design.encode(x);
    let eta = beta[0]!;
    for (let j = 1; j < p; j++) eta += ((raw[j]! - mean[j]!) / sd[j]!) * beta[j]!;
    return Math.exp(eta);
  };
  return {
    name: 'Ridge NB model', timeAware: design.names.some((n) => n.startsWith('afternoon_')), lambda: opts.lambda, theta, names: design.names, beta, mean, sd, iterations: it, design,
    predict: (x) => ({ mu: predictMu(x), theta }),
    effect: (name, delta = 1) => { const j = design.names.indexOf(name); if (j < 1) throw new Error(name); return Math.exp((beta[j]! / sd[j]!) * delta); },
  };
}

export const LAMBDA_GRID = Array.from({ length: 21 }, (_, i) => Math.pow(10, -1 + i * 0.25)); // 0.1 … 10^4

export interface Tuning { lambda: number; grid: Array<{ lambda: number; logScore: number }> }

/** Leave-one-season-out over the training seasons only. */
export function tuneLambda(train: HRow[], drives: string[], grid = LAMBDA_GRID): Tuning {
  const seasons = [...new Set(train.map((r) => r.season))].sort();
  const design = makeDesign(drives);
  const res = grid.map((lambda) => {
    let tot = 0, cnt = 0;
    for (const s of seasons) {
      const fit = fitRidgeNB(train.filter((r) => r.season !== s), design, { lambda });
      for (const r of train.filter((r) => r.season === s)) { const pr = fit.predict(r); tot += nbLogPmf(r.birds_flushed, pr.mu, pr.theta); cnt++; }
    }
    return { lambda, logScore: tot / cnt };
  });
  const best = res.reduce((a, b) => (b.logScore > a.logScore ? b : a));
  return { lambda: best.lambda, grid: res };
}
