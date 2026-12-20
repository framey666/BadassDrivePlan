/**
 * Location vault: AES-GCM-256 records under a PBKDF2-SHA-256 passphrase key.
 * The key is a non-extractable CryptoKey held in memory only.
 * Each record binds its drive id as associated data, so records cannot be swapped.
 */

export interface KdfParams { kdf: 'PBKDF2-SHA256'; iterations: number; salt: string }
export interface Sealed { v: 1; iv: string; ct: string }
export interface VaultMeta { v: 1; params: KdfParams; check: Sealed; created: string }

export const ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 12;
const CHECK_ID = '__check__';
const CHECK_TEXT = 'drive-planner vault v1';
const enc = new TextEncoder(), dec = new TextDecoder();

export const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const aad = (id: string) => enc.encode(`drive-planner|v1|${id}`);

export async function deriveKey(passphrase: string, p: KdfParams): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(p.salt), iterations: p.iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function seal(key: CryptoKey, id: string, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(id) }, key, enc.encode(JSON.stringify(value))));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}

export async function open<T>(key: CryptoKey, id: string, s: Sealed): Promise<T> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv), additionalData: aad(id) }, key, unb64(s.ct));
  return JSON.parse(dec.decode(pt)) as T;
}

export function passphraseProblem(p: string): string | null {
  if (p.length < MIN_PASSPHRASE) return `Use at least ${MIN_PASSPHRASE} characters.`;
  return null;
}

/** Rough strength hint only: length and character variety. Not a guarantee. */
export function strengthHint(p: string): 'weak' | 'fair' | 'strong' {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  const words = p.trim().split(/\s+/).length;
  const bits = p.length * Math.log2(Math.min(95, [0, 26, 52, 62, 95][classes]!)) * (new Set(p).size / Math.max(1, p.length));
  if (p.length >= 20 && (words >= 4 || bits >= 80)) return 'strong';
  if (p.length >= MIN_PASSPHRASE && bits >= 45) return 'fair';
  return 'weak';
}

export async function createVault(passphrase: string, iterations = ITERATIONS): Promise<{ meta: VaultMeta; key: CryptoKey }> {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new Error(problem);
  const params: KdfParams = { kdf: 'PBKDF2-SHA256', iterations, salt: b64(crypto.getRandomValues(new Uint8Array(16))) };
  const key = await deriveKey(passphrase, params);
  return { meta: { v: 1, params, check: await seal(key, CHECK_ID, CHECK_TEXT), created: new Date().toISOString().slice(0, 10) }, key };
}

export class WrongPassphrase extends Error { constructor() { super('Wrong passphrase'); } }

export async function unlockVault(passphrase: string, meta: VaultMeta): Promise<CryptoKey> {
  const key = await deriveKey(passphrase, meta.params);
  try {
    if ((await open<string>(key, CHECK_ID, meta.check)) !== CHECK_TEXT) throw new Error();
  } catch { throw new WrongPassphrase(); }
  return key;
}

/** Location details. Everything here is sensitive and only ever stored sealed. */
export interface DriveLocation { name: string; grid_ref: string; pegs: string; pens: string; notes: string; pos?: { e: number; n: number } }
export const EMPTY_LOCATION: DriveLocation = { name: '', grid_ref: '', pegs: '', pens: '', notes: '' };
