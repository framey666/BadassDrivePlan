/**
 * Ordnance Survey National Grid references <-> easting/northing (metres, EPSG:27700).
 * Accepts "NN 123 456", "NN123456", "nn 12345 67890", or plain "252100, 701000".
 */
const LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'; // no I

export interface EN { e: number; n: number }

export function parseGridRef(input: string): EN | null {
  const s = input.trim().toUpperCase().replace(/[,]+/g, ' ');
  const plain = /^(\d{5,7})(?:\.\d+)?\s+(\d{5,7})(?:\.\d+)?$/.exec(s);
  if (plain) return { e: Number(plain[1]), n: Number(plain[2]) };
  const m = /^([A-HJ-Z])([A-HJ-Z])\s*([\d\s]*)$/.exec(s);
  if (!m) return null;
  const digits = m[3]!.replace(/\s+/g, '');
  if (digits.length % 2 !== 0 || digits.length > 10) return null;
  const l1 = LETTERS.indexOf(m[1]!), l2 = LETTERS.indexOf(m[2]!);
  // 500 km square from the first letter (false origin at S), 100 km square from the second.
  const e100k = (((l1 - 2) % 5) * 5 + (l2 % 5)) ;
  const n100k = (19 - Math.floor(l1 / 5) * 5) - Math.floor(l2 / 5);
  if (e100k < 0 || e100k > 6 || n100k < 0 || n100k > 12) return null;
  const half = digits.length / 2;
  const scale = half ? 10 ** (5 - half) : 0;
  const e = e100k * 100_000 + (half ? Number(digits.slice(0, half)) * scale : 0);
  const n = n100k * 100_000 + (half ? Number(digits.slice(half)) * scale : 0);
  return { e, n };
}

/** Formats as a grid reference with `figures` digits in total (6 = 100 m, 8 = 10 m). */
export function formatGridRef({ e, n }: EN, figures = 8): string {
  const e100k = Math.floor(e / 100_000), n100k = Math.floor(n / 100_000);
  const l1 = (19 - n100k) - ((19 - n100k) % 5) + Math.floor((e100k + 10) / 5);
  const l2 = ((19 - n100k) * 5) % 25 + (e100k % 5);
  const half = figures / 2;
  const pad = (v: number) => String(Math.floor((v % 100_000) / 10 ** (5 - half))).padStart(half, '0');
  return `${LETTERS[l1]}${LETTERS[l2]} ${pad(e)} ${pad(n)}`;
}
