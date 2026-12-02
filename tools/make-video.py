#!/usr/bin/env python3
"""Turns rendered frames into a finished vertical short (1080x1920, H.264 + AAC):
upscales the frames, adds captions and title/end cards, and synthesises a royalty-free
soundtrack in code (tanpura drone, temple bells, birdsong, forest air, engine hum).

usage: python3 tools/make-video.py <video> <framesDir> <out.mp4> [--fps 24]
Captions and sound cues per video are defined in SCRIPTS below.
"""
import io, math, subprocess, sys, wave
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1920
SR = 48000
FONT_BOLD = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'
FONT_REG = '/usr/share/fonts/opentype/inter/Inter-Medium.otf'
FONT_TE = None  # Telugu font, if one is installed (fc-list :lang=te)

# (start s, end s, text, style) — styles: title, cap, small, end
SCRIPTS = {
    'steps': {
        'title': 'Walk the Alipiri steps',
        'captions': [
            (0.3, 4.3, 'TIRUMALA 2026', 'title'), (1.2, 4.3, 'Alipiri · the foot of the Seven Hills', 'small'),
            (4.8, 11.0, 'Climb the real Alipiri footpath', 'cap'), (8.0, 11.0, 'thousands of steps · covered walkway', 'small'),
            (11.6, 17.4, 'Through the forests of the Seshachalam hills', 'cap'),
            (17.4, 22.8, 'Pass under Gali Gopuram', 'cap'),
            (23.4, 30.0, 'The giant Anjaneya by the steps', 'cap'),
            (26.0, 30.0, 'Play free in your browser', 'end'),
        ],
        'sound': {'drone': 0.9, 'bells': [0.2, 17.6, 24.0], 'birds': 1.0, 'forest': 1.0, 'engine': None, 'drums': 0.0},
    },
    'drive': {
        'title': 'Drive the ghat road',
        'captions': [
            (0.3, 4.0, 'TIRUMALA 2026', 'title'), (1.0, 4.0, 'Alipiri security checkpoint', 'small'),
            (4.4, 8.8, 'Stop for the check — the boom lifts', 'cap'),
            (9.2, 15.0, 'Drive the Second Ghat Road up the hills', 'cap'),
            (15.4, 21.8, 'Real hairpin bends from OpenStreetMap', 'cap'),
            (22.2, 26.0, 'Black-and-yellow ghat parapets', 'small'),
            (26.2, 32.0, 'All the way up to Tirumala', 'cap'), (28.0, 32.0, 'Play free in your browser', 'end'),
        ],
        'sound': {'drone': 0.55, 'bells': [28.0], 'birds': 0.4, 'forest': 0.6, 'engine': [(0, 4.4, 0.6), (4.4, 6.6, 0.15), (6.6, 32, 0.9)], 'drums': 0.5},
    },
    'wildlife': {
        'title': 'Wildlife of the Seven Hills',
        'captions': [
            (0.3, 4.5, 'TIRUMALA 2026', 'title'), (1.0, 4.5, 'Spotted deer (chital) graze in the forest', 'small'),
            (8.3, 14.8, 'Walk too close and they bolt', 'cap'),
            (15.2, 20.8, 'Bonnet macaques on the footpath walls', 'cap'),
            (21.2, 26.5, 'See them from the footpath', 'cap'),
            (26.8, 30.0, 'Play free in your browser', 'end'),
        ],
        'sound': {'drone': 0.5, 'bells': [], 'birds': 1.6, 'forest': 1.2, 'engine': None, 'drums': 0.0},
    },
    'temple': {
        'title': 'Tirumala at golden hour',
        'captions': [
            (0.3, 4.6, 'TIRUMALA 2026', 'title'), (1.2, 4.6, 'Venkatadri · the seventh hill', 'small'),
            (8.3, 14.0, 'The Mahadwara Gopuram', 'cap'), (10.0, 14.0, 'carved Dravidian storeys', 'small'),
            (14.4, 21.0, 'The gold Ananda Nilayam', 'cap'), (16.0, 21.0, 'exterior only, out of respect', 'small'),
            (21.4, 26.0, 'Dhwajasthambham', 'cap'),
            (26.4, 32.0, 'Swami Pushkarini', 'cap'), (28.4, 32.0, 'Play free in your browser', 'end'),
        ],
        'sound': {'drone': 1.0, 'bells': [0.3, 8.5, 14.5, 21.5, 27.0, 30.0], 'birds': 0.5, 'forest': 0.5, 'engine': None, 'drums': 0.35},
    },
}


