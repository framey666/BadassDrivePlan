import './style.css';
import { detectPlatform, installHint } from './platform';
import { requestPersistence } from './storage';

const app = document.querySelector<HTMLDivElement>('#app')!;

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function render(): void {
  const hint = installHint(detectPlatform(navigator.userAgent, navigator.maxTouchPoints), isStandalone());
  app.innerHTML = `
    <header class="bar">
      <h1>Drive Planner</h1>
      <span id="net" class="pill"></span>
    </header>
    <p class="notice" role="note">Not a safety tool. Planning aid only.</p>
    ${hint ? `<p class="warn" role="alert" data-testid="install-hint">${hint}</p>` : ''}
    <main>
      <section class="card">
        <h2>Today</h2>
        <p class="muted">Planner arrives in a later increment.</p>
      </section>
      <section class="card">
        <h2>Device</h2>
        <p>Storage: <span id="persist" data-testid="persist">checking…</span></p>
      </section>
    </main>`;
  updateNet();
}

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
  const el = document.getElementById('persist');
  if (el) el.textContent = persisted === true ? 'protected' : persisted === false ? 'may be cleared by browser' : 'unknown';
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js', { scope: './' });
}
