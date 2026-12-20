import { isEmbedded, safeStorage } from './safeStorage';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './style.css';
import { detectPlatform, installHint } from './platform';
import { requestPersistence } from './storage';
import { calendarHTML, initialState, seasonMonths, todayISO, type CalState } from './calendar';
import { loadPrefs, savePrefs } from './prefs';
import { HAS_SYNTHETIC, ROWS, dataHTML } from './data';
import { modelHTML } from './modelView';
import type { ReportSummary } from './model/summary';
import { inputsHTML, loadInputs, nextShootingDay, placeBars, planHTML, saveInputs, setChoice, setDrive, setNumber, type NumKey, type PlanInputs } from './planView';
import { fmt } from './calendar';
import { checkDay } from './rules/rules';
import type { Plan } from './plan/optimiser';
import { driveCatalogue } from './planView';
import { vaultHTML, type VaultState } from './vaultView';
import { EMPTY_LOCATION, WrongPassphrase, createVault, open, passphraseProblem, seal, strengthHint, unlockVault, type DriveLocation } from './crypto/vault';
import { allSealed, deleteSealed, getMeta, openDb, putMeta, putSealed, replaceAll } from './crypto/store';
import { makeBackup, verifyBackup } from './crypto/backup';
import { IdleLock } from './crypto/lock';
import { MapHost, type Pin } from './maps/mapView';
import { TOUR_KEY, TOUR_STEPS, clampStep, isLast, tourHTML } from './tour';
import { loadDemoPack, openPackFile, packFromData, type MapPack, type PackData } from './maps/pack';
import { formatGridRef } from './maps/gridref';
const MAP_ID = '__map__';
import { DEMO_SITES } from './maps/demoSites';
import { parseGridRef } from './maps/gridref';

const app = document.querySelector<HTMLDivElement>('#app')!;
const embedded = isEmbedded();
// ?today=YYYY-MM-DD lets tests and demos pin the date. Display only.
const pinned = new URLSearchParams(location.search).get('today');
const today = pinned && /^\d{4}-\d{2}-\d{2}$/.test(pinned) ? pinned : todayISO();
let prefs = loadPrefs();
let cal: CalState = initialState(today);
let persistText = 'checking…';
type Tab = 'today' | 'drives' | 'calendar' | 'data' | 'model';
const TABS: Tab[] = ['today', 'drives', 'calendar', 'data', 'model'];
let tab: Tab = (TABS as string[]).includes(location.hash.slice(1)) ? (location.hash.slice(1) as Tab) : 'today';
let planInputs = loadInputs(ROWS, today);
let planResult: Plan | null = null;
let planPending = false;
let planUpdating = false;
// First-run walkthrough and tap-to-reveal explanations.
let tourStep: number | null = null;
let tourScroll = false;
let tourFocus = false;
const helpOpen = new Set<string>();
let planTimer: ReturnType<typeof setTimeout> | null = null;
// ?demo=ridge forces the failed ridge model, to show time-of-day ordering. Bannered, never default.
const demoRidge = new URLSearchParams(location.search).get('demo') === 'ridge';
let report: ReportSummary | null = null;
let workerError = '';
let planId = 0;
let timings: { report?: number; plan?: number } = {};
// Prefer a background worker; if the host forbids it, run the same code here.
interface Channel { postMessage(m: unknown): void; onmessage: ((ev: MessageEvent) => void) | null }
let inThread = false;
function mainThreadChannel(): Channel {
  inThread = true;
  const ch: Channel = { onmessage: null, postMessage(m) {
    setTimeout(async () => { const { handle } = await import('./workerCore'); ch.onmessage?.({ data: handle(m as never) } as MessageEvent); }, 30);
  } };
  return ch;
}
let worker: Channel;
const pending: unknown[] = [];
try {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.addEventListener('error', () => {
    // Failed to load (e.g. blocked by a sandbox): switch to the main thread and replay.
    const fallback = mainThreadChannel(); fallback.onmessage = worker.onmessage; worker = fallback;
    for (const m of pending.splice(0)) worker.postMessage(m);
  });
  worker = { set onmessage(f) { w.onmessage = f; }, get onmessage() { return w.onmessage; }, postMessage(m) { pending.push(m); w.postMessage(m); } };
  w.addEventListener('message', () => { pending.length = 0; });
} catch {
  worker = mainThreadChannel();
}
let reportRequested = false;
worker.onmessage = (ev: MessageEvent) => {
  const m = ev.data as { type: string; report?: ReportSummary; plan?: Plan; id?: number; ms?: number; message?: string };
  if (m.type === 'report') { report = m.report!; timings.report = m.ms; runPlanIfPending(); render(); if (checkDay(planInputs.date, prefs).status !== 'open') maybeStartTour(); }
  else if (m.type === 'plan' && m.id === planId) {
    planResult = m.plan!; planUpdating = false; timings.plan = m.ms; render();
    maybeStartTour(); // first run: begin once the numbers are on screen
  } else if (m.type === 'error') { workerError = m.message ?? 'Model error'; render(); }
};
let dataSeason = Math.max(...ROWS.map((r) => r.season));

