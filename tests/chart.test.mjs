import test from 'node:test';
import assert from 'node:assert/strict';
import { chart, MIN_GAP_MS, ONSET_THRESHOLD } from '../src/chart.js';

const SR = 44100;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// a short percussive click: filtered noise burst with a fast decay
function addClick(buf, t, amp = 0.9, seed = 1) {
  const rnd = mulberry32(seed);
  const start = Math.round(t * SR);
  const len = Math.round(0.045 * SR);
  for (let i = 0; i < len; i++) {
    const n = start + i;
    if (n < 0 || n >= buf.length) continue;
    const env = Math.exp(-i / (0.006 * SR));
    const noise = rnd() * 2 - 1;
    const tone = Math.sin((2 * Math.PI * 3200 * i) / SR) * 0.6 + Math.sin((2 * Math.PI * 110 * i) / SR) * 0.6;
    buf[n] += amp * env * (0.5 * noise + tone);
  }
}

function clickTrack(times, seconds = 6) {
  const buf = new Float32Array(Math.round(seconds * SR));
  times.forEach((t, i) => addClick(buf, t, 0.9, i + 1));
  return buf;
}

test('click track: taps land within 30 ms of each beat', () => {
  const beats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0];
  const { taps } = chart(clickTrack(beats, 5), SR);
  assert.equal(taps.length, beats.length, `expected ${beats.length} taps, got ${taps.length}`);
  taps.forEach((tap, i) => {
    const err = Math.abs(tap.time - beats[i]) * 1000;
    assert.ok(err < 30, `tap ${i} at ${tap.time}s is ${err.toFixed(1)} ms from ${beats[i]}s`);
  });
});

test('silence gives no taps', () => {
  const silence = new Float32Array(SR * 4);
  assert.equal(chart(silence, SR).taps.length, 0);
});

test('steady pad gives no taps', () => {
  const buf = new Float32Array(SR * 4);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SR;
    const fade = Math.min(1, t / 0.4); // slow fade in, no attack
    buf[i] = 0.25 * fade * (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 330 * t) + 0.3 * Math.sin(2 * Math.PI * 440 * t));
  }
  assert.equal(chart(buf, SR).taps.length, 0);
});

test('click followed by 3 echoes gives one tap only', () => {
  const buf = new Float32Array(SR * 4);
  addClick(buf, 1.0, 0.9, 7);
  // echoes: quieter, same shape, later
  const echo = new Float32Array(SR * 4);
  addClick(echo, 0, 0.9, 7);
  const echoes = [1.0 + 0.2, 1.0 + 0.4, 1.0 + 0.6];
  echoes.forEach((t, i) => {
    const s = Math.round(t * SR);
    for (let k = 0; k < 0.045 * SR; k++) buf[s + k] += echo[k] * (0.3 - i * 0.06);
  });
  const { taps } = chart(buf, SR);
  assert.equal(taps.length, 1, `expected 1 tap, got ${taps.length}: ${taps.map((t) => t.time).join(',')}`);
  assert.ok(Math.abs(taps[0].time - 1.0) * 1000 < 30);
});

test('no gap filling: sparse clicks stay sparse', () => {
  const beats = [0.4, 2.2, 3.9];
  const { taps } = chart(clickTrack(beats, 5), SR);
  assert.equal(taps.length, 3, `expected 3 taps, got ${taps.length}: ${taps.map((t) => t.time).join(',')}`);
});

test('no two taps closer than the refractory gap', () => {
  const beats = [1.0, 1.03, 1.06, 1.09, 1.6, 1.63, 2.4];
  const { taps } = chart(clickTrack(beats, 4), SR);
  for (let i = 1; i < taps.length; i++) {
    const gap = (taps[i].time - taps[i - 1].time) * 1000;
    assert.ok(gap >= MIN_GAP_MS - 1, `gap ${gap.toFixed(1)} ms < ${MIN_GAP_MS} ms`);
  }
  assert.ok(taps.length < beats.length, 'the refractory gap must remove close taps');
});

test('ONSET_THRESHOLD changes the tap count in the documented direction', () => {
  const beats = [0.5, 1.0, 1.5, 2.0, 2.5];
  const buf = clickTrack(beats, 4);
  // add weaker sounds between the beats
  [0.75, 1.25, 1.75, 2.25].forEach((t, i) => addClick(buf, t, 0.12, 100 + i));
  const loose = chart(buf, SR, { onsetThreshold: ONSET_THRESHOLD * 0.5 }).taps.length;
  const strict = chart(buf, SR, { onsetThreshold: ONSET_THRESHOLD * 2 }).taps.length;
  assert.ok(loose >= strict, `lower threshold (${loose}) must not give fewer taps than higher (${strict})`);
  assert.ok(strict < beats.length + 4);
});
