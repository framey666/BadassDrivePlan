import { safeStorage } from './safeStorage';
import type { Row, WindDir, Strength, Rain, Cover } from './synth/generate';
import { WIND_DIRS } from './model/wind';
import type { ReportSummary } from './model/summary';
import type { Model } from './model/types';
import { fitShotRatio, plan, type Plan, type DriveInput } from './plan/optimiser';
import { checkDay, seasonOf, type ShootPrefs } from './rules/rules';
import type { Placement } from './plan/optimiser';
import { helpHTML } from './help';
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


/* ---------- Inputs: pure updates used by the controls ---------- */

export type NumKey = 'temp_c' | 'beaters' | 'target';
const LIMITS: Record<NumKey, [number, number]> = { temp_c: [-15, 25], beaters: [1, 40], target: [10, 2000] };
const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));

export function setNumber(inp: PlanInputs, key: NumKey, v: number): PlanInputs {
  return Number.isFinite(v) ? { ...inp, [key]: clamp(v, LIMITS[key]) } : inp;
}
export function setChoice(inp: PlanInputs, key: 'wind_dir' | 'wind_strength' | 'rain' | 'holdBack' | 'date', val: string): PlanInputs {
  if (key === 'holdBack') { const n = Number(val); return [0, 0.7, 0.8, 0.9].includes(n) ? { ...inp, holdBack: n } : inp; }
  if (key === 'wind_dir') return (WIND_DIRS as readonly string[]).includes(val) ? { ...inp, wind_dir: val as WindDir } : inp;
  if (key === 'wind_strength') return ['calm', 'moderate', 'strong'].includes(val) ? { ...inp, wind_strength: val as Strength } : inp;
  if (key === 'rain') return ['none', 'light', 'heavy'].includes(val) ? { ...inp, rain: val as Rain } : inp;
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? { ...inp, date: val } : inp;
}
export function setDrive(inp: PlanInputs, id: string, change: { available?: boolean; restDelta?: number }): PlanInputs {
  const d = inp.drives[id] ?? { available: true, rest: 21 };
  return { ...inp, drives: { ...inp.drives, [id]: {
    available: change.available ?? d.available,
    rest: change.restDelta ? clamp(d.rest + change.restDelta, [0, 400]) : d.rest,
  } } };
}

/** Next date on or after `from` that is a shooting day, within the season. */
export function nextShootingDay(from: string, prefs: ShootPrefs): string | null {
  for (let t = Date.parse(from + 'T00:00:00Z'), i = 0; i < 400; i++, t += DAY) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (checkDay(d, prefs).status === 'open') return d;
  }
  return null;
}

/* ---------- Small pictures ---------- */

const ICONS: Record<Cover, string> = {
  kale: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="8" cy="13" r="5"/><circle cx="16" cy="13" r="5"/><circle cx="12" cy="8" r="5"/></g><path d="M12 22v-6" stroke="currentColor" stroke-width="2"/></svg>',
  maize: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3c2.6 0 4 3 4 7.5S14.6 19 12 19s-4-4-4-8.5S9.4 3 12 3z"/><path fill="none" stroke="currentColor" stroke-width="1.6" d="M12 19v3M8 13c-2 1-3 3-3 6 3 0 5-1.5 7-3M16 13c2 1 3 3 3 6-3 0-5-1.5-7-3"/></svg>',
  woodland: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 6 11h3l-4 6h6v5h2v-5h6l-4-6h3z"/></svg>',
};
const coverIcon = (c: Cover) => `<span class="cover-${c}">${ICONS[c]}</span>`;

const LAND = `<svg class="land" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
  <path class="h1" d="M0 70 C60 40 120 52 170 60 S280 30 400 48 V120 H0Z"/>
  <path class="h2" d="M0 92 C70 70 140 78 210 84 S330 66 400 76 V120 H0Z"/>
  <path class="h3" d="M0 108 C90 96 170 104 250 100 S360 94 400 98 V120 H0Z"/></svg>`;

/* ---------- Today: the answer ---------- */

const pctText = (p: number) => (p > 0.99 ? '>99' : p < 0.01 ? '<1' : String(Math.round(100 * p)));

function bagBar(p: Plan, target: number): string {
  const max = Math.max(p.bagRange[1], target) * 1.12 || 1;
  const at = (v: number) => ((100 * Math.min(v, max)) / max).toFixed(2);
  return `<div class="bagbar" data-testid="bag-bar">
    <div class="track">
      <div class="band" data-left="${at(p.bagRange[0])}" data-width="${(+at(p.bagRange[1]) - +at(p.bagRange[0])).toFixed(2)}"></div>
      <div class="exp" data-left="${at(p.expectedBag)}"></div>
      <div class="tgt" data-left="${at(target)}"><span>Target ${target}</span></div>
    </div>
    <div class="legend"><span>Likely bag <strong>${p.bagRange[0]}–${p.bagRange[1]}</strong></span><span>Expected <strong>${Math.round(p.expectedBag)}</strong> from about ${Math.round(p.expectedFlush)} flushed</span></div>
  </div>`;
}