// ---- Maps: a public sample pack (synthetic positions), or the shoot's own encrypted pack when unlocked ----
const mapHost = new MapHost();
let demoPack: MapPack | null = null;
let ownPack: MapPack | null = null;   // decrypted from the vault while unlocked
let mapFittedFor = '';
loadDemoPack().then((p) => { demoPack = p; render(); }).catch(() => { /* sample map missing: no map */ });

/** Position of a drive on the map in use: the vault's (pos or grid ref) with the own pack, the sample otherwise. */
function sitePos(id: string): { e: number; n: number } | null {
  const l = vault.locations[id];
  const own = l?.pos ?? (l?.grid_ref ? parseGridRef(l.grid_ref) : null);
  if (own) return own;
  return ownPack ? null : DEMO_SITES[id] ?? null;
}

/** A tap on the map while placing a drive: store its position (and grid reference), encrypted. */
async function placeDrive(id: string, e: number, n: number): Promise<void> {
  if (!vaultKey) return;
  const cur = { ...EMPTY_LOCATION, ...(vault.locations[id] ?? {}) };
  const loc: DriveLocation = { ...cur, pos: { e, n }, grid_ref: formatGridRef({ e, n }, 8) };
  await putSealed(db!, id, await seal(vaultKey, id, loc));
  vault.locations = { ...vault.locations, [id]: loc };
  vault.picking = null; vault.message = `${id} placed at ${loc.grid_ref}, encrypted.`; vault.error = '';
  render();
}

function updateMap(): void {
  const pack = ownPack ?? demoPack;
  mapHost.attach(app);
  mapHost.setPack(pack);
  const note = app.querySelector('[data-testid="map-note"]');
  if (note) note.textContent = !pack ? 'Map not available.' : ownPack
    ? `${ownPack.name}. Your map, decrypted on this phone. Numbers show the shooting order.`
    : 'Sample map of public forest (Achray Forest) with fictional drive positions for the synthetic data. Numbers show the shooting order. Import your own map in Locations.';
  if (!pack) return;
  const placed = new Map((planResult?.placements ?? []).map((x, i) => [x.drive.id, { i, x }]));
  const nm = names();
  const pins: Pin[] = [];
  for (const d of DRIVES) {
    const pos = sitePos(d.id);
    if (!pos) continue;
    const p = placed.get(d.id);
    const label = `${d.id}${nm[d.id] ? ' ' + nm[d.id] : ''}`;
    pins.push(p
      ? { id: d.id, ...pos, order: p.i + 1, label: `${label} · ${p.x.time}`, detail: `About ${Math.round(p.x.pred.mu)} birds (likely ${p.x.range[0]}–${p.x.range[1]})` }
      : { id: d.id, ...pos, label, dim: true, detail: 'Not shooting today' });
  }
  mapHost.setPicker(tab === 'drives' && vault.picking ? (e, n) => { void placeDrive(vault.picking!, e, n); } : null);
  const key = `${tab}|${ownPack ? 'own' : 'demo'}|${pins.filter((p) => p.order).map((p) => p.id).join(',')}`;
  mapHost.setPins(pins, key !== mapFittedFor);
  mapFittedFor = key;
}

