import { checkDay, seasonBounds, weekday } from '../rules/rules';
import { binomial, mulberry32, negBin, normal, randInt, type Rng } from './rng';

export const WIND = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type WindDir = (typeof WIND)[number];
export type Cover = 'kale' | 'maize' | 'woodland';
export type Rain = 'none' | 'light' | 'heavy';
export type Strength = 'calm' | 'moderate' | 'strong';

export interface Row {
  season: number;
  drive_id: string;
  date: string;
  start_time: string;
  wind_dir: WindDir;
  wind_strength: Strength;
  temp_c: number;
  rain: Rain;
  cover_type: Cover;
  days_since_last_shot: number;
  beaters: number;
  released: number;
  birds_flushed: number;
  birds_shot: number;
  is_synthetic: true;
}

/** Hidden truth. Every effect the generator uses is written here and nowhere else. */
export const TRUTH = {
  seed: 20261219,
  seasons: [2023, 2024, 2025],
  drives: 10,
  drives_per_day: 5,
  days_per_season: 20,
  base_rate: 0.15, // expected flush as a fraction of released, all effects neutral
  drive_catchability_sd: 0.2, // log-scale, fixed per drive
  wind: { favoured: 1.2, opposite: 0.85, applies_when: 'wind_strength != calm' },
  rest: { formula: '1 - 0.40 * exp(-days/7)', depth: 0.4, scale_days: 7, first_use: 'days counted from 1 Sep release' },
  depletion: { formula: 'exp(-k * cumulative_shot / released)', k: 1.0 },
  rain: { none: 1, light: 1, heavy: 0.85 },
  cover_by_progress: {
    note: 'progress p = days since 1 Oct / 123',
    kale: [1.15, -0.3], maize: [1.15, -0.3], woodland: [0.9, 0.25], // multiplier = a + b*p
  },
  beaters: { formula: '(1 - exp(-b/6)) / (1 - exp(-2))', scale: 6 },
  temperature: { effect: 0, note: 'decoy: no true effect' },
  time_of_day: { morning_slots: [1, 2, 3], kale_maize_morning: 1.1, woodland_afternoon: 1.15, note: 'amendment 1' },
  dispersion_theta: 12, // NB size; Var = mu + mu^2/theta
  shot_ratio: { mean: 0.35, sd: 0.04, note: 'per day, team quality' },
  season3_release_factor: 0.9,
} as const;

export interface DriveDef { id: string; cover: Cover; favoured: number; catchability: number; baseRelease: number }

export interface Ctx {
  wind: number; strength: Strength; rain: Rain; temp: number;
  rest: number; cumShot: number; released: number; progress: number; beaters: number;
  afternoon: boolean;
}

export const restEffect = (d: number) => 1 - TRUTH.rest.depth * Math.exp(-d / TRUTH.rest.scale_days);
export const beaterEffect = (b: number) => (1 - Math.exp(-b / TRUTH.beaters.scale)) / (1 - Math.exp(-2));
export function windEffect(favoured: number, wind: number, strength: Strength): number {
  if (strength === 'calm') return 1;
  const diff = Math.min((wind - favoured + 8) % 8, (favoured - wind + 8) % 8);
  return diff === 0 ? TRUTH.wind.favoured : diff === 4 ? TRUTH.wind.opposite : 1;
}
export function coverEffect(cover: Cover, p: number): number {
  const [a, b] = TRUTH.cover_by_progress[cover];
  return a + b * p;
}

export function timeEffect(cover: Cover, afternoon: boolean): number {
  if (afternoon) return cover === 'woodland' ? TRUTH.time_of_day.woodland_afternoon : 1;
  return cover === 'woodland' ? 1 : TRUTH.time_of_day.kale_maize_morning;
}

/** True expected flush. Temperature is accepted and deliberately ignored. */
export function trueMean(d: DriveDef, c: Ctx): number {
  return c.released * TRUTH.base_rate * d.catchability
    * windEffect(d.favoured, c.wind, c.strength)
    * restEffect(c.rest)
    * Math.exp(-TRUTH.depletion.k * c.cumShot / c.released)
    * TRUTH.rain[c.rain]
    * coverEffect(d.cover, c.progress)
    * beaterEffect(c.beaters)
    * timeEffect(d.cover, c.afternoon);
}

export function makeDrives(r: Rng): DriveDef[] {
  const covers: Cover[] = ['kale', 'kale', 'kale', 'maize', 'maize', 'maize', 'woodland', 'woodland', 'woodland', 'woodland'];
  return covers.map((cover, i) => ({
    id: `D${i + 1}`,
    cover,
    favoured: randInt(r, 0, 7),
    catchability: Math.exp(TRUTH.drive_catchability_sd * normal(r)),
    baseRelease: 50 * randInt(r, 8, 24), // 400..1200 in 50s
  }));
}

