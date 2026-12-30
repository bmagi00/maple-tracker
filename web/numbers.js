// Numbers in the game's small number fonts, on its own pixel grid (see
// pixels.js): every way the number can be laid out is tried, comparing each
// digit exactly where it must be.
import { layout, evidence, NC } from "./pixels.js?v=__VERSION__";

const NOISE = 60, DIGITS = "0123456789";

/** With n digits, in groups of three: "d,ddd,ddd". */
export const grouped = n => { let t = ""; for (let i = n; i > 0; i--) t += "d" + (i > 1 && i % 3 === 1 ? "," : ""); return t; };
/** A layout: its text ("d" is a digit) and the column where each character
 *  starts; from, to: the columns that hold nothing but the number. The
 *  number starts at a column, or ends at one. */
export function shape(t, font, { start, end, before = 1 }) {
  let w = 0;
  const at = [...t].map(ch => { const a = w; w += layout(ch === "d" ? "0" : ch, font).w; return a; }), x0 = start ?? end - w;
  return { t, at: at.map(a => a + x0), from: x0 - before, to: x0 + w };
}

export class NumberReader {
  /** shapes: the layouts it may have; like: for a digit, the ones it could
   *  be taken for (all others, if not given); solid: how solid a digit or
   *  another character is at first guess. */
  constructor(grid, font, shapes, { like = null, solid = () => 0.95 } = {}) { Object.assign(this, { grid, font, shapes, like, solid }); }

  /** What the picture says of each character at each place: {look(ch, x):
   *  {ch, hit, full, s}, digit(x): the likeliest there}. rough: with
   *  energies that are about right (while searching). */
  places(rough) {
    const { grid: g, font } = this, memo = new Map(), look = (ch, x) => {
      const key = ch + x;
      let v = memo.get(key);
      if (!v) { g.match(layout(ch, font), 0, x, rough); memo.set(key, v = { ch, hit: g.hit, full: g.full, s: evidence(g.hit, g.full, this.solid(ch), NOISE) }); }
      return v;
    }, digit = x => {
      let v = memo.get(x);
      if (!v) { v = look("0", x); for (let d = 1; d < 10; d++) { const q = look(DIGITS[d], x); if (q.s > v.s) v = q; } memo.set(x, v); }
      return v;
    };
    return { look, digit };
  }
  /** The likeliest layouts, going by each character on its own: [{s, text,
   *  shape, alike}]. */
  guesses({ look, digit }) {
    return this.shapes.map(shape => {
      const { t, at } = shape;
      let s = 0, hit = 0, full = 0, text = "";
      for (let i = 0; i < t.length; i++) { const c = t[i] === "d" ? digit(at[i]) : look(t[i], at[i]); s += c.s; hit += c.hit; full += c.full; text += c.ch; }
      return { s, text, shape, alike: hit / Math.sqrt(full * this.grid.energy(0, shape.from, shape.to + 1) + 1e-6) };
    }).sort((a, b) => b.s - a.s);
  }
  /** The likeliest numbers with the grid as placed: [[text, evidence, shape]].
   *  Neighbours blur into each other, so the likeliest layouts are compared
   *  as a whole, trying other digits in every place. */
  likeliest() {
    const { grid: g, font } = this, P = this.places(), all = new Map();
    if (this.pairsOf !== g.epoch) { this.pairsOf = g.epoch; this.pairs = new Map(); }
    // (what two neighbours have in common: the pair's energy less each one's own)
    const shared = (p, q, x, y) => {
      const key = p + q + x;
      let v = this.pairs.get(key);
      if (v === undefined) this.pairs.set(key, v = g.own(layout(p + q, font), 0, x)[0] - g.own(layout(p, font), 0, x)[0] - g.own(layout(q, font), 0, y)[0]);
      return v;
    };
    const whole = (text, shape) => {
      let v = all.get(text);
      if (v === undefined) {
        const { at } = shape;
        let hit = 0, full = 0;
        for (let i = 0; i < text.length; i++) {
          const c = P.look(text[i], at[i]), lit = 1 - g.light(0, at[i], at[i] + 6);
          hit += c.hit; full += c.full + (i ? lit * lit * shared(text[i - 1], text[i], at[i - 1], at[i]) : 0);
        }
        all.set(text, v = [text, evidence(hit, full, Math.min(1.3, Math.max(0.5, hit / full / 255)), NOISE), shape]);
      }
      return v[1];
    };
    for (const { text: t0, shape } of this.guesses(P).slice(0, 2)) {
      let text = t0, s = whole(text, shape);
      for (let i = 0, still = 0; still < text.length; i = (i + 1) % text.length, still++) {
        if (shape.t[i] !== "d") continue;
        const others = [...(this.like ? this.like[text[i]] : DIGITS.replace(text[i], ""))].map(d => text.slice(0, i) + d + text.slice(i + 1)).sort((a, b) => whole(b, shape) - whole(a, shape));
        if (whole(others[0], shape) > s) { text = others[0]; s = whole(text, shape); still = -1; i--; }     // (this place again: its new digit has other look-alikes)
      }
    }
    return [...all.values()].sort((a, b) => b[1] - a[1]);
  }
  /** How well a text matches the picture, as placed: alike (1: exactly),
   *  and how solid it is. */
  quality(text, { at, from, to }) {
    const g = this.grid;
    g.match(layout(text, this.font, false), 0, at[0]);
    return { alike: g.hit / Math.sqrt(g.full * g.energy(0, from, to) + 1e-6), solid: g.hit / g.full / 255 };
  }
  /** For a number on a plain background: how far the picture strays from
   *  just that text, where it does most (0-1, over a digit's width). */
  stray(text, { at, from, to }, solid) {
    const { grid: g } = this, { pix, base, X: { mix: mx }, Y: { mix: my } } = g, W = to + 1 - from, TOP = 10, H = TOP + 3, ink = new Uint8Array((W + 4) * (H + 4)), off = new Float32Array(W);
    for (const p of layout(text, this.font, false).ink) { const r = Math.floor((p + 8) / NC), y = r + TOP + 1, x = p - r * NC + at[0] - from + 2; if (y >= 0 && y < H + 4 && x >= 0 && x < W + 4) ink[y * (W + 4) + x] = 1; }
    for (let y = 0; y < H; y++) { const r = base - TOP + 1 + y; for (let x = 0; x < W; x++) {
      let v = 0;
      for (let i = 0; i < 5; i++) for (let j = 0, q = (y + i) * (W + 4) + x; j < 5; j++) if (ink[q + j]) v += my[r * 5 + i] * mx[(from + x) * 5 + j];
      off[x] += Math.abs(pix[r * NC + from + x] - 255 * solid * v);
    } }
    let most = 0;
    for (let x = 0, sum = 0; x < W; x++) { sum += off[x]; if (x >= 6) sum -= off[x - 6]; if (x >= 5) most = Math.max(most, sum); }
    return most / (6 * H * 255);
  }
}