const TAB_LABEL: Record<Tab, string> = { today: 'Today', drives: 'Locations', calendar: 'Calendar', data: 'Records', model: 'Accuracy' };
const ico = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const TAB_ICON: Record<Tab, string> = {
  today: ico('<circle cx="16" cy="8" r="3"/><path d="M2 20c4-6 7-8 10-6s5 2 10-3"/>'),
  drives: ico('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>'),
  calendar: ico('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  data: ico('<path d="M5 20V11M10 20V6M15 20v-8M20 20V9M3 20h18"/>'),
  model: ico('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>'),
};

// ---- Location vault. The key lives only in this closure variable. ----
let vaultKey: CryptoKey | null = null;
let db: IDBDatabase | null = null;
const vault: VaultState = { loaded: false, meta: null, unlocked: false, locations: {}, message: '', error: '', unlockMs: null, busy: false, lastBackup: safeStorage.getItem('dp.lastBackup'), today, ownMap: null, picking: null };
const idle = new IdleLock(5 * 60_000, () => lockVault('Locked after 5 minutes idle.'));
const DRIVES = driveCatalogue(ROWS);

function lockVault(message = 'Locked.'): void {
  vaultKey = null;
  ownPack?.dispose(); ownPack = null; vault.ownMap = null; vault.picking = null; mapHost.setPicker(null);
  vault.unlocked = false; vault.locations = {}; vault.unlockMs = null;
  vault.message = message; vault.error = '';
  idle.disarm();
  render();
}

async function loadLocations(key: CryptoKey): Promise<Record<string, DriveLocation>> {
  const sealed = await allSealed(db!);
  const out: Record<string, DriveLocation> = {};
  for (const [id, s] of Object.entries(sealed)) if (!id.startsWith('__')) out[id] = { ...EMPTY_LOCATION, ...(await open<DriveLocation>(key, id, s)) };
  const m = sealed[MAP_ID];
  if (m) { const d = await open<PackData>(key, MAP_ID, m); ownPack?.dispose(); ownPack = packFromData(d); vault.ownMap = d.meta.name; }
  return out;
}

const formOf = (id: string) => document.getElementById(id) as HTMLFormElement | null;
const val = (f: HTMLFormElement, n: string) => String(new FormData(f).get(n) ?? '');

async function vaultAction(act: string, el: HTMLElement): Promise<void> {
  vault.error = ''; vault.message = '';
  try {
    if (act === 'vault-create') {
      const f = formOf('vault-setup-form')!; const p1 = val(f, 'p1'), p2 = val(f, 'p2');
      const problem = passphraseProblem(p1) ?? (p1 !== p2 ? 'The passphrases do not match.' : null);
      if (problem) { vault.error = problem; return; }
      vault.busy = true; render();
      const t0 = performance.now();
      const { meta, key } = await createVault(p1);
      await putMeta(db!, meta);
      vault.meta = meta; vaultKey = key; vault.unlocked = true; vault.locations = {}; vault.unlockMs = performance.now() - t0;
      vault.message = 'Vault created and unlocked. Export a backup once you have added locations.';
      idle.arm();
    } else if (act === 'vault-unlock') {
      const f = formOf('vault-unlock-form')!;
      vault.busy = true; render();
      const t0 = performance.now();
      const key = await unlockVault(val(f, 'p'), vault.meta!);
      vault.unlockMs = performance.now() - t0;
      vaultKey = key; vault.locations = await loadLocations(key); vault.unlocked = true; idle.arm();
    } else if (act === 'vault-lock') {
      lockVault(); return;
    } else if (act === 'vault-save' && vaultKey) {
      const id = el.dataset.id!; const f = document.querySelector<HTMLFormElement>(`form[data-loc="${id}"]`)!;
      const loc: DriveLocation = { name: val(f, 'name').trim(), grid_ref: val(f, 'grid_ref').trim(), pegs: val(f, 'pegs'), pens: val(f, 'pens'), notes: val(f, 'notes') };
      await putSealed(db!, id, await seal(vaultKey, id, loc));
      vault.locations = { ...vault.locations, [id]: loc };
      vault.message = `${id} saved, encrypted.`;
    } else if (act === 'vault-pick' && vaultKey) {
      vault.picking = el.dataset.id!;
      requestAnimationFrame(() => app.querySelector('[data-map-slot]')?.scrollIntoView({ block: 'center' }));
    } else if (act === 'vault-pick-cancel') {
      vault.picking = null;
    } else if (act === 'vault-map-import' && vaultKey) {
      const f = formOf('vault-map-form')!; const file = (f.elements.namedItem('file') as HTMLInputElement).files?.[0];
      if (!file) { vault.error = 'Choose a map pack file.'; return; }
      vault.busy = true; render();
      const d = await openPackFile(await file.text(), val(f, 'p'));
      await putSealed(db!, MAP_ID, await seal(vaultKey, MAP_ID, d));
      ownPack?.dispose(); ownPack = packFromData(d); vault.ownMap = d.meta.name; mapFittedFor = '';
      vault.message = `Map imported: ${d.meta.name}. Stored encrypted with your vault passphrase.`;
    } else if (act === 'vault-map-remove' && vaultKey) {
      await deleteSealed(db!, MAP_ID);
      ownPack?.dispose(); ownPack = null; vault.ownMap = null; mapFittedFor = '';
      vault.message = 'Your map was removed from this phone.';
    } else if (act === 'vault-export' && vault.meta) {
      const blob = new Blob([JSON.stringify(makeBackup(vault.meta, await allSealed(db!), today))], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `drive-planner-backup-${today}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      safeStorage.setItem('dp.lastBackup', today); vault.lastBackup = today;
      vault.message = 'Encrypted backup exported.';
    } else if (act === 'vault-import') {
      const f = formOf('vault-import-form')!; const file = (f.elements.namedItem('file') as HTMLInputElement).files?.[0];
      if (!file) { vault.error = 'Choose a backup file.'; return; }
      vault.busy = true; render();
      const b = await verifyBackup(await file.text(), val(f, 'p'));
      await replaceAll(db!, b.meta, b.records);
      vault.meta = b.meta; vault.message = 'Backup restored. Unlock with the backup passphrase.';
    }
  } catch (e) {
    vault.error = e instanceof WrongPassphrase ? 'Wrong passphrase.' : e instanceof Error ? e.message : 'Something went wrong.';
  } finally {
    vault.busy = false; render();
  }
}

const names = (): Record<string, string> => Object.fromEntries(Object.entries(vault.locations).filter(([, l]) => l.name).map(([id, l]) => [id, l.name]));

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function render(): void {
  const hint = embedded ? null : installHint(detectPlatform(navigator.userAgent, navigator.maxTouchPoints), isStandalone());
  app.innerHTML = `
    <header class="top"><h1>Drive Planner</h1><span class="date">${fmt(today).slice(0, -5)}</span><span id="net" class="pill"></span><button type="button" class="top-help" data-act="tour-start" aria-label="Show me around" data-testid="tour-open">?</button></header>
    ${demoRidge ? '<p class="synth demo" data-testid="demo-banner">DEMO ONLY: forcing the ridge model, which failed its held-out test</p>' : ''}
    ${HAS_SYNTHETIC ? '<p class="synth" role="status" data-testid="synthetic-banner">SYNTHETIC DATA: generated for testing, not real shoot records</p>' : ''}
    <p class="notice" role="note">Not a safety tool. Planning aid only.</p>
    ${hint ? `<p class="warn" role="alert" data-testid="install-hint">${hint}</p>` : ''}
    ${embedded ? '<p class="notice" data-testid="preview-note">Preview inside Claude: offline use, home-screen install and backup download are switched off here, and saved data may not persist.</p>' : ''}
    <nav class="tabs" aria-label="Sections">
      ${TABS.map((t) => `<button data-tab="${t}" aria-current="${tab === t ? 'page' : 'false'}">${TAB_ICON[t]}<span>${TAB_LABEL[t]}</span></button>`).join('')}
    </nav>
    <main>
      ${tab === 'today' ? planHTML(planInputs, prefs, report, planResult, demoRidge, names(), planUpdating, helpOpen) + inputsHTML(planInputs, ROWS, planResult, names(), helpOpen) : tab === 'drives' ? vaultHTML(vault, DRIVES) : tab === 'calendar' ? calendarHTML(cal, prefs, today) : tab === 'data' ? dataHTML(ROWS, dataSeason) : modelHTML(report)}
      ${workerError ? `<p class="fail" role="alert">${workerError}</p>` : ''}
      <section class="card device"><details><summary>About this device</summary><p class="small">Storage: <span data-testid="persist">${persistText}</span></p>
      ${timings.report !== undefined ? `<p class="muted small" data-testid="timings">Model fit ${(timings.report / 1000).toFixed(1)} s${timings.plan !== undefined ? `, last plan ${(timings.plan / 1000).toFixed(1)} s` : ''} (${inThread ? 'on this screen: background worker not allowed here' : 'background'}).</p>` : ''}</details></section>
    </main>
    ${tourStep !== null ? tourHTML(tourStep) : ''}`;
  placeBars(app);
  updateMap();
  applyTour();
  updateNet();
}

app.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-date],[data-act],[data-tab],[data-season],[data-set],[data-step],[data-rest],[data-tour-act],[data-help]');
  if (!t) return;
  if (t.dataset.tourAct) { tourAction(t.dataset.tourAct); return; }
  if (t.dataset.help) { helpOpen.has(t.dataset.help) ? helpOpen.delete(t.dataset.help) : helpOpen.add(t.dataset.help); render(); return; }
  if (t.dataset.act === 'tour-start') { startTour(); return; }
  if (t.dataset.set) { updateInputs(setChoice(planInputs, t.dataset.set as never, t.dataset.val ?? '')); return; }
  if (t.dataset.step) { const k = t.dataset.step as NumKey; updateInputs(setNumber(planInputs, k, planInputs[k] + Number(t.dataset.delta))); return; }
  if (t.dataset.rest) { updateInputs(setDrive(planInputs, t.dataset.rest, { restDelta: Number(t.dataset.delta) })); return; }
  if (t.dataset.tab) { tourScroll = false; tab = t.dataset.tab as Tab; history.replaceState(null, '', tab === 'today' ? location.pathname + location.search : '#' + tab); window.scrollTo(0, 0); }
  if (t.dataset.season) dataSeason = Number(t.dataset.season);
  if (t.dataset.act?.startsWith('vault-')) { void vaultAction(t.dataset.act, t); return; }
  if (tab === 'model' || tab === 'today') ensureReport();
  if (t.dataset.date) cal = { ...cal, selected: t.dataset.date };
  if (t.dataset.act === 'prev') cal = { ...cal, monthIdx: Math.max(0, cal.monthIdx - 1) };
  if (t.dataset.act === 'next') cal = { ...cal, monthIdx: Math.min(seasonMonths(cal.season).length - 1, cal.monthIdx + 1) };
  render();
});

// Forms are handled in script; never navigate (pressing Enter in a field).
app.addEventListener('submit', (e) => e.preventDefault());

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'p1') { const el = document.getElementById('strength'); if (el) el.textContent = t.value ? `Strength: ${strengthHint(t.value)} (rough guide)` : ''; }
});

app.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.num) { updateInputs(setNumber(planInputs, t.dataset.num as NumKey, Number(t.value))); return; }
  if (t.dataset.avail) { updateInputs(setDrive(planInputs, t.dataset.avail, { available: t.checked })); return; }
  if (t.hasAttribute('data-date') && t.type === 'date') { updateInputs(setChoice(planInputs, 'date', t.value)); return; }
  const key = t.dataset.pref as keyof typeof prefs | undefined;
  if (!key) return;
  prefs = { ...prefs, [key]: t.checked };
  savePrefs(prefs);
  render();
});

function updateNet(): void {
  const el = document.getElementById('net');
  if (!el) return;
  el.textContent = navigator.onLine ? 'Online' : 'Offline';
  el.dataset.state = navigator.onLine ? 'on' : 'off';
}

// Fitting and planning run in the worker; the screen stays responsive.
function ensureReport(): void {
  if (report) { runPlanIfPending(); return; }
  if (!reportRequested) { reportRequested = true; worker.postMessage({ type: 'report' }); }
}

/* ---- First-run walkthrough ---- */
function startTour(): void {
  tab = 'today';
  history.replaceState(null, '', location.pathname + location.search);
  // The practice day must be a shooting day, or there is nothing to show.
  if (checkDay(planInputs.date, prefs).status !== 'open') {
    const next = nextShootingDay(planInputs.date, prefs);
    if (next) { planInputs = setChoice(planInputs, 'date', next); saveInputs(planInputs); requestPlan(); }
  }
  tourStep = 0; tourScroll = true; tourFocus = true;
  ensureReport();
  render();
}

function finishTour(): void {
  tourStep = null;
  safeStorage.setItem(TOUR_KEY, 'done');
  render();
}

function tourAction(act: string): void {
  if (tourStep === null) return;
  if (act === 'skip') { finishTour(); return; }
  if (act === 'next' && isLast(tourStep)) { finishTour(); return; }
  tourStep = clampStep(tourStep + (act === 'next' ? 1 : -1));
  tourScroll = true; tourFocus = true;
  render();
}

function maybeStartTour(): void {
  if (tourStep === null && tab === 'today' && !demoRidge && safeStorage.getItem(TOUR_KEY) !== 'done') startTour();
}

/** Highlights the current step's target; scrolls to it once per step. */
function applyTour(): void {
  document.body.classList.toggle('tour-on', tourStep !== null);
  if (tourStep === null) return;
  const step = TOUR_STEPS[tourStep]!;
  const el = step.target ? app.querySelector<HTMLElement>(step.target) : null;
  el?.classList.add('tour-hl');
  // Keep the scroll pending until the target exists (the drives list appears only once the plan is ready).
  if (tourScroll && (el || !step.target)) { tourScroll = false; el?.scrollIntoView({ block: 'start' }); }
  if (tourFocus) { tourFocus = false; app.querySelector<HTMLElement>('[data-tour-act="next"]')?.focus({ preventScroll: true }); }
}

window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tourStep !== null) finishTour(); });

/** Any change re-plans after a short pause, so taps feel immediate and plans stay current. */
function updateInputs(next: PlanInputs): void {
  planInputs = next;
  saveInputs(planInputs);
  requestPlan();
  render();
}

function requestPlan(): void {
  if (checkDay(planInputs.date, prefs).status !== 'open') { planResult = null; planUpdating = false; return; }
  planUpdating = !!planResult;
  if (planTimer) clearTimeout(planTimer);
  planTimer = setTimeout(() => { planTimer = null; planPending = true; ensureReport(); }, 350);
}

function runPlanIfPending(): void {
  if (!planPending || !report) return;
  planPending = false;
  planId++;
  worker.postMessage({ type: 'plan', id: planId, inputs: planInputs, forceRidge: demoRidge });
}

requestPlan();
render();
if (tab === 'model' || tab === 'today') ensureReport();
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => idle.activity(), { passive: true });
// Lock when the app is put away (switching apps, screen off).
document.addEventListener('visibilitychange', () => { if (document.hidden && vaultKey) lockVault('Locked when the app was put away.'); });
// Some sandboxed hosts never answer IndexedDB requests: give up after 3 s.
Promise.race([openDb(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]).then(async (d) => { db = d; vault.meta = (await getMeta(d)) ?? null; vault.loaded = true; render(); })
  .catch(() => { vault.loaded = true; vault.error = 'This browser cannot store encrypted data (IndexedDB unavailable).'; render(); });
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1) as Tab;
  tab = (TABS as string[]).includes(h) ? h : 'today';
  if (tab === 'model' || tab === 'today') ensureReport();
  render(); window.scrollTo(0, 0);
});
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

requestPersistence().then(({ persisted }) => {
  persistText = persisted === true ? 'protected' : persisted === false ? 'may be cleared by browser' : 'unknown';
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD && !embedded) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* not allowed here */ });
}
