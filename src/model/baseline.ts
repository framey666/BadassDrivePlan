import type { Row } from '../synth/generate';
import { fitTheta } from './nb';
import type { Features, Model } from './types';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Plain per-drive mean of birds flushed (the original spec baseline). */
export function fitBaseline(train: Row[]): Model & { means: Record<string, number>; theta: number } {
  const groups: Record<string, number[]> = {};
  for (const r of train) (groups[r.drive_id] ??= []).push(r.birds_flushed);
  const means: Record<string, number> = {};
  for (const [d, ys] of Object.entries(groups)) means[d] = sum(ys) / ys.length;
  const overall = sum(train.map((r) => r.birds_flushed)) / train.length;
  const theta = fitTheta(train.map((r) => r.birds_flushed), train.map((r) => means[r.drive_id]!));
  return { name: 'Per-drive average', means, theta, predict: (x: Features) => ({ mu: means[x.drive_id] ?? overall, theta }) };
}

/** Primary baseline: per-drive flush rate per bird released, scaled by this season's releases. */
export function fitRateBaseline(train: Row[]): Model & { rates: Record<string, number>; theta: number } {
  const f: Record<string, number> = {}, rel: Record<string, number> = {};
  for (const r of train) { f[r.drive_id] = (f[r.drive_id] ?? 0) + r.birds_flushed; rel[r.drive_id] = (rel[r.drive_id] ?? 0) + r.released; }
  const rates: Record<string, number> = {};
  for (const d of Object.keys(f)) rates[d] = f[d]! / rel[d]!;
  const overall = sum(Object.values(f)) / sum(Object.values(rel));
  const mu = (x: Features) => (rates[x.drive_id] ?? overall) * x.released;
  const theta = fitTheta(train.map((r) => r.birds_flushed), train.map(mu));
  return { name: 'Per-drive rate × released', rates, theta, predict: (x: Features) => ({ mu: mu(x), theta }) };
}
