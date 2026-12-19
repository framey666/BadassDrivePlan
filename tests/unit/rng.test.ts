import { describe, expect, it } from 'vitest';
import { binomial, gamma, mulberry32, negBin, poisson } from '../../src/synth/rng';

const stats = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { m, v: xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) };
};
const N = 40_000;

describe('samplers', () => {
  it('is deterministic per seed', () => {
    const a = mulberry32(7), b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it.each([0.5, 3, 40])('gamma(%s) mean and variance equal shape', (k) => {
    const r = mulberry32(1), s = stats(Array.from({ length: N }, () => gamma(r, k)));
    expect(s.m).toBeCloseTo(k, 0); expect(s.v / k).toBeGreaterThan(0.93); expect(s.v / k).toBeLessThan(1.07);
  });
  it.each([2, 9.5, 10, 95, 600])('poisson(%s) mean ≈ variance ≈ λ', (lam) => {
    const r = mulberry32(2), s = stats(Array.from({ length: N }, () => poisson(r, lam)));
    expect(Math.abs(s.m / lam - 1)).toBeLessThan(0.02); expect(Math.abs(s.v / lam - 1)).toBeLessThan(0.06);
  });
  it('negBin has Var = mu + mu^2/theta', () => {
    const r = mulberry32(3), mu = 100, th = 12, s = stats(Array.from({ length: N }, () => negBin(r, mu, th)));
    expect(Math.abs(s.m / mu - 1)).toBeLessThan(0.02);
    expect(Math.abs(s.v / (mu + mu * mu / th) - 1)).toBeLessThan(0.07);
  });
  it('binomial mean is np', () => {
    const r = mulberry32(4), s = stats(Array.from({ length: 5000 }, () => binomial(r, 100, 0.35)));
    expect(s.m).toBeCloseTo(35, 0);
  });
});
