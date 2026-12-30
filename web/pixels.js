// Reading the game's text on its own pixel grid.
//
// The game writes with small fonts without smoothing, then scales the whole
// picture to the window. So once the scale and the spot are known, the
// picture can be brought back to game pixels, and any text the game could
// have written can be drawn exactly and compared, instead of guessing at
// blurry shapes. How solid (see-through) a text is comes out as well.
import { GLYPHS } from "./glyphs.js?v=__VERSION__";

export const NC = 222, RIGHT = NC - 8;       // columns kept (the longest line is about 210), and the one where lines end
export const PITCH = 14, HEAD = 16, FOOT = 6;   // rows between lines, above the top line's baseline, and below the last one's
export const SHADE = 0.35;                   // how dark the shadow under the text is
/** Sizes the game may run at. */
export const GAME_SIZES = [[1920, 1200], [1366, 768], [1920, 1080], [1280, 720], [1600, 900], [1024, 768], [2560, 1440], [1280, 1024],
  [1280, 800], [1440, 900], [1680, 1050], [1600, 1200], [800, 600], [2560, 1600], [3440, 1440], [2560, 1080], [3840, 2160]];
const R = 2;                                 // size of detail compared
const REFERENCE = "You have gained mesos (+";
const BLOCK = 24, BLOCKS = Math.ceil(NC / BLOCK);

// ------------------------------------------------------------------ text

// Letters and pairs of digits are kept for good, longer texts for a while.
const drawn = new Map(), drawnLong = new Map();
/** A text as the game draws it: its width, and its letter and shadow pixels
 *  (as row * NC + column, from the baseline and the left edge). font:
 *  "pixel" (12px Arial with a shadow to the lower right) or "hud" (the
 *  bottom bar's numbers, no shadow). keep: it'll be asked for again. */
export function layout(text, font = "pixel", keep = true) {
  const key = font + text, kept = text.length > 3 ? drawnLong : drawn;
  let s = kept.get(key);
  if (s) return s;
  const set = GLYPHS[font], on = new Set(), at = (r, c) => (r + 64) * 1024 + c + 8, ink = [], shade = [];
  let w = 0;
  for (const ch of text) {
    const [adv, left, top, gw, bits] = set[ch] || set["?"] || set["0"], n = (gw + 3) >> 2, h = gw ? bits.length / n : 0;
    for (let y = 0; y < h; y++) {
      const v = parseInt(bits.slice(y * n, y * n + n), 16);
      for (let x = 0; x < gw; x++) if (v >> (gw - 1 - x) & 1) on.add(at(y - top, w + left + x));
    }
    w += adv;
  }
  for (const p of on) {
    const r = (p >> 10) - 64, c = (p & 1023) - 8;
    ink.push(r * NC + c);
    if (font === "pixel" && !on.has(at(r + 1, c + 1))) shade.push((r + 1) * NC + c + 1);
  }
  s = { text, w, ink: Int32Array.from(ink), shade: Int32Array.from(shade), own: new Map(), epoch: -1 };
  if (keep) { if (kept.size > 3000) kept.clear(); kept.set(key, s); }
  return s;
}
export function widthOf(text, font = "pixel") {
  const set = GLYPHS[font];
  let w = 0;
  for (const ch of text) w += (set[ch] || set["?"] || set["0"])[0];
  return w;
}

const LOOSE = 2;                             // (neighbouring pixels aren't independent)
/** How much likelier the picture is with a text this solid on it than with
 *  bare scenery (natural log), from match()'s hit and full. */
export const evidence = (hit, full, solid, noise) => (2 * solid * 255 * hit - solid * solid * 65025 * full) / (2 * LOOSE * noise);
/** The factor in it that goes with full. */
export const spent = (solid, noise) => 65025 * solid * solid / (2 * LOOSE * noise);

// --------------------------------------------------------------- picture

