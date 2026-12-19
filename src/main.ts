import './style.css';
import { detectPlatform, installHint } from './platform';
import { requestPersistence } from './storage';
import { calendarHTML, initialState, seasonMonths, todayISO, type CalState } from './calendar';
import { loadPrefs, savePrefs } from './prefs';
import { HAS_SYNTHETIC, ROWS, dataHTML } from './data';
import { buildReport, modelHTML } from './modelView';

const app = document.querySelector<HTMLDivElement>('#app')!;
// ?today=YYYY-MM-DD lets tests and demos pin the date. Display only.
const pinned = new URLSearchParams(location.search).get('today');
const today = pinned && /^\d{4}-\d{2}-\d{2}$/.test(pinned) ? pinned : todayISO();
let prefs = loadPrefs();
let cal: CalState = initialState(today);
let persistText = 'checking…';
type Tab = 'calendar' | 'data' | 'model';
let tab: Tab = location.hash === '#data' ? 'data' : location.hash === '#model' ? 'model' : 'calendar';
let report: ReturnType<typeof buildReport> | null = null;
let dataSeason = Math.max(...ROWS.map((r) => r.season));

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function render(): void {
  const hint = installHint(detectPlatform(navigator.userAgent, navigator.maxTouchPoints), isStandalone());
  app.innerHTML = `
    <header class="bar"><h1>Drive Planner</h1><span id="net" class="pill"></span></header>
    ${HAS_SYNTHETIC ? '<p class="synth" role="status" data-testid="synthetic-banner">SYNTHETIC DATA: generated for testing, not real shoot records</p>' : ''}
    <p class="notice" role="note">Not a safety tool. Planning aid only.</p>
    ${hint ? `<p class="warn" role="alert" data-testid="install-hint">${hint}</p>` : ''}
    <nav class="tabs" aria-label="Sections">
      <button data-tab="calendar" aria-current="${tab === 'calendar' ? 'page' : 'false'}">Calendar</button>
      <button data-tab="data" aria-current="${tab === 'data' ? 'page' : 'false'}">Data</button>
      <button data-tab="model" aria-current="${tab === 'model' ? 'page' : 'false'}">Model</button>
    </nav>
    <main>
      ${tab === 'calendar' ? calendarHTML(cal, prefs, today) : tab === 'data' ? dataHTML(ROWS, dataSeason) : modelHTML(report)}
      <section class="card"><h2>Device</h2><p>Storage: <span data-testid="persist">${persistText}</span></p></section>
    </main>`;
  updateNet();
}

app.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-date],[data-act],[data-tab],[data-season]');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab as Tab; history.replaceState(null, '', tab === 'calendar' ? location.pathname + location.search : '#' + tab); }
  if (t.dataset.season) dataSeason = Number(t.dataset.season);
  if (tab === 'model') ensureReport();
  if (t.dataset.date) cal = { ...cal, selected: t.dataset.date };
  if (t.dataset.act === 'prev') cal = { ...cal, monthIdx: Math.max(0, cal.monthIdx - 1) };
  if (t.dataset.act === 'next') cal = { ...cal, monthIdx: Math.min(seasonMonths(cal.season).length - 1, cal.monthIdx + 1) };
  render();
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

// Fitting takes ~1 s on a laptop; defer so the screen paints first.
function ensureReport(): void {
  if (report) return;
  setTimeout(() => { report = buildReport(ROWS); render(); }, 30);
}

render();
if (tab === 'model') ensureReport();
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

requestPersistence().then(({ persisted }) => {
  persistText = persisted === true ? 'protected' : persisted === false ? 'may be cleared by browser' : 'unknown';
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js', { scope: './' });
}
