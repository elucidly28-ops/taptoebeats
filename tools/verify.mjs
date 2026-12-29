// Frame check for a finished video.
// - stomps: frames where the score text changes (one per hit)
// - taps:   the tap times the renderer used (written next to the mp4)
// - onsets: beats found in the encoded audio with a plain energy-rise detector
// Reports how well stomps match taps (render timing) and taps match audio onsets
// (are the taps on the real beat?).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const file = process.argv[2];
const fps = 30;

// ---- audio onsets
const sr = 22050;
const a = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
const buf = a.stdout;
const samples = new Float32Array(buf.length / 4);
for (let i = 0; i < samples.length; i++) samples[i] = buf.readFloatLE(i * 4);

const hop = 256;
const env = [];
for (let i = 0; i + hop < samples.length; i += hop) {
  let e = 0;
  for (let k = 0; k < hop; k++) e += samples[i + k] * samples[i + k];
  env.push(Math.log1p(4000 * Math.sqrt(e / hop)));
}
const med = (arr, lo, hi) => {
  const s = arr.slice(Math.max(0, lo), Math.min(arr.length, hi)).sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
};
const onsets = [];
const half = Math.round(0.25 * sr / hop);
for (let i = half; i < env.length - half; i++) {
  const base = med(env, i - half, i + half);
  if (env[i] > base + 0.3 && env[i] >= env[i - 1] && env[i] >= env[i + 1]) {
    const t = (i * hop) / sr;
    if (!onsets.length || t - onsets[onsets.length - 1] > 0.1) onsets.push(t);
  }
}

// ---- score changes (stomps)
// night/sunset show "N OF total" at y~1596, neon shows the big "N STEPS" counter
// at y~1750. Try both boxes and keep the one that changes more often.
function scoreChanges(cropSpec, w, h) {
  const crop = spawnSync('ffmpeg', [
    '-v', 'error', '-i', file, '-vf', `${cropSpec},format=gray`, '-f', 'rawvideo', '-',
  ], { maxBuffer: 1 << 30 });
  const raw = crop.stdout;
  const fsize = w * h;
  const frames = Math.floor(raw.length / fsize);
  const out = [];
  let prev = null;
  for (let f = 0; f < frames; f++) {
    const off = f * fsize;
    if (prev) {
      let diff = 0;
      for (let i = 0; i < fsize; i += 3) diff += Math.abs(raw[off + i] - prev[i]);
      if (diff / (fsize / 3) > 6) out.push(f / fps);
    }
    prev = raw.subarray(off, off + fsize);
  }
  const kept = [];
  for (const c of out) if (!kept.length || c - kept[kept.length - 1] > 0.12) kept.push(c);
  return { kept, frames };
}
const a1 = scoreChanges('crop=220:40:430:1580', 220, 40);
const a2 = scoreChanges('crop=220:90:430:1700', 220, 90);
const picked = a2.kept.length > a1.kept.length ? a2 : a1;
const frames = picked.frames;
const stomps = picked.kept;

// ---- taps used by the renderer
const jsonPath = file.replace(/\.mp4$/, '.timeline.json');
const taps = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')).taps : [];

function compare(from, to, tol) {
  const deltas = [];
  let hit = 0;
  for (const t of from) {
    let best = 1e9;
    for (const u of to) {
      const d = Math.abs(u - t);
      if (d < best) best = d;
    }
    if (best <= tol) hit++;
    deltas.push(best * 1000);
  }
  deltas.sort((x, y) => x - y);
  return {
    matched: hit, of: from.length,
    pct: from.length ? +((hit / from.length) * 100).toFixed(0) : null,
    medianMs: deltas.length ? +deltas[deltas.length >> 1].toFixed(1) : null,
    p90Ms: deltas.length ? +deltas[Math.floor(deltas.length * 0.9)].toFixed(1) : null,
  };
}

console.log(JSON.stringify({
  file,
  frames,
  stomps: stomps.length,
  taps: taps.length,
  audioOnsets: onsets.length,
  stompsVsTaps40ms: compare(stomps, taps, 0.04),
  stompsVsTaps67ms: compare(stomps, taps, 1 / 15),
  tapsVsOnsets60ms: compare(taps, onsets, 0.06),
  tapsVsOnsets100ms: compare(taps, onsets, 0.1),
}, null, 1));
