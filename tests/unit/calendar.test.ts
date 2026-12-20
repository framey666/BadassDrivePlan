import { describe, expect, it } from 'vitest';
import { calendarHTML, displaySeason, fmt, initialState, monthHTML } from '../../src/calendar';
import { loadPrefs } from '../../src/prefs';
import { DEFAULT_PREFS } from '../../src/rules/rules';

describe('calendar', () => {
  it('shows next season during close season', () => {
    expect(displaySeason('2027-06-01')).toBe(2027);
    expect(displaySeason('2027-02-10')).toBe(2026);
  });
  it('opens on the current month in season', () => expect(initialState('2026-12-19')).toEqual({ season: 2026, monthIdx: 2 }));
  it('February shows only the 1st as open', () => {
    const html = monthHTML(2027, 2, { noShootSundays: false, noShootChristmas: false }, '2026-12-19');
    expect(html.match(/class="cell open/g)).toHaveLength(1);
  });
  it('marks Christmas 2026 no-shoot by default', () => {
    expect(monthHTML(2026, 12, DEFAULT_PREFS, '2026-12-19')).toMatch(/class="cell no-shoot" data-date="2026-12-25"/);
  });
  it('shows stale warning after a year', () => {
    expect(calendarHTML({ season: 2027, monthIdx: 0 }, DEFAULT_PREFS, '2028-01-01')).toMatch(/Out of date/);
  });
  it('formats dates in UK style', () => expect(fmt('2027-02-01')).toBe('Mon 1 Feb 2027'));
});

describe('prefs', () => {
  it('falls back to defaults on garbage', () => expect(loadPrefs({ getItem: () => '{bad' })).toEqual(DEFAULT_PREFS));
  it('ignores wrong types', () => expect(loadPrefs({ getItem: () => '{"noShootSundays":"no"}' }).noShootSundays).toBe(true));
});