/** Mean over the (2R+1) square around every pixel (zeros outside). */
function boxMean(src, dst, tmp, sums, NR) {
  const W = 2 * R + 1, k = 1 / (W * W);
  for (let r = 0; r < NR; r++) {
    const o = r * NC;
    let s = 0;
    for (let c = 0; c < R; c++) s += src[o + c];
    for (let c = 0; c < NC; c++) {
      if (c + R < NC) s += src[o + c + R];
      if (c > R) s -= src[o + c - R - 1];
      tmp[o + c] = s;
    }
  }
  sums.fill(0);
  for (let r = 0; r < R; r++) for (let c = 0, o = r * NC; c < NC; c++) sums[c] += tmp[o + c];
  for (let r = 0; r < NR; r++) {
    if (r + R < NR) for (let c = 0, o = (r + R) * NC; c < NC; c++) sums[c] += tmp[o + c];
    if (r > R) for (let c = 0, o = (r - R - 1) * NC; c < NC; c++) sums[c] -= tmp[o + c];
    for (let c = 0, o = r * NC; c < NC; c++) dst[o + c] = sums[c] * k;
  }
}

let epochs = 0;
/** Part of the screen in game pixels, prepared for comparing with texts:
 *  one or more lines of text, line 0 the lowest. */
export class Grid {
  /** sharp: how much crisper the text is than plain scaling would make it
   *  (0.25 for the messages; the HUD is softer). invert: dark on white.
   *  below: rows under the last baseline that belong to the text's own
   *  background; what comes after (the EXP bar, say) is left out. */
  constructor(lines = 1, { sharp = 0.25, invert = false, below = FOOT } = {}) {
    this.lines = lines; this.sharp = sharp; this.invert = invert; this.below = below;
    this.base = HEAD + PITCH * (lines - 1); this.rows = this.base + FOOT;
    const n = NC * this.rows;
    for (const k of ["pix", "fine", "P", "Q", "t1", "t2"]) this[k] = new Float32Array(n);
    this.sums = new Float32Array(NC); this.row = new Float32Array(NC); this.med = new Float32Array(BLOCKS); this.hist = new Int32Array(256);
    this.cum = new Float64Array(lines * (NC + 1)); this.backCum = new Float64Array(lines * (NC + 1));
    this.epoch = 0;                          // (which placing this is: what was worked out for another doesn't hold)
  }
  /** Where the text sits in a w x h picture: right edge, baseline of the
   *  lowest line, and picture pixels per game pixel across and down. */
  place(w, h, xr, yb, sx, sy = sx) {
    if (this.w === w && this.h === h && this.xr === xr && this.yb === yb && this.sx === sx && this.sy === sy) return;
    Object.assign(this, { w, h, xr, yb, sx, sy }); this.epoch = ++epochs;
    // Every picture pixel shows a stretch of the game's pixels: one wide, or
    // more if the picture is smaller than the game's own. from[i] is the
    // first game pixel it touches, share[4i...] how much of each.
    const { sharp } = this, axis = (n, edge, s, N, E) => {
      const from = new Int32Array(n), share = new Float32Array(n * 4), sum = new Float32Array(N), mix = new Float32Array(N * 5), half = Math.min(1.4, Math.max(0.5, 0.5 / s));
      let a = n, b = -1;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5 - edge) / s + E - 0.5, k = Math.ceil(u - half - 0.5 + 1e-6);
        from[i] = k;
        if (k < 0 || k + 3 >= N) continue;
        if (i < a) a = i; if (i > b) b = i;
        for (let j = 0; j < 4; j++) { const v = Math.max(0, Math.min(u + half, k + j + 0.5) - Math.max(u - half, k + j - 0.5)) / (2 * half); share[i * 4 + j] = v; sum[k + j] += v; }
        for (let j = 0; j < 4; j++) for (let q = Math.max(0, j - 2); q <= Math.min(3, j + 2); q++) mix[(k + j) * 5 + q - j + 2] += share[i * 4 + j] * share[i * 4 + q];
      }
      // mix[5k+j]: how much of the true pixel k-2+j shows up in pixel k here
      for (let k = 0; k < N; k++) for (let j = 0; j < 5; j++)
        mix[k * 5 + j] = (1 - sharp) * (sum[k] > 0.05 ? mix[k * 5 + j] / sum[k] : j === 2 ? 1 : 0) + (j === 2 ? sharp : 0);
      return { from, share, a, b, sum, mix };
    };
    this.X = axis(w, xr, sx, NC, RIGHT); this.Y = axis(h, yb, sy, this.rows, this.base);
  }
  /** Bring a picture (RGBA bytes, w x h as placed) back to game pixels. */
  load(data) {
    const { w, X, Y, pix, row, rows: NR, invert } = this;
    pix.fill(0);
    for (let y = Y.a; y <= Y.b; y++) {
      row.fill(0);
      for (let x = X.a, i = (y * w + x) * 4; x <= X.b; x++, i += 4) {
        // (the lower of red and green: white and yellow both stay bright)
        const r = data[i], g = data[i + 1], m = r < g ? r : g, v = invert ? 255 - m : m, k = X.from[x], q = x * 4;
        row[k] += v * X.share[q]; row[k + 1] += v * X.share[q + 1]; row[k + 2] += v * X.share[q + 2]; row[k + 3] += v * X.share[q + 3];
      }
      for (let j = 0, o = Y.from[y] * NC; j < 4; j++, o += NC) {
        const f = Y.share[y * 4 + j];
        if (f > 0) for (let c = 0; c < NC; c++) pix[o + c] += row[c] * f;
      }
    }
    for (let r = 0; r < NR; r++) {
      const q = Y.sum[r], o = r * NC;
      for (let c = 0; c < NC; c++) { const d = q * X.sum[c]; pix[o + c] = d > 0.05 ? pix[o + c] / d : 0; }
    }
    this.prepare();
  }
  /** Turn the pixels into two maps to add up over a text: P under its
   *  letters, Q under its shadow. The sum is how well it matches. */
  prepare() {
    const { pix, fine, P, Q, t1, t2, sums, med, hist, cum, backCum, rows: NR, base: BASE0 } = this;
    for (let r = BASE0 + this.below; r < NR; r++) pix.copyWithin(r * NC, (r - 1) * NC, r * NC);
    // fine detail only: what's left without the local average (twice: once
    // for the picture's side of the comparison, once for the text's)
    boxMean(pix, t2, t1, sums, NR);
    for (let i = 0; i < fine.length; i++) fine[i] = pix[i] - t2[i];
    fine.fill(0, 0, R * NC); fine.fill(0, (NR - R) * NC);
    boxMean(fine, t2, t1, sums, NR);
    for (let k = 0; k < this.lines; k++) {
      const B = BASE0 - k * PITCH, e0 = k * (NC + 1);
      // how bright the scenery behind the line is, piece by piece (the
      // median: letters and shadows are the minority). White text adds
      // little to bright scenery, a shadow little to dark.
      for (let b = 0; b < BLOCKS; b++) {
        hist.fill(0);
        const c1 = Math.min(NC, b * BLOCK + BLOCK);
        let n = 0, v = 0, a = 0;
        for (let r = B - 10; r < B + 3; r++) for (let c = b * BLOCK, o = r * NC; c < c1; c++) { hist[pix[o + c] | 0]++; n++; }
        while (a + hist[v] <= n / 2) a += hist[v++];
        med[b] = v;
      }
      let s = 0, bs = 0;
      cum[e0] = 0; backCum[e0] = 0;
      for (let c = 0; c < NC; c++) {
        const u = Math.min(BLOCKS - 1.001, Math.max(0, (c - BLOCK / 2 + 0.5) / BLOCK)), j = u | 0, b = (med[j] + (med[j + 1] - med[j]) * (u - j)) / 255;
        const lit = 1 - b, dim = -SHADE * b;
        backCum[e0 + c + 1] = bs += b;
        for (let r = B - 11, i = r * NC + c; r < B + 3; r++, i += NC) { const a = fine[i] - t2[i]; P[i] = a * lit; Q[i] = a * dim; }
        for (let r = B - 9, i = r * NC + c; r < B + 3; r++, i += NC) s += fine[i] * fine[i];
        cum[e0 + c + 1] = s;
      }
    }
    // the picture is a little blurred: rather than blur every text to be
    // compared, move that over to this side
    const mx = this.X.mix, my = this.Y.mix;
    for (const M of [P, Q]) {
      for (let r = 0; r < NR; r++) for (let c = 0, o = r * NC; c < NC; c++) {
        let v = M[o + c] * mx[c * 5 + 2];
        if (c > 0) v += M[o + c - 1] * mx[c * 5 - 2]; if (c > 1) v += M[o + c - 2] * mx[c * 5 - 6];
        if (c < NC - 1) v += M[o + c + 1] * mx[c * 5 + 6]; if (c < NC - 2) v += M[o + c + 2] * mx[c * 5 + 10];
        t1[o + c] = v;
      }
      M.fill(0);
      for (let r = 0; r < NR; r++) for (let j = 0; j < 5; j++) {   // (row q's pixels hold some of row r's)
        const q = r - 2 + j, f = q >= 0 && q < NR ? my[q * 5 + 4 - j] : 0;
        if (f) for (let c = 0, o = r * NC, p = q * NC; c < NC; c++) M[o + c] += t1[p + c] * f;
      }
    }
  }
  /** A text's own energy at a spot (letters, letters x shadow, shadow),
   *  blurred and filtered the way the picture is. */
  own(S, k, x) {
    if (S.epoch !== this.epoch) { S.own.clear(); S.epoch = this.epoch; }
    const key = k * 1024 + x + 256;
    let v = S.own.get(key);
    if (v) return v;
    if (k && S.w > 100 && S.text !== REFERENCE) {
      // (a long text's differs from line to line just as any other's does)
      const R = layout(REFERENCE), at = this.own(R, k, 20), first = this.own(R, 0, 20);
      v = this.own(S, 0, x).map((e, i) => first[i] ? e * at[i] / first[i] : e);
    } else v = this.measure(S, k, x);
    S.own.set(key, v);
    return v;
  }
  measure(S, k, x) {
    const H = 13 + 2 * (R + 2), W = S.w + 2 * (R + 3), top = -10 - (R + 2), left = -(R + 3), n = H * W, B = this.base - k * PITCH, NR = this.rows, mx = this.X.mix, my = this.Y.mix;
    if (!S.ink.length) return [0, 0, 0];     // (a space)
    const t = new Float32Array(n), sums = new Float32Array(W), q = 1 / ((2 * R + 1) * (2 * R + 1));
    const [A, D] = [S.ink, S.shade].map(list => {
      if (!list.length) return null;
      const a = new Float32Array(n);
      for (const p of list) { const r = Math.floor((p + 8) / NC); a[(r - top) * W + p - r * NC - left] = 1; }
      t.fill(0);
      for (let r = 0; r < H; r++) for (let c = 2, i = r * W + 2; c < W - 2; c++, i++) {
        const g = Math.min(NC - 1, Math.max(0, x + c + left)) * 5;
        t[i] = a[i - 2] * mx[g] + a[i - 1] * mx[g + 1] + a[i] * mx[g + 2] + a[i + 1] * mx[g + 3] + a[i + 2] * mx[g + 4];
      }
      a.fill(0);
      for (let r = 2; r < H - 2; r++) {
        const g = Math.min(NR - 1, Math.max(0, B + r + top)) * 5, g0 = my[g], g1 = my[g + 1], g2 = my[g + 2], g3 = my[g + 3], g4 = my[g + 4];
        for (let i = r * W, e = i + W; i < e; i++) a[i] = t[i - 2 * W] * g0 + t[i - W] * g1 + t[i] * g2 + t[i + W] * g3 + t[i + 2 * W] * g4;
      }
      // take away the local average (running sums across, then down)
      for (let r = 0; r < H; r++) {
        let s = 0;
        const o = r * W;
        for (let c = 0; c < R; c++) s += a[o + c];
        for (let c = 0; c < W; c++) { if (c + R < W) s += a[o + c + R]; if (c > R) s -= a[o + c - R - 1]; t[o + c] = s; }
      }
      sums.fill(0);
      for (let i = 0; i < R * W; i++) sums[i % W] += t[i];
      for (let r = 0; r < H; r++) {
        const o = r * W;
        if (r + R < H) for (let c = 0; c < W; c++) sums[c] += t[o + R * W + c];
        if (r > R) for (let c = 0; c < W; c++) sums[c] -= t[o - (R + 1) * W + c];
        for (let c = 0; c < W; c++) a[o + c] -= sums[c] * q;
      }
      return a;
    });
    let ii = 0, is = 0, ss = 0;
    if (D) for (let i = 0; i < n; i++) { const a = A[i], d = D[i]; ii += a * a; is += a * d; ss += d * d; }
    else for (let i = 0; i < n; i++) ii += A[i] * A[i];
    return [ii, is, ss];
  }
  /** Much the same, whatever the spot (for searching). */
  about(S) {
    if (S.about?.sx !== this.sx || S.about.sy !== this.sy) S.about = { sx: this.sx, sy: this.sy, v: this.own(S, 0, 100) };
    return S.about.v;
  }
  /** Compare a text with line k, its left edge at column x. Sets hit (how
   *  much of it is there) and full (what a solid line would give): their
   *  ratio / 255 is how solid the line is. rough: full may be a little off. */
  match(S, k, x, rough = false) {
    const o = (this.base - k * PITCH) * NC + x, { P, Q } = this, { ink, shade } = S;
    let m = 0;
    for (let i = 0; i < ink.length; i++) m += P[o + ink[i]];
    for (let i = 0; i < shade.length; i++) m += Q[o + shade[i]];
    this.hit = m; this.full = this.energyOf(S, k, x, rough);
    return m;
  }
  energyOf(S, k, x, rough = false) {
    const [ii, is, ss] = rough ? this.about(S) : this.own(S, k, x), b = this.light(k, x, x + S.w), lit = 1 - b, dim = SHADE * b;
    return lit * lit * ii - 2 * lit * dim * is + dim * dim * ss;
  }
  /** The scenery's brightness behind part of line k (0-1). */
  light(k, x0, x1) { const o = k * (NC + 1); x0 = Math.max(0, x0); x1 = Math.min(NC, x1); return (this.backCum[o + x1] - this.backCum[o + x0]) / Math.max(1, x1 - x0); }
  /** All the detail there is in part of line k. */
  energy(k, x0, x1) { const o = k * (NC + 1); return this.cum[o + Math.min(NC, x1)] - this.cum[o + Math.max(0, x0)]; }
  /** How bright the whole area is (0-255). */
  glow() { let s = 0; for (let i = 0; i < this.pix.length; i += 7) s += this.pix[i]; return s / Math.ceil(this.pix.length / 7); }
  /** Line k as a small picture in text form, for the readings file:
   *  "w x h:" then one hex digit (0-f, dark to bright) per game pixel. */
  picture(k, x0) {
    x0 = Math.max(0, Math.round(x0));
    let out = `${RIGHT - x0}x14:`;
    for (let r = this.base - k * PITCH - 11, e = r + 14; r < e; r++) for (let c = x0; c < RIGHT; c++) out += Math.min(15, Math.round(this.pix[r * NC + c] / 17)).toString(16);
    return out;
  }
}
