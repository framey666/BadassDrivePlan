import { describe, expect, it } from 'vitest';
import { approxP, fitShotRatio, plan, simulateBag, type Conditions, type DriveInput } from '../../src/plan/optimiser';
import type { Features, Model } from '../../src/model/types';

const C: Conditions = { date: '2027-01-09', season: 2026, wind_dir: 'SW', wind_strength: 'moderate', temp_c: 4, rain: 'light', beaters: 14 };
const SR = { a: 34, b: 66 }; // mean 0.34
const covers = ['kale', 'kale', 'kale', 'maize', 'maize', 'maize', 'woodland', 'woodland', 'woodland', 'woodland'] as const;
const drives = (rest: number[] = Array(10).fill(14)): DriveInput[] =>
  covers.map((cover, i) => ({ id: `D${i + 1}`, cover, released: 800, available: true, rest: rest[i]! }));

const flat: Model = { name: 'flat', predict: (x: Features) => ({ mu: 50 + 10 * +x.drive_id.slice(1), theta: 12 }) };
const timed: Model = {
  name: 'timed', timeAware: true,
  predict: (x: Features) => {
    const pm = x.start_time >= '12:00';
    const m = x.cover_type === 'woodland' ? (pm ? 1.5 : 1) : pm ? 1 : 1.5;
    return { mu: 100 * m, theta: 12 };
  },
};

describe('optimiser', () => {
  it('excludes drives rested under 7 days and unavailable drives', () => {
    const ds = drives([14, 5, 14, 14, 14, 14, 14, 14, 14, 14]);
    ds[3]!.available = false;
    const p = plan(ds, C, flat, SR, { target: 150, timeAware: false, sims: 2000 });
    const ids = p.placements.map((x) => x.drive.id);
    expect(ids).not.toContain('D2'); expect(ids).not.toContain('D4');
    expect(p.excluded.find((e) => e.drive.id === 'D2')!.reason).toMatch(/Rested 5 days/);
    expect(p.excluded.find((e) => e.drive.id === 'D4')!.reason).toMatch(/not available/);
  });
  it('with a high target, picks the drives with the highest expected flush', () => {
    const p = plan(drives(), C, flat, SR, { target: 200, timeAware: false, sims: 4000 });
    expect(p.placements.map((x) => x.drive.id).sort()).toEqual(['D10', 'D6', 'D7', 'D8', 'D9']);
  });
  it('baseline: usual drive order and says order does not matter', () => {
    const p = plan(drives(), C, flat, SR, { target: 150, timeAware: false, sims: 2000 });
    const nums = p.placements.map((x) => +x.drive.id.slice(1));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(p.orderMatters).toBe(false);
    expect(p.note).toMatch(/no measurable difference/);
  });
  it('time-aware: woodland after lunch, kale/maize in the morning, with reasons', () => {
    const p = plan(drives(), C, timed, SR, { target: 200, timeAware: true, sims: 4000 });
    const am = p.placements.slice(0, 3), pm = p.placements.slice(3);
    expect(am.every((x) => x.drive.cover !== 'woodland')).toBe(true);
    expect(pm.every((x) => x.drive.cover === 'woodland')).toBe(true);
    expect(pm[0]!.reasons[0]).toMatch(/woodland better after lunch \(\+50%\)/);
    expect(p.orderMatters).toBe(true);
  });
  it('lunch split respected: three morning slots, two afternoon', () => {
    const p = plan(drives(), C, timed, SR, { target: 150, timeAware: true, sims: 1000 });
    expect(p.placements.map((x) => x.time)).toEqual(['09:30', '10:20', '11:10', '13:00', '13:50']);
  });
  it('flags a short day when fewer than five drives are eligible', () => {
    const p = plan(drives([3, 3, 3, 3, 3, 3, 14, 14, 14, 3]), C, flat, SR, { target: 100, timeAware: false, sims: 1000 });
    expect(p.placements).toHaveLength(3); expect(p.shortOfDrives).toBe(true);
  });
  it('is deterministic', () => {
    const a = plan(drives(), C, flat, SR, { target: 150, timeAware: false, sims: 2000 });
    const b = plan(drives(), C, flat, SR, { target: 150, timeAware: false, sims: 2000 });
    expect(a.pTarget).toBe(b.pTarget);
  });
});

describe('bag probability', () => {
  it('normal approximation agrees with Monte Carlo', () => {
    const preds = [80, 100, 120, 90, 110].map((mu) => ({ mu, theta: 12 }));
    for (const target of [120, 170, 220]) {
      const mc = simulateBag(preds, SR, 40000, 3).filter((b) => b >= target).length / 40000;
      expect(Math.abs(approxP(preds, SR, target).p - mc)).toBeLessThan(0.04);
    }
  });
  it('fits the day-level shot ratio from history', () => {
    const days = Array.from({ length: 60 }, (_, i) => ({ flushed: 500, shot: 150 + (i % 7) * 5 }));
    const sr = fitShotRatio(days);
    const mean = days.reduce((a, d) => a + d.shot / d.flushed, 0) / days.length;
    expect(sr.a / (sr.a + sr.b)).toBeCloseTo(mean, 6);
  });
});

describe('hold back', () => {
  it('is off by default and changes nothing', () => {
    const a = plan(drives(), C, flat, SR, { target: 120, timeAware: false, sims: 2000 });
    expect(a.holdBack).toBe('off');
  });
  it('on an easy day, uses weaker drives and marks strong ones held back', () => {
    const max = plan(drives(), C, flat, SR, { target: 120, timeAware: false, sims: 4000 });
    const hb = plan(drives(), C, flat, SR, { target: 120, timeAware: false, sims: 4000, holdBack: { minP: 0.8 } });
    expect(hb.holdBack).toBe('applied');
    expect(hb.pTarget).toBeGreaterThanOrEqual(0.8);
    expect(hb.expectedFlush).toBeLessThan(max.expectedFlush);
    expect(hb.placements.map((x) => x.drive.id)).not.toContain('D10');
    expect(hb.excluded.find((e) => e.drive.id === 'D10')!.reason).toMatch(/Held back/);
  });
  it('falls back to the best chance when the level cannot be met', () => {
    const hb = plan(drives(), C, flat, SR, { target: 400, timeAware: false, sims: 2000, holdBack: { minP: 0.8 } });
    const max = plan(drives(), C, flat, SR, { target: 400, timeAware: false, sims: 2000 });
    expect(hb.holdBack).toBe('not-possible');
    expect(hb.pTarget).toBe(max.pTarget);
  });
});
