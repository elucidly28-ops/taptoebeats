// TapToBeats scene renderer. Pure canvas 2D, shared by the browser app and the
// offline video renderer (node + @napi-rs/canvas). Everything is a pure function
// of (t) so a frame can be rendered at any time, in any order.

export const W = 1080;
export const H = 1920;
const HORIZON_Y = 620;
const VP_X = 540;
const PAD_Y = 1782;
const LEAD = 1.9; // seconds a tile travels from the horizon to the pad

export const WORLDS = {
  night: {
    id: 'night',
    sky: ['#070a1f', '#141033', '#2a1b4d'],
    road: ['#3a3550', '#514a6a'],
    lane: ['#2f2a45', '#3b3557'],
    sidewalk: '#6b6480',
    footL: '#f4e7c5',
    footR: '#c9a7f0',
    padL: '#ffd34d',
    padR: '#a97bff',
    ringL: '#ffe28a',
    ringR: '#d8b6ff',
    accent: '#ffd34d',
    title: 'DO I WANNA KNOW?',
    artist: 'ARCTIC MONKEYS',
    difficulty: 'STOMP ON THE BEAT',
  },
  sunset: {
    id: 'sunset',
    sky: ['#b8442f', '#ff8a4c', '#ffc389'],
    road: ['#7b3b56', '#99506b'],
    lane: ['#4a6d78', '#3f8f8b'],
    sidewalk: '#f0b28a',
    footL: '#ffcf9b',
    footR: '#9ef0df',
    padL: '#e0402f',
    padR: '#25d5c0',
    ringL: '#ff9b86',
    ringR: '#8ff5e4',
    accent: '#ffd34d',
    title: 'HIGH HOPES',
    artist: 'PANIC! AT THE DISCO',
    difficulty: 'HARD',
  },
  // fourth style, from the @moveyourfeettohebeat "FADED" reference
  neon: {
    id: 'neon',
    sky: ['#0a0420', '#1a0740', '#2b0a55'],
    road: ['#2a0b45', '#3a1263'],
    lane: ['#ff3ea5', '#22e0ff'],
    sidewalk: '#150726',
    footL: '#ffe0f0',
    footR: '#d8f6ff',
    padL: '#ff3ea5',
    padR: '#22e0ff',
    ringL: '#ff7ac8',
    ringR: '#7af0ff',
    accent: '#ff3ea5',
    title: 'FADED',
    artist: 'Alan Walker',
    difficulty: 'STOMP ON THE BEAT',
    handle: '@moveyourfeettohebeat',
    bigEyes: true,
    showSteps: true,
    endCard: true,
  },
};

// text of the end card: "62 steps" / "how many did you get?"
export function endCardLines(total, word = 'steps') {
  return { count: `${total} ${word}`, question: 'how many did you get?' };
}

// ---------------------------------------------------------------- utilities
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;

function pxRound(v) { return Math.round(v); }

export function roadHalfWidth(y) {
  const p = clamp((y - HORIZON_Y) / (H - HORIZON_Y), 0, 1);
  return 74 + (1180 - 74) * p;
}

export function laneX(lane, y) {
  const hw = roadHalfWidth(y);
  const left = VP_X - hw, right = VP_X + hw;
  return lane === 'L' ? (left + VP_X) / 2 : (VP_X + right) / 2;
}

export const PAD_X = { L: 262, R: 818 };
export const PAD_POS = {
  L: { x: PAD_X.L, y: PAD_Y },
  R: { x: PAD_X.R, y: PAD_Y },
};

function withPixels(ctx, fn) {
  ctx.save();
  fn();
  ctx.restore();
}

