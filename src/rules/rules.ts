import raw from './rules.json';

export interface Rules {
  checked_on: string;
  source: { title: string; url: string; extent: string };
  close_season: { from: string; to: string; cite: string }; // MM-DD inclusive
  sunday_christmas_ban: { applies: boolean; cite: string };
  permission_required: { cite: string };
  stale_after_days: number;
}

export interface ShootPrefs {
  noShootSundays: boolean;
  noShootChristmas: boolean;
}

export const DEFAULT_PREFS: ShootPrefs = { noShootSundays: true, noShootChristmas: true };
export const RULES: Rules = raw as Rules;

export type DayStatus = 'open' | 'closed' | 'no-shoot';
export interface DayCheck { status: DayStatus; reasons: string[] }

/** ISO date (YYYY-MM-DD) handled as a calendar date. No time zones involved. */
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseISO(d: string): { y: number; m: number; day: number } {
  const m = ISO.exec(d);
  if (!m) throw new Error(`Invalid date: ${d}`);
  const y = +m[1]!, mo = +m[2]!, day = +m[3]!;
  const dt = new Date(Date.UTC(y, mo - 1, day));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== day) throw new Error(`Invalid date: ${d}`);
  return { y, m: mo, day };
}

export function weekday(d: string): number {
  const { y, m, day } = parseISO(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay(); // 0 = Sunday
}

/** Close season is a contiguous MM-DD range within one calendar year. */
export function inCloseSeason(d: string, rules: Rules = RULES): boolean {
  const { m, day } = parseISO(d);
  const md = `${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return md >= rules.close_season.from && md <= rules.close_season.to;
}

export function checkDay(d: string, prefs: ShootPrefs = DEFAULT_PREFS, rules: Rules = RULES): DayCheck {
  if (inCloseSeason(d, rules)) {
    return { status: 'closed', reasons: [`Close season for pheasant (${rules.close_season.cite})`] };
  }
  const { m, day } = parseISO(d);
  const isSunday = weekday(d) === 0;
  const isChristmas = m === 12 && day === 25;
  if ((isSunday || isChristmas) && rules.sunday_christmas_ban.applies) {
    return { status: 'closed', reasons: [`No shooting on Sundays or Christmas Day (${rules.sunday_christmas_ban.cite})`] };
  }
  const reasons: string[] = [];
  if (isSunday && prefs.noShootSundays) reasons.push('Shoot custom: no shooting on Sundays (legal in Scotland)');
  if (isChristmas && prefs.noShootChristmas) reasons.push('Shoot custom: no shooting on Christmas Day (legal in Scotland)');
  return reasons.length ? { status: 'no-shoot', reasons } : { status: 'open', reasons: [] };
}

/** Season label by opening year: 1 Oct 2026 – 1 Feb 2027 is season 2026. */
export function seasonOf(d: string): number {
  const { y, m } = parseISO(d);
  return m >= 10 ? y : y - 1;
}

export function seasonBounds(season: number): { first: string; last: string } {
  return { first: `${season}-10-01`, last: `${season + 1}-02-01` };
}

export function shootableDays(season: number, prefs: ShootPrefs = DEFAULT_PREFS, rules: Rules = RULES): string[] {
  const out: string[] = [];
  const { first, last } = seasonBounds(season);
  for (let t = Date.parse(first + 'T00:00:00Z'); t <= Date.parse(last + 'T00:00:00Z'); t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (checkDay(d, prefs, rules).status === 'open') out.push(d);
  }
  return out;
}

export function rulesAgeDays(today: string, rules: Rules = RULES): number {
  return Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(rules.checked_on + 'T00:00:00Z')) / 86_400_000);
}

export function rulesStale(today: string, rules: Rules = RULES): boolean {
  return rulesAgeDays(today, rules) > rules.stale_after_days;
}
