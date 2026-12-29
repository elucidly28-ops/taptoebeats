import { decodeMono } from './decode.mjs';
import { chart } from '../src/chart.js';
import fs from 'node:fs';
const files = process.argv.slice(2);
for (const f of files) {
  const { samples, sampleRate } = decodeMono(f, 22050);
  const t0 = Date.now();
  const c = chart(samples, sampleRate);
  const dur = samples.length / sampleRate;
  // find best 52 s window by onset density
  const win = 52; let best = { s: 0, n: -1 };
  for (let s = 8; s + win < dur; s += 1) {
    const n = c.taps.filter(t => t.time >= s && t.time < s + win).length;
    if (n > best.n) best = { s, n };
  }
  console.log(JSON.stringify({ file: f, dur: +dur.toFixed(1), taps: c.taps.length, bpm: c.bpm, ms: Date.now() - t0, bestStart: best.s, bestTaps: best.n }));
  fs.writeFileSync(f + '.chart.json', JSON.stringify(c));
}
