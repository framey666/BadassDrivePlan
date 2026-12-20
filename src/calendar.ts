import { RULES, checkDay, parseISO, rulesAgeDays, rulesStale, seasonBounds, seasonOf, shootableDays, type ShootPrefs } from './rules/rules';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function todayISO(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Season months in order: Oct, Nov, Dec, Jan, Feb as [year, month]. */
export function seasonMonths(season: number): Array<[number, number]> {
  return [[season, 10], [season, 11], [season, 12], [season + 1, 1], [season + 1, 2]];
}

/** Season to show: current one if in season, otherwise the next to open. */
export function displaySeason(today: string): number {
  const { m } = parseISO(today);
  const s = seasonOf(today);
  return m >= 3 && m <= 9 ? s + 1 : s;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function monthHTML(y: number, m: number, prefs: ShootPrefs, today: string, selected?: string): string {
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first
  const cells: string[] = Array.from({ length: lead }, () => '<span class="cell pad"></span>');
  for (let d = 1; d <= days; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const { status } = checkDay(iso, prefs);
    const cls = ['cell', status, iso === today ? 'today' : '', iso === selected ? 'sel' : ''].join(' ').trim();
    const label = `${d} ${LONG[m - 1]} ${y}: ${status === 'open' ? 'shooting day' : status === 'closed' ? 'close season' : 'no-shoot day'}`;
    cells.push(`<button class="${cls}" data-date="${iso}" aria-label="${label}">${d}</button>`);
  }
  return `<div class="month"><div class="dow">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div><div class="grid">${cells.join('')}</div></div>`;
}

export interface CalState { season: number; monthIdx: number; selected?: string }

export function calendarHTML(state: CalState, prefs: ShootPrefs, today: string): string {
  const months = seasonMonths(state.season);
  const [y, m] = months[state.monthIdx]!;
  const { first, last } = seasonBounds(state.season);
  const open = shootableDays(state.season, prefs).length;
  const sel = state.selected ? checkDay(state.selected, prefs) : null;
  const stale = rulesStale(today);
  const selText = sel && state.selected
    ? `<p data-testid="day-detail"><strong>${esc(fmt(state.selected))}</strong>: ${sel.status === 'open' ? 'Shooting day.' : esc(sel.reasons.join('; '))}</p>`
    : '<p class="muted" data-testid="day-detail">Tap a day for details.</p>';
  return `
  <section class="card" aria-labelledby="cal-h">
    <div class="calhead">
      <button class="nav" data-act="prev" aria-label="Previous month" ${state.monthIdx === 0 ? 'disabled' : ''}>‹</button>
      <h2 id="cal-h">${LONG[m - 1]} ${y}</h2>
      <button class="nav" data-act="next" aria-label="Next month" ${state.monthIdx === months.length - 1 ? 'disabled' : ''}>›</button>
    </div>
    ${monthHTML(y, m, prefs, today, state.selected)}
    <div class="legend"><span class="key open"></span>Shooting <span class="key no-shoot"></span>No-shoot <span class="key closed"></span>Closed</div>
    ${selText}
    <p class="muted">Season ${state.season}/${String(state.season + 1).slice(2)}: ${fmt(first)} – ${fmt(last)}. ${open} shooting days with current settings.</p>
  </section>
  <section class="card">
    <h2>Shoot custom</h2>
    <label class="toggle"><input type="checkbox" data-pref="noShootSundays" ${prefs.noShootSundays ? 'checked' : ''}/> No shooting on Sundays</label>
    <label class="toggle"><input type="checkbox" data-pref="noShootChristmas" ${prefs.noShootChristmas ? 'checked' : ''}/> No shooting on Christmas Day</label>
    <p class="muted small">Both are legal for pheasant in Scotland. These are local choices.</p>
  </section>
  <section class="card" data-testid="rules-card">
    <h2>Legal basis</h2>
    <p class="small">${esc(RULES.source.title)}, ${esc(RULES.close_season.cite)} (close season 2 Feb – 30 Sep) and ${esc(RULES.sunday_christmas_ban.cite)}. You need a legal right or permission to shoot (${esc(RULES.permission_required.cite)}).</p>
    <p class="small ${stale ? 'warn-text' : 'muted'}" data-testid="rules-age">Checked ${fmt(RULES.checked_on)} (${rulesAgeDays(today)} days ago)${stale ? '. Out of date: re-check the source before relying on it.' : '.'}</p>
    <p class="small muted">Source: ${esc(RULES.source.url)}</p>
  </section>`;
}

export function fmt(iso: string): string {
  const { y, m, day } = parseISO(iso);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  return `${wd} ${day} ${MONTHS[m - 1]} ${y}`;
}

export function initialState(today: string): CalState {
  const season = displaySeason(today);
  const idx = seasonMonths(season).findIndex(([y, m]) => { const t = parseISO(today); return t.y === y && t.m === m; });
  return { season, monthIdx: idx >= 0 ? idx : 0 };
}
