// Diagnostic: with many seasons, does the same pipeline recover the truth and
// beat the baseline? Separates "model is wrong" from "too little data".
import { runPipeline } from '../src/model/pipeline';
import { TRUTH, beaterEffect, generate } from '../src/synth/generate';

const n = Number(process.argv[2] ?? 30);
const seasons = Array.from({ length: n }, (_, i) => 2000 + i);
const { rows } = generate(777, seasons);
const r = runPipeline(rows);
const f = r.fit;
console.log(`${n} seasons: trained on ${r.nTrain}, tested on ${r.nTest}. lambda=${r.tuning.lambda.toFixed(2)} theta=${f.theta.toFixed(1)} (true ${TRUTH.dispersion_theta})`);
for (const s of [r.plain, r.rate, r.ridge]) console.log(`  ${s.model.padEnd(28)} log score ${s.logScore.toFixed(3)}  MAE ${s.mae.toFixed(1)}  cover ${(100 * s.coverage80).toFixed(0)}%`);
console.log(`  diff ${r.boot.meanDiff.toFixed(3)} CI [${r.boot.lo.toFixed(3)}, ${r.boot.hi.toFixed(3)}]  verdict ${r.verdict.pass ? 'PASS' : 'FAIL'}`);
const row = (name: string, got: number, truth: number) => console.log(`  ${name.padEnd(34)} fitted ${got.toFixed(3)}  true ${truth.toFixed(3)}`);
row('heavy rain multiplier', f.effect('rain_heavy'), TRUTH.rain.heavy);
row('light rain multiplier', f.effect('rain_light'), TRUTH.rain.light);
row('temperature, per +5 °C (decoy)', f.effect('temp_c', 5), 1);
row('beaters 20 vs 12', f.effect('log_beaters', Math.log(20 / 12)), beaterEffect(20) / beaterEffect(12));
row('depletion, +0.3 of release shot', f.effect('depletion', 0.3), Math.exp(-TRUTH.depletion.k * 0.3));
row('woodland, afternoon vs morning', f.effect('afternoon_woodland'), TRUTH.time_of_day.woodland_afternoon);
row('kale, afternoon vs morning', f.effect('afternoon_kale'), 1 / TRUTH.time_of_day.kale_maize_morning);
row('maize, afternoon vs morning', f.effect('afternoon_maize'), 1 / TRUTH.time_of_day.kale_maize_morning);
// Wind: the fitted cos/sin per drive implies a favoured sector.
const { drives } = generate(777, seasons);
let hit = 0, near = 0;
for (const d of drives) {
  const j = f.names.indexOf(`wind_cos_${d.id}`);
  const bc = f.beta[j]! / f.sd[j]!, bs = f.beta[j + 1]! / f.sd[j + 1]!;
  const sector = ((Math.round(Math.atan2(bs, bc) / (Math.PI / 4)) % 8) + 8) % 8;
  if (sector === d.favoured) hit++;
  if (Math.min((sector - d.favoured + 8) % 8, (d.favoured - sector + 8) % 8) <= 1) near++;
}
console.log(`  favoured wind sector: exact for ${hit}/${drives.length} drives, within one sector for ${near}/${drives.length}`);
