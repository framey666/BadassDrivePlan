import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROWS } from '../../src/data';
import { fitBaseline } from '../../src/model/baseline';
import { coverageBand, pairedBootstrap, score, splitLatest, verdict, type Scores } from '../../src/model/evaluate';
import { fitTheta, interval, lgamma, nbLogPmf, nbQuantile } from '../../src/model/nb';
import { mulberry32, negBin } from '../../src/synth/rng';
import type { Row } from '../../src/synth/generate';

describe('NB maths', () => {
  it('lgamma matches known values', () => {
    expect(lgamma(1)).toBeCloseTo(0, 10);
    expect(lgamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 10);
    expect(lgamma(10)).toBeCloseTo(Math.log(362880), 9);
    expect(lgamma(150.5)).toBeCloseTo(602.513955, 6); // Python math.lgamma
  });
  it('pmf sums to 1', () => {
    let s = 0; for (let k = 0; k < 2000; k++) s += Math.exp(nbLogPmf(k, 100, 12));
    expect(s).toBeCloseTo(1, 8);
  });
  it('tends to Poisson as theta grows', () => {
    const pois = -10 + 12 * Math.log(10) - lgamma(13);
    expect(nbLogPmf(12, 10, 1e7)).toBeCloseTo(pois, 4);
  });
  it('quantile is consistent with the CDF', () => {
    const q = nbQuantile(0.9, 100, 12);
    let cdf = 0; for (let k = 0; k <= q; k++) cdf += Math.exp(nbLogPmf(k, 100, 12));
    expect(cdf).toBeGreaterThanOrEqual(0.9);
    expect(cdf - Math.exp(nbLogPmf(q, 100, 12))).toBeLessThan(0.9);
  });
  it('fitTheta recovers the true dispersion', () => {
    const r = mulberry32(9); const mus = Array.from({ length: 5000 }, (_, i) => 40 + (i % 5) * 30);
    const ys = mus.map((m) => negBin(r, m, 12));
    expect(Math.abs(fitTheta(ys, mus) / 12 - 1)).toBeLessThan(0.1);
  });
});

describe('baseline', () => {
  const { train, test, testSeason } = splitLatest(ROWS);
  const base = fitBaseline(train);
  it('holds out only the latest season', () => {
    expect(testSeason).toBe(2025);
    expect(train.every((r) => r.season < 2025)).toBe(true);
    expect(test).toHaveLength(100);
  });
  it('predicts the per-drive training mean', () => {
    const d1 = train.filter((r) => r.drive_id === 'D1');
    expect(base.predict(test.find((r) => r.drive_id === 'D1')!).mu).toBeCloseTo(d1.reduce((a, r) => a + r.birds_flushed, 0) / d1.length, 9);
  });
  it('falls back to the overall mean for an unknown drive', () => {
    const p = base.predict({ ...test[0]!, drive_id: 'D99' });
    expect(p.mu).toBeCloseTo(train.reduce((a, r) => a + r.birds_flushed, 0) / train.length, 9);
  });
});

describe('evaluation harness', () => {
  const mk = (mu: number, theta: number, n: number, seed: number): Row[] => {
    const r = mulberry32(seed);
    return Array.from({ length: n }, (_, i) => ({ ...ROWS[0]!, date: `d${Math.floor(i / 5)}`, drive_id: 'D1', birds_flushed: negBin(r, mu, theta) }));
  };
  it('a correct model has ~80% coverage', () => {
    const s = score({ name: 'true', predict: () => ({ mu: 100, theta: 12 }) }, mk(100, 12, 4000, 5));
    expect(s.coverage80).toBeGreaterThan(0.78); expect(s.coverage80).toBeLessThan(0.86);
  });
  it('bootstrap CI straddles zero for identical models', () => {
    const rows = mk(100, 12, 500, 6);
    const a = score({ name: 'a', predict: () => ({ mu: 100, theta: 12 }) }, rows);
    const b = pairedBootstrap(a.perRow, a.perRow, rows.map((r) => r.date));
    expect(b.meanDiff).toBe(0); expect(b.lo).toBeLessThanOrEqual(0); expect(b.hi).toBeGreaterThanOrEqual(0);
  });
  it('bootstrap detects a clearly better model', () => {
    const rows = mk(100, 12, 500, 7);
    const good = score({ name: 'g', predict: () => ({ mu: 100, theta: 12 }) }, rows);
    const bad = score({ name: 'b', predict: () => ({ mu: 60, theta: 12 }) }, rows);
    expect(pairedBootstrap(good.perRow, bad.perRow, rows.map((r) => r.date)).lo).toBeGreaterThan(0);
  });
  it('coverage band is the exact binomial 95% range', () => {
    expect(coverageBand(100)).toEqual([0.72, 0.88]);
    const [lo, hi] = coverageBand(1000);
    expect(lo).toBeGreaterThan(0.77); expect(hi).toBeLessThan(0.83);
  });
  it('verdict needs all three conditions', () => {
    const s = (logScore: number, coverage80: number): Scores => ({ model: 'x', n: 100, logScore, mae: 0, coverage80, perRow: [] });
    expect(verdict(s(-4, 0.8), s(-5, 0.8), { meanDiff: 1, lo: 0.1, hi: 2, resamples: 1 }).pass).toBe(true);
    expect(verdict(s(-4, 0.8), s(-5, 0.8), { meanDiff: 1, lo: -0.1, hi: 2, resamples: 1 }).pass).toBe(false);
    expect(verdict(s(-4, 0.9), s(-5, 0.8), { meanDiff: 1, lo: 0.1, hi: 2, resamples: 1 }).pass).toBe(false);
    expect(verdict(s(-4, 0.73), s(-5, 0.8), { meanDiff: 1, lo: 0.1, hi: 2, resamples: 1 }).pass).toBe(true);
    expect(verdict(s(-6, 0.8), s(-5, 0.8), { meanDiff: -1, lo: 0.1, hi: 2, resamples: 1 }).pass).toBe(false);
  });
});

describe('model isolation', () => {
  it('model code never reads the hidden truth', () => {
    for (const f of readdirSync('src/model')) {
      const src = readFileSync(`src/model/${f}`, 'utf8');
      expect(src, f).not.toMatch(/truth|TRUTH|trueMean|restEffect|windEffect|coverEffect|beaterEffect/);
      // Only type imports from the generator are allowed (Row shape), never values.
      expect(src, f).not.toMatch(/^import (?!type )[^;]*synth\/generate/m);
    }
  });
  it('the isolation check itself catches a value import', () => {
    expect("import { TRUTH } from '../synth/generate';").toMatch(/^import (?!type )[^;]*synth\/generate/m);
    expect("import type { Row } from '../synth/generate';").not.toMatch(/^import (?!type )[^;]*synth\/generate/m);
  });
  it('app bundle entry never imports truth.json', () => {
    for (const f of ['src/main.ts', 'src/data.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/truth/);
  });
});
