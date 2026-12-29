// TapToBeats beat finder.
// chart(audioSamples, sampleRate, opts) -> { taps, bpm, duration, debug }
//
// Rules implemented here (Harshad's prompt, word for word in behaviour):
//  1. Only keep a tap if a clear new sound starts at that moment.
//  2. Remove taps that land on echoes, or on a note that is still ringing.
//  3. Do not add taps just to fill a gap.
//  4. Never put two taps on the same sound.
//
// THE ONE NUMBER TO TUNE: ONSET_THRESHOLD.
//   Raise it  -> fewer taps (only very clear new sounds pass).
//   Lower it  -> more taps.

// ---- tunable numbers -------------------------------------------------------
export const ONSET_THRESHOLD = 1.6; // peak must be this many times the local mean flux
export const MIN_GAP_MS = 110;       // refractory gap: two taps never closer than this
export const TAIL_RATIO = 1.35;      // new sound must rise this much over the ringing tail
export const ECHO_WINDOW_MS = 700;   // window in which a repeat of the last sound is an echo
export const ECHO_LEVEL = 0.7;       // an echo is quieter than this share of the last sound
export const ECHO_SIMILARITY = 0.88; // ...and looks the same (spectral cosine similarity)
// ---------------------------------------------------------------------------

const FRAME = 1024;
const HOP = 256;
const MAX_BIN_HZ = 10000;
const FLOOR_OF_PEAK = 0.06; // ignore flux that is tiny next to the loudest transient

function toMono(audioSamples) {
  if (!audioSamples || audioSamples.length === 0) return new Float32Array(0);
  const first = audioSamples[0];
  if (typeof first === 'number') return audioSamples instanceof Float32Array ? audioSamples : Float32Array.from(audioSamples);
  // array of channels
  const n = audioSamples[0].length;
  const out = new Float32Array(n);
  for (let c = 0; c < audioSamples.length; c++) {
    const ch = audioSamples[c];
    for (let i = 0; i < n; i++) out[i] += ch[i] / audioSamples.length;
  }
  return out;
}

// in-place radix-2 FFT
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