// pixel text with chunky outline
export function pixelText(ctx, text, x, y, size, fill, outline = '#10091f', align = 'center', outlineSize = null) {
  ctx.save();
  ctx.font = `${size}px "Press Start 2P", monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (outline) {
    ctx.lineWidth = outlineSize ?? Math.max(4, size * 0.2);
    ctx.strokeStyle = outline;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ------------------------------------------------------------------ timeline
// Build the tap list used by the renderer: times relative to clip start.
export function buildTimeline(taps, clipStart, clipDuration, opts = {}) {
  const lead = opts.lead ?? LEAD;
  const events = taps
    .map((tap, i) => ({ time: tap.time - clipStart, lane: tap.lane, strength: tap.strength ?? 1, index: i }))
    .filter((tap) => tap.time >= -0.05 && tap.time <= clipDuration + 0.05)
    .map((tap, i) => ({ ...tap, n: i + 1 }));
  return { events, clipStart, clipDuration, lead, total: events.length };
}

function scoreAt(timeline, t) {
  let n = 0;
  let combo = 0;
  let last = -99;
  for (const e of timeline.events) {
    if (e.time <= t) {
      n++;
      if (e.time - last < 1.2) combo++; else combo = 1;
      last = e.time;
    }
  }
  return { score: n, combo: t < 0 ? 0 : combo };
}

// ------------------------------------------------------------------- drawing
export function drawFrame(ctx, t, timeline, world, opts = {}) {
  const w = world && typeof world === 'object' ? world : (WORLDS[world] ?? WORLDS.night);
  ctx.save();
  if (w.id === 'neon') {
    drawNeonSky(ctx, t, w);
    drawNeonCity(ctx, t, w);
    drawNeonMoon(ctx, t, w);
    drawNeonRoad(ctx, t, w);
    drawNeonSide(ctx, t, w);
    drawTiles(ctx, t, timeline, w);
    drawPads(ctx, t, timeline, w);
    drawShoes(ctx, t, timeline, w, opts);
    drawHud(ctx, t, timeline, w, opts);
    drawOverlays(ctx, t, timeline, w);
    ctx.restore();
    return;
  }
  drawSky(ctx, t, w);
  drawGround(ctx, t, w);
  drawFarScene(ctx, t, w);
  drawRoad(ctx, t, w);
  drawStreetProps(ctx, t, w);
  drawTiles(ctx, t, timeline, w);
  drawPads(ctx, t, timeline, w);
  drawShoes(ctx, t, timeline, w, opts);
  drawHud(ctx, t, timeline, w, opts);
  drawOverlays(ctx, t, timeline, w);
  ctx.restore();
}

function drawSky(ctx, t, w) {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 220);
  g.addColorStop(0, w.sky[0]);
  g.addColorStop(0.55, w.sky[1]);
  g.addColorStop(1, w.sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HORIZON_Y + 240);

  const rnd = mulberry32(w.id === 'night' ? 1234 : 99);
  if (w.id === 'night') {
    // stars
    for (let i = 0; i < 150; i++) {
      const x = rnd() * W, y = rnd() * (HORIZON_Y - 40), s = rnd() < 0.85 ? 2 : 3;
      const tw = 0.55 + 0.45 * Math.sin(t * 2.2 + i);
      ctx.fillStyle = `rgba(255,255,255,${(0.25 + 0.5 * rnd()) * tw})`;
      ctx.fillRect(pxRound(x), pxRound(y), s, s);
    }
    // moon
    ctx.save();
    ctx.fillStyle = '#fdf6d8';
    ctx.shadowColor = 'rgba(253,246,216,0.65)';
    ctx.shadowBlur = 70;
    ctx.beginPath(); ctx.arc(190, 300, 78, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#e8dfb8';
    ctx.beginPath(); ctx.arc(170, 282, 14, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(206, 320, 10, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(200, 268, 7, 0, Math.PI * 2); ctx.fill();
    // rain
    const rr = mulberry32(7);
    ctx.strokeStyle = 'rgba(190,205,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 110; i++) {
      const x = rr() * (W + 200) - 100;
      const speed = 900 + rr() * 700;
      const y = ((rr() * H) + t * speed) % (H + 200) - 100;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 6, y + 34);
      ctx.stroke();
    }
  } else {
    // sun with stripes
    const sx = 800, sy = 330, sr = 175;
    const gSun = ctx.createLinearGradient(0, sy - sr, 0, sy + sr);
    gSun.addColorStop(0, '#fff0a8');
    gSun.addColorStop(0.5, '#ffcf5c');
    gSun.addColorStop(1, '#ff8a4c');
    ctx.save();
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = gSun; ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    ctx.fillStyle = w.sky[1];
    for (let i = 0; i < 7; i++) {
      const yy = sy + 20 + i * 26;
      ctx.fillRect(sx - sr, yy + 3, sr * 2, 4 + i * 2.2);
    }
    ctx.restore();
    // clouds
    const cr = mulberry32(31);
    for (let i = 0; i < 9; i++) {
      const cx = cr() * W, cy = 90 + cr() * 330, cw = 90 + cr() * 130;
      ctx.fillStyle = 'rgba(255,214,190,0.55)';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(cx + k * cw * 0.42 - cw * 0.4, cy + (k % 2) * 12, cw * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // birds
    ctx.strokeStyle = 'rgba(80,40,60,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const bx = 120 + i * 95 + Math.sin(t * 0.6 + i) * 22;
      const by = 250 + i * 26 + Math.sin(t * 1.1 + i) * 10;
      const flap = Math.sin(t * 7 + i) * 6;
      ctx.beginPath();
      ctx.moveTo(bx - 12, by + flap); ctx.lineTo(bx, by); ctx.lineTo(bx + 12, by + flap);
      ctx.stroke();
    }
  }
}

function drawGround(ctx, t, w) {
  // ground plane behind the road
  const g = ctx.createLinearGradient(0, HORIZON_Y, 0, H);
  g.addColorStop(0, w.id === 'night' ? '#1a1730' : '#8a4a63');
  g.addColorStop(1, w.id === 'night' ? '#120f24' : '#6d3450');
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON_Y, W, H - HORIZON_Y);
}

function drawFarScene(ctx, t, w) {
  const rnd = mulberry32(w.id === 'night' ? 555 : 777);
  const buildings = [];
  // skyline: far, then near, on both sides of the road
  for (let layer = 0; layer < 2; layer++) {
    const baseY = HORIZON_Y + (layer === 0 ? 4 : 46);
    const scale = layer === 0 ? 0.55 : 1;
    const count = 16;
    for (let i = 0; i < count; i++) {
      const bw = (46 + rnd() * 74) * scale;
      const bh = (70 + rnd() * 210) * scale;
      const bx = -40 + i * (W + 80) / count + rnd() * 20;
      buildings.push({ bx, baseY, bw, bh, layer });
    }
  }
  for (const b of buildings) {
    const night = w.id === 'night';
    ctx.fillStyle = b.layer === 0
      ? (night ? '#231d3d' : '#c2647a')
      : (night ? '#191535' : '#a8526f');
    const top = b.baseY - b.bh;
    ctx.fillRect(pxRound(b.bx), pxRound(top), pxRound(b.bw), pxRound(b.bh));
    // roof detail
    ctx.fillStyle = night ? '#2b2450' : '#b96a80';
    ctx.fillRect(pxRound(b.bx), pxRound(top), pxRound(b.bw), 5);
    // windows
    const rw = 6, rh = 8;
    for (let x = b.bx + 6; x < b.bx + b.bw - 8; x += 14) {
      for (let y = top + 12; y < b.baseY - 12; y += 16) {
        const lit = mulberry32(Math.floor(x * 13 + y))() < (night ? 0.5 : 0.3);
        if (!lit) continue;
        ctx.fillStyle = night
          ? (rnd() < 0.25 ? 'rgba(255,220,140,0.9)' : 'rgba(180,200,255,0.55)')
          : 'rgba(255,244,200,0.75)';
        ctx.fillRect(pxRound(x), pxRound(y), rw, rh);
      }
    }
  }
  // neon signs on tall posts (night) / shop awnings (sunset)
  if (w.id === 'night') {
    const signs = [
      { x: 60, y: 700, text: 'ARCADE', c: '#ff4f8b' },
      { x: 860, y: 760, text: 'DINER', c: '#4fe3ff' },
      { x: 20, y: 940, text: 'TATTOO', c: '#b6ff4f' },
      { x: 900, y: 1010, text: 'MOTEL', c: '#ffb44f' },
      { x: 120, y: 1180, text: 'VINYL', c: '#ff6b6b' },
    ];
    for (const s of signs) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(10,8,20,0.85)';
      ctx.fillRect(s.x - 8, s.y - 26, 150, 46);
      ctx.strokeStyle = s.c;
      ctx.lineWidth = 3;
      ctx.shadowColor = s.c;
      ctx.shadowBlur = 18 + 8 * Math.sin(t * 5 + s.x);
      ctx.strokeRect(s.x - 8, s.y - 26, 150, 46);
      ctx.restore();
      pixelText(ctx, s.text, s.x + 67, s.y - 2, 17, s.c, '#0a0814');
    }
  } else {
    // shop fronts along the horizon
    const shops = [
      { x: 20, c: '#ffd166', a: '#e85d75' },
      { x: 300, c: '#8ee3c8', a: '#3d8f9b' },
      { x: 700, c: '#c9a0ff', a: '#7a4fbf' },
      { x: 950, c: '#ffb4a2', a: '#c85b62' },
    ];
    for (const s of shops) {
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, 640, 120, 70);
      ctx.fillStyle = s.a;
      for (let i = 0; i < 5; i++) ctx.fillRect(s.x + i * 24, 640, 12, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(s.x + 18, 662, 30, 34);
      ctx.fillRect(s.x + 70, 662, 30, 34);
    }
  }
  // palm trees / lamp posts at the sides of the road
  drawPalm(ctx, 40, 900, 1.5, w);
  drawPalm(ctx, 1010, 830, 1.2, w);
  drawLamp(ctx, 150, 790, w);
  drawLamp(ctx, 930, 760, w);
}

// props that sit on the sidewalks, drawn after the road so they are visible
function drawStreetProps(ctx, t, w) {
  if (w.id === 'night') {
    const signs = [
      { y: 830, side: -1, text: 'ARCADE', c: '#ff4f8b' },
      { y: 980, side: 1, text: 'DINER', c: '#4fe3ff' },
      { y: 1150, side: -1, text: 'TATTOO', c: '#b6ff4f' },
      { y: 1330, side: 1, text: 'MOTEL', c: '#ffb44f' },
      { y: 1500, side: -1, text: 'VINYL', c: '#ff6b6b' },
    ];
    for (const s of signs) {
      const hw = roadHalfWidth(s.y);
      const x = s.side < 0 ? VP_X - hw - 120 : VP_X + hw + 30;
      const scale = 0.6 + 0.55 * ((s.y - HORIZON_Y) / (H - HORIZON_Y));
      ctx.save();
      ctx.translate(x, s.y);
      ctx.scale(scale, scale);
      // post
      ctx.fillStyle = '#211b38';
      ctx.fillRect(-5, 20, 10, 120);
      // box + neon
      ctx.fillStyle = 'rgba(10,8,20,0.92)';
      ctx.fillRect(-70, -34, 140, 58);
      ctx.strokeStyle = s.c;
      ctx.lineWidth = 4;
      ctx.shadowColor = s.c;
      ctx.shadowBlur = 22 + 10 * Math.sin(t * 5 + s.y);
      ctx.strokeRect(-70, -34, 140, 58);
      ctx.restore();
      const fontSize = Math.round(15 * scale) + 3;
      pixelText(ctx, s.text, x, s.y - 6 * scale, fontSize, s.c, '#0a0814');
    }
    // rain puddle sheen on the road
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#b9c6ff';
    ctx.fillRect(0, PAD_Y + 40, W, 6 + 3 * Math.sin(t * 3));
    ctx.globalAlpha = 1;
  } else {
    // shops with awnings on the sidewalks
    const shops = [
      { y: 810, side: -1, body: '#ffd166', awning: '#e85d75' },
      { y: 1010, side: 1, body: '#8ee3c8', awning: '#3d8f9b' },
      { y: 1240, side: -1, body: '#c9a0ff', awning: '#7a4fbf' },
      { y: 1450, side: 1, body: '#ffb4a2', awning: '#c85b62' },
    ];
    for (const s of shops) {
      const hw = roadHalfWidth(s.y);
      const x = s.side < 0 ? VP_X - hw - 150 : VP_X + hw + 40;
      const scale = 0.55 + 0.6 * ((s.y - HORIZON_Y) / (H - HORIZON_Y));
      ctx.save();
      ctx.translate(x, s.y);
      ctx.scale(scale, scale);
      ctx.fillStyle = 'rgba(60,25,45,0.25)';
      ctx.fillRect(-6, 0, 132, 20);
      ctx.fillStyle = s.body;
      ctx.fillRect(0, -140, 120, 150);
      ctx.fillStyle = s.awning;
      for (let i = 0; i < 5; i++) ctx.fillRect(i * 24, -140, 12, 16);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(16, -110, 34, 42);
      ctx.fillRect(70, -110, 34, 42);
      ctx.fillStyle = s.awning;
      ctx.fillRect(52, -52, 22, 62);
      ctx.restore();
    }
    drawAnimal(ctx, 58, 1112, 0.85, 'cat', t);
    drawAnimal(ctx, 962, 1480, 1.05, 'dog', t);
    drawCar(ctx, 190, 1300, 0.9);
    drawCar(ctx, 940, 1080, 0.7);
    drawPalm(ctx, 960, 1400, 1.8, w);
    drawPalm(ctx, 70, 1500, 1.4, w);
  }
}

function drawPalm(ctx, x, y, s, w) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = w.id === 'night' ? '#241f3c' : '#8a5566';
  for (let i = 0; i < 6; i++) ctx.fillRect(-6 + i * 3, -100 + i * 17, 14 - i, 22);
  ctx.fillStyle = w.id === 'night' ? '#2f2850' : '#3f7a5c';
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i - 3) * 0.42;
    ctx.save();
    ctx.translate(0, -104);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillRect(-6, -54, 12, 54);
    ctx.restore();
  }
  ctx.restore();
}

function drawLamp(ctx, x, y, w) {
  ctx.fillStyle = w.id === 'night' ? '#2b2647' : '#7a4557';
  ctx.fillRect(x - 4, y - 150, 8, 150);
  ctx.fillRect(x - 4, y - 150, 56, 8);
  ctx.fillStyle = w.id === 'night' ? '#ffe9a8' : '#ffd9a0';
  ctx.beginPath(); ctx.arc(x + 52, y - 136, 10, 0, Math.PI * 2); ctx.fill();
  if (w.id === 'night') {
    const g = ctx.createRadialGradient(x + 52, y - 136, 2, x + 52, y - 136, 90);
    g.addColorStop(0, 'rgba(255,233,168,0.35)');
    g.addColorStop(1, 'rgba(255,233,168,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x + 52, y - 136, 90, 0, Math.PI * 2); ctx.fill();
  }
}

function drawAnimal(ctx, x, y, s, kind, t) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2 + x) * 4);
  ctx.scale(s, s);
  const body = kind === 'cat' ? '#ffca7a' : '#f6f0e6';
  ctx.fillStyle = body;
  roundRect(ctx, -26, -34, 52, 38, 10); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -44, 20, 0, Math.PI * 2); ctx.fill();
  // ears
  ctx.beginPath(); ctx.moveTo(-18, -54); ctx.lineTo(-8, -76); ctx.lineTo(-2, -56); ctx.fill();
  ctx.beginPath(); ctx.moveTo(18, -54); ctx.lineTo(8, -76); ctx.lineTo(2, -56); ctx.fill();
  // eyes + nose
  ctx.fillStyle = '#20182a';
  ctx.fillRect(-10, -48, 4, 6); ctx.fillRect(6, -48, 4, 6);
  ctx.fillRect(-2, -38, 5, 4);
  ctx.fillStyle = 'rgba(255,120,140,0.6)';
  ctx.fillRect(-16, -40, 5, 4); ctx.fillRect(12, -40, 5, 4);
  // tail
  ctx.strokeStyle = body;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(24, -26);
  ctx.quadraticCurveTo(44, -34 + Math.sin(t * 3) * 6, 40, -54);
  ctx.stroke();
  ctx.restore();
}

function drawCar(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#e8564f';
  roundRect(ctx, -44, -30, 88, 30, 8); ctx.fill();
  ctx.fillStyle = '#ffd166';
  roundRect(ctx, -30, -50, 52, 24, 8); ctx.fill();
  ctx.fillStyle = '#3a2536';
  ctx.beginPath(); ctx.arc(-24, 2, 10, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(24, 2, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(-26, -44, 18, 12); ctx.fillRect(2, -44, 16, 12);
  ctx.restore();
}

function drawRoad(ctx, t, w) {
  // sidewalks
  ctx.fillStyle = w.sidewalk;
  const topL = VP_X - roadHalfWidth(HORIZON_Y + 1), topR = VP_X + roadHalfWidth(HORIZON_Y + 1);
  const botL = VP_X - roadHalfWidth(H), botR = VP_X + roadHalfWidth(H);
  // left sidewalk region
  ctx.beginPath();
  ctx.moveTo(0, HORIZON_Y); ctx.lineTo(topL, HORIZON_Y); ctx.lineTo(botL - 120, H); ctx.lineTo(-400, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, HORIZON_Y); ctx.lineTo(topR, HORIZON_Y); ctx.lineTo(botR + 120, H); ctx.lineTo(W + 400, H);
  ctx.closePath(); ctx.fill();

  // two lanes
  for (const lane of ['L', 'R']) {
    ctx.fillStyle = w.id === 'night' ? (lane === 'L' ? '#2b2742' : '#332d4d') : (lane === 'L' ? '#8c4558' : '#3a6f79');
    ctx.beginPath();
    const y0 = HORIZON_Y, y1 = H;
    const hw0 = roadHalfWidth(y0), hw1 = roadHalfWidth(y1);
    ctx.moveTo(VP_X, y0);
    if (lane === 'L') {
      ctx.lineTo(VP_X - hw0, y0);
      ctx.lineTo(VP_X - hw1, y1);
    } else {
      ctx.lineTo(VP_X + hw0, y0);
      ctx.lineTo(VP_X + hw1, y1);
    }
    ctx.lineTo(VP_X, y1);
    ctx.closePath();
    ctx.fill();
  }
  // lane edges
  ctx.strokeStyle = w.id === 'night' ? '#cfc7e8' : '#f6e3d3';
  ctx.lineWidth = 5;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(VP_X + side * roadHalfWidth(HORIZON_Y), HORIZON_Y);
    ctx.lineTo(VP_X + side * roadHalfWidth(H), H);
    ctx.stroke();
  }
  // centre dashes rushing toward the viewer
  const dashPhase = (t * 1.15) % 0.22;
  ctx.fillStyle = w.id === 'night' ? 'rgba(230,225,255,0.75)' : 'rgba(255,245,230,0.85)';
  for (let k = 0; k < 9; k++) {
    const q = (k + dashPhase) / 9;
    if (q <= 0.02) continue;
    const y = HORIZON_Y + (H - HORIZON_Y) * (q * q);
    const hgt = 6 + 40 * q * q;
    const wdt = 3 + 16 * q * q;
    ctx.fillRect(pxRound(VP_X - wdt / 2), pxRound(y), pxRound(wdt), pxRound(hgt));
  }
  // kerb stripes
  for (const side of [-1, 1]) {
    ctx.fillStyle = w.id === 'night' ? '#4a4368' : '#d98f6b';
    ctx.beginPath();
    ctx.moveTo(VP_X + side * roadHalfWidth(HORIZON_Y), HORIZON_Y);
    ctx.lineTo(VP_X + side * (roadHalfWidth(HORIZON_Y) + 12), HORIZON_Y);
    ctx.lineTo(VP_X + side * (roadHalfWidth(H) + 130), H);
    ctx.lineTo(VP_X + side * roadHalfWidth(H), H);
    ctx.closePath();
    ctx.fill();
  }
}

function tilePos(lane, t, hitTime) {
  const q = clamp((t - (hitTime - LEAD)) / LEAD, 0, 1);
  const e = Math.pow(q, 2.1);
  const y = lerp(HORIZON_Y + 10, PAD_Y - 78, e);
  const x = lerp(VP_X + (lane === 'L' ? -46 : 46), PAD_X[lane], e);
  return { x, y, q, scale: 0.3 + 1.35 * e };
}

function drawTiles(ctx, t, timeline, w) {
  for (const e of timeline.events) {
    if (t < e.time - LEAD || t > e.time + 0.18) continue;
    const p = tilePos(e.lane, t, e.time);
    const moving = t < e.time;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.scale, p.scale);
    // fade out just before the foot so the tile never sits on the face
    const fade = p.q > 0.9 ? Math.max(0, (1 - p.q) / 0.1) : 1;
    const col = e.lane === 'L' ? w.padL : w.padR;
    // soft coloured halo behind the plate (never white, so it reads as glow)
    ctx.globalAlpha = fade * (0.22 + 0.1 * Math.sin(t * 12));
    ctx.fillStyle = col;
    roundRect(ctx, -100, -70, 200, 90, 22); ctx.fill();
    ctx.globalAlpha = fade;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, -46, -16, 92, 30, 12); ctx.fill();
    // plate
    ctx.fillStyle = col;
    roundRect(ctx, -88, -56, 176, 58, 14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    roundRect(ctx, -88, -56, 176, 16, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(20,12,30,0.9)';
    ctx.lineWidth = 6;
    roundRect(ctx, -88, -56, 176, 58, 14); ctx.stroke();
    // light streak on the plate top, while it travels
    if (moving) {
      ctx.globalAlpha = fade * 0.5;
      ctx.fillStyle = '#fff';
      roundRect(ctx, -74, -50, 148, 12, 6); ctx.fill();
    }
    ctx.restore();
  }
}

function drawPads(ctx, t, timeline, w) {
  for (const lane of ['L', 'R']) {
    const p = PAD_POS[lane];
    // last hit on this lane
    let last = null;
    for (const e of timeline.events) if (e.lane === lane && e.time <= t) last = e;
    const dt = last ? t - last.time : 99;
    const flash = dt < 0.45 ? 1 - dt / 0.45 : 0;

    ctx.save();
    ctx.translate(p.x, p.y);
    // pad
    // the pad the foot stands on
    ctx.fillStyle = 'rgba(16,10,26,0.6)';
    ctx.beginPath(); ctx.ellipse(0, 22, 214, 64, 0, 0, Math.PI * 2); ctx.fill();
    const col = lane === 'L' ? w.padL : w.padR;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, 0, 200, 58, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.ellipse(0, -10, 168, 36, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(16,10,26,0.9)';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(0, 0, 200, 58, 0, 0, Math.PI * 2); ctx.stroke();

    // halo rings, like the references
    ctx.strokeStyle = lane === 'L' ? w.ringL : w.ringR;
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.ellipse(0, 12, 242, 76, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;

    // hit ring
    if (flash > 0) {
      const k = 1 - flash;
      ctx.globalAlpha = flash;
      ctx.strokeStyle = lane === 'L' ? w.ringL : w.ringR;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.ellipse(0, 0, 200 + 130 * k, 58 + 70 * k, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = flash * 0.3;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(0, 0, 180, 48, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- the shoes
function drawShoe(ctx, t, timeline, lane, w, opts) {
  const p = PAD_POS[lane];
  const baseX = p.x + (lane === 'L' ? -14 : 14);
  const baseY = 1742;
  let last = null;
  let lastIdx = 0;
  timeline.events.forEach((e, i) => { if (e.lane === lane && e.time <= t) { last = e; lastIdx = i; } });
  let stomp = 0; // 0 rest, 1 full press
  if (last) {
    const dt = t - last.time;
    if (dt < 0.34) stomp = dt < 0.13 ? dt / 0.13 : 1 - (dt - 0.13) / 0.21;
  }
  const bob = Math.sin(t * 2.4 + (lane === 'L' ? 0 : 1.6)) * 6;
  const y = baseY - 26 * stomp + bob;
  const squash = 1 + 0.09 * stomp;
  const SCALE = 1.3;
  const isHappy = last && (t - last.time) < 0.6;
  const beatPulse = Math.max(0, Math.sin(t * 6.2 + (lane === 'L' ? 0 : 2.2)));

  ctx.save();
  ctx.translate(baseX, y);
  ctx.scale(SCALE * squash, SCALE / squash);

  if (opts.outline !== false) {
    // contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(0, 76, 132, 30, 0, 0, Math.PI * 2); ctx.fill();
  }

  const skin = lane === 'L' ? w.footL : w.footR;
  const skinDark = lane === 'L'
    ? (w.id === 'night' ? '#d8c79c' : '#e8b483')
    : (w.id === 'night' ? '#a685d8' : '#6fd8c6');
  const ol = '#1b1029';

  const drawFoot = () => {
    ctx.fillStyle = skin;
    ctx.strokeStyle = ol;
    ctx.lineWidth = 9;
    // sole
    roundRect(ctx, -104, 20, 208, 58, 22); ctx.fill(); ctx.stroke();
    // heel/body
    roundRect(ctx, -108, -44, 216, 76, 26); ctx.fill(); ctx.stroke();
    // toes
    for (let i = 0; i < 4; i++) {
      const tw = 38 - i * 3;
      const tx = -96 + i * 52;
      roundRect(ctx, tx, -84 - (i === 0 ? 8 : 0), tw, 46, 14);
      ctx.fill(); ctx.stroke();
    }
    // highlight
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    roundRect(ctx, -88, -36, 62, 22, 10); ctx.fill();
    ctx.fillStyle = skinDark;
    roundRect(ctx, -96, 44, 192, 16, 8); ctx.fill();
  };
  drawFoot();

  // face on the heel/body
  if (w.bigEyes) {
    // big cartoon eyes with a coloured iris, like the FADED reference
    const look = lane === 'L' ? 4 : -4;
    for (const ex of [-36, 34]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(ex, -14, 30, 32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = ol; ctx.lineWidth = 5; ctx.stroke();
      ctx.fillStyle = lane === 'L' ? '#ff3ea5' : '#22e0ff';
      ctx.beginPath(); ctx.ellipse(ex + look, -10, 15, 19, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#200b2e';
      ctx.beginPath(); ctx.ellipse(ex + look, -10, 7, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex + look + 6, -18, 4, 0, Math.PI * 2); ctx.fill();
    }
    // mouth
    ctx.strokeStyle = ol;
    ctx.lineWidth = 6;
    ctx.beginPath();
    if (isHappy) ctx.arc(-1, 8, 22, 0.12 * Math.PI, 0.88 * Math.PI);
    else { ctx.moveTo(-18, 14); ctx.lineTo(4, 14); }
    ctx.stroke();
  } else {
  const blink = (Math.sin(t * 1.3 + (lane === 'L' ? 0 : 2)) > 0.97) ? 0.15 : 1;
  ctx.fillStyle = ol;
  const eyeH = Math.round(16 * blink) + 2;
  ctx.fillRect(-56, -26, 12, eyeH);
  ctx.fillRect(28, -26, 12, eyeH);
  // mouth: open when happy
  ctx.strokeStyle = ol;
  ctx.lineWidth = 6;
  ctx.beginPath();
  if (isHappy) {
    ctx.arc(-6, -2, 20, 0.15 * Math.PI, 0.85 * Math.PI);
  } else {
    ctx.moveTo(-22, 4); ctx.lineTo(-2, 4);
  }
  ctx.stroke();
  }
  // blush
  ctx.fillStyle = 'rgba(255,120,150,0.55)';
  ctx.fillRect(-74, -6, 16, 9);
  ctx.fillRect(50, -6, 16, 9);
  // beat sparkle above the foot
  if (beatPulse > 0.7 && lane === 'L' || beatPulse > 0.7 && lane === 'R') {
    ctx.globalAlpha = (beatPulse - 0.7) * 2;
    ctx.fillStyle = '#fff';
    ctx.fillRect(-4, -116, 8, 8);
    ctx.fillRect(-20, -100, 6, 6);
    ctx.fillRect(12, -100, 6, 6);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // label
  pixelText(ctx, lane === 'L' ? 'LEFT' : 'RIGHT', baseX, 1888, 26, '#fff', '#170f28');
}

function drawShoes(ctx, t, timeline, w) {
  drawShoe(ctx, t, timeline, 'L', w, {});
  drawShoe(ctx, t, timeline, 'R', w, {});
}

// ---------------------------------------------------------------------- HUD
function drawHud(ctx, t, timeline, w, opts) {
  const { score, combo } = scoreAt(timeline, t);

  if (w.id === 'neon') { drawNeonHeader(ctx, t, timeline, w, score); } else {
  // top banner
  ctx.save();
  ctx.fillStyle = 'rgba(20,12,32,0.82)';
  roundRect(ctx, 60, 30, W - 120, 158, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 4;
  roundRect(ctx, 60, 30, W - 120, 158, 18); ctx.stroke();
  ctx.restore();

  const title = w.title;
  const titleSize = title.length > 12 ? 48 : 58;
  pixelText(ctx, title, 540, 82, titleSize, w.id === 'night' ? '#ffd9a0' : '#fff3d0', '#10091f');
  pixelText(ctx, w.artist, 540, 126, 22, '#e9e2ff', '#10091f');

  // music box bar with walking notes
  const barX = 210, barY = 150, barW = 660, barH = 22;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, barX, barY, barW, barH, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 3;
  roundRect(ctx, barX, barY, barW, barH, 10); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const nx = barX + 26 + ((i * 150 + t * 90) % (barW - 40));
    const ny = barY + barH / 2 + Math.sin(t * 4 + i) * 3;
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(pxRound(nx), pxRound(ny - 4), 9, 9);
    ctx.fillRect(pxRound(nx + 9), pxRound(ny - 4), 3, 10);
  }
  pixelText(ctx, w.difficulty, 540, 220, 24, w.id === 'night' ? '#c8b8ff' : '#ffe9b8', '#10091f');

  // score between / under the feet area
  const label = `${score} OF ${timeline.total}`;
  pixelText(ctx, label, 540, 1596, 30, '#fff', '#170f28');
  }

  // combo box
  if (combo >= 2) {
    const pop = clamp(1 - (t - lastEventTime(timeline, t)) / 0.25, 0, 1);
    ctx.save();
    const bx = 44, by = 1250, bw = 240, bh = 112;
    ctx.translate(bx + bw / 2, by + bh / 2);
    const sc = 1 + 0.08 * pop;
    ctx.scale(sc, sc);
    ctx.fillStyle = 'rgba(14,10,26,0.86)';
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 14); ctx.fill();
    ctx.strokeStyle = '#4fd6ff';
    ctx.lineWidth = 5;
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 14); ctx.stroke();
    pixelText(ctx, `X${combo}`, 0, -16, 40, '#7fe3ff', '#0a1420');
    pixelText(ctx, 'COMBO', 0, 30, 20, '#bfefff', '#0a1420');
    ctx.restore();
  }

  // "+1" popups at the pads
  for (const e of timeline.events) {
    const dt = t - e.time;
    if (dt < 0 || dt > 0.7) continue;
    const p = PAD_POS[e.lane];
    const k = dt / 0.7;
    ctx.save();
    ctx.globalAlpha = 1 - k * k;
    const dir = e.lane === 'L' ? -1 : 1;
    pixelText(ctx, '+1', p.x + dir * 168 + k * 16 * dir, p.y - 224 - k * 110, 32, '#fff6b8', '#2a1a0a');
    ctx.restore();
  }

  // flap word on the last hit
  let last = null;
  for (const e of timeline.events) if (e.time <= t) last = e;
  if (last) {
    const dt = t - last.time;
    if (dt < 0.62) {
      const k = dt / 0.62;
      const both = wasBoth(timeline, last);
      const text = both ? 'BOTH!' : 'PERFECT';
      const scale = 1 + 0.35 * Math.max(0, 0.18 - dt) / 0.18;
      ctx.save();
      ctx.globalAlpha = dt > 0.42 ? 1 - (dt - 0.42) / 0.2 : 1;
      ctx.translate(540, 1225 - k * 46);
      ctx.scale(scale, scale);
      // flap background
      ctx.fillStyle = 'rgba(16,10,26,0.8)';
      const tw = text.length * 24 + 52;
      roundRect(ctx, -tw / 2, -36, tw, 70, 12); ctx.fill();
      ctx.strokeStyle = both ? '#ff7fd0' : '#ffd34d';
      ctx.lineWidth = 5;
      roundRect(ctx, -tw / 2, -36, tw, 70, 12); ctx.stroke();
      pixelText(ctx, text, 0, 0, 34, both ? '#ffd0f0' : '#fff3b0', '#170f28');
      ctx.restore();
    }
  }
}

function lastEventTime(timeline, t) {
  let last = -99;
  for (const e of timeline.events) if (e.time <= t) last = e.time;
  return last;
}

function wasBoth(timeline, e) {
  for (const o of timeline.events) {
    if (o !== e && Math.abs(o.time - e.time) < 0.09) return true;
  }
  return false;
}

function drawOverlays(ctx, t, timeline, w) {
  // countdown before the first beat
  const goAt = 2.6;
  if (t < goAt + 0.7) {
    let text = '';
    let size = 150;
    if (t < 0.7) text = 'GET READY';
    else if (t < 1.3) text = '3';
    else if (t < 1.9) text = '2';
    else if (t < 2.4) text = '1';
    else text = 'GO!';
    if (text === 'GET READY') size = 54;
    const pulse = 1 + 0.12 * Math.sin(t * 14);
    ctx.save();
    ctx.translate(540, 900);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(12,8,22,0.55)';
    const tw = text.length * size * 0.62 + 60;
    roundRect(ctx, -tw / 2, -size * 0.7, tw, size * 1.4, 18); ctx.fill();
    pixelText(ctx, text, 0, 0, size, '#fff6c8', '#170f28');
    ctx.restore();
  }
  // vignette for readability (the neon world keeps its bright header)
  if (w.id !== 'neon') {
    const g = ctx.createRadialGradient(540, 1100, 420, 540, 1000, 1250);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  // end card: "N steps / how many did you get?"
  if (w.endCard && t >= (timeline.clipDuration ?? 0) - 3.0) {
    const lines = endCardLines(timeline.total);
    const k = clamp((t - ((timeline.clipDuration ?? 0) - 3.0)) / 0.3, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.3 + 0.7 * k;
    ctx.translate(540, 1120);
    ctx.scale(0.8 + 0.2 * k, 0.8 + 0.2 * k);
    ctx.fillStyle = 'rgba(58,18,70,0.9)';
    roundRect(ctx, -380, -110, 760, 220, 34); ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,220,0.85)';
    ctx.lineWidth = 5;
    roundRect(ctx, -380, -110, 760, 220, 34); ctx.stroke();
    pixelText(ctx, lines.count, 0, -28, 52, '#ff9be0', '#2a0a2a');
    pixelText(ctx, lines.question, 0, 48, 26, '#ffd9f2', '#2a0a2a');
    ctx.restore();
  }
  // end fade
  const fadeOut = clamp((t - (timeline.clipDuration - 0.6)) / 0.6, 0, 1);
  if (fadeOut > 0) {
    ctx.fillStyle = `rgba(0,0,0,${fadeOut})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ------------------------------------------------------------- neon world
// The "neon" world comes from the @moveyourfeettohebeat "FADED" reference:
// synthwave night city, big pale pink moon, purple grid road with a pink left
// lane and a cyan right lane, feet with big eyes, N STEPS between them.

function drawNeonSky(ctx, t, w) {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON_Y);
  g.addColorStop(0, '#0a0420');
  g.addColorStop(0.6, '#1a0740');
  g.addColorStop(1, '#2b0a55');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HORIZON_Y + 40);

  const rnd = mulberry32(4242);
  for (let i = 0; i < 230; i++) {
    const x = rnd() * W, y = rnd() * (HORIZON_Y - 40), s = rnd() < 0.8 ? 2 : 3;
    const tw = 0.5 + 0.5 * Math.sin(t * 2.4 + i);
    ctx.fillStyle = `rgba(255,255,255,${(0.2 + 0.6 * rnd()) * tw})`;
    ctx.fillRect(pxRound(x), pxRound(y), s, s);
  }

  const hg = ctx.createLinearGradient(0, HORIZON_Y - 240, 0, HORIZON_Y + 20);
  hg.addColorStop(0, 'rgba(255,62,165,0)');
  hg.addColorStop(1, 'rgba(255,62,165,0.3)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, HORIZON_Y - 240, W, 260);
}