# ------------------------------------------------------------------------------- sound
def env_exp(n, tau):
    return np.exp(-np.arange(n) / (tau * SR))


def tanpura(dur, gain):
    """Four-string tanpura cycle (Pa, Sa', Sa', Sa) in C#: rich harmonics with a buzzing jawari."""
    out = np.zeros(int(dur * SR) + SR * 4)
    sa = 138.59
    notes = [sa * 1.5, sa * 2, sa * 2, sa]
    t_note, i = 0.0, 0
    rng = np.random.default_rng(3)
    while t_note < dur:
        f = notes[i % 4] * (1 + rng.normal(0, 0.0008))
        n = int(4.5 * SR)
        t = np.arange(n) / SR
        s = np.zeros(n)
        for h in range(1, 18):
            amp = (1 / h ** 0.9) * (1 + 0.6 * math.sin(h * 1.3))
            s += amp * np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6.28)) * np.exp(-t * (0.6 + h * 0.08))
        s *= np.minimum(1, t / 0.02)
        k = int(t_note * SR)
        out[k:k + n] += s * 0.05
        t_note += 1.25
        i += 1
    return out[:int(dur * SR)] * gain


def bell(n_total, at, gain=1.0, f0=880):
    """Temple bell: inharmonic partials with long decay."""
    out = np.zeros(n_total)
    for a in at:
        k = int(a * SR)
        n = min(n_total - k, int(6 * SR))
        if n <= 0:
            continue
        t = np.arange(n) / SR
        s = sum(amp * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t / tau) for r, amp, tau in [(0.5, 0.5, 2.5), (1.0, 1.0, 1.8), (1.19, 0.6, 1.4), (2.0, 0.4, 0.9), (2.76, 0.35, 0.6), (5.4, 0.2, 0.3), (8.9, 0.1, 0.15)])
        out[k:k + n] += s * 0.12 * gain
    return out


def birds(n_total, gain, seed=11):
    out = np.zeros(n_total)
    rng = np.random.default_rng(seed)
    t = 0.3
    while t < n_total / SR - 1:
        k = int(t * SR)
        for _ in range(rng.integers(2, 6)):  # a phrase of chirps
            d = rng.uniform(0.05, 0.14)
            n = int(d * SR)
            tt = np.arange(n) / SR
            f1, f2 = rng.uniform(2500, 4800), rng.uniform(1800, 5200)
            ph = 2 * np.pi * np.cumsum(np.linspace(f1, f2, n)) / SR
            s = np.sin(ph) * np.sin(np.pi * tt / d) ** 2
            if k + n < n_total:
                out[k:k + n] += s * 0.04 * gain * rng.uniform(0.4, 1)
            k += n + int(rng.uniform(0.03, 0.12) * SR)
        t += rng.uniform(0.8, 3.0)
    return out


def noise_bed(n_total, gain, cutoff=900, seed=5):
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, n_total)
    # one-pole low-pass, then slow swell (wind in the trees)
    a = math.exp(-2 * math.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(0, n_total, 4096):  # vectorised per block via lfilter-like recurrence
        blk = x[i:i + 4096]
        out = np.empty_like(blk)
        for j, v in enumerate(blk):
            acc = acc * a + v * (1 - a)
            out[j] = acc
        y[i:i + 4096] = out
    swell = 0.6 + 0.4 * np.sin(np.arange(n_total) / SR * 0.35 * 2 * np.pi) * np.sin(np.arange(n_total) / SR * 0.11 * 2 * np.pi)
    return y * swell * 0.06 * gain


def engine(n_total, segments):
    out = np.zeros(n_total)
    t = np.arange(n_total) / SR
    level = np.zeros(n_total)
    for a, b, g in segments:
        level[int(a * SR):int(b * SR)] = g
    # smooth the level changes
    kernel = np.ones(int(0.25 * SR)) / int(0.25 * SR)
    level = np.convolve(level, kernel, mode='same')
    f = 38 + 22 * level  # firing frequency rises with throttle
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = sum(np.sin(ph * h) / h for h in range(1, 9))
    out += s * level * 0.05
    return out


def drums(n_total, gain, bpm=84):
    """Soft mridangam-like pulse: a pitched thom on beats, a light ta on off-beats."""
    out = np.zeros(n_total)
    beat = 60 / bpm
    t = 0.0
    i = 0
    while t < n_total / SR:
        k = int(t * SR)
        n = min(n_total - k, int(0.6 * SR))
        tt = np.arange(n) / SR
        if i % 4 in (0, 3):
            f = 95 * np.exp(-tt * 3)
            s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 7)
        else:
            s = np.sin(2 * np.pi * 420 * tt) * np.exp(-tt * 30) * 0.5
        out[k:k + n] += s * 0.09 * gain
        t += beat / 2
        i += 1
    return out


