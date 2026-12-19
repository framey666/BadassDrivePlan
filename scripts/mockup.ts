// Builds a static mock-up of the captain's morning screen from the real
// pipeline output. Optimiser is NOT built yet: selection here is a simple
// Monte Carlo illustration, labelled as such in the page.
import { readFileSync, writeFileSync } from 'node:fs';
import { ROWS } from '../src/data';
import { runPipeline } from '../src/model/pipeline';
import { interval } from '../src/model/nb';
import { mulberry32, negBin, binomial } from '../src/synth/rng';
import type { Features } from '../src/model/types';

const r = runPipeline(ROWS);
const model = r.inUse;
const latest = ROWS.filter((x) => x.season === r.testSeason);
const lastDate: Record<string, string> = {};
for (const x of latest) lastDate[x.drive_id] = x.date;

const DATE = '2027-01-09', TARGET = 150, SHOT_RATIO = 0.34;
const wx = { wind_dir: 'SW' as const, wind_strength: 'moderate' as const, temp_c: 4, rain: 'light' as const, beaters: 14 };
// Sample rest days for the morning (illustrative).
const rest: Record<string, number> = { D1: 21, D2: 9, D3: 5, D4: 14, D5: 28, D6: 10, D7: 16, D8: 12, D9: 7, D10: 19 };

