import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { drawFrame, buildTimeline, WORLDS, endCardLines, W, H } from '../src/scene.js';

const fontPath = path.resolve('assets/fonts/PressStart2P.ttf');
if (fs.existsSync(fontPath)) GlobalFonts.registerFromPath(fontPath, 'Press Start 2P');

function timelineOf(total = 20, dur = 30) {
  const taps = [];
  for (let i = 0; i < total; i++) taps.push({ time: 3 + i * 1.2, lane: i % 2 ? 'R' : 'L' });
  return buildTimeline(taps, 0, dur);
}

function freshCanvas() {
  const canvas = createCanvas(W, H);
  return { canvas, ctx: canvas.getContext('2d') };
}

function pixelAt(canvas, x, y) {
  const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

test('every world draws without throwing, at many times', () => {
  for (const id of Object.keys(WORLDS)) {
    const { ctx } = freshCanvas();
    const timeline = timelineOf();
    for (const t of [0, 0.5, 2.6, 4, 12.5, 29.9]) {
      assert.doesNotThrow(() => drawFrame(ctx, t, timeline, id), `world ${id} threw at t=${t}`);
    }
  }
});

test('neon world draws a full session without throwing', () => {
  const { ctx } = freshCanvas();
  const timeline = timelineOf(40, 50);
  for (let t = 0; t < 50; t += 0.5) {
    assert.doesNotThrow(() => drawFrame(ctx, t, timeline, 'neon'), `neon threw at t=${t}`);
  }
});

test('neon end card text is the reference wording', () => {
  assert.deepEqual(endCardLines(62), { count: '62 steps', question: 'how many did you get?' });
  assert.equal(endCardLines(1).count, '1 steps'.replace('steps', 'steps'));
  assert.equal(endCardLines(0).count, '0 steps');
});

test('neon end card is drawn only near the end of the clip', () => {
  const timeline = timelineOf(20, 30);
  const mid = freshCanvas();
  drawFrame(mid.ctx, 12, timeline, 'neon');
  const end = freshCanvas();
  drawFrame(end.ctx, 29.6, timeline, 'neon');
  const midPix = pixelAt(mid.canvas, 540, 1120);
  const endPix = pixelAt(end.canvas, 540, 1120);
  assert.notDeepEqual(midPix, endPix, 'the centre of the end-card area must change when the card appears');
});

test('neon steps counter counts the taps of the timeline', () => {
  const timeline = timelineOf(5, 30);
  assert.equal(timeline.total, 5);
  const { ctx } = freshCanvas();
  // drawn state does not throw and the counter uses timeline.total for the card
  drawFrame(ctx, 10, timeline, 'neon');
  assert.equal(endCardLines(timeline.total).count, '5 steps');
});

test('night and sunset still use their own HUD label (no end card)', () => {
  assert.equal(WORLDS.night.endCard, undefined);
  assert.equal(WORLDS.sunset.endCard, undefined);
  assert.equal(WORLDS.neon.endCard, true);
  assert.equal(WORLDS.neon.showSteps, true);
  assert.equal(WORLDS.neon.bigEyes, true);
});
