// Writes a sealed sample so scripts/vault_crosscheck.py can decrypt it with
// Python's standard PBKDF2 and AES-GCM, proving the format is standard.
import { writeFileSync } from 'node:fs';
import { createVault, seal } from '../src/crypto/vault';
const pass = 'correct horse battery staple';
const { key, meta } = await createVault(pass);
const rec = await seal(key, 'D8', { name: 'High Wood', grid_ref: 'NN 123 456', pegs: '', pens: '', notes: '' });
writeFileSync('crosscheck/vault-sample.json', JSON.stringify({ pass, meta, id: 'D8', rec }));
console.log('wrote sample');
