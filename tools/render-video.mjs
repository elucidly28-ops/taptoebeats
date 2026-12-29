// Render a finished 9:16 TapToBeats video.
// node tools/render-video.mjs --song a.wav --start 20.5 --dur 50 --world night --out out/x.mp4
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { chart } from '../src/chart.js';
import { drawFrame, buildTimeline, W, H } from '../src/scene.js';
import { decodeMono } from './decode.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const song = args.song;
let start = parseFloat(args.start ?? '0');
const dur = parseFloat(args.dur ?? '50');
const world = args.world ?? 'night';
const out = args.out ?? 'out/video.mp4';
const fps = parseInt(args.fps ?? '30', 10);
const stills = args.stills ? args.stills.split(',') : null;

const fontPath = path.resolve('assets/fonts/PressStart2P.ttf');
if (!fs.existsSync(fontPath)) {
  // the font is not committed (it is a third-party binary): fetch it once
  fs.mkdirSync(path.dirname(fontPath), { recursive: true });
  const url = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/pressstart2p/PressStart2P-Regular.ttf';
  const r = await fetch(url);
  if (!r.ok) throw new Error('could not download the font: HTTP ' + r.status);
  fs.writeFileSync(fontPath, Buffer.from(await r.arrayBuffer()));
  console.log('downloaded font to', fontPath);
}
GlobalFonts.registerFromPath(fontPath, 'Press Start 2P');

const { samples, sampleRate } = decodeMono(song, 22050);
const c = chart(samples, sampleRate, { onsetThreshold: args.threshold ? parseFloat(args.threshold) : undefined });
if (args.align !== '0') {
  // start the clip 3.3 s before a real beat so the countdown ends on the downbeat
  const first = c.taps.find((tap) => tap.time >= start + 3.3) ?? c.taps.find((tap) => tap.time >= start);
  if (first) start = Math.max(0, first.time - 3.3);
}
const timeline = buildTimeline(c.taps, start, dur);
// no tapping during the countdown
const warmup = 3.15;
timeline.events = timeline.events.filter((e) => e.time >= warmup).map((e, i) => ({ ...e, n: i + 1 }));
timeline.total = timeline.events.length;
console.log(`song=${song} taps=${timeline.total} bpm=${c.bpm} start=${start} dur=${dur}`);
if (!stills) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out.replace(/\.mp4$/, '.timeline.json'), JSON.stringify({ start, dur, tapCount: timeline.total, taps: timeline.events.map((e) => +e.time.toFixed(3)) }, null, 1));
}

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

if (stills) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  for (const s of stills) {
    const t = parseFloat(s);
    ctx.clearRect(0, 0, W, H);
    drawFrame(ctx, t, timeline, world, {});
    const file = out.replace(/\.mp4$/, `_t${t}.png`);
    fs.writeFileSync(file, canvas.toBuffer('image/png'));
    console.log('still', file);
  }
  process.exit(0);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
const frames = Math.round(dur * fps);
const tmp = out + '.video.mp4';
const ff = spawn('ffmpeg', [
  '-v', 'error', '-y',
  '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-pix_fmt', 'yuv420p', '-g', String(fps * 2),
  tmp,
], { stdio: ['pipe', 'inherit', 'inherit'] });

const t0 = Date.now();
for (let i = 0; i < frames; i++) {
  const t = i / fps;
  ctx.clearRect(0, 0, W, H);
  drawFrame(ctx, t, timeline, world, {});
  const raw = canvas.data();
  if (!ff.stdin.write(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength))) {
    await new Promise((r) => ff.stdin.once('drain', r));
  }
  if (i % 150 === 0) console.log(`frame ${i}/${frames} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
ff.stdin.end();
await new Promise((res, rej) => ff.on('close', (code) => (code === 0 ? res() : rej(new Error('ffmpeg video failed ' + code)))));

// mux the audio (trimmed to the same window, with short fades)
const mux = spawnSync('ffmpeg', [
  '-v', 'error', '-y',
  '-i', tmp,
  '-ss', String(start), '-t', String(dur), '-i', song,
  '-filter_complex', `[1:a]afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, dur - 0.7)}:d=0.7,loudnorm=I=-14:TP=-1.5:LRA=11[a]`,
  '-map', '0:v:0', '-map', '[a]',
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
  '-shortest', '-movflags', '+faststart',
  out,
], { maxBuffer: 1 << 28 });
if (mux.status !== 0) { console.error(mux.stderr.toString()); process.exit(1); }
fs.unlinkSync(tmp);
console.log('wrote', out);