function drawNeonCity(ctx, t, w) {
  const layers = [
    { seed: 17, baseY: HORIZON_Y + 4, minH: 120, maxH: 300, minW: 54, maxW: 96, n: 15, edge: '#ff3ea5' },
    { seed: 91, baseY: HORIZON_Y + 26, minH: 190, maxH: 470, minW: 74, maxW: 140, n: 11, edge: '#22e0ff' },
  ];
  for (const L of layers) {
    const rnd = mulberry32(L.seed);
    for (let i = 0; i < L.n; i++) {
      const bw = L.minW + rnd() * (L.maxW - L.minW);
      const bh = L.minH + rnd() * (L.maxH - L.minH);
      const bx = -30 + i * (W + 60) / L.n + rnd() * 24;
      const top = L.baseY - bh;
      ctx.fillStyle = '#0d0620';
      ctx.fillRect(pxRound(bx), pxRound(top), pxRound(bw), pxRound(bh));
      ctx.save();
      ctx.strokeStyle = L.edge;
      ctx.lineWidth = 3;
      ctx.shadowColor = L.edge;
      ctx.shadowBlur = 16;
      ctx.strokeRect(pxRound(bx), pxRound(top), pxRound(bw), pxRound(bh));
      ctx.restore();
      // roof line detail
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pxRound(bx + 6), pxRound(top + 16));
      ctx.lineTo(pxRound(bx + bw - 6), pxRound(top + 16));
      ctx.stroke();
      // a few lit windows
      const wr = mulberry32(Math.floor(bx * 7 + bh));
      ctx.fillStyle = 'rgba(180,230,255,0.55)';
      for (let k = 0; k < 10; k++) {
        if (wr() < 0.45) continue;
        const wx = bx + 8 + wr() * (bw - 20);
        const wy = top + 26 + wr() * (bh - 40);
        ctx.fillRect(pxRound(wx), pxRound(wy), 4, 6);
      }
    }
  }
}

