#!/usr/bin/env python3
"""Generate CC0 self-authored WAV audio assets for EasyGame.

All audio here is procedurally synthesized from scratch by this script, so it
carries no third-party rights and is released as CC0 (public domain).

Outputs (mono, 16-bit PCM, 22050 Hz):
  public/audio/bgm.wav   - short cheerful looping melody (seamless loop)
  public/audio/jump.wav  - quick upward "boing" for jumping
  public/audio/score.wav - bright two-note chime for scoring
  public/audio/hit.wav   - short buzzy thud for collision
"""
import math
import os
import struct
import wave

SR = 22050
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "audio")


def write_wav(name, samples):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, name)
    # clamp + convert to 16-bit signed PCM
    frames = bytearray()
    for s in samples:
        v = max(-1.0, min(1.0, s))
        frames += struct.pack("<h", int(v * 32767))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(frames))
    print(f"wrote {path} ({len(samples)} samples, {len(samples)/SR:.2f}s)")


def env(i, n, attack=0.01, release=0.2):
    """Simple attack/release amplitude envelope in [0,1]."""
    t = i / SR
    total = n / SR
    a = min(1.0, t / attack) if attack > 0 else 1.0
    rem = total - t
    r = min(1.0, rem / release) if release > 0 else 1.0
    return max(0.0, min(a, r))


def tone(freq, dur, amp=0.5, attack=0.01, release=0.15, harmonic=0.0):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        val = math.sin(2 * math.pi * freq * t)
        if harmonic:
            val += harmonic * math.sin(2 * math.pi * freq * 2 * t)
            val /= (1 + harmonic)
        out.append(val * amp * env(i, n, attack, release))
    return out


def gen_bgm():
    # A cheerful C-major-ish loop. Frequencies (Hz) for a simple melody.
    C4, D4, E4, G4, A4, C5 = 261.63, 293.66, 329.63, 392.00, 440.00, 523.25
    # (freq, beats) — one bar = 4 beats, tempo ~120bpm -> 0.25s per beat
    beat = 0.25
    melody = [
        (E4, 1), (G4, 1), (A4, 1), (G4, 1),
        (E4, 1), (D4, 1), (C4, 1), (D4, 1),
        (E4, 1), (G4, 1), (C5, 1), (A4, 1),
        (G4, 2), (E4, 2),
    ]
    samples = []
    for freq, beats in melody:
        dur = beats * beat
        # slightly reduce release so notes connect for a smoother loop
        samples += tone(freq, dur, amp=0.32, attack=0.008, release=0.04, harmonic=0.25)
    # ensure the buffer ends near zero-crossing for a clean loop point
    fade = int(0.02 * SR)
    for k in range(fade):
        samples[-1 - k] *= (k / fade)
    return samples


def gen_jump():
    # rising pitch sweep -> "boing"
    dur = 0.22
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        freq = 320 + 520 * (t / dur)  # 320 -> 840 Hz
        out.append(math.sin(2 * math.pi * freq * t) * 0.5 * env(i, n, 0.005, 0.08))
    return out


def gen_score():
    # bright two-note ascending chime
    return tone(659.25, 0.10, amp=0.45, attack=0.004, release=0.05) + \
           tone(987.77, 0.16, amp=0.45, attack=0.004, release=0.1)


def gen_hit():
    # descending buzzy thud with a touch of noise
    import random
    random.seed(42)
    dur = 0.28
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        freq = 220 - 140 * (t / dur)  # 220 -> 80 Hz
        square = 1.0 if math.sin(2 * math.pi * freq * t) >= 0 else -1.0
        noise = (random.random() * 2 - 1) * 0.25
        out.append((square * 0.6 + noise) * 0.5 * env(i, n, 0.002, 0.12))
    return out


if __name__ == "__main__":
    write_wav("bgm.wav", gen_bgm())
    write_wav("jump.wav", gen_jump())
    write_wav("score.wav", gen_score())
    write_wav("hit.wav", gen_hit())
    print("done")
