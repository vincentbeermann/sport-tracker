#!/usr/bin/env python3
"""Zirkel app icon: six dots in a ring, one per exercise of a round.

The dot at the top is bright and a little larger, the other five are dimmer.
Full-bleed dark background, everything inside the central safe zone so the
icon also works as "maskable". Same visual language as the Takt icon.

Usage (from the project root, needs Pillow):  python3 scripts/make-icon.py
Writes Code/public/icon-192.png and icon-512.png.
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

BG = (5, 6, 10)            # --bg
ACCENT = (255, 158, 136)   # --accent, warm coral
DIM = (176, 106, 90)       # --accent-dim
S = 4                      # supersampling factor
N = 512

def draw():
    im = Image.new('RGB', (N * S, N * S), BG)
    d = ImageDraw.Draw(im)
    def px(v): return int(round(v * S))
    cx = cy = N / 2
    ring = 128
    for k in range(6):
        a = math.radians(-90 + 60 * k)
        x, y = cx + ring * math.cos(a), cy + ring * math.sin(a)
        r, col = (40, ACCENT) if k == 0 else (30, DIM)
        d.ellipse([px(x - r), px(y - r), px(x + r), px(y + r)], fill=col)
    return im.resize((N, N), Image.Resampling.LANCZOS)

out = Path(__file__).resolve().parent.parent / 'Code' / 'public'
icon = draw()
icon.save(out / 'icon-512.png', optimize=True)
icon.resize((192, 192), Image.Resampling.LANCZOS).save(out / 'icon-192.png', optimize=True)
print('wrote', out / 'icon-512.png', 'and icon-192.png')