function drawNeonMoon(ctx, t, w) {
  const cx = 540, cy = 468, r = 172;
  ctx.save();
  ctx.shadowColor = 'rgba(255,170,235,0.8)';
  ctx.shadowBlur = 70;
  ctx.fillStyle = '#f9dcef';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // uneven, drippy bottom edge
  ctx.fillStyle = '#f9dcef';
  for (let i = 0; i < 7; i++) {
    const bx = cx - 150 + i * 50;
    ctx.beginPath();
    ctx.arc(bx, cy + r - 26 + Math.sin(i * 1.7) * 6, 26 + 7 * Math.sin(i * 2.1 + 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  // soft craters
  ctx.fillStyle = 'rgba(226,180,214,0.75)';
  ctx.beginPath(); ctx.arc(cx - 72, cy - 44, 30, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + 62, cy + 12, 22, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + 12, cy - 92, 15, 0, Math.PI * 2); ctx.fill();
}

function drawNeonRoad(ctx, t, w) {
  const g = ctx.createLinearGradient(0, HORIZON_Y, 0, H);
  g.addColorStop(0, '#1a0733');
  g.addColorStop(1, '#10042a');
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON_Y, W, H - HORIZON_Y);

  const topL = VP_X - roadHalfWidth(HORIZON_Y), topR = VP_X + roadHalfWidth(HORIZON_Y);
  const botL = VP_X - roadHalfWidth(H), botR = VP_X + roadHalfWidth(H);

  ctx.fillStyle = '#2a0b45';
  ctx.beginPath();
  ctx.moveTo(topL, HORIZON_Y); ctx.lineTo(topR, HORIZON_Y);
  ctx.lineTo(botR, H); ctx.lineTo(botL, H);
  ctx.closePath(); ctx.fill();

  // lane tints: pink on the left, cyan on the right
  ctx.fillStyle = 'rgba(255,62,165,0.16)';
  ctx.beginPath();
  ctx.moveTo(VP_X, HORIZON_Y); ctx.lineTo(topL, HORIZON_Y);
  ctx.lineTo(botL, H); ctx.lineTo(VP_X, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(34,224,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(VP_X, HORIZON_Y); ctx.lineTo(topR, HORIZON_Y);
  ctx.lineTo(botR, H); ctx.lineTo(VP_X, H);
  ctx.closePath(); ctx.fill();

  // purple grid
  ctx.strokeStyle = 'rgba(190,120,255,0.45)';
  ctx.lineWidth = 2;
  for (let k = 1; k <= 14; k++) {
    const q = k / 14;
    const y = HORIZON_Y + (H - HORIZON_Y) * Math.pow(q, 1.9);
    const hw = roadHalfWidth(y);
    ctx.beginPath(); ctx.moveTo(VP_X - hw, y); ctx.lineTo(VP_X + hw, y); ctx.stroke();
  }
  for (let i = -6; i <= 6; i++) {
    ctx.beginPath();
    ctx.moveTo(VP_X, HORIZON_Y);
    ctx.lineTo(VP_X + i * (1180 / 6), H);
    ctx.stroke();
  }

  // glowing lane edges
  ctx.save();
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#ff3ea5';
  ctx.shadowColor = '#ff3ea5';
  ctx.shadowBlur = 28;
  ctx.beginPath(); ctx.moveTo(topL, HORIZON_Y); ctx.lineTo(botL, H); ctx.stroke();
  ctx.strokeStyle = '#22e0ff';
  ctx.shadowColor = '#22e0ff';
  ctx.beginPath(); ctx.moveTo(topR, HORIZON_Y); ctx.lineTo(botR, H); ctx.stroke();
  ctx.restore();

  // centre dashes
  const dashPhase = (t * 1.3) % 0.25;
  ctx.fillStyle = 'rgba(245,235,255,0.9)';
  for (let k = 0; k < 10; k++) {
    const q = (k + dashPhase) / 10;
    if (q <= 0.02) continue;
    const y = HORIZON_Y + (H - HORIZON_Y) * (q * q);
    const hgt = 8 + 46 * q * q;
    const wdt = 4 + 18 * q * q;
    ctx.fillRect(pxRound(VP_X - wdt / 2), pxRound(y), pxRound(wdt), pxRound(hgt));
  }
}

// glowing lamps and dots along the neon sidewalks
function drawNeonSide(ctx, t, w) {
  for (const side of [-1, 1]) {
    const col = side < 0 ? '#ff3ea5' : '#22e0ff';
    for (let k = 0; k < 6; k++) {
      const q = (k + ((t * 0.55) % 1)) / 6;
      const y = HORIZON_Y + (H - HORIZON_Y) * (q * q);
      const hw = roadHalfWidth(y);
      const x = VP_X + side * (hw + 46 + 60 * q);
      const r = 6 + 20 * q * q;
      ctx.save();
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 26;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}

// header of the neon world: handle, title, artist, progress bar, N STEPS
function drawNeonHeader(ctx, t, timeline, w, score) {
  ctx.save();
  ctx.fillStyle = 'rgba(240,220,255,0.16)';
  roundRect(ctx, 250, 26, 580, 52, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  roundRect(ctx, 250, 26, 580, 52, 26); ctx.stroke();
  ctx.restore();
  pixelText(ctx, w.handle ?? '@moveyourfeettohebeat', 540, 53, 19, '#f4e9ff', '#1a0a2a');

  ctx.save();
  ctx.shadowColor = '#ff5ab8';
  ctx.shadowBlur = 36;
  pixelText(ctx, w.title, 540, 152, 96, '#fff', '#2a0a2a', 'center', 12);
  ctx.restore();
  pixelText(ctx, w.artist, 540, 222, 30, '#d9c9ff', '#1a0a2a');

  const bx = 150, by = 268, bw = 780, bh = 12;
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, bx, by, bw, bh, 6); ctx.fill();
  const prog = clamp(t / (timeline.clipDuration || 1), 0, 1);
  const pg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  pg.addColorStop(0, '#ff3ea5');
  pg.addColorStop(1, '#22e0ff');
  ctx.fillStyle = pg;
  roundRect(ctx, bx, by, Math.max(6, bw * prog), bh, 6); ctx.fill();

  // steps counter between the feet, on a dark plate so the road lines stay behind it
  ctx.fillStyle = 'rgba(14,5,28,0.88)';
  roundRect(ctx, 448, 1704, 184, 108, 22); ctx.fill();
  ctx.strokeStyle = 'rgba(255,150,220,0.5)';
  ctx.lineWidth = 3;
  roundRect(ctx, 448, 1704, 184, 108, 22); ctx.stroke();
  pixelText(ctx, String(score), 540, 1750, 62, '#fff', '#1a0a2a');
  pixelText(ctx, 'STEPS', 540, 1812, 22, '#ffd7f0', '#1a0a2a');
}
