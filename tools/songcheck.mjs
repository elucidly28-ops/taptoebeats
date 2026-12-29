// Compare the energy envelope of a reference clip with candidate songs: is it the same recording?
import { decodeMono } from './decode.mjs';
const [ref, ...cands] = process.argv.slice(2);
function env(file, sr = 11025) {
  const { samples } = decodeMono(file, sr);
  const hop = 256, out = [];
  for (let i = 0; i + hop < samples.length; i += hop) {
    let e = 0; for (let k = 0; k < hop; k++) e += samples[i + k] ** 2;
    out.push(Math.sqrt(e / hop));
  }
  return out;
}
function norm(a) { const m = a.reduce((s, v) => s + v, 0) / a.length; const s = Math.sqrt(a.reduce((q, v) => q + (v - m) ** 2, 0) / a.length) || 1; return a.map((v) => (v - m) / s); }
const re = norm(env(ref));
// use only a 12 s chunk of the ref (skip SFX-heavy intro) and search the candidate for the same chunk
const chunk = re.slice(200, 200 + Math.round(12 * 11025 / 256));
for (const c of cands) {
  const ce = norm(env(c));
  let best = { lag: 0, score: -2 };
  for (let lag = 0; lag + chunk.length < ce.length; lag += 2) {
    let s = 0; for (let i = 0; i < chunk.length; i++) s += chunk[i] * ce[lag + i];
    s /= chunk.length;
    if (s > best.score) best = { lag, score: s };
  }
  console.log(c.split('/').pop(), 'best corr', best.score.toFixed(3), 'at', (best.lag * 256 / 11025).toFixed(1) + 's');
}
