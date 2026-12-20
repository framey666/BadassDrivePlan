import { describe, expect, it } from 'vitest';
import { RULES, checkDay, inCloseSeason, parseISO, rulesStale, seasonOf, shootableDays, weekday, type Rules } from '../../src/rules/rules';

const NONE = { noShootSundays: false, noShootChristmas: false };

describe('season boundaries (WCA 1981 s.2(4)(ba), Scotland)', () => {
  it.each([
    ['2026-09-30', 'closed'], ['2026-10-01', 'open'],
    ['2027-02-01', 'open'], ['2027-02-02', 'closed'],
    ['2027-06-15', 'closed'],
  ])('%s is %s', (d, s) => expect(checkDay(d, NONE).status).toBe(s));

  it('handles leap-year 29 Feb as closed', () => expect(inCloseSeason('2028-02-29')).toBe(true));
});

describe('Sundays and Christmas Day', () => {
  it('Sunday is legal for pheasant in Scotland', () => {
    expect(weekday('2026-10-04')).toBe(0);
    expect(checkDay('2026-10-04', NONE).status).toBe('open');
  });
  it('Sunday is no-shoot by shoot custom by default', () => {
    const r = checkDay('2026-10-04');
    expect(r.status).toBe('no-shoot');
    expect(r.reasons[0]).toMatch(/custom.*legal in Scotland/);
  });
  it('Christmas Day legal but no-shoot by default', () => {
    expect(checkDay('2026-12-25', NONE).status).toBe('open');
    expect(checkDay('2026-12-25').status).toBe('no-shoot');
  });
  it('respects a ban if the rules file ever sets one', () => {
    const banned: Rules = { ...RULES, sunday_christmas_ban: { applies: true, cite: 'test' } };
    expect(checkDay('2026-10-04', NONE, banned).status).toBe('closed');
  });
  it('close season trumps everything', () => expect(checkDay('2027-09-05').reasons[0]).toMatch(/s\.2\(4\)\(ba\)/));
});

describe('season helpers', () => {
  it('labels seasons by opening year', () => {
    expect(seasonOf('2026-12-19')).toBe(2026);
    expect(seasonOf('2027-01-20')).toBe(2026);
  });
  it('counts shootable days 2026/27 (124 days, 18 Sundays, Christmas on Friday)', () => {
    expect(shootableDays(2026, NONE)).toHaveLength(124);
    expect(shootableDays(2026)).toHaveLength(124 - 18 - 1);
  });
  it('rejects malformed and impossible dates', () => {
    expect(() => parseISO('2026-02-30')).toThrow();
    expect(() => parseISO('19/12/2026')).toThrow();
  });
});

describe('rules freshness', () => {
  it('fresh now, stale after 365 days', () => {
    expect(rulesStale('2026-12-19')).toBe(false);
    expect(rulesStale('2027-12-20')).toBe(true);
  });
  it('cites the primary source', () => expect(RULES.source.url).toMatch(/^https:\/\/www\.legislation\.gov\.uk\//));
});
