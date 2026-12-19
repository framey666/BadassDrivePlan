import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { makeBackup, verifyBackup } from '../../src/crypto/backup';
import { IdleLock } from '../../src/crypto/lock';
import { backupOverdue } from '../../src/vaultView';
import { allSealed, getMeta, openDb, putMeta, putSealed, replaceAll } from '../../src/crypto/store';
import { ITERATIONS, WrongPassphrase, b64, createVault, open, passphraseProblem, seal, strengthHint, unb64, unlockVault } from '../../src/crypto/vault';

const PASS = 'correct horse battery staple';
const FAST = 1000; // iterations for speed in tests that are not about the KDF cost
const LOC = { name: 'High Wood', grid_ref: 'NN 123 456', pegs: 'Pegs along the burn', pens: 'Pen by the old larch', notes: 'Gate code 4471' };

describe('vault crypto', () => {
  it('uses 600k PBKDF2 iterations by default', async () => {
    const { meta } = await createVault(PASS);
    expect(meta.params).toMatchObject({ kdf: 'PBKDF2-SHA256', iterations: ITERATIONS });
    expect(ITERATIONS).toBe(600_000);
    expect(unb64(meta.params.salt)).toHaveLength(16);
  });
  it('round-trips a location record', async () => {
    const { key } = await createVault(PASS, FAST);
    expect(await open(key, 'D8', await seal(key, 'D8', LOC))).toEqual(LOC);
  });
  it('rejects the wrong passphrase', async () => {
    const { meta } = await createVault(PASS, FAST);
    await expect(unlockVault('wrong passphrase here', meta)).rejects.toBeInstanceOf(WrongPassphrase);
    await expect(unlockVault(PASS, meta)).resolves.toBeDefined();
  });
  it('rejects tampered ciphertext', async () => {
    const { key } = await createVault(PASS, FAST);
    const s = await seal(key, 'D8', LOC);
    const ct = unb64(s.ct); ct[0] = ct[0]! ^ 1;
    await expect(open(key, 'D8', { ...s, ct: b64(ct) })).rejects.toThrow();
  });
  it('rejects a record moved to another drive (associated data)', async () => {
    const { key } = await createVault(PASS, FAST);
    await expect(open(key, 'D9', await seal(key, 'D8', LOC))).rejects.toThrow();
  });
  it('uses a fresh IV every time', async () => {
    const { key } = await createVault(PASS, FAST);
    const ivs = new Set(await Promise.all(Array.from({ length: 50 }, async () => (await seal(key, 'D1', LOC)).iv)));
    expect(ivs.size).toBe(50);
  });
  it('key is not extractable', async () => {
    const { key } = await createVault(PASS, FAST);
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
  it('sealed output contains no plaintext', async () => {
    const { key, meta } = await createVault(PASS, FAST);
    const blob = JSON.stringify({ meta, s: await seal(key, 'D8', LOC) });
    for (const v of Object.values(LOC)) expect(blob).not.toContain(v);
    expect(blob).not.toContain(PASS);
  });
  it('enforces minimum length and gives a hint', () => {
    expect(passphraseProblem('short')).toMatch(/12/);
    expect(passphraseProblem(PASS)).toBeNull();
    expect(strengthHint('aaaaaaaaaaaa')).toBe('weak');
    expect(strengthHint(PASS)).toBe('strong');
  });
});

describe('IndexedDB store and backup', () => {
  it('stores only sealed data and restores from backup', async () => {
    const db = await openDb();
    const { key, meta } = await createVault(PASS, FAST);
    await putMeta(db, meta);
    await putSealed(db, 'D8', await seal(key, 'D8', LOC));
    const raw = JSON.stringify({ m: await getMeta(db), r: await allSealed(db) });
    expect(raw).not.toContain('High Wood');

    const file = JSON.stringify(makeBackup(meta, await allSealed(db), '2026-12-19'));
    await expect(verifyBackup(file, 'not the passphrase')).rejects.toBeInstanceOf(WrongPassphrase);
    await expect(verifyBackup('{"x":1}', PASS)).rejects.toThrow(/Not a Drive Planner backup/);
    const b = await verifyBackup(file, PASS);
    await replaceAll(db, b.meta, b.records);
    const k2 = await unlockVault(PASS, (await getMeta(db))!);
    expect(await open(k2, 'D8', (await allSealed(db)).D8!)).toEqual(LOC);
  });
});

describe('idle lock', () => {
  it('locks after the idle period, activity postpones it', () => {
    vi.useFakeTimers();
    const onLock = vi.fn();
    const l = new IdleLock(5 * 60_000, onLock);
    l.arm();
    vi.advanceTimersByTime(4 * 60_000); l.activity();
    vi.advanceTimersByTime(4 * 60_000); expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_001); expect(onLock).toHaveBeenCalledOnce();
    expect(l.armed).toBe(false);
    vi.useRealTimers();
  });
});

describe('backup reminder', () => {
  it('nags when never backed up or older than 14 days', () => {
    expect(backupOverdue(null, '2027-01-09')).toBe(true);
    expect(backupOverdue('2026-12-30', '2027-01-09')).toBe(false);
    expect(backupOverdue('2026-12-20', '2027-01-09')).toBe(true);
  });
});
