import type { ReportSummary } from './model/summary';

export type ModelReport = ReportSummary;

const minus = (x: number, dp: number) => x.toFixed(dp).replace('-', '\u2212');
const pct = (x: number) => `${Math.round(100 * x)}%`;
const signed = (x: number) => { const v = Math.round(100 * x); return v === 0 ? '0%' : `${v > 0 ? '+' : '\u2212'}${Math.abs(v)}%`; };

export function modelHTML(r: ModelReport | null): string {
  if (!r) return '<section class="card" data-testid="model-status"><h2>Fitting models…</h2><p class="muted">Takes a few seconds on a phone.</p></section>';
  const label = `${String(r.testSeason).slice(2)}/${String(r.testSeason + 1).slice(2)}`;
  const e = r.effects;
  const rows = [r.plain, r.rate, r.ridge];
  return `
  <p class="lead">How far to trust the forecast. The app tests its weather model on a season it has not seen, and only uses it if it clearly does better than a simple average.</p>
  <section class="card ${r.verdict.pass ? '' : 'failcard'}" data-testid="model-status">
    <h2>${r.verdict.pass ? 'The weather model is in use' : 'The weather model isn\'t better yet, so forecasts use drive averages'}</h2>
    <p class="small">${r.verdict.pass ? 'It passed all three tests on the held-out season.' : 'Model does not beat the baseline on the held-out season. Using baseline: each drive\'s birds per bird released, times this season\'s releases. Weather and rest do not change forecasts until a model passes.'}</p>
    <ul class="checks">${r.verdict.reasons.map((x) => `<li>${x}</li>`).join('')}</ul>
  </section>
  <section class="card">
    <h2>Held-out season ${label}</h2>
    <div class="scroll"><table data-testid="model-scores">
      <thead><tr><th>Model</th><th>Log score</th><th>Error</th><th>80%</th></tr></thead>
      <tbody>${rows.map((s) => `<tr${s === r.rate ? ' class="primary"' : ''}><td>${s === r.plain ? 'Drive average' : s === r.rate ? 'Rate × released' : 'Ridge NB'}</td><td>${minus(s.logScore, 3)}</td><td>${s.mae.toFixed(1)}</td><td>${pct(s.coverage80)}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="small" data-testid="model-ci">Ridge minus primary baseline: ${minus(r.boot.meanDiff, 3)} per drive-day, 95% CI ${minus(r.boot.lo, 3)} to ${minus(r.boot.hi, 3)} (${r.boot.resamples.toLocaleString('en-GB')} resamples by shoot day).</p>
    <p class="muted small">Log score: higher is better. Error: average birds. 80%: share of results inside the 80% range (target ${Math.round(100 * r.verdict.band[0])}–${Math.round(100 * r.verdict.band[1])}% for ${r.nTest} drive-days). Trained on ${r.nTrain} drive-days, tested on ${r.nTest}. Ridge penalty ${r.tuning.lambda.toFixed(0)}, chosen by leave-one-season-out on training seasons only.</p>
  </section>
  ${r.dayVar !== undefined ? `<section class="card" data-testid="day-effect"><h2>Day-to-day variation</h2>
    <p class="small">Drives on the same day move together (shared weather, depletion, season drift). Measured out of sample: about ±${Math.round(100 * Math.sqrt(r.dayVar))}% on a whole day's flush. Plans include it, so their ranges are wider but honest.</p>
    <p class="muted small">Checked on 20 synthetic shoots: without it, the 80% bag range caught 66–73% of real days; with it, 82–84%.</p></section>` : ''}
  <section class="card">
    <h2>What the ridge model estimated</h2>
    <div class="scroll"><table data-testid="model-effects">
      <thead><tr><th>Factor</th><th>Effect</th></tr></thead>
      <tbody>
        <tr><td>Heavy rain vs none</td><td>${signed(e.rainHeavy - 1)}</td></tr>
        <tr><td>Temperature +5 °C</td><td>${signed(e.temp5 - 1)}</td></tr>
        <tr><td>20 beaters vs 12</td><td>${signed(e.beaters20v12 - 1)}</td></tr>
        <tr><td>Woodland after lunch</td><td>${signed(e.afternoonWoodland - 1)}</td></tr>
        <tr><td>Kale after lunch</td><td>${signed(e.afternoonKale - 1)}</td></tr>
        <tr><td>Rest under 7 days</td><td>${signed(e.restUnder7 - 1)}</td></tr>
      </tbody>
    </table></div>
    <p class="muted small">Heavily shrunk with only two training seasons, so effects are pulled towards zero. Not used for forecasts while the model fails.${Math.abs(e.temp5 - 1) >= 0.02 ? ' <span class="warn-text" data-testid="decoy-warning">Temperature is a decoy with no true effect in the synthetic data; a non-zero estimate here is a model error.</span>' : ''}</p>
  </section>`;
}
