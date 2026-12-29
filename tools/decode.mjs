import { spawnSync } from 'node:child_process';
export function decodeMono(path, sr = 22050) {
  const r = spawnSync('ffmpeg', ['-v','error','-i',path,'-ac','1','-ar',String(sr),'-f','f32le','-'], { maxBuffer: 1<<30 });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + r.stderr);
  const buf = r.stdout;
  const out = new Float32Array(buf.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = buf.readFloatLE(i * 4);
  return { samples: out, sampleRate: sr };
}