const DAY = 86_400_000;
const toT = (d: string) => Date.parse(d + 'T00:00:00Z');
const toISO = (t: number) => new Date(t).toISOString().slice(0, 10);
const PREFS = { noShootSundays: true, noShootChristmas: true };

/** One shoot day per equal window across the season, Monday–Saturday legal days only. */
export function pickShootDays(r: Rng, season: number, n: number): string[] {
  const { first, last } = seasonBounds(season);
  const t0 = toT(first), span = (toT(last) - t0) / DAY + 1;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const lo = Math.floor((i * span) / n), hi = Math.floor(((i + 1) * span) / n) - 1;
    const options: string[] = [];
    for (let k = lo; k <= hi; k++) {
      const d = toISO(t0 + k * DAY);
      if (checkDay(d, PREFS).status === 'open' && weekday(d) !== 0) options.push(d);
    }
    out.push(options[Math.floor(r() * options.length)]!);
  }
  return out;
}

function weather(r: Rng, progress: number) {
  // Prevailing south-westerlies.
  const weights = [0.06, 0.05, 0.07, 0.1, 0.14, 0.26, 0.2, 0.12];
  let u = r(), wind = 0;
  while (wind < 7 && (u -= weights[wind]!) > 0) wind++;
  const s = r();
  const strength: Strength = s < 0.2 ? 'calm' : s < 0.75 ? 'moderate' : 'strong';
  const q = r();
  const rain: Rain = q < 0.55 ? 'none' : q < 0.85 ? 'light' : 'heavy';
  const temp = Math.round((11 - 8 * progress + 3 * normal(r)) * 10) / 10;
  return { wind, strength, rain, temp };
}

function clockAfter(start: string, mins: number): string {
  const [h, m] = start.split(':').map(Number) as [number, number];
  const t = h * 60 + m + mins;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export interface Dataset { rows: Row[]; drives: DriveDef[]; releases: Record<number, Record<string, number>> }

export function generate(seed: number = TRUTH.seed, seasons: readonly number[] = TRUTH.seasons): Dataset {
  const r = mulberry32(seed);
  const drives = makeDrives(r);
  const rows: Row[] = [];
  const releases: Record<number, Record<string, number>> = {};

  seasons.forEach((season, si) => {
    // The final season gets the release cut (season 3 in the standard set).
    const factor = si === seasons.length - 1 && seasons.length > 1 ? TRUTH.season3_release_factor : 1;
    const rel: Record<string, number> = {};
    for (const d of drives) rel[d.id] = Math.round(d.baseRelease * (1 + 0.05 * normal(r)) * factor);
    releases[season] = rel;

    const lastShot: Record<string, number> = {};
    const cumShot: Record<string, number> = {};
    const release = toT(`${season}-09-01`), open = toT(`${season}-10-01`);
    for (const d of drives) { lastShot[d.id] = release; cumShot[d.id] = 0; }

    for (const date of pickShootDays(r, season, TRUTH.days_per_season)) {
      const t = toT(date);
      const progress = (t - open) / DAY / 123;
      const w = weather(r, progress);
      const beaters = randInt(r, 8, 20);
      const shotRatio = Math.min(0.6, Math.max(0.15, TRUTH.shot_ratio.mean + TRUTH.shot_ratio.sd * normal(r)));
      // Keeper's choice: favour rested drives, with noise, so rest varies.
      const chosen = [...drives]
        .map((d) => ({ d, score: (t - lastShot[d.id]!) / DAY + 12 * r() }))
        .sort((a, b) => b.score - a.score)
        .slice(0, TRUTH.drives_per_day)
        .map((x) => x.d)
        .sort(() => r() - 0.5);
      chosen.forEach((d, i) => {
        const rest = Math.round((t - lastShot[d.id]!) / DAY);
        const released = rel[d.id]!;
        const mu = trueMean(d, { ...w, rest, cumShot: cumShot[d.id]!, released, progress, beaters, afternoon: i >= 3 });
        const flushed = negBin(r, mu, TRUTH.dispersion_theta);
        const shot = binomial(r, flushed, shotRatio);
        rows.push({
          season, drive_id: d.id, date,
          start_time: clockAfter('09:30', i * 50 + (i >= 3 ? 60 : 0)),
          wind_dir: WIND[w.wind]!, wind_strength: w.strength, temp_c: w.temp, rain: w.rain,
          cover_type: d.cover, days_since_last_shot: rest, beaters, released,
          birds_flushed: flushed, birds_shot: shot, is_synthetic: true,
        });
        lastShot[d.id] = t;
        cumShot[d.id]! += shot;
      });
    }
  });
  return { rows, drives, releases };
}

export function toCSV(rows: Row[]): string {
  const cols = Object.keys(rows[0]!) as (keyof Row)[];
  return ['# SYNTHETIC DATA - generated, not real shoot records', cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n';
}
