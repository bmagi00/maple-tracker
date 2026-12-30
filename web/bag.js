// The meso total in the Item Inventory window, while that's open: black
// digits in a white field with a gold coin beside it, (coin) [ 1,234,567 ].
// They have a font of their own, 5 x 8 dots, and end at the field's right
// side; the game's scale is known from the bottom bar, so they're read on
// the game's own pixel grid too (see pixels.js).
import { Grid, RIGHT } from "./pixels.js?v=__VERSION__";
import { NumberReader, shape, grouped } from "./numbers.js?v=__VERSION__";
import { blocks, even, hsv } from "./image.js?v=__VERSION__";

const WIDE = 142, TALL = 13;                 // the field, in game pixels
const IN_X = 1.7, IN_Y = 2.5;                // the number's end and its baseline, in from the field's lower right corner
const NEAR = [];                             // (give or take a dot and a half, nearest first)
for (let dx = -3; dx <= 3; dx++) for (let dy = -2; dy <= 2; dy++) NEAR.push([dx / 2, dy / 2]);
NEAR.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
// (clear for some way to the left too: a number that's half covered isn't
// taken for a shorter one)
const SHAPES = [];
for (let n = 1; n <= 10; n++) SHAPES.push(shape(grouped(n), "bag", { end: RIGHT, before: 12 }));

const white = (r, g, b) => { const lo = Math.min(r, g, b); return lo >= 228 && Math.max(r, g, b) - lo <= 30; };
/** White fields of the right size for this scale, with a gold coin on their
 *  left: [[x, y, w, h]]. (Exactly the right width: if a window covers its
 *  right side, "48" of 487,775 would look like a whole number.) */
function mesoFields({ w, h, data }, { sx, sy }) {
  // Rows with a long stretch of white (every fourth row will do: the field
  // is higher than that), then only what's around those.
  const bands = [];
  for (let y = 2; y < h; y += 4) {
    for (let x = 0, i = y * w * 4, run = 0, miss = 0; x < w; x += 2, i += 8) {
      if (data[i] >= 228 && white(data[i], data[i + 1], data[i + 2])) { run++; miss = 0; if (run < 20) continue; }
      else if (run && ++miss < 6) continue;  // (over the digits)
      else { run = miss = 0; continue; }
      const last = bands.at(-1);
      if (last && y - last[1] <= 8) last[1] = y; else bands.push([y, y]);
      break;
    }
  }
  const found = bands.flatMap(([a, b]) => { const y0 = Math.max(0, a - 8), part = { w, h: Math.min(h, b + 9) - y0, data: data.subarray(y0 * w * 4) }; return blocks(part, white, 228).map(([x, y, ...r]) => [x, y + y0, ...r]); })
    .filter(([, , bw, bh, n]) => Math.abs(bw - WIDE * sx) < 2 + 5 * sx && Math.abs(bh - TALL * sy) < 2 + sy && n >= 0.55 * bw * bh);
  return found.sort((a, b) => b[4] - a[4]).filter(([x0, y0, , bh]) => {
    const cx0 = Math.max(0, Math.round(x0 - 1.8 * bh)), cx1 = Math.max(0, x0 - 1);
    let gold = 0, n = 0;
    for (let y = y0; y < y0 + bh; y++) for (let x = cx0; x < cx1; x++) {
      const j = (y * w + x) * 4, [H, S, V] = hsv(data[j], data[j + 1], data[j + 2]);
      if (H >= 15 && H <= 35 && S >= 100 && V >= 130) gold++;
      n++;
    }
    return n && gold / n >= 0.12;
  }).map(([x, y, bw, bh]) => [x, y, bw, bh]);
}
/** Is this (still) a white field? */
function isField({ data }) {
  let n = 0, all = 0;
  for (let i = 0; i < data.length; i += 28) { all++; if (white(data[i], data[i + 1], data[i + 2])) n++; }
  return n > 0.4 * all;
}

export class BagReader {
  constructor() {
    this.num = new NumberReader(new Grid(1, { sharp: 0, invert: true, below: 3 }), "bag", SHAPES, { solid: () => 0.85 });
    this.lose();
  }
  /** Forget where it was. */
  lose() { this.box = this.spot = this.before = this.now = null; }
  put(img, p) { this.num.grid.place(img.w, img.h, p.x - this.box[0], p.y - this.box[1], p.sx, p.sy); this.num.grid.load(img.data); }

  /** Look for the field on a whole picture of the game at this scale.
   *  -> whether it's there (its box, and where the number ends: box, spot) */
  find(img, { sx, sy }) {
    for (const [x, y, w, h] of mesoFields(img, { sx, sy })) {
      this.lose(); this.box = even([x, y, w, h]);
      const part = this.cut(img), at = { x: x + w - IN_X * sx, y: y + h - IN_Y * sy, sx, sy };
      let best = null;
      const tryAt = (dx, dy, score) => { const p = { ...at, x: at.x + dx * sx, y: at.y + dy * sy }; this.put(part, p); const q = score(); if (!best || q.alike > best.alike + 1e-4) { best = { ...q, p, dx, dy }; return true; } return false; };
      for (const [dx, dy] of NEAR) { tryAt(dx, dy, () => this.num.guesses(this.num.places(true))[0]); if (best.alike > 0.9) break; }
      const { text, shape } = best; best.alike = 0; tryAt(best.dx, best.dy, () => ({ text, shape, ...this.num.quality(text, shape) }));
      for (let d = 0.25; d > 0.1; d /= 2) for (let more = true; more;) {
        const { dx, dy } = best;
        more = [[d, 0], [-d, 0], [0, d], [0, -d]].map(([a, b]) => tryAt(dx + a, dy + b, () => ({ text, shape, ...this.num.quality(text, shape) }))).some(Boolean);
      }
      if (best.alike > 0.6) { this.spot = best.p; return true; }
    }
    this.lose();
    return false;
  }
  cut(img) {
    const [x, y, w, h] = this.box, data = new Uint8ClampedArray(w * h * 4);
    for (let r = 0; r < h; r++) data.set(img.data.subarray(((y + r) * img.w + x) * 4, ((y + r) * img.w + x + w) * 4), r * w * 4);
    return { w, h, data };
  }
  /** The total: {text, value (null: can't tell), sure (or else it should
   *  read the same again), alike, lead (over the next best), stray}, or null
   *  if the field isn't in view. */
  look(get) {
    const img = this.spot && get(this.box);
    if (!img || !isField(img)) return this.before = this.now = null;
    const was = this.before, d = img.data;
    if (was && was.length === d.length) { let i = 0; while (i < d.length && d[i] === was[i]) i++; if (i === d.length) return this.now; }     // (nothing changed)
    this.before = d.slice();
    this.put(img, this.spot);
    const [[text, s, shape], rival] = this.num.likeliest(), { alike, solid } = this.num.quality(text, shape), lead = s - (rival?.[1] ?? 0), stray = this.num.stray(text, shape, solid);
    // A pointer or a window over a part of it can make one digit look just
    // like another. But there's nothing in the field except the number: if
    // the picture isn't exactly that, it doesn't count. (An untouched field
    // strays 0.03 to 0.04, up to 0.1 in a poor stream; one with something in
    // front that read wrong, 0.08 at the least.)
    const ok = alike > 0.75 && lead > 12 && stray < 0.095;
    return this.now = { text, value: ok ? Number(text.replace(/,/g, "")) : null, sure: alike > 0.85 && lead > 25 && stray < 0.07, alike, lead, stray };
  }
}
