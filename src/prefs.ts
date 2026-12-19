import { safeStorage } from './safeStorage';
import { DEFAULT_PREFS, type ShootPrefs } from './rules/rules';

const KEY = 'dp.prefs.v1'; // non-sensitive; locations never go here

export function loadPrefs(store: Pick<Storage, 'getItem'> = safeStorage): ShootPrefs {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? 'null');
    return {
      noShootSundays: typeof v?.noShootSundays === 'boolean' ? v.noShootSundays : DEFAULT_PREFS.noShootSundays,
      noShootChristmas: typeof v?.noShootChristmas === 'boolean' ? v.noShootChristmas : DEFAULT_PREFS.noShootChristmas,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: ShootPrefs, store: Pick<Storage, 'setItem'> = safeStorage): void {
  store.setItem(KEY, JSON.stringify(p));
}
