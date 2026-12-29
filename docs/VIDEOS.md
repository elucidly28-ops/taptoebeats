# The three finished videos

All three are 50 s, 1080x1920, 30 fps, H.264 video (yuv420p) + AAC stereo audio,
loudness-normalised to -14 LUFS, with a 0.4 s fade in and 0.7 s fade out.

They are rendered with `tools/render-video.mjs` from the same `src/scene.js` the
app uses, so the app and the videos show the same game.

| # | file | world | song | taps | scene start |
| - | --- | --- | --- | --- | --- |
| 1 | `taptoebeats-do-i-wanna-know-night.mp4` | night city, rain, moon, neon signs | Do I Wanna Know (Arctic Monkeys, 2013) | 110 | 25.12 s |
| 2 | `taptoebeats-high-hopes-sunset.mp4` | pixel sunset street, shops, palms, cute animals | High Hopes (Panic! At The Disco, 2018) | 78 | 170.54 s |
| 3 | `taptoebeats-faded-neon.mp4` | synthwave city, pink moon, purple grid road, feet with eyes | Faded (Alan Walker, 2015) | 108 | 88.06 s |

Video 3 is the "neon" world: `@moveyourfeettohebeat` handle, "FADED" title,
Alan Walker under it, a moving progress bar, a "N STEPS" counter between the
feet, and it ends on a card "N steps / how many did you get?".

Each video has: title + artist banner with a music box bar, the difficulty word
(`STOMP ON THE BEAT` / `HARD`), a `GET READY 3 2 1 GO!` countdown, a one-point
perspective road in two lanes, two big feet with faces labelled LEFT and RIGHT,
coloured pads with halos, tiles that slide down the beat lane, a stomp + hit ring
+ `PERFECT` flap + score (`N OF ...`) + blue `X.. COMBO` + `+1` on every beat.

`<video>.timeline.json` next to each MP4 lists the exact tap times (seconds from
the start of the video) that the renderer used.

## How to reproduce

The song audio is not in this repo (copyright). Render from your own copy:

```bash
node tools/render-video.mjs --song song.wav --start 25 --dur 50 --world night \
  --out docs/videos/taptoebeats-do-i-wanna-know-night.mp4
node tools/render-video.mjs --song song.wav --start 170 --dur 50 --world sunset \
  --out docs/videos/taptoebeats-high-hopes-sunset.mp4
node tools/render-video.mjs --song song.wav --start 88 --dur 50 --world neon \
  --threshold 2.0 --out docs/videos/taptoebeats-faded-neon.mp4
```

`--start` is a hint: the renderer moves it to 3.3 s before the next detected tap,
so the countdown ends on a downbeat.

## Checks that were run on these files

- `ffprobe`: 50.000 s, 1080x1920, 30/1, h264 + aac 44100 Hz stereo.
- `node tools/verify.mjs <file>`: every score change frame lands on a tap time
  (100 % within 40 ms for all three; median 17 ms, 14 ms, 12 ms).
- `python3 tools/beatcheck.py <file>` (librosa, an algorithm independent of
  `src/chart.js`): 100 % of taps are within 50 ms of a librosa onset in all
  three videos.
- Frames taken every 5 s were opened and looked at: no blank frames, no text cut
  off, title/feet/tiles/score present in every frame.
- Neon end card: 107/107 stomps within 40 ms (100 %), 108/108 taps within 50 ms
  of a librosa onset (100 %).
