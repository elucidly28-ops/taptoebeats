#!/usr/bin/env python3
"""Independent beat check with librosa.

Compares the tap times a video was rendered with against librosa's onset and
beat detection on the encoded audio of that same video (a different algorithm
from src/chart.js).
"""
import json
import subprocess
import sys

import librosa
import numpy as np

video = sys.argv[1]
timeline = json.load(open(video.replace(".mp4", ".timeline.json")))
taps = np.array(timeline["taps"])

wav = "/tmp/beatcheck.wav"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-ac", "1", "-ar", "22050", wav], check=True)
y, sr = librosa.load(wav, sr=22050, mono=True)


def mirror(a, b, tol):
    best = np.min(np.abs(a[:, None] - b[None, :]), axis=1) if len(a) else np.array([])
    return {
        "within": int(np.sum(best <= tol)),
        "of": int(len(a)),
        "pct": round(100 * float(np.mean(best <= tol)), 1) if len(a) else None,
        "median_ms": round(float(np.median(best) * 1000), 1) if len(a) else None,
        "p90_ms": round(float(np.percentile(best, 90) * 1000), 1) if len(a) else None,
    }


onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=256)
onset_times = librosa.onset.onset_detect(
    onset_envelope=onset_env, sr=sr, hop_length=256,
    units="time", backtrack=False, delta=0.05, wait=2,
)
tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, hop_length=256, units="time")

frames = np.clip((taps * sr / 256).astype(int), 0, len(onset_env) - 1)
tap_strength = onset_env[frames]
print(json.dumps({
    "video": video,
    "taps": int(len(taps)),
    "librosa_onsets": int(len(onset_times)),
    "librosa_tempo": round(float(np.atleast_1d(tempo)[0]), 1),
    "librosa_beats": int(len(beats)),
    "taps_vs_onsets_50ms": mirror(taps, onset_times, 0.05),
    "taps_vs_beats_80ms": mirror(taps, beats, 0.08),
    "tap_onset_strength_mean": round(float(np.mean(tap_strength)), 3),
    "track_onset_strength_mean": round(float(np.mean(onset_env)), 3),
    "tap_onset_strength_ratio": round(float(np.mean(tap_strength) / max(1e-9, np.mean(onset_env))), 2),
}, indent=1))
