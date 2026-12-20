import { writeFileSync } from 'node:fs';
import { TRUTH, generate, toCSV } from '../src/synth/generate';

const { rows, drives, releases } = generate();
writeFileSync('synthetic/seasons.json', JSON.stringify({ synthetic: true, notice: 'SYNTHETIC DATA - not real shoot records', rows }, null, 1) + '\n');
writeFileSync('synthetic/seasons.csv', toCSV(rows));
writeFileSync('synthetic/truth.json', JSON.stringify({ synthetic: true, truth: TRUTH, drives, releases }, null, 2) + '\n');
console.log(`wrote ${rows.length} rows`);
