#!/usr/bin/env python3
"""Draws the app icon (a gold gopuram against a sunset sky over the Seven Hills) at all sizes."""
from PIL import Image, ImageDraw, ImageFilter
import math, sys
S = 1024
def icon(pad=0.0):
    im = Image.new('RGB', (S, S))
    d = ImageDraw.Draw(im)
    top, bot = (92, 26, 34), (238, 140, 52)
    for y in range(S):
        t = y / S
        d.line([(0, y), (S, y)], fill=tuple(int(top[i] + (bot[i] - top[i]) * t ** 0.9) for i in range(3)))
    # sun glow
    glow = Image.new('L', (S, S), 0); ImageDraw.Draw(glow).ellipse((S*0.28, S*0.30, S*0.72, S*0.74), fill=200)
    glow = glow.filter(ImageFilter.GaussianBlur(90))
    im = Image.composite(Image.new('RGB', (S, S), (255, 214, 120)), im, glow)
    d = ImageDraw.Draw(im)
    k = 1 - pad * 2; ox = S * pad; oy = S * pad
    P = lambda x, y: (ox + x * k * S, oy + y * k * S)
    # the Seven Hills (two ridges)
    ridge = [P(0, 0.80)] + [P(x / 40, 0.80 - 0.07 * math.sin(x / 40 * math.pi * 2.2) - 0.05 * math.sin(x / 40 * 9)) for x in range(41)] + [P(1, 1), P(0, 1)]
    d.polygon(ridge, fill=(70, 46, 40))
    # gopuram: stone base + tapering storeys + barrel crown + kalasams
    gold, shade = (246, 196, 92), (205, 146, 54)
    cx = 0.5
    d.rectangle([P(cx - 0.22, 0.70), P(cx + 0.22, 0.86)], fill=shade)
    d.rectangle([P(cx - 0.055, 0.74), P(cx + 0.055, 0.86)], fill=(80, 40, 30))  # doorway
    y, w = 0.70, 0.40
    for t in range(6):
        h = 0.068
        d.polygon([P(cx - w / 2, y), P(cx + w / 2, y), P(cx + w / 2 * 0.9, y - h), P(cx - w / 2 * 0.9, y - h)], fill=gold)
        d.line([P(cx - w / 2 * 0.95, y - h * 0.15), P(cx + w / 2 * 0.95, y - h * 0.15)], fill=shade, width=max(2, int(S * 0.008 * k)))
        for i in range(5):
            x = cx - w / 2 * 0.7 + i * w * 0.7 / 4
            d.rectangle([P(x - 0.012, y - h * 0.8), P(x + 0.012, y - h * 0.35)], fill=shade)
        y -= h; w *= 0.84
    d.chord([P(cx - w / 2 * 1.05, y - 0.07), P(cx + w / 2 * 1.05, y + 0.07)], 180, 360, fill=gold)
    for i in range(5):
        x = cx - w / 2 * 0.85 + i * w * 0.85 / 4
        d.ellipse([P(x - 0.014, y - 0.085), P(x + 0.014, y - 0.055)], fill=(255, 226, 140))
        d.polygon([P(x - 0.006, y - 0.08), P(x + 0.006, y - 0.08), P(x, y - 0.115)], fill=(255, 226, 140))
    return im
out = sys.argv[1]
full = icon(0.0)
mask = icon(0.12)  # maskable: keep the art inside the safe zone
for s in (192, 512):
    full.resize((s, s), Image.LANCZOS).save(f'{out}/icon-{s}.png')
    mask.resize((s, s), Image.LANCZOS).save(f'{out}/maskable-{s}.png')
full.resize((180, 180), Image.LANCZOS).save(f'{out}/apple-touch-icon.png')
full.resize((1024, 1024), Image.LANCZOS).save(f'{out}/icon-1024.png')
print('icons written')
