import dataset from '../synthetic/seasons.json';
import type { Row } from './synth/generate';

export const ROWS: Row[] = (dataset as { rows: Row[] }).rows;
export const HAS_SYNTHETIC = ROWS.some((r) => r.is_synthetic);

export interface SeasonSummary {
  season: number; days: number; driveDays: number; released: number;
  flushed: number; shot: number; meanFlush: number; shotPct: number;
}

export interface DriveSummary {
  drive: string; cover: string; released: number; times: number;
  meanFlush: number; minFlush: number; maxFlush: number; meanShot: number;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const byDrive = (a: string, b: string) => +a.slice(1) - +b.slice(1);

export function seasonSummaries(rows: Row[]): SeasonSummary[] {
  return [...new Set(rows.map((r) => r.season))].sort().map((season) => {
    const s = rows.filter((r) => r.season === season);
    const rel = new Map(s.map((r) => [r.drive_id, r.released]));
    const flushed = sum(s.map((r) => r.birds_flushed)), shot = sum(s.map((r) => r.birds_shot));
    return {
      season, days: new Set(s.map((r) => r.date)).size, driveDays: s.length,
      released: sum([...rel.values()]), flushed, shot,
      meanFlush: flushed / s.length, shotPct: flushed ? (100 * shot) / flushed : 0,
    };
  });
}

export function driveSummaries(rows: Row[], season: number): DriveSummary[] {
  const s = rows.filter((r) => r.season === season);
  return [...new Set(s.map((r) => r.drive_id))].sort(byDrive).map((drive) => {
    const d = s.filter((r) => r.drive_id === drive);
    const f = d.map((r) => r.birds_flushed);
    return {
      drive, cover: d[0]!.cover_type, released: d[0]!.released, times: d.length,
      meanFlush: sum(f) / d.length, minFlush: Math.min(...f), maxFlush: Math.max(...f),
      meanShot: sum(d.map((r) => r.birds_shot)) / d.length,
    };
  });
}

const n0 = (x: number) => Math.round(x).toLocaleString('en-GB');

export function dataHTML(rows: Row[], season: number): string {
  const ss = seasonSummaries(rows);
  const ds = driveSummaries(rows, season);
  const seasons = ss.map((s) => s.season);
  const latest = Math.max(...seasons);
  return `
  <p class="lead">The records the app learns from: 3 seasons of sample shoot days, generated for testing. Real game books would replace these.</p>
  <section class="card">
    <h2>Seasons</h2>
    <div class="scroll"><table data-testid="season-table">
      <thead><tr><th>Season</th><th>Released</th><th>Flushed</th><th>Shot</th></tr></thead>
      <tbody>${ss.map((s) => `<tr><td>${String(s.season).slice(2)}/${String(s.season + 1).slice(2)}${s.season === latest ? ' <span class="tag">test</span>' : ''}</td><td>${n0(s.released)}</td><td>${n0(s.flushed)}</td><td>${n0(s.shot)} <span class="pct">${s.shotPct.toFixed(0)}%</span></td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">${ss[0]!.days} shoot days, ${ss[0]!.driveDays} drive-days per season. Flushed can exceed released because the same birds are flushed on several days. The latest season is held out to test the model; earlier seasons are for fitting only.</p>
  </section>
  <section class="card">
    <div class="seg" role="group" aria-label="Season">${seasons.map((s) => `<button data-season="${s}" aria-pressed="${s === season}">${s}/${String(s + 1).slice(2)}</button>`).join('')}</div>
    <h2>Drives, ${season}/${String(season + 1).slice(2)}</h2>
    <div class="scroll"><table data-testid="drive-table">
      <thead><tr><th>Drive</th><th>Cover</th><th>Rel.</th><th>Avg</th><th>Range</th></tr></thead>
      <tbody>${ds.map((d) => `<tr><td>${d.drive}</td><td>${d.cover}</td><td>${n0(d.released)}</td><td>${n0(d.meanFlush)}</td><td>${d.minFlush}–${d.maxFlush}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">Birds flushed per drive: average and lowest–highest. Each drive shot about ${Math.round(ds.reduce((a, d) => a + d.times, 0) / ds.length)} times.</p>
  </section>`;
}
