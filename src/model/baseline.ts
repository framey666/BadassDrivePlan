import type { Row } from '../synth/generate';
import { fitTheta } from './nb';
import type { Features, Model } from './types';

/** Per-drive mean of birds flushed, with one NB dispersion fitted to the residuals. */
export function fitBaseline(train: Row[]): Model & { means: Record<string, number>; theta: number } {
  const groups: Record<string, number[]> = {};
  for (const r of train) (groups[r.drive_id] ??= []).push(r.birds_flushed);
  const means: Record<string, number> = {};
  for (const [d, ys] of Object.entries(groups)) means[d] = ys.reduce((a, b) => a + b, 0) / ys.length;
  const overall = train.reduce((a, r) => a + r.birds_flushed, 0) / train.length;
  const theta = fitTheta(train.map((r) => r.birds_flushed), train.map((r) => means[r.drive_id]!));
  return {
    name: 'Per-drive average',
    means, theta,
    predict: (x: Features) => ({ mu: means[x.drive_id] ?? overall, theta }),
  };
}
