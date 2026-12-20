import { describe, expect, it } from 'vitest';
import { requestPersistence } from '../../src/storage';

const nav = (storage: unknown) => ({ storage }) as unknown as Navigator;

describe('requestPersistence', () => {
  it('reports unsupported', async () => expect(await requestPersistence(nav(undefined))).toEqual({ persisted: 'unsupported' }));
  it('skips prompt if already persisted', async () => {
    let asked = false;
    const r = await requestPersistence(nav({ persisted: async () => true, persist: async () => { asked = true; return true; } }));
    expect(r.persisted).toBe(true); expect(asked).toBe(false);
  });
  it('returns browser decision', async () => {
    const r = await requestPersistence(nav({ persisted: async () => false, persist: async () => false }));
    expect(r.persisted).toBe(false);
  });
});
