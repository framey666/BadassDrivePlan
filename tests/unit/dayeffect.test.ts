import { describe, expect, it } from 'vitest';
import { dayVariance } from '../../src/model/dayeffect';
import type { HRow } from '../../src/model/history';
import { ROWS } from '../../src/data';
import { gamma, mulberry32, negBin } from '../../src/synth/rng';

const mk = (dayVar: number, seed: number): HRow[] => {
  const r = mulberry32(seed); const out: HRow[] = [];
  for (const season of [1, 2]) for (let d = 0; d < 60; d++) {
    const g = dayVar ? gamma(r, 1 / dayVar) * dayVar : 1;
    for (let k = 0; k < 5; k++) out.push({ ...ROWS[0]!, season, date: `${season}-${d}`, drive_id: `D${k + 1}`, birds_flushed: negBin(r, 100 * g, 12), cum_shot_before: 0 });
  }
  return out;
};
const truthModel = () => ({ name: 't', predict: () => ({ mu: 100, theta: 12 }) });

describe('day effect', () => {
  it('is near zero when drives are independent', () => expect(dayVariance(mk(0, 1), truthModel)).toBeLessThan(0.006));
  it('recovers a shared day variance', () => {
    const v = dayVariance(mk(0.04, 2), truthModel);
    expect(v).toBeGreaterThan(0.025); expect(v).toBeLessThan(0.06);
  });
});