function median(arr) {
  if (!arr.length) return 0;
  const a = Float32Array.from(arr).sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na <= 0 || nb <= 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/**
 * Find tap times in a song.
 * @param {Float32Array|Float32Array[]|number[]} audioSamples mono, or [left, right]
 * @param {number} sampleRate
 * @param {object} [opts] { onsetThreshold, minGapMs, tailRatio }
 * @returns {{taps: {time:number, lane:'L'|'R', strength:number}[], bpm:number, duration:number, debug:object}}
 */
export function chart(audioSamples, sampleRate, opts = {}) {
  const onsetThreshold = opts.onsetThreshold ?? ONSET_THRESHOLD;
  const minGapMs = opts.minGapMs ?? MIN_GAP_MS;
  const tailRatio = opts.tailRatio ?? TAIL_RATIO;
  const mono = toMono(audioSamples);
  const duration = mono.length / sampleRate;
  const empty = { taps: [], bpm: 0, duration, debug: { frames: 0, candidates: 0 } };
  if (mono.length < FRAME * 2) return empty;

  const maxBin = Math.min(FRAME / 2, Math.floor((MAX_BIN_HZ / sampleRate) * FRAME));
  const frames = Math.floor((mono.length - FRAME) / HOP) + 1;
  const flux = new Float32Array(frames);
  const lowE = new Float32Array(frames);
  const highE = new Float32Array(frames);
  const spectra = new Array(frames);
  const prevMag = new Float32Array(maxBin);
  const re = new Float32Array(FRAME), im = new Float32Array(FRAME);
  const win = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
  const lowBin = Math.max(1, Math.round((35 / sampleRate) * FRAME));
  const lowTop = Math.round((180 / sampleRate) * FRAME);
  const highBin = Math.round((2500 / sampleRate) * FRAME);

  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = mono[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let sum = 0;
    const mag = new Float32Array(maxBin);
    for (let b = 0; b < maxBin; b++) {
      const m = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
      mag[b] = m;
      const lm = Math.log1p(60 * m);
      const d = lm - Math.log1p(60 * prevMag[b]);
      if (d > 0) sum += d;
      if (b >= lowBin && b <= lowTop) lowE[f] += m * m;
      if (b >= highBin) highE[f] += m * m;
    }
    for (let b = 0; b < maxBin; b++) prevMag[b] = mag[b];
    flux[f] = sum;
    spectra[f] = mag;
  }

  // light smoothing (3 frames) so one transient gives one peak
  const sm = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = flux[Math.max(0, f - 1)], b = flux[f], c = flux[Math.min(frames - 1, f + 1)];
    sm[f] = (a + b + c) / 3;
  }

  let peak = 0;
  for (let f = 0; f < frames; f++) if (sm[f] > peak) peak = sm[f];
  if (peak <= 0) return empty;

  const winFrames = Math.max(8, Math.round(0.12 * sampleRate / HOP));
  const cand = [];
  for (let f = 4; f < frames - 4; f++) {
    const v = sm[f];
    if (v < peak * FLOOR_OF_PEAK) continue;
    // local mean of the neighbourhood (leave out the peak itself)
    let sum = 0, n = 0;
    for (let k = -winFrames; k <= winFrames; k++) {
      if (k >= -2 && k <= 2) continue;
      const j = f + k;
      if (j < 0 || j >= frames) continue;
      sum += sm[j]; n++;
    }
    const localMean = n ? sum / n : 0;
    if (v < localMean * onsetThreshold) continue;
    // local maximum
    if (!(v >= sm[f - 1] && v >= sm[f + 1] && v >= sm[f - 2] && v >= sm[f + 2])) continue;
    // must rise clearly over the ringing tail just before it
    let tail = 0;
    for (let k = 3; k <= 9; k++) tail += sm[Math.max(0, f - k)];
    tail /= 7;
    if (v < tail * tailRatio + peak * 0.02) continue;
    cand.push({ f, v });
  }

  // never two taps on one sound: strongest first, keep a refractory gap
  cand.sort((a, b) => b.v - a.v);
  const gapFrames = Math.max(1, Math.round((minGapMs / 1000) * sampleRate / HOP));
  const kept = [];
  for (const c of cand) {
    let clash = false;
    for (const k of kept) {
      if (Math.abs(k.f - c.f) < gapFrames) { clash = true; break; }
    }
    if (!clash) kept.push(c);
  }
  kept.sort((a, b) => a.f - b.f);

  // drop echoes and notes that just repeat the sound still ringing
  const taps = [];
  const echoFrames = Math.round((ECHO_WINDOW_MS / 1000) * sampleRate / HOP);
  const loudness = kept.map((k) => {
    let s = 0;
    const spec = spectra[k.f];
    for (let b = 1; b < spec.length; b++) s += spec[b] * spec[b];
    return Math.sqrt(s);
  });
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i];
    let echo = false;
    for (let j = taps.length - 1; j >= 0; j--) {
      const t = taps[j];
      const dt = k.f - t._f;
      if (dt > echoFrames) break;
      const level = loudness[i] / (t._loud || 1);
      if (level > ECHO_LEVEL) continue; // louder/equal: a new sound, not an echo
      if (cosine(spectra[k.f], spectra[t._f]) > ECHO_SIMILARITY) { echo = true; break; }
    }
    if (echo) continue;
    const time = (k.f * HOP + FRAME / 2) / sampleRate;
    taps.push({ time, lane: 'L', strength: k.v / peak, _f: k.f, _loud: loudness[i] });
  }

  // lanes: alternate left/right so the footwork stays even and both pads get used
  for (let i = 0; i < taps.length; i++) taps[i].lane = i % 2 === 0 ? 'L' : 'R';

  // tempo estimate from the median gap
  const gaps = [];
  for (let i = 1; i < taps.length; i++) gaps.push((taps[i].time - taps[i - 1].time) * 1000);
  let bpm = 0;
  if (gaps.length) {
    let g = median(gaps);
    while (g > 0 && g < 260) g *= 2;   // fold very fast gaps up
    while (g > 1000) g /= 2;           // fold very slow gaps down
    bpm = Math.round(60000 / g);
  }

  const out = taps.map((t) => ({ time: Math.round(t.time * 1000) / 1000, lane: t.lane, strength: Math.round(t.strength * 1000) / 1000 }));
  return { taps: out, bpm, duration, debug: { frames, candidates: cand.length, echoesDropped: kept.length - out.length } };
}

export default chart;
