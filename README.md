# TapToBeats

Tap-along beat videos. Load a song, and the app finds the beats, places the taps
on the real beat, and plays a pixel-art stomp game in 9:16. Record it with the
song audio.

Two finished videos are in [`docs/videos/`](docs/videos):

| video | world | length | size |
| --- | --- | --- | --- |
| `taptoebeats-do-i-wanna-know-night.mp4` | night city, rain, moon | 50 s | 1080x1920, 30 fps, H.264 + AAC |
| `taptoebeats-high-hopes-sunset.mp4` | bright pixel sunset street | 50 s | 1080x1920, 30 fps, H.264 + AAC |

## Run the app

```bash
npm install          # @napi-rs/canvas is only needed by the offline renderer
npx serve -l 3000 .  # any static server works; ES modules need http(s)
```

Open the page, press **Demo 1 / Demo 2** (or load any audio file), then **Play**.
**Record 9:16** writes the whole song in real time: MP4 with H.264 + AAC when the
browser supports it, WebM otherwise. The demo songs are the exact 50 s audio of
the two finished videos.

## The beat finder: `chart()`

`chart(audioSamples, sampleRate, opts)` in [`src/chart.js`](src/chart.js) returns
`{ taps: [{time, lane, strength}], bpm, duration }`.

It runs spectral-flux onset detection and keeps a tap only when a clear new
sound starts:

- only a local flux peak clearly above the local mean (`ONSET_THRESHOLD`) counts;
- the peak must rise clearly above the ringing tail just before it (`TAIL_RATIO`);
- a refractory gap (`MIN_GAP_MS`) stops two taps landing on the same sound;
- a tap that repeats a quieter, near-identical sound inside `ECHO_WINDOW_MS` is
  an echo and is dropped;
- nothing is added between onsets, so there is no grid filling.

The taps alternate left and right so both feet work.

### The number to tune the tap count

**`ONSET_THRESHOLD`** (default `1.6`, top of `src/chart.js`).

- Raise it for **fewer** taps. Only very clear new sounds pass.
- Lower it for **more** taps.

`MIN_GAP_MS` (default `110`) also matters: raise it to keep two taps off the same
sound more strictly, lower it to allow faster runs.

## Tests

```bash
npm test
```

`tests/chart.test.mjs` has 7 tests:

1. click track, taps land within 30 ms of each beat
2. silence gives no taps
3. steady pad gives no taps
4. click followed by 3 echoes gives one tap only
5. no gap filling: sparse clicks stay sparse
6. no two taps closer than the refractory gap
7. `ONSET_THRESHOLD` changes the tap count in the documented direction

## Render a video without a browser

```bash
node tools/render-video.mjs --song path/to/song.wav --start 25 --dur 50 \
  --world night --out docs/videos/my-video.mp4
```

The renderer draws every frame with the same `src/scene.js` code the app uses,
pipes raw frames to ffmpeg (H.264, yuv420p) and muxes the trimmed song (AAC 160k,
loudness-normalised). Frame times are a pure function of `t`, so a render is
deterministic.

Other tools: `tools/analyze.mjs` (tap count, tempo), `tools/pickstart.mjs` (best
50 s window), `tools/verify.mjs` (compares stomp frames with audio onsets),
`tools/beatcheck.py` (independent librosa onset and beat check).

## Layout

```
index.html          the app
src/chart.js        beat finder (no DOM, no deps)
src/scene.js        9:16 pixel-art game renderer (plain canvas 2D)
src/app.js          app wiring: load, play, record
tools/              offline render + checks
tests/              chart() tests
```
