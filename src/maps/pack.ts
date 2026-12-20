import { b64, deriveKey, unb64, type KdfParams } from '../crypto/vault';

/**
 * A map pack: a small raster tile pyramid for one area, on the British National Grid.
 * Level `levels - 1` is native resolution (mpp metres per pixel); each level below halves it.
 * Tile (z, x, y) covers pixels [x*256, (x+1)*256) from the north-west corner at that level.
 */
export interface MapPackMeta {
  v: 1; name: string; attribution: string; note?: string;
  bbox: [number, number, number, number]; // e0, n0, e1, n1 (metres)
  mpp: number; levels: number; tileSize: number;
  tiles: string[]; // "z/x/y" keys present
}
export interface MapPack extends MapPackMeta {
  /** Resolves a tile key to an image URL (a file path for the demo, a blob: URL for imported packs). */
  url(key: string): string | null;
  dispose(): void;
}

export async function loadDemoPack(base = './maps/demo/'): Promise<MapPack> {
  const res = await fetch(`${base}pack.json`);
  if (!res.ok) throw new Error('Sample map not available');
  const meta = (await res.json()) as MapPackMeta;
  const have = new Set(meta.tiles);
  return { ...meta, url: (k) => (have.has(k) ? `${base}${k}.png` : null), dispose: () => {} };
}

/** Plain-data form of an imported pack: tiles as base64 PNG. This is what gets sealed in the vault. */
export interface PackData { meta: MapPackMeta; tiles: Record<string, string> }

export function packFromData(d: PackData): MapPack {
  const urls = new Map<string, string>();
  for (const [k, v] of Object.entries(d.tiles)) urls.set(k, URL.createObjectURL(new Blob([unb64(v)], { type: 'image/png' })));
  return { ...d.meta, url: (k) => urls.get(k) ?? null, dispose: () => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); } };
}

/** Encrypted map-pack file, made by scripts/make_map_pack.py. */
export interface PackFile { format: 'drive-planner-map-pack'; v: 1; params: KdfParams; iv: string; ct: string }
const AAD = new TextEncoder().encode('drive-planner|map|v1');

export async function openPackFile(text: string, passphrase: string): Promise<PackData> {
  let f: PackFile;
  try { f = JSON.parse(text) as PackFile; } catch { throw new Error('Not a Drive Planner map pack'); }
  if (f?.format !== 'drive-planner-map-pack' || f.v !== 1 || !f.params) throw new Error('Not a Drive Planner map pack');
  const key = await deriveKey(passphrase, f.params);
  let pt: ArrayBuffer;
  try { pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv), additionalData: AAD }, key, unb64(f.ct)); }
  catch { throw new Error('Wrong map pack passphrase'); }
  const d = JSON.parse(new TextDecoder().decode(pt)) as PackData;
  if (d?.meta?.v !== 1 || typeof d.tiles !== 'object') throw new Error('Map pack is damaged');
  return d;
}

/** For tests and tooling: makes an encrypted pack file the same way the Python builder does. */
export async function makePackFile(d: PackData, passphrase: string, iterations = 600_000): Promise<string> {
  const params: KdfParams = { kdf: 'PBKDF2-SHA256', iterations, salt: b64(crypto.getRandomValues(new Uint8Array(16))) };
  const key = await deriveKey(passphrase, params);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, new TextEncoder().encode(JSON.stringify(d))));
  return JSON.stringify({ format: 'drive-planner-map-pack', v: 1, params, iv: b64(iv), ct: b64(ct) } satisfies PackFile);
}

/** Converts grid metres to the map's CRS.Simple coordinates at native level ([lat, lng] = [-row, col]). */
export function toLatLng(meta: Pick<MapPackMeta, 'bbox' | 'mpp'>, e: number, n: number): [number, number] {
  return [-(meta.bbox[3] - n) / meta.mpp, (e - meta.bbox[0]) / meta.mpp];
}
export function fromLatLng(meta: Pick<MapPackMeta, 'bbox' | 'mpp'>, lat: number, lng: number): { e: number; n: number } {
  return { e: Math.round(meta.bbox[0] + lng * meta.mpp), n: Math.round(meta.bbox[3] + lat * meta.mpp) };
}
