import { describe, expect, it } from 'vitest';
import { formatGridRef, parseGridRef } from '../../src/maps/gridref';

describe('OS grid references', () => {
  // Reference points with published grid refs and eastings/northings.
  it.each([
    ['NN 166 712', 216600, 771200],      // Ben Nevis summit (6-figure)
    ['TQ 300 800', 530000, 180000],
    ['SV 000 000', 0, 0],               // grid false origin square
    ['NN 52100 00900', 252100, 700900],
    ['HP 600 160', 460000, 1216000],    // Shetland
    ['NS', 200000, 600000],
  ])('%s -> %i, %i', (ref, e, n) => expect(parseGridRef(ref)).toEqual({ e, n }));
  it('accepts compact and lower case', () => expect(parseGridRef('nn166712')).toEqual({ e: 216600, n: 771200 }));
  it('accepts plain eastings and northings', () => expect(parseGridRef('252100, 701000')).toEqual({ e: 252100, n: 701000 }));
  it('rejects nonsense', () => {
    for (const bad of ['', 'NN 12 345', 'II 123 456', 'ZZ 123 456', 'hello']) expect(parseGridRef(bad)).toBeNull();
  });
  it('round-trips through format', () => {
    for (const ref of ['NN 1660 7120', 'TQ 3000 8000', 'NS 4321 8765', 'HP 6000 1600', 'SV 0000 0000']) {
      expect(formatGridRef(parseGridRef(ref)!, 8)).toBe(ref);
    }
  });
});
