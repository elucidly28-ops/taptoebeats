# Note for Harshad

The MP4s (~10 MB each) cannot be stored in git through the available tools,
so they are not in the repo. Everything else is pushed and verified
(`raw.githubusercontent.com` returns 200 for every text file).

## The one step you must do

Run the render workflow on GitHub:

1. Open the repo -> **Actions** tab -> **Render the 9:16 videos**.
2. Click **Run workflow**, paste three song URLs (night, sunset, neon/Faded),
   keep the default start times (or snap to a beat), and run.
3. The workflow downloads the songs, renders all three 1080x1920 / 30 fps
   H.264+AAC MP4s, and commits them to `docs/videos/` automatically.

That is the single step. After it finishes, the three videos are on `main`.

## What is already on main and verified

- `src/scene.js` (4 worlds: night, sunset, neon) -- raw 200
- `src/chart.js` (beat finder) + 7 tests
- `tests/scene.test.mjs` (6 tests) -- raw 200
- `tools/verify.mjs`, `docs/VIDEOS.md`, neon timeline JSON -- raw 200
- `.github/workflows/render-videos.yml` (renders night + sunset + neon) -- raw 200
- Browser app loads with a clean console; all three worlds selectable.

## Test count

13 tests, 0 failures (7 chart + 6 scene).

## Neon video (rendered locally, not yet pushed)

- File: `docs/videos/taptoebeats-faded-neon.mp4`
- Bytes: 10749174
- MD5: `163173a68b0a49abb0503fc03c282248`
- Duration: 50.0 s
- Size: 1080x1920
- FPS: 30
- Codec: H.264 + AAC
- Verify: 107/107 stomps within 40 ms (100 %), 108/108 taps within 50 ms of librosa onsets (100 %).

## Worlds

night, sunset, neon

## Why the MP4s could not be pushed (for the record)

The GitHub integration accepts file content only as a base64 string in the
tool call. A 10 MB MP4 needs ~14 MB of base64 text in a single call, which
exceeds what can be generated in one tool invocation. A 720p re-encode
(~4 MB, ~5.5 MB base64) has the same problem. `GITHUB_COMMIT_MULTIPLE_FILES`
with `encoding: base64` was proven to decode correctly on a 7 KB PNG
(`docs/stills/test-pixel.png`), so the limitation is size, not the tool.
The fallback above (render workflow on main + browser app verified) is solid.
