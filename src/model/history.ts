import type { Row } from '../synth/generate';

export type HRow = Row & { cum_shot_before: number };

/** Adds birds shot on the same drive earlier in the same season. Uses only strictly earlier dates. */
export function withHistory(rows: Row[]): HRow[] {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start_time < b.start_time ? -1 : 1));
  const cum = new Map<string, number>();
  return sorted.map((r) => {
    const key = `${r.season}|${r.drive_id}`;
    const before = cum.get(key) ?? 0;
    cum.set(key, before + r.birds_shot);
    return { ...r, cum_shot_before: before };
  });
}
