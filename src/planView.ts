import { safeStorage } from './safeStorage';
import type { Row, WindDir, Strength, Rain, Cover } from './synth/generate';
import { WIND_DIRS } from './model/wind';
import type { ReportSummary } from './model/summary';
import type { Model } from './model/types';
import { fitShotRatio, plan, type Plan, type DriveInput } from './plan/optimiser';
import { checkDay, seasonOf, type ShootPrefs } from './rules/rules';
import { fmt } from './calendar';

export interface PlanInputs {
  date: string; wind_dir: WindDir; wind_strength: Strength; temp_c: number; rain: Rain; beaters: number; target: number;
  holdBack: number; // 0 = off, otherwise minimum chance of reaching the target
  drives: Record<string, { available: boolean; rest: number }>;
}

const escName = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'dp.plan.v1'; // non-sensitive: no locations

const DAY = 86_400_000;
const byNum = (a: string, b: string) => +a.slice(1) - +b.slice(1);

export function driveCatalogue(rows: Row[]): Array<{ id: string; cover: Cover; released: number }> {
  const latest = Math.max(...rows.map((r) => r.season));
  const m = new Map<string, { id: string; cover: Cover; released: number }>();
  for (const r of rows) if (r.season === latest) m.set(r.drive_id, { id: r.drive_id, cover: r.cover_type, released: r.released });
  return [...m.values()].sort((a, b) => byNum(a.id, b.id));
}

/** Days since the drive was last shot this season, or since 1 Sep release if not yet shot. */
export function defaultRest(rows: Row[], drive: string, date: string): number {
  const season = seasonOf(date);
  const prior = rows.filter((r) => r.drive_id === drive && r.season === season && r.date < date).map((r) => r.date).sort();
  const from = prior.length ? prior[prior.length - 1]! : `${season}-09-01`;
  return Math.round((Date.parse(date) - Date.parse(from)) / DAY);
}

export function defaultInputs(rows: Row[], date: string): PlanInputs {
  const drives: PlanInputs['drives'] = {};
  for (const d of driveCatalogue(rows)) drives[d.id] = { available: true, rest: defaultRest(rows, d.id, date) };
  return { date, wind_dir: 'SW', wind_strength: 'moderate', temp_c: 6, rain: 'none', beaters: 14, target: 150, holdBack: 0, drives };
}

export function loadInputs(rows: Row[], date: string, store: Pick<Storage, 'getItem'> = safeStorage): PlanInputs {
  const base = defaultInputs(rows, date);
  try {
    const v = JSON.parse(store.getItem(KEY) ?? 'null') as Partial<PlanInputs> | null;
    if (!v || v.date !== date) return base; // a new day starts from defaults
    return { ...base, ...v, drives: { ...base.drives, ...(v.drives ?? {}) } };
  } catch { return base; }
}
export const saveInputs = (p: PlanInputs, store: Pick<Storage, 'setItem'> = safeStorage) => store.setItem(KEY, JSON.stringify(p));

export function shotRatio(rows: Row[]) {
  const days = new Map<string, { flushed: number; shot: number }>();
  for (const r of rows) { const d = days.get(r.date) ?? { flushed: 0, shot: 0 }; d.flushed += r.birds_flushed; d.shot += r.birds_shot; days.set(r.date, d); }
  return fitShotRatio([...days.values()]);
}

export function makePlan(rows: Row[], model: Model, inp: PlanInputs, ensemble: Model[] = [], dayVar = 0): Plan {
  const drives: DriveInput[] = driveCatalogue(rows).map((d) => ({ ...d, available: inp.drives[d.id]?.available ?? true, rest: inp.drives[d.id]?.rest ?? 21 }));
  return plan(drives, { date: inp.date, season: seasonOf(inp.date), wind_dir: inp.wind_dir, wind_strength: inp.wind_strength, temp_c: inp.temp_c, rain: inp.rain, beaters: inp.beaters },
    model, shotRatio(rows), { ensemble, dayVar, target: inp.target, timeAware: !!model.timeAware, sims: 20000, seed: 7, ...(inp.holdBack > 0 ? { holdBack: { minP: inp.holdBack } } : {}) });
}

