import './style.css';
import { detectPlatform, installHint } from './platform';
import { requestPersistence } from './storage';
import { calendarHTML, initialState, seasonMonths, todayISO, type CalState } from './calendar';
import { loadPrefs, savePrefs } from './prefs';

const app = document.querySelector<HTMLDivElement>('#app')!;
// ?today=YYYY-MM-DD lets tests and demos pin the date. Display only.
const pinned = new URLSearchParams(location.search).get('today');
const today = pinned && /^\d{4}-\d{2}-\d{2}$/.test(pinned) ? pinned : todayISO();
let prefs = loadPrefs();
let cal: CalState = initialState(today);
let persistText = 'checking…';

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function render(): void {
  const hint = installHint(detectPlatform(navigator.userAgent, navigator.maxTouchPoints), isStandalone());
  app.innerHTML = `
    <header class="bar"><h1>Drive Planner</h1><span id="net" class="pill"></span></header>
    <p class="notice" role="note">Not a safety tool. Planning aid only.</p>
    ${hint ? `<p class="warn" role="alert" data-testid="install-hint">${hint}</p>` : ''}
    <main>
      ${calendarHTML(cal, prefs, today)}
      <section class="card"><h2>Device</h2><p>Storage: <span data-testid="persist">${persistText}</span></p></section>
    </main>`;
  updateNet();
}

app.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-date],[data-act]');
  if (!t) return;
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

render();
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

requestPersistence().then(({ persisted }) => {
  persistText = persisted === true ? 'protected' : persisted === false ? 'may be cleared by browser' : 'unknown';
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js', { scope: './' });
}
