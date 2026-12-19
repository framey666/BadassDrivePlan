import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRUTH, beaterEffect, coverEffect, generate, restEffect, trueMean, windEffect, type DriveDef } from '../../src/synth/generate';
import { checkDay, weekday } from '../../src/rules/rules';

const ds = generate();
const { rows } = ds;

describe('synthetic dataset structure', () => {
  it('has 3 seasons × 20 days × 5 drives', () => {
    expect(rows).toHaveLength(300);
    for (const s of TRUTH.seasons) {
      const sr = rows.filter((r) => r.season === s);
      expect(sr).toHaveLength(100);
      expect(new Set(sr.map((r) => r.date)).size).toBe(20);
    }
  });
  it('labels every row synthetic', () => expect(rows.every((r) => r.is_synthetic === true)).toBe(true));
  it('uses only legal Monday–Saturday days', () => {
    for (const r of rows) {
      expect(checkDay(r.date, { noShootSundays: false, noShootChristmas: false }).status).toBe('open');
      expect(weekday(r.date)).not.toBe(0);
      expect(r.date.slice(5)).not.toBe('12-25');
    }
  });
  it('never shoots a drive twice in a day', () => {
    const keys = rows.map((r) => r.date + r.drive_id);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('days_since_last_shot matches the dates', () => {
    const last: Record<string, string> = {};
    for (const r of rows) {
      const prev = last[r.season + r.drive_id] ?? `${r.season}-09-01`;
      expect(r.days_since_last_shot).toBe(Math.round((Date.parse(r.date) - Date.parse(prev)) / 86_400_000));
      last[r.season + r.drive_id] = r.date;
    }
  });
  it('keeps ranges in spec', () => {
    for (const r of rows) {
      expect(r.beaters).toBeGreaterThanOrEqual(8); expect(r.beaters).toBeLessThanOrEqual(20);
      expect(r.birds_shot).toBeLessThanOrEqual(r.birds_flushed);
    }
    for (const d of ds.drives) { expect(d.baseRelease).toBeGreaterThanOrEqual(400); expect(d.baseRelease).toBeLessThanOrEqual(1200); }
  });
  it('season 3 releases are about 10% lower', () => {
    const tot = (s: number) => Object.values(ds.releases[s]!).reduce((a, b) => a + b, 0);
    const ratio = tot(2025) / ((tot(2023) + tot(2024)) / 2);
    expect(ratio).toBeGreaterThan(0.85); expect(ratio).toBeLessThan(0.95);
  });
  it('realised Oct → Jan decline is about 30%', () => {
    const rate = (m: string) => { const x = rows.filter((r) => r.date.slice(5, 7) === m); return x.reduce((a, r) => a + r.birds_flushed / r.released, 0) / x.length; };
    const drop = 1 - rate('01') / rate('10');
    expect(drop).toBeGreaterThan(0.2); expect(drop).toBeLessThan(0.4);
  });
  it('is reproducible and matches the committed files', () => {
    expect(generate()).toEqual(ds);
    const file = JSON.parse(readFileSync('synthetic/seasons.json', 'utf8'));
    expect(file.synthetic).toBe(true);
    expect(file.rows).toEqual(rows);
  });
});

describe('hidden effects match truth table', () => {
  it('wind: +20% favoured, −15% opposite, none when calm', () => {
    expect(windEffect(5, 5, 'moderate')).toBe(1.2);
    expect(windEffect(5, 1, 'strong')).toBe(0.85);
    expect(windEffect(5, 6, 'strong')).toBe(1);
    expect(windEffect(5, 5, 'calm')).toBe(1);
  });
  it('rest: about −25% under a week, saturates by 21 days', () => {
    expect(restEffect(3)).toBeCloseTo(0.74, 2);
    expect(restEffect(21)).toBeGreaterThan(0.97);
  });
  it('cover: kale strong early, woodland strong late', () => {
    expect(coverEffect('kale', 0)).toBeGreaterThan(coverEffect('woodland', 0));
    expect(coverEffect('woodland', 1)).toBeGreaterThan(coverEffect('kale', 1));
  });
  it('beaters: diminishing returns above 12', () => {
    expect(beaterEffect(12)).toBeCloseTo(1, 6);
    expect(beaterEffect(20) - beaterEffect(16)).toBeLessThan(beaterEffect(12) - beaterEffect(8));
  });
  it('temperature has no effect (decoy)', () => {
    const d: DriveDef = { id: 'X', cover: 'kale', favoured: 0, catchability: 1, baseRelease: 800 };
    const c = { wind: 0, strength: 'moderate' as const, rain: 'none' as const, rest: 14, cumShot: 0, released: 800, progress: 0.5, beaters: 12 };
    expect(trueMean(d, { ...c, temp: -5 })).toBe(trueMean(d, { ...c, temp: 20 }));
  });
});
