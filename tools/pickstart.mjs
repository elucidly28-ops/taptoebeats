import { decodeMono } from './decode.mjs';
import { chart } from '../src/chart.js';
const [file, winArg] = process.argv.slice(2);
const win = parseFloat(winArg ?? '50');
const { samples, sampleRate } = decodeMono(file, 22050);
const c = chart(samples, sampleRate);
const rms = (a, b) => { let s = 0, n = 0; for (let i = Math.floor(a * sampleRate); i < Math.min(samples.length, b * sampleRate); i += 8) { s += samples[i] * samples[i]; n++; } return Math.sqrt(s / n); };
const dur = samples.length / sampleRate;
const rows = [];
for (let s = 5; s + win < dur; s += 2.5) {
  const n = c.taps.filter(t => t.time >= s + 3.4 && t.time < s + win).length;
  rows.push({ s, n, rms: +rms(s, s + win).toFixed(3), score: +(n * rms(s, s + win)).toFixed(1) });
}
rows.sort((a, b) => b.score - a.score);
console.log(JSON.stringify(rows.slice(0, 6), null, 0));
