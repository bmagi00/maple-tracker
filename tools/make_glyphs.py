"""Builds web/glyphs.js, the letter shapes the tracker compares the screen with.

    python3 tools/make_glyphs.py          (needs: pip install freetype-py pillow numpy)

  pixel  the pickup messages' letters, 12px Arial without smoothing. The ones
         that differ from Liberation Sans (Arial's twin) are drawn pixel by
         pixel in letters.txt; the rest come from the font itself.
  hud    the bottom bar's numbers, from hud-digits.txt
  bag    the inventory window's meso total, from bag-digits.txt
  bold   12px bold, smoothed, for the map's name in the minimap window

pixel, hud and bag: letter -> [width, left, top, columns, rows as hex bits], left
and top being where its picture starts, from the pen and up from the baseline.
bold: letter -> [width, left, columns, 24 rows of brightness as base64].
"""
import base64, json, pathlib
import freetype, numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).parent
FONT = "/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf"
LETTERS = [chr(o) for o in range(32, 127)]


def bits(rows, width):
    """Rows of 0/1 as hex, each row padded to whole digits."""
    return "".join(format(int("".join(map(str, r)), 2), "x").zfill((width + 3) // 4) for r in rows)


def drawn(path):
    """Letters drawn as text: the letter, then rows of # and ., the last row
    above the baseline marked with =, then an empty line."""
    out = {}
    blocks = [b.split("\n") for b in path.read_text(encoding="utf-8").split("\n\n")]
    for lines in blocks:
        lines = [l for l in lines if l and not l.startswith("# ")]
        if not lines:
            continue
        ch, rows = lines[0].strip(), [l.split(" ")[0] for l in lines[1:]]
        base = next(i for i, l in enumerate(lines[1:], 1) if l.endswith("="))
        assert len({len(r) for r in rows}) == 1, ch
        ink = [i for i in range(len(rows[0])) if any(r[i] == "#" for r in rows)]
        a, b = ink[0], ink[-1] + 1
        out[ch] = [len(rows[0]), a, base, b - a, bits([[int(c == "#") for c in r[a:b]] for r in rows], b - a)]
    return out


def pixel():
    face = freetype.Face(FONT % "Regular")
    face.set_pixel_sizes(0, 12)
    out = {}
    for ch in LETTERS:
        face.load_char(ch, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_TARGET_MONO)
        g, b = face.glyph, face.glyph.bitmap
        rows = [[(b.buffer[y * b.pitch + x // 8] >> (7 - x % 8)) & 1 for x in range(b.width)] for y in range(b.rows)]
        out[ch] = [round(g.advance.x / 64), g.bitmap_left, g.bitmap_top, b.width, bits(rows, b.width) if b.width else ""]
    out.update(drawn(HERE / "letters.txt"))
    return out


def bold():
    font, height, base, glyphs = ImageFont.truetype(FONT % "Bold", 12), 24, 16, {}
    for ch in LETTERS:
        im = Image.new("L", (24, height), 0)
        ImageDraw.Draw(im).text((4, base), ch, fill=255, font=font, anchor="ls")
        a = np.asarray(im)
        cols = np.where(a.max(0) > 0)[0]
        if not len(cols):
            glyphs[ch] = [round(font.getlength(ch), 4), 0, 0, ""]
            continue
        x0, x1 = int(cols[0]), int(cols[-1]) + 1
        a = a[:, x0:x1].astype(np.uint8).copy()
        if ch == "1":   # MapleStory's "1" has no foot
            rows = np.where(a.max(1) > 0)[0]
            a[rows[-1]] = a[rows[-2]]
        glyphs[ch] = [round(font.getlength(ch), 4), x0 - 4, x1 - x0, base64.b64encode(a.tobytes()).decode()]
    return {"h": height, "glyphs": glyphs}


table = {"pixel": pixel(), "hud": drawn(HERE / "hud-digits.txt"), "bag": drawn(HERE / "bag-digits.txt"), "bold": bold()}
text = "// Made by tools/make_glyphs.py: letter shapes, see there.\nexport const GLYPHS = " + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + ";\n"
(HERE.parent / "web" / "glyphs.js").write_text(text, encoding="utf-8")
print({k: len(v.get("glyphs", v)) for k, v in table.items()}, len(text), "bytes")
