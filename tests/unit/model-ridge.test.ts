import { describe, expect, it } from 'vitest';
import { ROWS } from '../../src/data';
import { fitRateBaseline } from '../../src/model/baseline';
import { withHistory } from '../../src/model/history';
import { solveSPD } from '../../src/model/linalg';
import { runPipeline } from '../../src/model/pipeline';
import { fitRidgeNB, makeDesign, tuneLambda } from '../../src/model/ridge';
import { generate } from '../../src/synth/generate';

const DRIVES = Array.from({ length: 10 }, (_, i) => `D${i + 1}`);

describe('linear algebra', () => {
  it('solves an SPD system', () => {
    const A = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]], x = [1, -2, 3];
    const b = A.map((r) => r.reduce((s, v, j) => s + v * x[j]!, 0));
    solveSPD(A, b).forEach((v, i) => expect(v).toBeCloseTo(x[i]!, 10));
  });
  it('rejects a non-SPD matrix', () => expect(() => solveSPD([[1, 2], [2, 1]], [1, 1])).toThrow());
});

describe('history features', () => {
  it('cumulative shot uses strictly earlier days of the same season', () => {
    const h = withHistory(ROWS);
    const d1 = h.filter((r) => r.season === 2024 && r.drive_id === 'D1');
    expect(d1[0]!.cum_shot_before).toBe(0);
    expect(d1[2]!.cum_shot_before).toBe(d1[0]!.birds_shot + d1[1]!.birds_shot);
    expect(h.find((r) => r.season === 2025 && r.drive_id === 'D1')!.cum_shot_before).toBe(0);
  });
});

describe('rate baseline', () => {
  it('scales the training flush rate by releases', () => {
    const train = ROWS.filter((r) => r.season < 2025);
    const m = fitRateBaseline(train);
    const d = train.filter((r) => r.drive_id === 'D4');
    const rate = d.reduce((a, r) => a + r.birds_flushed, 0) / d.reduce((a, r) => a + r.released, 0);
    expect(m.predict({ ...d[0]!, released: 1000 }).mu).toBeCloseTo(rate * 1000, 9);
  });
});

describe('ridge NB fit', () => {
  const train = withHistory(ROWS).filter((r) => r.season < 2025);
  const design = makeDesign(DRIVES);
  it('satisfies the optimality condition (penalised gradient ≈ 0)', () => {
    const lambda = 10;
    const fit = fitRidgeNB(train, design, { lambda, theta: 12, tol: 1e-12 });
    const p = fit.beta.length, g = new Array<number>(p).fill(0);
    for (const r of train) {
      const x = design.encode(r).map((v, j) => (j === 0 ? 1 : (v - fit.mean[j]!) / fit.sd[j]!));
      const mu = fit.predict(r).mu;
      const s = (r.birds_flushed - mu) / (1 + mu / 12);
      x.forEach((v, j) => (g[j] = g[j]! + v * s));
    }
    g.forEach((v, j) => expect(Math.abs(v - (j ? lambda * fit.beta[j]! : 0))).toBeLessThan(1e-5)); // ~1e-9 relative to the summed score terms; step-halving stops at the objective precision floor
  });
  it('shrinks everything but the intercept under a huge penalty', () => {
    const fit = fitRidgeNB(train, design, { lambda: 1e9 });
    expect(Math.max(...fit.beta.slice(1).map(Math.abs))).toBeLessThan(1e-4);
  });
  it('tuning never looks at the test season', () => {
    const a = tuneLambda(train, DRIVES, [1, 100]);
    expect(a.grid).toHaveLength(2);
    const p = runPipeline(ROWS);
    const tampered = ROWS.map((r) => (r.season === 2025 ? { ...r, birds_flushed: 0, birds_shot: 0 } : r));
    expect(runPipeline(tampered).tuning.lambda).toBe(p.tuning.lambda);
  });
});

describe('recovery with plenty of data (diagnostic)', () => {
  it('finds rain, ignores temperature', () => {
    const seasons = Array.from({ length: 15 }, (_, i) => 2000 + i);
    const fit = fitRidgeNB(withHistory(generate(321, seasons).rows), makeDesign(DRIVES), { lambda: 30 });
    expect(fit.effect('rain_heavy')).toBeLessThan(0.93);
    expect(Math.abs(fit.effect('temp_c', 5) - 1)).toBeLessThan(0.04);
  });
});

describe('held-out verdict on the standard synthetic data', () => {
  const r = runPipeline(ROWS);
  it('ranks ridge > rate baseline > plain average on log score', () => {
    expect(r.ridge.logScore).toBeGreaterThan(r.rate.logScore);
    expect(r.rate.logScore).toBeGreaterThan(r.plain.logScore);
  });
  it('fails the pass rule: CI includes zero, so the app uses the baseline', () => {
    expect(r.boot.lo).toBeLessThan(0);
    expect(r.verdict.pass).toBe(false);
    expect(r.inUse.name).toBe('Per-drive rate × released');
  });
});
