import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromLatLng, makePackFile, openPackFile, toLatLng, type PackData } from '../../src/maps/pack';
import { DEMO_SITES } from '../../src/maps/demoSites';

const meta = { bbox: [250500, 701500, 255500, 706000] as [number, number, number, number], mpp: 2.5 };

describe('map coordinates', () => {
  it('north-west corner is the origin, south-east is positive columns and negative rows', () => {
    expect(toLatLng(meta, 250500, 706000)).toEqual([-0, 0]);
    expect(toLatLng(meta, 255500, 701500)).toEqual([-1800, 2000]);
  });
  it('round-trips grid metres', () => {
    for (const p of Object.values(DEMO_SITES)) expect(fromLatLng(meta, ...toLatLng(meta, p.e, p.n))).toEqual(p);
  });
  it('sample drive positions sit inside the sample map', () => {
    for (const p of Object.values(DEMO_SITES)) {
      expect(p.e).toBeGreaterThan(meta.bbox[0]); expect(p.e).toBeLessThan(meta.bbox[2]);
      expect(p.n).toBeGreaterThan(meta.bbox[1]); expect(p.n).toBeLessThan(meta.bbox[3]);
    }
  });
});

describe('encrypted map packs', () => {
  const data: PackData = { meta: { v: 1, name: 'T', attribution: 'a', bbox: [0, 0, 512, 512], mpp: 2, levels: 1, tileSize: 256, tiles: ['0/0/0'] }, tiles: { '0/0/0': 'iVBORw0KGgo=' } };
  it('round-trips and rejects a wrong passphrase', async () => {
    const f = await makePackFile(data, 'a long pack passphrase', 1000);
    expect(f).not.toContain('iVBORw0KGgo');
    expect(await openPackFile(f, 'a long pack passphrase')).toEqual(data);
    await expect(openPackFile(f, 'not the passphrase!')).rejects.toThrow(/Wrong map pack passphrase/);
    await expect(openPackFile('{"x":1}', 'whatever passphrase')).rejects.toThrow(/Not a Drive Planner map pack/);
  });
  it('opens a pack made by the Python builder (cross-language)', async () => {
    const d = await openPackFile(readFileSync('tests/fixtures/test-pack.dpmap', 'utf8'), 'test map passphrase');
    expect(d.meta.name).toBe('Test pack: Achray');
    expect(d.meta.bbox).toEqual([252000, 703000, 254000, 704500]);
    expect(Object.keys(d.tiles).length).toBe(d.meta.tiles.length);
    expect(Buffer.from(d.tiles[d.meta.tiles[0]!]!, 'base64').subarray(1, 4).toString()).toBe('PNG');
  });
});
