import { describe, expect, it } from 'vitest';
import { HAS_SYNTHETIC, ROWS, dataHTML, driveSummaries, seasonSummaries } from '../../src/data';

describe('data summaries', () => {
  it('flags synthetic data', () => expect(HAS_SYNTHETIC).toBe(true));
  it('summarises three seasons consistently', () => {
    const ss = seasonSummaries(ROWS);
    expect(ss.map((s) => s.season)).toEqual([2023, 2024, 2025]);
    expect(ss.every((s) => s.days === 20 && s.driveDays === 100)).toBe(true);
    expect(ss.reduce((a, s) => a + s.flushed, 0)).toBe(ROWS.reduce((a, r) => a + r.birds_flushed, 0));
  });
  it('drive table sums to season drive-days', () => {
    const d = driveSummaries(ROWS, 2025);
    expect(d).toHaveLength(10);
    expect(d.reduce((a, x) => a + x.times, 0)).toBe(100);
    expect(d[9]!.drive).toBe('D10');
  });
  it('marks latest season as test set', () => expect(dataHTML(ROWS, 2025)).toMatch(/25\/26 <span class="tag">test/));
});
