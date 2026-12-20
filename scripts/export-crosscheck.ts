// Exports the standardised design, outcome and JS coefficients so that
// scripts/crosscheck.py can refit with statsmodels and compare.
import { writeFileSync } from 'node:fs';
import { ROWS } from '../src/data';
import { splitLatest } from '../src/model/evaluate';
import { withHistory } from '../src/model/history';
import { fitRidgeNB, makeDesign } from '../src/model/ridge';
import { runPipeline } from '../src/model/pipeline';

const { train } = splitLatest(withHistory(ROWS));
const drives = [...new Set(train.map((r) => r.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1));
const design = makeDesign(drives);
const chosen = runPipeline(ROWS).tuning.lambda;
const cases = [chosen, 10, 1].map((lambda) => {
  const free = fitRidgeNB(train, design, { lambda });
  const fit = fitRidgeNB(train, design, { lambda, theta: free.theta, tol: 1e-12 });
  const X = train.map((r) => design.encode(r).map((v, j) => (j === 0 ? 1 : (v - fit.mean[j]!) / fit.sd[j]!)));
  return { lambda, theta: fit.theta, beta: fit.beta, X, y: train.map((r) => r.birds_flushed), names: design.names };
});
writeFileSync('crosscheck/cases.json', JSON.stringify(cases));
console.log('exported', cases.map((c) => c.lambda));
