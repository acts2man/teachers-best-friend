#!/usr/bin/env python3
"""Keep the liveliest take of each sentence and join them (2026-12-17; called by voice-parts.cjs).

  python3 pick-parts.py <dir with pP-vV-tK.wav> <number of parts> <gap seconds> <out.wav>   (needs librosa)

Each take is trimmed of silence at both ends, then scored: higher and wider pitch, more energy, no breath or
unvoiced sound before the first word, no long sound after the last word (a sigh), and a length close to the
other takes of the same sentence (a take much longer than its siblings has usually stumbled or repeated).
The best take of each part is written, in order, with `gap` seconds of silence between parts.
"""
import glob, os, sys
import numpy as np, librosa, soundfile as sf

SR = 44100; HOP = 441

def trim(y):
    rms = 20 * np.log10(librosa.feature.rms(y=y, frame_length=2 * HOP, hop_length=HOP)[0] + 1e-9)
    loud = np.percentile(rms, 95); on = np.where(rms > loud - 42)[0]
    if not len(on): return y
    a = max(0, on[0] * HOP - int(0.03 * SR)); b = min(len(y), (on[-1] + 1) * HOP + int(0.06 * SR))
    y = y[a:b].copy(); f = int(0.015 * SR)
    y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return y

def features(y):
    f0, voiced, _ = librosa.pyin(y, fmin=60, fmax=330, sr=SR, frame_length=2048, hop_length=HOP)
    pitch = f0[~np.isnan(f0)]
    rms = librosa.feature.rms(y=y, frame_length=2 * HOP, hop_length=HOP)[0]
    vi = np.where(voiced)[0]
    lead = (vi[0] * HOP / SR) if len(vi) else 1.0                 # sound before the first voiced frame
    tail = ((len(voiced) - 1 - vi[-1]) * HOP / SR) if len(vi) else 1.0
    return {
        'med': float(np.median(pitch)) if len(pitch) else 0.0,
        'p90': float(np.percentile(pitch, 90)) if len(pitch) else 0.0,
        'loud': float(20 * np.log10(np.mean(rms) + 1e-9)),
        'lead': lead, 'tail': tail, 'len': len(y) / SR,
    }

def z(vals):
    v = np.array(vals, dtype=float); s = v.std()
    return (v - v.mean()) / s if s > 1e-6 else np.zeros_like(v)

def main():
    d, nparts, gap, out = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
    pieces = []
    for p in range(1, nparts + 1):
        files = sorted(glob.glob(os.path.join(d, f'p{p}-v*-t*.wav')))
        ys = [trim(librosa.load(f, sr=SR, mono=True)[0]) for f in files]
        fs = [features(y) for y in ys]
        L = np.median([x['len'] for x in fs])
        score = z([x['med'] for x in fs]) + z([x['p90'] for x in fs]) + 0.6 * z([x['loud'] for x in fs])
        score -= np.array([4 * max(0, x['lead'] - 0.12) + 3 * max(0, x['tail'] - 0.25) + 6 * max(0, x['len'] / L - 1.2) for x in fs])
        best = int(np.argmax(score)); x = fs[best]
        print(f"  part {p}: kept {os.path.basename(files[best])}  pitch {x['med']:.0f}/{x['p90']:.0f} Hz, {x['loud']:.1f} dB, lead {x['lead']:.2f}s, {x['len']:.2f}s  (of {len(files)})")
        pieces.append(ys[best])
    silence = np.zeros(int(gap * SR), dtype=np.float32)
    joined = np.concatenate([np.concatenate([y, silence]) if i < len(pieces) - 1 else y for i, y in enumerate(pieces)])
    sf.write(out, joined, SR, subtype='PCM_16')
    # each part's length, so a tutorial can time what happens on screen to the sentence being said
    import json
    with open(os.path.splitext(out)[0] + '.json', 'w') as fh: json.dump({'parts': [len(y) / SR for y in pieces], 'gap': gap}, fh)
    print(f"  -> {out} ({len(joined) / SR:.2f}s)")

if __name__ == '__main__':
    main()