const opt = <T extends string>(vals: readonly T[], cur: T, label: (v: T) => string = (v) => v) =>
  vals.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label(v)}</option>`).join('');

export function inputsHTML(inp: PlanInputs, rows: Row[]): string {
  const cat = driveCatalogue(rows);
  return `
  <section class="card">
    <h2>Morning inputs</h2>
    <form id="plan-form" class="form" onsubmit="return false">
      <label>Date <input type="date" name="date" value="${inp.date}" required></label>
      <label>Target bag <input type="number" name="target" value="${inp.target}" min="1" max="2000" inputmode="numeric"></label>
      <label>Wind from <select name="wind_dir">${opt(WIND_DIRS, inp.wind_dir)}</select></label>
      <label>Wind <select name="wind_strength">${opt(['calm', 'moderate', 'strong'] as const, inp.wind_strength)}</select></label>
      <label>Temp °C <input type="number" name="temp_c" value="${inp.temp_c}" min="-15" max="25" step="1" inputmode="numeric"></label>
      <label>Rain <select name="rain">${opt(['none', 'light', 'heavy'] as const, inp.rain)}</select></label>
      <label>Beaters <input type="number" name="beaters" value="${inp.beaters}" min="1" max="40" inputmode="numeric"></label>
      <label>Hold back if this sure <select name="holdBack" aria-label="Hold back best drives">${[0, 0.7, 0.8, 0.9].map((v) => `<option value="${v}" ${v === inp.holdBack ? 'selected' : ''}>${v ? `${v * 100}%` : 'Off'}</option>`).join('')}</select></label>
      <details class="drives-edit"><summary>Drives: availability and rest days</summary>
        <div class="drive-grid">${cat.map((d) => `
          <label class="dchk"><input type="checkbox" name="avail_${d.id}" ${inp.drives[d.id]?.available !== false ? 'checked' : ''}> ${d.id} <span class="pct">${d.cover}</span></label>
          <label class="drest">rest <input type="number" name="rest_${d.id}" value="${inp.drives[d.id]?.rest ?? 21}" min="0" max="400" inputmode="numeric" aria-label="${d.id} days since last shot"></label>`).join('')}
        </div>
        <p class="muted small">Rest defaults to days since the drive was last shot this season, or since 1 Sep release. Releases use the latest season's figures.</p>
      </details>
      <button type="button" class="primary-btn" data-act="plan">Plan the day</button>
    </form>
  </section>`;
}

export function readForm(form: HTMLFormElement, prev: PlanInputs): PlanInputs {
  const f = new FormData(form);
  const num = (k: string, d: number) => { const v = Number(f.get(k)); return Number.isFinite(v) && String(f.get(k)).trim() !== '' ? v : d; };
  const drives: PlanInputs['drives'] = {};
  for (const id of Object.keys(prev.drives)) drives[id] = { available: f.get(`avail_${id}`) === 'on', rest: Math.max(0, Math.round(num(`rest_${id}`, prev.drives[id]!.rest))) };
  return {
    date: String(f.get('date') || prev.date), target: Math.max(1, Math.round(num('target', prev.target))),
    wind_dir: (f.get('wind_dir') as WindDir) ?? prev.wind_dir, wind_strength: (f.get('wind_strength') as Strength) ?? prev.wind_strength,
    holdBack: [0, 0.7, 0.8, 0.9].includes(num('holdBack', prev.holdBack)) ? num('holdBack', prev.holdBack) : 0,
    temp_c: num('temp_c', prev.temp_c), rain: (f.get('rain') as Rain) ?? prev.rain, beaters: Math.max(1, Math.round(num('beaters', prev.beaters))), drives,
  };
}

export function planHTML(inp: PlanInputs, prefs: ShootPrefs, report: ReportSummary | null, p: Plan | null, forced = false, names: Record<string, string> = {}): string {
  const nm = (id: string) => (names[id] ? ` ${escName(names[id]!)}` : '');
  const day = checkDay(inp.date, prefs);
  if (day.status !== 'open') {
    return `<section class="card failcard" data-testid="plan-blocked"><h2>${fmt(inp.date)}: not a shooting day</h2><p>${day.reasons.join('; ')}</p></section>`;
  }
  if (!report) return '<section class="card" data-testid="plan-status"><h2>Fitting models…</h2><p class="muted">Takes a few seconds on a phone.</p></section>';
  if (!p) return '<section class="card muted" data-testid="plan-status">Set the morning inputs, then tap “Plan the day”.</section>';
  // Simulation ignores uncertainty in the model's own estimates, so never show certainty.
  const pct = p.pTarget > 0.99 ? '>99' : p.pTarget < 0.01 ? '<1' : String(Math.round(100 * p.pTarget));
  return `
  <p class="${report.verdict.pass ? 'okline' : 'fail'}" data-testid="plan-model">${forced ? 'Demo: ridge model forced. It failed the held-out test; do not rely on this order.' : report.verdict.pass ? 'Model in use: ridge NB model (passed held-out test).' : 'Model does not beat the baseline on the held-out season. Using baseline: weather and rest do not change these forecasts.'}</p>
  <section class="card" data-testid="plan-kpis"><div class="kpis">
    <div class="kpi"><div class="lab">Target bag</div><p class="big">${inp.target}</p></div>
    <div class="kpi"><div class="lab">Chance of reaching it</div><p class="big" data-testid="p-target">${pct}%</p></div>
    <div class="kpi"><div class="lab">Expected bag</div><p class="big">${Math.round(p.expectedBag)}</p><div class="lab">80%: ${p.bagRange[0]}–${p.bagRange[1]}</div></div>
    <div class="kpi"><div class="lab">Expected flushed</div><p class="big">${Math.round(p.expectedFlush)}</p></div>
  </div></section>
  <section class="card"><h2>${p.orderMatters ? 'Recommended order' : 'Recommended drives'}</h2>
    <p class="small ${p.orderMatters ? '' : 'muted'}" data-testid="order-note">${p.note}</p>
    ${p.holdBack === 'applied' ? `<p class="okline small" data-testid="holdback-note">Holding back: lowest-flush plan that still gives at least ${Math.round(inp.holdBack * 100)}% chance of the target.</p>` : p.holdBack === 'not-possible' ? `<p class="warn-text small" data-testid="holdback-note">Hold back not possible: no plan reaches ${Math.round(inp.holdBack * 100)}%. Showing the best chance instead.</p>` : ''}
    ${p.shortOfDrives ? '<p class="warn-text small">Fewer than five drives can be shot today.</p>' : ''}
    <ol class="order" data-testid="plan-order">
    ${p.placements.map((x, i) => `${i === 3 ? '<li class="lunch">Lunch 12:00–13:00</li>' : ''}<li><span class="num">${x.slot}</span><span class="dname">${x.drive.id}${nm(x.drive.id)} · ${x.drive.cover} · ${x.time}</span><span class="exp">${Math.round(x.pred.mu)}</span><span class="why">${x.reasons.join(', ')}</span><span class="rng">${x.range[0]}–${x.range[1]}</span></li>`).join('')}
    </ol>
    <p class="muted small">Birds flushed: expected, and 80% range. Ranges allow for count noise, uncertainty in the model's estimates, and conditions that move all drives together on a day. Bag uses the shot share seen on past days.</p>
  </section>
  <section class="card"><h2>Not used today</h2>
    <ul class="plain small" data-testid="plan-excluded">${p.excluded.map((e) => `<li>${e.drive.id}${nm(e.drive.id)}: ${e.reason}</li>`).join('') || '<li>None</li>'}</ul>
  </section>`;
}
