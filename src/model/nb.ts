/** Negative binomial (mean mu, size theta) utilities. Var = mu + mu^2/theta. */

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < 8; i++) a += LANCZOS[i]! / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export function nbLogPmf(y: number, mu: number, theta: number): number {
  return lgamma(y + theta) - lgamma(theta) - lgamma(y + 1)
    + theta * Math.log(theta / (theta + mu)) + y * Math.log(mu / (theta + mu));
}

/** Smallest k with CDF(k) >= q. */
export function nbQuantile(q: number, mu: number, theta: number): number {
  const r = mu / (theta + mu);
  let p = Math.exp(theta * Math.log(theta / (theta + mu)));
  let cdf = p, k = 0;
  while (cdf < q && k < 100_000) {
    p *= ((k + theta) / (k + 1)) * r;
    k++;
    cdf += p;
  }
  return k;
}

export interface Prediction { mu: number; theta: number }

export function interval(p: Prediction, level = 0.8): [number, number] {
  const a = (1 - level) / 2;
  return [nbQuantile(a, p.mu, p.theta), nbQuantile(1 - a, p.mu, p.theta)];
}

/** ML estimate of theta given fixed means; golden-section search on log theta. */
export function fitTheta(ys: number[], mus: number[], lo = 0.3, hi = 1000): number {
  const ll = (lt: number) => { const th = Math.exp(lt); let s = 0; for (let i = 0; i < ys.length; i++) s += nbLogPmf(ys[i]!, mus[i]!, th); return s; };
  let a = Math.log(lo), b = Math.log(hi);
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a), d = a + g * (b - a), fc = ll(c), fd = ll(d);
  for (let i = 0; i < 80; i++) {
    if (fc > fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = ll(c); }
    else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = ll(d); }
  }
  return Math.exp((a + b) / 2);
}
