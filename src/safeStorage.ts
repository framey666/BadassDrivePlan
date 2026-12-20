/**
 * localStorage that never throws. Sandboxed viewers (e.g. a Claude artifact
 * frame) can deny storage; the app then keeps settings in memory for the visit.
 */
const memory = new Map<string, string>();

function real(): Storage | null {
  try { const s = window.localStorage; const k = '__dp_probe__'; s.setItem(k, '1'); s.removeItem(k); return s; } catch { return null; }
}
const backing = typeof window === 'undefined' ? null : real();

export const safeStorage: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem(k) { try { return backing ? backing.getItem(k) : memory.get(k) ?? null; } catch { return memory.get(k) ?? null; } },
  setItem(k, v) { try { if (backing) backing.setItem(k, v); else memory.set(k, v); } catch { memory.set(k, v); } },
};
export const storageAvailable = backing !== null;

/** True when shown inside another page's frame (such as a Claude artifact viewer). */
export function isEmbedded(): boolean {
  try { return window.top !== window.self; } catch { return true; }
}
