import type { Row } from './synth/generate';
import { fitBaseline } from './model/baseline';
import { score, splitLatest, type Scores } from './model/evaluate';
import { interval } from './model/nb';

export interface ModelReport { testSeason: number; nTrain: number; baseline: Scores; theta: number; perDrive: Array<{ drive: string; mu: number; lo: number; hi: number }> }

export function buildReport(rows: Row[]): ModelReport {
  const { train, test, testSeason } = splitLatest(rows);
  const base = fitBaseline(train);
  const drives = Object.keys(base.means).sort((a, b) => +a.slice(1) - +b.slice(1));
  return {
    testSeason, nTrain: train.length, baseline: score(base, test), theta: base.theta,
    perDrive: drives.map((d) => {
      const p = base.predict({ ...test[0]!, drive_id: d });
      const [lo, hi] = interval(p);
      return { drive: d, mu: p.mu, lo, hi };
    }),
  };
}

export function modelHTML(r: ModelReport): string {
  const s = r.baseline;
  const label = `${String(r.testSeason).slice(2)}/${String(r.testSeason + 1).slice(2)}`;
  return `
  <section class="card" data-testid="model-status">
    <h2>Model in use: per-drive average</h2>
    <p>The candidate model is not built yet. Until it beats this baseline on the held-out season, predictions use the baseline.</p>
  </section>
  <section class="card">
    <h2>Baseline on held-out season ${label}</h2>
    <div class="scroll"><table data-testid="baseline-scores">
      <thead><tr><th>Measure</th><th>Value</th></tr></thead>
      <tbody>
        <tr><td>Drive-days tested</td><td>${s.n} <span class="pct">(trained on ${r.nTrain})</span></td></tr>
        <tr><td>Log score <span class="pct">higher is better</span></td><td>${s.logScore.toFixed(3).replace("-", "\u2212")}</td></tr>
        <tr><td>Average error</td><td>${s.mae.toFixed(1)} birds</td></tr>
        <tr><td>80% range covered</td><td>${(100 * s.coverage80).toFixed(0)}% <span class="pct">target 75–85</span></td></tr>
      </tbody>
    </table></div>
  </section>
  <section class="card">
    <h2>Baseline forecast per drive</h2>
    <div class="scroll"><table data-testid="baseline-drives">
      <thead><tr><th>Drive</th><th>Expected</th><th>80% range</th></tr></thead>
      <tbody>${r.perDrive.map((d) => `<tr><td>${d.drive}</td><td>${Math.round(d.mu)}</td><td>${d.lo}–${d.hi}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">Same forecast every day: the baseline ignores weather, rest and the season. That is what the candidate model must improve on.</p>
  </section>`;
}