def soundtrack(spec, dur):
    n = int(dur * SR)
    mix = tanpura(dur, spec['drone'])
    if spec['bells']:
        mix += bell(n, spec['bells'])
    if spec['birds']:
        mix += birds(n, spec['birds'])
    if spec['forest']:
        mix += noise_bed(n, spec['forest'])
    if spec['engine']:
        mix += engine(n, spec['engine'])
    if spec['drums']:
        mix += drums(n, spec['drums'])
    fade = np.minimum(1, np.minimum(np.arange(n) / (0.8 * SR), (n - np.arange(n)) / (1.5 * SR)))
    mix *= fade
    mix /= max(1e-6, np.abs(mix).max()) / 0.85
    # a touch of stereo width: delay the right channel by 11 ms
    d = int(0.011 * SR)
    right = np.concatenate([np.zeros(d), mix[:-d]])
    st = np.stack([mix, 0.92 * right + 0.08 * mix], axis=1)
    return (st * 32767).astype(np.int16)


# ------------------------------------------------------------------------------- captions
def font(size, bold=True):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


def draw_caption(img, text, style, alpha):
    if alpha <= 0:
        return
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    if style == 'title':
        f, y, col = font(96), 300, (255, 223, 140)
    elif style == 'end':
        f, y, col = font(64), 1380, (255, 236, 190)
    elif style == 'small':
        f, y, col = font(40, False), (380 if False else None), (255, 255, 255)
    else:
        f, y, col = font(58), 1480, (255, 255, 255)
    lines = wrap(d, text, f, W - 140)
    if style == 'small':
        y = 420 if alpha_style_top.get(text) else 1580
    for li, line in enumerate(lines):
        w = d.textlength(line, font=f)
        x = (W - w) / 2
        yy = y + li * int(f.size * 1.2)
        # soft shadow
        sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).text((x + 3, yy + 4), line, font=f, fill=(0, 0, 0, int(200 * alpha)))
        layer = Image.alpha_composite(layer, sh.filter(ImageFilter.GaussianBlur(5)))
        d = ImageDraw.Draw(layer)
        d.text((x, yy), line, font=f, fill=col + (int(255 * alpha),))
    img.alpha_composite(layer)


alpha_style_top = {}


def wrap(d, text, f, maxw):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=f) > maxw and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    return lines


def main():
    name, frames_dir, out = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    fps = int(sys.argv[sys.argv.index('--fps') + 1]) if '--fps' in sys.argv else 24
    spec = SCRIPTS[name]
    frames = sorted(frames_dir.glob('f*.jpg'))
    dur = len(frames) / fps
    # small captions that belong to a title go at the top, under the title
    for (a, b, t, s) in spec['captions']:
        if s == 'small' and any(s2 == 'title' and abs(a2 - a) < 2 for (a2, b2, t2, s2) in spec['captions']):
            alpha_style_top[t] = True
    wav = Path(out).with_suffix('.wav')
    pcm = soundtrack(spec['sound'], dur)
    with wave.open(str(wav), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
           '-i', str(wav), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
           '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i, fp in enumerate(frames):
        t = i / fps
        img = Image.open(fp).convert('RGB').resize((W, H), Image.LANCZOS).convert('RGBA')
        # gentle grade: a touch more contrast and warmth
        for (a, b, text, style) in spec['captions']:
            if a - 0.4 <= t <= b + 0.4:
                al = min(1, (t - a + 0.4) / 0.4, (b + 0.4 - t) / 0.4)
                draw_caption(img, text, style, max(0, al))
        # persistent small watermark
        dd = ImageDraw.Draw(img)
        dd.text((44, 60), 'TIRUMALA 2026', font=font(30), fill=(255, 255, 255, 150))
        p.stdin.write(img.convert('RGB').tobytes())
    p.stdin.close()
    p.wait()
    wav.unlink(missing_ok=True)
    print('wrote', out, f'{dur:.1f}s', len(frames), 'frames')


if __name__ == '__main__':
    main()
