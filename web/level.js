// The character's level: white digits on orange tiles, left of the EXP number
// on the game's bottom bar. It says how much EXP a percentage is.
import { Grid, NC, RIGHT } from "./pixels.js?v=__VERSION__";

// The digits, 7 x 7 dots: one byte a row, the leftmost dot is 64.
export const DIGITS = ["3e63636363633e", "0c1c0c0c0c0c0c", "3e63031e30607f", "3e63031e03633e", "0e1e36667f0606", "7f60603e03633e", "3e63607e63633e", "7f03060c0c1818", "3e63633e63633e", "3e63633f03633e"]
  .map(d => Array.from({ length: 7 }, (_, y) => parseInt(d.slice(y * 2, y * 2 + 2), 16)));
// From the start of the EXP number (see hud.js), in game pixels: the first
// tile's left edge, its top, and the next tile. A tile is 11 x 13, the digit
// 2 in and 3 down.
const LEFT = -420, TOP = -3, NEXT = 12, COL = 30;

/** Is this the orange of the level tiles? */
export function orange(r, g, b) {
  if (r < 110 || g > r || r - b < 50) return false;
  const lo = g < b ? g : b, d = r - lo;
  return d * 255 >= 90 * r && (g - b) * 30 >= 4 * d && (g - b) * 30 <= 24 * d;   // (hue 8 to 48 degrees, not pale)
}

export class LevelReader {
  constructor() { this.grid = new Grid(1, { sharp: 0 }); this.reset(); }
  reset() { this.nudge = null; this.sums = null; this.looks = this.rest = 0; this.level = null; }
  /** Read it afresh: it may have changed. */
  again() { this.sums = null; this.looks = this.rest = 0; this.level = null; }
  /** The part of the picture to take: [x, y, w, h]. p: where the number is. */
  static box(p, W, H) {
    const x = Math.floor(p.x + (LEFT - 2) * p.sx), y = Math.floor(p.y + (TOP - 3) * p.sy), x0 = Math.max(0, x - x % 2), y0 = Math.max(0, y - y % 2);
    const w = 2 * Math.ceil(39 * p.sx / 2 + 1), h = 2 * Math.ceil(19 * p.sy / 2 + 1);
    return x0 + w <= W && y0 + h <= H ? [x0, y0, w, h] : null;
  }
  /** A look at the tiles: the level, once it's sure (also in `level`), or
   *  null. */
  look(img, box, p) {
    if (!this.nudge) {                       // (the number's spot gives theirs to within a dot)
      let best = 0;
      for (let y = -1; y <= 1; y += 0.5) for (let x = -1; x <= 1; x += 0.5) {
        const rows = this.compare(img, box, p, [x, y]), fit = rows.reduce((a, r) => a + Math.max(...r), 0);
        if (rows.length && fit / rows.length > best) { best = fit / rows.length; this.nudge = [x, y]; }
      }
      if (best < 0.5) { this.nudge = null; return this.level = null; }
    }
    // Averaged over the last looks: a video's noise differs, the digits don't.
    const rows = this.compare(img, box, p, this.nudge);
    if (!rows.length) { this.reset(); return null; }
    if (this.sums?.length !== rows.length) { this.sums = rows; this.looks = 1; }
    else { this.looks++; const keep = Math.min(0.8, 1 - 1 / this.looks); this.sums = rows.map((r, i) => r.map((v, d) => v + (this.sums[i][d] - v) * keep)); }
    const digits = this.sums.map(r => { const [a, b] = r.map((v, d) => [v, d]).sort((p, q) => q[0] - p[0]); return { d: a[1], alike: a[0], lead: a[0] - b[0] }; });
    const sure = this.looks >= 3 && digits[0].d > 0 && digits.every(q => q.alike > 0.75 && q.lead > 0.03);
    // (once sure, a look now and then is enough, unless it says otherwise)
    this.rest = sure && rows.every((r, i) => r[digits[i].d] === Math.max(...r)) ? 10 : 0;
    return this.level = sure ? digits.reduce((a, q) => a * 10 + q.d, 0) : null;
  }
  /** How much every digit looks like what's on each tile: one row of ten
   *  (-1 to 1) a tile. */
  compare(img, box, p, [nx, ny] = [0, 0]) {
    const g = this.grid, x0 = p.x - box[0] + (LEFT + nx) * p.sx, y0 = p.y - box[1] + (TOP + ny) * p.sy, rows = [];
    g.place(img.w, img.h, x0 + (RIGHT - COL) * p.sx, y0 + 10 * p.sy, p.sx, p.sy); g.load(img.data);
    const { pix, base, X: { mix: mx }, Y: { mix: my } } = g;
    for (let i = 0; i < 3; i++) {
      // is there a tile at all?
      let on = 0, all = 0;
      for (let y = Math.ceil(y0 + p.sy); y < y0 + 12 * p.sy; y++) for (let x = Math.ceil(x0 + (i * NEXT + 1) * p.sx); x < x0 + (i * NEXT + 10) * p.sx; x++) { const k = (y * img.w + x) * 4; all++; if (orange(img.data[k], img.data[k + 1], img.data[k + 2])) on++; }
      if (on < 0.3 * all) break;
      // the digit and a dot around it, 9 x 9
      const c0 = COL + i * NEXT + 1, r0 = base - 8, seen = new Float32Array(81);
      let m = 0;
      for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) m += seen[y * 9 + x] = pix[(r0 + y) * NC + c0 + x];
      rows.push(DIGITS.map(d => {
        const dot = (x, y) => (y >= 0 && y < 7 && x >= 0 && x < 7 ? d[y] >> (6 - x) & 1 : 0);
        let t = 0, tt = 0, st = 0, ss = 0;
        for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
          let v = 0;
          for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) if (dot(x - 1 + b - 2, y - 1 + a - 2)) v += my[(r0 + y) * 5 + a] * mx[(c0 + x) * 5 + b];
          const s = seen[y * 9 + x] - m / 81;
          t += v; tt += v * v; st += s * v; ss += s * s;
        }
        return st / Math.sqrt((tt - t * t / 81) * ss + 1e-6);
      }));
    }
    return rows;
  }
}
