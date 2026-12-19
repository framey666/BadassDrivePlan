import { isEmbedded, safeStorage } from './safeStorage';
import './style.css';
import { detectPlatform, installHint } from './platform';
import { requestPersistence } from './storage';
import { calendarHTML, initialState, seasonMonths, todayISO, type CalState } from './calendar';
import { loadPrefs, savePrefs } from './prefs';
import { HAS_SYNTHETIC, ROWS, dataHTML } from './data';
import { modelHTML } from './modelView';
import type { ReportSummary } from './model/summary';
import { inputsHTML, loadInputs, planHTML, readForm, saveInputs } from './planView';
import type { Plan } from './plan/optimiser';
import { driveCatalogue } from './planView';
import { vaultHTML, type VaultState } from './vaultView';
import { EMPTY_LOCATION, WrongPassphrase, createVault, open, passphraseProblem, seal, strengthHint, unlockVault, type DriveLocation } from './crypto/vault';
import { allSealed, getMeta, openDb, putMeta, putSealed, replaceAll } from './crypto/store';
import { makeBackup, verifyBackup } from './crypto/backup';
import { IdleLock } from './crypto/lock';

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
  if (m.type === 'report') { report = m.report!; timings.report = m.ms; runPlanIfPending(); render(); }
  else if (m.type === 'plan' && m.id === planId) {
    planResult = m.plan!; timings.plan = m.ms; render();
    document.querySelector('[data-testid="plan-kpis"]')?.scrollIntoView({ block: 'start' });
  } else if (m.type === 'error') { workerError = m.message ?? 'Model error'; render(); }
};
let dataSeason = Math.max(...ROWS.map((r) => r.season));

// ---- Location vault. The key lives only in this closure variable. ----
let vaultKey: CryptoKey | null = null;
let db: IDBDatabase | null = null;
const vault: VaultState = { loaded: false, meta: null, unlocked: false, locations: {}, message: '', error: '', unlockMs: null, busy: false, lastBackup: safeStorage.getItem('dp.lastBackup'), today };
const idle = new IdleLock(5 * 60_000, () => lockVault('Locked after 5 minutes idle.'));
const DRIVES = driveCatalogue(ROWS);

function lockVault(message = 'Locked.'): void {
  vaultKey = null;
  vault.unlocked = false; vault.locations = {}; vault.unlockMs = null;
  vault.message = message; vault.error = '';
  idle.disarm();
  render();
}

async function loadLocations(key: CryptoKey): Promise<Record<string, DriveLocation>> {
  const sealed = await allSealed(db!);
  const out: Record<string, DriveLocation> = {};
  for (const [id, s] of Object.entries(sealed)) out[id] = { ...EMPTY_LOCATION, ...(await open<DriveLocation>(key, id, s)) };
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
    <header class="bar"><h1>Drive Planner</h1><span id="net" class="pill"></span></header>
    ${demoRidge ? '<p class="synth demo" data-testid="demo-banner">DEMO ONLY: forcing the ridge model, which failed its held-out test</p>' : ''}
    ${HAS_SYNTHETIC ? '<p class="synth" role="status" data-testid="synthetic-banner">SYNTHETIC DATA: generated for testing, not real shoot records</p>' : ''}
    <p class="notice" role="note">Not a safety tool. Planning aid only.</p>
    ${hint ? `<p class="warn" role="alert" data-testid="install-hint">${hint}</p>` : ''}
    ${embedded ? '<p class="notice" data-testid="preview-note">Preview inside Claude: offline use, home-screen install and backup download are switched off here, and saved data may not persist.</p>' : ''}
    <nav class="tabs" aria-label="Sections">
      ${TABS.map((t) => `<button data-tab="${t}" aria-current="${tab === t ? 'page' : 'false'}">${t[0]!.toUpperCase() + t.slice(1)}</button>`).join('')}
    </nav>
    <main>
      ${tab === 'today' ? planHTML(planInputs, prefs, report, planResult, demoRidge, names()) + inputsHTML(planInputs, ROWS) : tab === 'drives' ? vaultHTML(vault, DRIVES) : tab === 'calendar' ? calendarHTML(cal, prefs, today) : tab === 'data' ? dataHTML(ROWS, dataSeason) : modelHTML(report)}
      ${workerError ? `<p class="fail" role="alert">${workerError}</p>` : ''}
      <section class="card"><h2>Device</h2><p>Storage: <span data-testid="persist">${persistText}</span></p>
      ${timings.report !== undefined ? `<p class="muted small" data-testid="timings">Model fit ${(timings.report / 1000).toFixed(1)} s${timings.plan !== undefined ? `, last plan ${(timings.plan / 1000).toFixed(1)} s` : ''} (${inThread ? 'on this screen: background worker not allowed here' : 'background'}).</p>` : ''}</section>
    </main>`;
  updateNet();
}

app.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-date],[data-act],[data-tab],[data-season]');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab as Tab; history.replaceState(null, '', tab === 'today' ? location.pathname + location.search : '#' + tab); }
  if (t.dataset.season) dataSeason = Number(t.dataset.season);
  if (t.dataset.act?.startsWith('vault-')) { void vaultAction(t.dataset.act, t); return; }
  if (t.dataset.act === 'plan') {
    const form = document.getElementById('plan-form') as HTMLFormElement | null;
    if (form) { planInputs = readForm(form, planInputs); saveInputs(planInputs); planResult = null; planPending = true; }
  }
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

function runPlanIfPending(): void {
  if (!planPending || !report) return;
  planPending = false;
  planId++;
  worker.postMessage({ type: 'plan', id: planId, inputs: planInputs, forceRidge: demoRidge });
}

render();
if (tab === 'model' || tab === 'today') ensureReport();
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => idle.activity(), { passive: true });
// Lock when the app is put away (switching apps, screen off).
document.addEventListener('visibilitychange', () => { if (document.hidden && vaultKey) lockVault('Locked when the app was put away.'); });
// Some sandboxed hosts never answer IndexedDB requests: give up after 3 s.
Promise.race([openDb(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]).then(async (d) => { db = d; vault.meta = (await getMeta(d)) ?? null; vault.loaded = true; render(); })
  .catch(() => { vault.loaded = true; vault.error = 'This browser cannot store encrypted data (IndexedDB unavailable).'; render(); });
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

requestPersistence().then(({ persisted }) => {
  persistText = persisted === true ? 'protected' : persisted === false ? 'may be cleared by browser' : 'unknown';
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD && !embedded) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* not allowed here */ });
}
