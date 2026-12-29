// Browser app: load a song, find the beats, play the game, record a 9:16 video.
import { chart } from './chart.js';
import { drawFrame, buildTimeline, WORLDS, W, H } from './scene.js';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const el = (id) => document.getElementById(id);

const state = {
  audioCtx: null,
  buffer: null,
  taps: [],
  bpm: 0,
  timeline: null,
  startAt: 0,
  offset: 0,
  playing: false,
  source: null,
  recorder: null,
  realClock: 0,
  clockStart: 0,
};

function setStatus(text) { statusEl.textContent = text; }

let fontReady = false;
document.fonts.load('12px "Press Start 2P"').then(() => { fontReady = true; draw(0); });

function world() {
  const base = WORLDS[el('world').value] ?? WORLDS.night;
  return {
    ...base,
    title: el('title').value || base.title,
    artist: el('artist').value || base.artist,
    difficulty: el('difficulty').value || base.difficulty,
  };
}

function draw(t) {
  if (!fontReady) return;
  ctx.clearRect(0, 0, W, H);
  if (state.timeline) drawFrame(ctx, t, state.timeline, world());
  else {
    ctx.fillStyle = '#0d0a1a';
    ctx.fillRect(0, 0, W, H);
  }
}

// one frame of the loading screen
function drawIdle() {
  ctx.fillStyle = '#0d0a1a';
  ctx.fillRect(0, 0, W, H);
  if (!fontReady) return;
  ctx.fillStyle = '#ffd34d';
  ctx.font = '40px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('TAPTOEBEATS', W / 2, H / 2 - 20);
  ctx.fillStyle = '#8f86b8';
  ctx.font = '20px "Press Start 2P", monospace';
  ctx.fillText('LOAD A SONG', W / 2, H / 2 + 50);
}

async function loadSong(arrayBuffer) {
  setStatus('Reading song...');
  if (!state.audioCtx) state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const buffer = await state.audioCtx.decodeAudioData(arrayBuffer);
  state.buffer = buffer;
  setStatus('Finding beats...');
  await new Promise((r) => setTimeout(r, 30));
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < buffer.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  const result = chart(mono, buffer.sampleRate);
  state.taps = result.taps;
  state.bpm = result.bpm;
  setStatus(`${result.taps.length} taps at about ${result.bpm} BPM. Press Play.`);
  state.timeline = buildTimeline(result.taps, 0, buffer.duration);
  el('play').disabled = false;
  el('restart').disabled = false;
  el('record').disabled = false;
  draw(0);
}

function play() {
  if (!state.buffer) return;
  if (state.playing) return;
  const ac = state.audioCtx;
  const src = ac.createBufferSource();
  src.buffer = state.buffer;
  src.connect(ac.destination);
  if (state.recorder) {
    const dest = ac.createMediaStreamDestination();
    src.connect(dest);
    if (state.recorder.addAudioTrack) state.recorder.addAudioTrack(dest.stream.getAudioTracks()[0]);
  }
  const now = ac.currentTime;
  src.start(now, state.offset);
  src.onended = () => { if (state.playing) stop(); };
  state.source = src;
  state.startAt = now - state.offset;
  state.playing = true;
  state.clockStart = performance.now() / 1000 - state.offset;
  loop();
  el('pause').disabled = false;
  el('play').disabled = true;
}

function stop() {
  state.playing = false;
  el('play').disabled = false;
  el('pause').disabled = true;
  if (state.source) { try { state.source.stop(); } catch { /* already stopped */ } state.source = null; }
}

function pause() {
  if (!state.playing) return;
  state.offset = state.audioCtx.currentTime - state.startAt;
  stop();
}

function restart() {
  stop();
  state.offset = 0;
  play();
}

function loop() {
  if (!state.playing) return;
  const t = state.audioCtx.currentTime - state.startAt;
  if (state.timeline) drawFrame(ctx, t, state.timeline, world());
  if (state.recorder && t >= state.recorder.stopAt) finishRecording();
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------- recording
function pickMime() {
  const list = [
    'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

function startRecording() {
  if (!state.buffer) return;
  const stream = canvas.captureStream(30);
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    const type = mime || 'video/webm';
    const blob = new Blob(chunks, { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'taptoebeats' + (type.includes('mp4') ? '.mp4' : '.webm');
    a.click();
    setStatus(`Saved ${a.download} (${type}).`);
  };
  state.recorder = { rec, stopAt: state.buffer.duration, addAudioTrack: (track) => stream.addTrack(track) };
  state.offset = 0;
  restart();
  rec.start(100);
  setStatus('Recording the whole song in real time...');
}

function finishRecording() {
  if (!state.recorder) return;
  state.recorder.rec.stop();
  state.recorder = null;
}

// ------------------------------------------------------------- wiring
el('file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  loadSong(await file.arrayBuffer()).catch((err) => setStatus('Could not read that song: ' + err.message));
});

el('play').addEventListener('click', play);
el('pause').addEventListener('click', pause);
el('restart').addEventListener('click', restart);
el('record').addEventListener('click', startRecording);
for (const id of ['world', 'title', 'artist', 'difficulty']) el(id).addEventListener('change', () => draw(currentTime()));

async function loadDemo(path) {
  setStatus('Downloading demo song...');
  const res = await fetch(path);
  const buf = await res.arrayBuffer();
  await loadSong(buf);
}

el('demo-night').addEventListener('click', () => loadDemo('assets/audio/demo-night.mp3').catch((e) => setStatus(e.message)));
el('demo-neon').addEventListener('click', () => {
  el('world').value = 'neon';
  el('title').value = 'FADED';
  el('artist').value = 'Alan Walker';
  el('difficulty').value = 'STOMP ON THE BEAT';
  loadDemo('assets/audio/demo-faded.mp3').catch((e) => setStatus(e.message));
});
el('demo-sunset').addEventListener('click', () => loadDemo('assets/audio/demo-sunset.mp3').catch((e) => setStatus(e.message)));

function currentTime() {
  if (!state.audioCtx || !state.playing) return state.offset;
  return state.audioCtx.currentTime - state.startAt;
}

drawIdle();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); state.playing ? pause() : play(); }
});