export function planHTML(inp: PlanInputs, prefs: ShootPrefs, report: ReportSummary | null, p: Plan | null, forced = false, names: Record<string, string> = {}, updating = false, helpOpen: ReadonlySet<string> = new Set()): string {
  const nm = (id: string) => (names[id] ? ` ${escName(names[id]!)}` : '');
  const day = checkDay(inp.date, prefs);
  if (day.status !== 'open') {
    const next = nextShootingDay(inp.date, prefs);
    return `<section class="hero" data-testid="plan-blocked">${LAND}<div class="body">
      <p class="kicker">${fmt(inp.date)}</p>
      <h2 class="answer">Not a shooting day</h2>
      <p class="status" data-testid="blocked-reason"><span class="dot"></span><span>${day.reasons.map(escName).join('; ')}</span></p>
      ${next ? `<button type="button" class="primary-btn" data-set="date" data-val="${next}">Plan ${fmt(next)} instead</button>` : ''}
    </div></section>`;
  }
  const status = forced
    ? '<span class="dot"></span><span>Demo: forcing the ridge model, which failed its test. Do not rely on this order.</span>'
    : report?.verdict.pass
      ? '<span class="dot"></span><span>Forecast uses weather, rest and time of day.</span>'
      : `<span class="dot"></span><span>Forecast uses each drive's average for now: weather and rest don't change it yet.</span> <button type="button" class="linkbtn" data-tab="model">Why?</button>`;
  const hero = `<section class="hero ${updating || !p ? 'updating' : ''}" data-testid="plan-hero">${LAND}<div class="body">
    <p class="kicker">${fmt(inp.date)} · your day</p>
    <h2 class="answer" data-testid="plan-answer">${p ? `<b data-testid="p-target">${pctText(p.pTarget)}%</b> chance of ${inp.target} birds` : report ? 'Working out your day…' : 'Loading the forecast…'}</h2>
    ${p ? bagBar(p, inp.target) : ''}
    ${p ? `<div class="helprow">${helpHTML('answer', helpOpen)}</div>` : ''}
    ${report || forced ? `<p class="status ${report?.verdict.pass || forced ? 'pass' : ''}" data-testid="plan-model">${status}</p>` : ''}
    ${p?.holdBack === 'applied' ? `<p class="status pass" data-testid="holdback-note"><span class="dot"></span><span>Saving your best drives: this is the lightest plan that still gives at least ${Math.round(inp.holdBack * 100)}%.</span></p>` : ''}
    ${p?.holdBack === 'not-possible' ? `<p class="status" data-testid="holdback-note"><span class="dot"></span><span>Can't save drives today: no plan reaches ${Math.round(inp.holdBack * 100)}%. Showing the best chance.</span></p>` : ''}
  </div></section>`;
  if (!p) return hero;
  const maxHi = Math.max(...p.placements.map((x) => x.range[1]), 1);
  const at = (v: number) => ((100 * v) / maxHi).toFixed(2);
  const row = (x: Placement) => `<li>
      <span class="time">${x.time}</span>
      <span class="what">${coverIcon(x.drive.cover)}<span>${x.drive.id}${nm(x.drive.id)}</span><span class="num" title="Expected birds flushed">${Math.round(x.pred.mu)}</span></span>
      <span class="meter" aria-hidden="true"><span class="r" data-left="${at(x.range[0])}" data-width="${(+at(x.range[1]) - +at(x.range[0])).toFixed(2)}"></span><span class="m" data-left="${at(x.pred.mu)}"></span></span>
      <span class="why"><span>${x.reasons.filter((r) => !/^rested (\d+)/.test(r) || +r.split(' ')[1]! < 14).map(escName).join(' · ')}</span><span>likely ${x.range[0]}–${x.range[1]}</span></span>
    </li>`;
  return `${hero}
  <section class="card">
    <h2>${p.orderMatters ? 'Running order' : 'Drives to shoot'}</h2>
    <p class="small muted" data-testid="order-note">${p.orderMatters ? 'Each drive is placed when it flushes best.' : 'Order makes no measurable difference with the current forecast, so they are in your usual order.'}</p>
    ${p.shortOfDrives ? '<p class="warn-text small">Fewer than five drives can be shot today.</p>' : ''}
    <ol class="timeline" data-testid="plan-order">
      ${p.placements.map((x, i) => `${i === 3 ? '<li class="lunch">Lunch 12:00–13:00</li>' : ''}${row(x)}`).join('')}
    </ol>
    <p class="muted small">Big number: expected birds flushed. Bar: the likely range (8 days in 10), allowing for weather and luck that move all drives together.</p>
  </section>
  <section class="card" data-testid="map-card">
    <h2>Where you'll be</h2>
    <div class="mapslot" data-map-slot></div>
    <p class="small muted" data-testid="map-note"></p>
  </section>`;
}

/* ---------- Today: conditions and drives ---------- */

const seg = (key: string, cur: string, opts: Array<[string, string]>, label: string) =>
  `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" data-set="${key}" data-val="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;

const stepper = (key: NumKey, v: number, label: string, step: number, unit = '') => `<div class="field">
    <span class="lab" id="lab-${key}">${label}</span>
    <div class="stepper">
      <button type="button" data-step="${key}" data-delta="${-step}" aria-label="Less ${label.toLowerCase()}">−</button>
      <input id="in-${key}" type="number" inputmode="numeric" data-num="${key}" value="${v}" aria-labelledby="lab-${key}"${unit ? ` aria-describedby="unit-${key}"` : ''}>
      <button type="button" data-step="${key}" data-delta="${step}" aria-label="More ${label.toLowerCase()}">+</button>
    </div>${unit ? `<span class="sr" id="unit-${key}" hidden>${unit}</span>` : ''}
  </div>`;

export function inputsHTML(inp: PlanInputs, rows: Row[], p: Plan | null = null, names: Record<string, string> = {}, helpOpen: ReadonlySet<string> = new Set()): string {
  const cat = driveCatalogue(rows);
  const C = ['NW', 'N', 'NE', 'W', '', 'E', 'SW', 'S', 'SE'];
  const compass = `<div class="compass" role="group" aria-label="Wind from">${C.map((d) => d
    ? `<button type="button" data-set="wind_dir" data-val="${d}" aria-pressed="${d === inp.wind_dir}" aria-label="Wind from ${d}">${d}</button>`
    : '<span class="hub">wind<br>from</span>').join('')}</div>`;
  const placed = new Map((p?.placements ?? []).map((x) => [x.drive.id, x]));
  const out = new Map((p?.excluded ?? []).map((x) => [x.drive.id, x.reason]));
  const state = (id: string) => {
    const x = placed.get(id);
    if (x) return `<span class="state on">Shooting at ${x.time} · about ${Math.round(x.pred.mu)} birds</span>`;
    const r = out.get(id);
    if (!r) return '<span class="state">&nbsp;</span>';
    if (r.startsWith('Rested')) return `<span class="state rest">Resting: needs 7 days</span>`;
    if (r.startsWith('Held back')) return `<span class="state held">Saved for another day</span>`;
    if (r.startsWith('Marked')) return `<span class="state">Not available</span>`;
    return `<span class="state">Not needed today</span>`;
  };
  return `
  <section class="card" data-testid="conditions">
    <h2>Conditions</h2>
    <div class="grid2">
      <label class="field"><span class="lab">Date</span><input type="date" id="in-date" data-date value="${inp.date}"></label>
      ${stepper('target', inp.target, 'Target bag', 10)}
    </div>
    <div class="field gap"><span class="lab">Wind</span>
      <div class="windrow">${compass}${seg('wind_strength', inp.wind_strength, [['calm', 'Calm'], ['moderate', 'Moderate'], ['strong', 'Strong']], 'Wind strength')}</div>
    </div>
    <div class="field gap"><span class="lab">Rain</span>${seg('rain', inp.rain, [['none', 'Dry'], ['light', 'Light'], ['heavy', 'Heavy']], 'Rain')}</div>
    <div class="grid2">
      ${stepper('temp_c', inp.temp_c, 'Temperature', 1, '°C')}
      ${stepper('beaters', inp.beaters, 'Beaters', 1)}
    </div>
    <div class="field gap"><span class="lab holdlab">Save best drives when at least this sure ${helpHTML('holdback', helpOpen, 'icon')}</span>
      ${seg('holdBack', String(inp.holdBack), [['0', 'Off'], ['0.7', '70%'], ['0.8', '80%'], ['0.9', '90%']], 'Hold back best drives')}</div>
  </section>
  <section class="card" data-testid="drives-today">
    <h2>Drives today</h2>
    <p class="small muted">Switch off any drive you can't use. Rest is days since it was last shot (from 1 Sep release if not yet shot). Drives rested under 7 days are left out: 7 is a default, not a rule.</p>
    <ul class="drives">${cat.map((d) => {
      const v = inp.drives[d.id] ?? { available: true, rest: 21 };
      return `<li>
        <label class="switch"><input type="checkbox" data-avail="${d.id}" ${v.available ? 'checked' : ''} aria-label="${d.id} available"><span></span></label>
        <span class="name">${coverIcon(d.cover)}${d.id}${names[d.id] ? ` ${escName(names[d.id]!)}` : ''} <span class="pct">${d.cover}</span></span>
        <span class="rest"><button type="button" data-rest="${d.id}" data-delta="-1" aria-label="${d.id} fewer rest days">−</button><span data-testid="rest-${d.id}" title="Days since last shot">${v.rest} d</span><button type="button" data-rest="${d.id}" data-delta="1" aria-label="${d.id} more rest days">+</button></span>
        ${state(d.id)}
      </li>`;
    }).join('')}</ul>
  </section>`;
}

/** Positions bars from data attributes (the CSP forbids inline style attributes; CSSOM is allowed). */
export function placeBars(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-left]').forEach((el) => {
    el.style.left = `${el.dataset.left}%`;
    if (el.dataset.width) el.style.width = `${el.dataset.width}%`;
  });
}
