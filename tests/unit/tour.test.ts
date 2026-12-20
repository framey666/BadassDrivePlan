import { describe, expect, it } from 'vitest';
import { HELP, helpHTML } from '../../src/help';
import { TOUR_STEPS, clampStep, isLast, tourHTML } from '../../src/tour';

describe('tour content', () => {
  it('every step has a title and short plain text', () => {
    for (const s of TOUR_STEPS) {
      expect(s.title.length).toBeGreaterThan(2);
      expect(s.text.length).toBeGreaterThan(20);
      expect(s.text.length).toBeLessThan(260); // fits a phone sheet without scrolling
    }
  });
  it('avoids statistical jargon a new captain would not know', () => {
    const all = TOUR_STEPS.map((s) => s.title + ' ' + s.text).concat(Object.values(HELP).map((h) => h.text)).join(' ').toLowerCase();
    for (const w of ['confidence interval', 'bootstrap', 'negative binomial', 'log score', 'ridge', 'p-value', 'regression']) expect(all).not.toContain(w);
  });
  it('first and last steps frame the tour, targets are selectors', () => {
    expect(TOUR_STEPS[0]!.title).toMatch(/practice/i);
    expect(TOUR_STEPS.at(-1)!.target).toBeNull();
    for (const s of TOUR_STEPS) if (s.target) expect(s.target).toMatch(/^\[data-testid="[a-z-]+"\]$|^\.tabs \[data-tab="[a-z]+"\]$/);
  });
  it('navigation helpers stay in range', () => {
    expect(clampStep(-3)).toBe(0); expect(clampStep(99)).toBe(TOUR_STEPS.length - 1);
    expect(isLast(TOUR_STEPS.length - 1)).toBe(true); expect(isLast(0)).toBe(false);
  });
  it('renders progress, and Back only after the first step', () => {
    expect(tourHTML(0)).not.toContain('data-tour-act="back"');
    expect(tourHTML(2)).toContain('data-tour-act="back"');
    expect(tourHTML(0)).toContain(`1 of ${TOUR_STEPS.length}`);
    expect(tourHTML(TOUR_STEPS.length - 1)).toContain('>Done<');
  });
});

describe('help', () => {
  it('shows the explanation only when open, and exposes state to assistive tech', () => {
    expect(helpHTML('answer', new Set())).toContain('aria-expanded="false"');
    expect(helpHTML('answer', new Set())).not.toContain('helptext');
    const open = helpHTML('answer', new Set(['answer']));
    expect(open).toContain('aria-expanded="true"'); expect(open).toContain(HELP.answer!.text);
  });
});