const drives = [...new Set(latest.map((x) => x.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1)).map((id) => {
  const ref = latest.find((x) => x.drive_id === id)!;
  const f: Features = { ...ref, ...wx, date: DATE, season: 2026, days_since_last_shot: rest[id]!, cum_shot_before: 0, start_time: '09:30' };
  const p = model.predict(f);
  const [lo, hi] = interval(p);
  return { id, cover: ref.cover_type, rest: rest[id]!, p, lo, hi, cv: Math.sqrt(p.mu + p.mu ** 2 / p.theta) / p.mu, rate: p.mu / ref.released };
});

const eligible = drives.filter((d) => d.rest >= 7);
const excluded = drives.filter((d) => d.rest < 7);
// Choose 5 of the eligible drives maximising P(total shot >= target).
const rng = mulberry32(5);
const combos: (typeof eligible)[] = [];
const pick = (start: number, acc: typeof eligible) => { if (acc.length === 5) { combos.push(acc); return; } for (let i = start; i < eligible.length; i++) pick(i + 1, [...acc, eligible[i]!]); };
pick(0, []);
const prob = (c: typeof eligible, sims = 4000) => { let ok = 0; for (let s = 0; s < sims; s++) { let bag = 0; for (const d of c) bag += binomial(rng, negBin(rng, d.p.mu, d.p.theta), SHOT_RATIO); if (bag >= TARGET) ok++; } return ok / sims; };
const scored = combos.map((c) => ({ c, pr: prob(c, 1500) })).sort((a, b) => b.pr - a.pr);
const best = scored[0]!.c;
const pBest = prob(best, 20000);
// Order: most reliable (lowest coefficient of variation) first.
const order = [...best].sort((a, b) => a.cv - b.cv);
const expBag = order.reduce((a, d) => a + d.p.mu * SHOT_RATIO, 0);

const reason = (d: (typeof order)[number], i: number) => {
  const bits = [`rested ${d.rest} days`];
  if (i === 0) bits.unshift('most reliable drive');
  else if (d.rate === Math.max(...order.map((x) => x.rate))) bits.unshift('highest flush per bird released');
  else bits.unshift(d.cv < 0.4 ? 'steady output' : 'adds volume');
  return bits.join(', ');
};
const times = ['09:30', '10:20', '11:10', '13:00', '13:50'];

const css = readFileSync('src/style.css', 'utf8');
const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drive Planner mock-up</title><style>${css}
.mock { margin: 0; padding: 6px 16px; background: #24465f; color: #d9ecff; font-size: .8rem; font-weight: 600; }
.big { font-size: 2.2rem; font-weight: 700; margin: 0; line-height: 1.1; }
.kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.kpi { background: #223022; border-radius: 10px; padding: 10px 12px; }
.kpi .lab { font-size: .75rem; color: var(--muted); }
.order { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.order li { background: #223022; border-radius: 10px; padding: 10px 12px; display: grid; grid-template-columns: 34px 1fr auto; gap: 2px 10px; align-items: center; }
.num { grid-row: span 2; width: 30px; height: 30px; border-radius: 50%; background: var(--accent); color: #1f2a1f; display: grid; place-items: center; font-weight: 700; }
.dname { font-weight: 600; } .exp { text-align: right; font-weight: 700; font-size: 1.15rem; font-variant-numeric: tabular-nums; }
.why { font-size: .8rem; color: var(--muted); } .rng { text-align: right; font-size: .8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.bar { position: relative; } .lunch { text-align: center; font-size: .75rem; color: var(--muted); }
.fail { background: #4a3a14; color: var(--warn); border-radius: 10px; padding: 10px 12px; font-size: .85rem; margin: 0; }
.wx { display: flex; flex-wrap: wrap; gap: 6px; } .chip { background: #3a4a3a; border-radius: 999px; padding: 4px 10px; font-size: .85rem; }
</style></head><body>
<p class="mock">MOCK-UP: planner screen not built yet (increments 6 and 8)</p>
<p class="synth">SYNTHETIC DATA: generated for testing, not real shoot records</p>
<header class="bar"><h1>Drive Planner</h1><span class="pill" data-state="off">Offline</span></header>
<p class="notice">Not a safety tool. Planning aid only.</p>
<main>
<section class="card"><h2>Sat 9 Jan 2027 · legal shooting day</h2>
<div class="wx"><span class="chip">Wind SW, moderate</span><span class="chip">4 °C</span><span class="chip">Light rain</span><span class="chip">14 beaters</span></div></section>
<p class="fail">${r.verdict.pass ? 'Model in use: ridge NB model.' : 'Model does not beat the baseline on the held-out season. Using baseline: weather and rest do not change these forecasts.'}</p>
<section class="card"><div class="kpis">
<div class="kpi"><div class="lab">Target bag</div><p class="big">${TARGET}</p></div>
<div class="kpi"><div class="lab">Chance of reaching it</div><p class="big">${Math.round(pBest * 100)}%</p></div>
<div class="kpi"><div class="lab">Expected bag</div><p class="big">${Math.round(expBag)}</p></div>
<div class="kpi"><div class="lab">Expected flushed</div><p class="big">${Math.round(order.reduce((a, d) => a + d.p.mu, 0))}</p></div>
</div></section>
<section class="card"><h2>Recommended order</h2><ol class="order">
${order.map((d, i) => `${i === 3 ? '<div class="lunch">Lunch 12:00–13:00</div>' : ''}<li><span class="num">${i + 1}</span><span class="dname">${d.id} · ${d.cover} · ${times[i]}</span><span class="exp">${Math.round(d.p.mu)}</span><span class="why">${reason(d, i)}</span><span class="rng">${d.lo}–${d.hi}</span></li>`).join('')}
</ol><p class="muted small">Birds flushed: expected, and 80% range. Bag assumes ${Math.round(SHOT_RATIO * 100)}% of flushed birds shot.</p></section>
<section class="card"><h2>Not used today</h2>
<p class="small">${excluded.map((d) => `${d.id}: rested ${d.rest} days (minimum 7)`).join('<br>')}</p>
<p class="small muted">${eligible.filter((d) => !best.includes(d)).map((d) => d.id).join(', ')}: lower chance of reaching target.</p></section>
</main></body></html>`;
writeFileSync('demo/mockup.html', html);
console.log('P', pBest, 'order', order.map((d) => d.id).join(' '), 'excluded', excluded.map((d) => d.id).join(' '), 'inUse', model.name);
