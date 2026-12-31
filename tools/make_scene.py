#!/usr/bin/env python3
"""Draws web/scene.webp: a game-like scene, far out of focus.

It's the backdrop of the picture on the start page: the tracker reads two
spots of the game, and those are drawn on top of it, sharp. Everything here
is made up; nothing comes from the game.

    python3 tools/make_scene.py          (needs: pip install pillow numpy)
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H, S = 1120, 700, 2                       # shown at half that, drawn at twice
top, low = np.array([74, 146, 214]), np.array([205, 232, 240])
down = np.clip(np.linspace(0, 1.5, H * S), 0, 1)[:, None, None]       # the sky, paler towards the ground
im = Image.fromarray(np.broadcast_to(top + (low - top) * down, (H * S, W * S, 3)).astype("uint8"))
d = ImageDraw.Draw(im)
def oval(x, y, rx, ry, c): d.ellipse([(x - rx) * S, (y - ry) * S, (x + rx) * S, (y + ry) * S], fill=c)
def box(x, y, w, h, c, r=0): d.rounded_rectangle([x * S, y * S, (x + w) * S, (y + h) * S], r * S, fill=c)
def hills(base, amp, wave, off, c): d.polygon([(0, H * S)] + [(x * S, (base - amp * np.sin(x / wave + off) - amp * .4 * np.sin(x / wave * 2.3 + off * 2)) * S) for x in range(0, W + 8, 8)] + [(W * S, H * S)], fill=c)
def tree(x, y, k, leaf, shade):
    box(x - 9 * k, y - 90 * k, 18 * k, 92 * k, (112, 72, 46))
    for dx, dy, r, c in ((-34, -112, 44, shade), (36, -108, 42, shade), (0, -140, 54, leaf), (-22, -128, 30, leaf), (26, -150, 26, tuple(min(255, v + 26) for v in leaf))): oval(x + dx * k, y + dy * k, r * k, r * .86 * k, c)
def ledge(x, y, w):
    box(x, y + 10, w, 34, (138, 92, 58), 10); box(x, y, w, 20, (124, 190, 74), 9); box(x + 4, y + 1, w - 8, 8, (176, 224, 110), 5)

oval(880, 120, 76, 76, (255, 246, 206))
for x, y0, k in ((190, 120, 1.0), (520, 78, .7), (1010, 214, .8)):
    for dx, r in ((-52, 32), (0, 46), (56, 34)): oval(x + dx * k, y0, r * k * 1.3, r * k * .7, (247, 252, 253))
hills(400, 60, 150, .4, (142, 196, 206)); hills(470, 46, 110, 2.2, (104, 176, 150)); hills(530, 30, 90, 4.1, (92, 168, 104))
tree(120, 560, 1.25, (240, 128, 52), (205, 88, 38)); tree(330, 566, .9, (247, 166, 62), (222, 118, 44)); tree(1010, 560, 1.3, (226, 86, 52), (180, 58, 40)); tree(800, 566, .8, (244, 146, 56), (212, 100, 40))
ledge(430, 380, 250); ledge(120, 300, 190); ledge(760, 330, 220)
for i in range(7): box(556, 402 + i * 24, 40, 7, (190, 142, 84), 3)
box(552, 396, 7, 170, (164, 116, 66)); box(593, 396, 7, 170, (164, 116, 66))
box(0, 566, W, 140, (122, 82, 54)); box(0, 556, W, 30, (110, 178, 66), 8); box(0, 556, W, 10, (170, 222, 104), 5)
for x, y0, c in ((620, 540, (78, 176, 224)), (720, 542, (92, 200, 120)), (250, 540, (78, 176, 224)), (836, 312, (240, 150, 60)), (188, 282, (92, 200, 120))): oval(x, y0, 30, 24, c); oval(x - 9, y0 - 9, 8, 6, (240, 250, 252))
box(470, 488, 34, 68, (58, 74, 140), 12); oval(487, 470, 26, 26, (246, 206, 170)); oval(487, 458, 28, 20, (96, 60, 44))

im = im.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(13))
out = Path(__file__).resolve().parent.parent / "web" / "scene.webp"
im.save(out, quality=72, method=6)
print(out, out.stat().st_size, "bytes")
