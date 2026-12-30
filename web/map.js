// Which map this is, from the minimap window (usually top left): the street
// and map name under its title bar, "Victoria Road" / "East Rocky Mountain
// III", in white bold letters. Its orange WORLD button and the white title
// field beside it are easy to find. The two lines are compared, column by
// column, with every street and map name drawn in the same font.
import { hsv, blocks } from "./image.js?v=__VERSION__";
import { GLYPHS } from "./glyphs.js?v=__VERSION__";

// ----------------------------------------------------------- finding it

const gold = (r, g, b) => {
  if (r < 150 || r - b < 70 || g > r) return false;
  const [H, S] = hsv(r, g, b);
  return H >= 13 && H <= 24 && S >= 100;     // (hue in half degrees)
};
/** Find the minimap's WORLD button and title field.
 *  -> {button: [x, y, w, h], fieldLeft} or null */
export function findMinimap(img) {
  const { w, data } = img, h = Math.floor(img.h * 0.6);
  let best = null;
  for (const [x, y, bw, bh, n0] of blocks(img, gold, 150, 2, h)) {
    if (bh < 7 || bh > 70 || bw / bh < 1.8 || bw / bh > 4.8 || n0 < 0.25 * bw * bh) continue;
    // the title field: white with dark letters, left of the -/+ buttons
    const fy = Math.round(y + bh / 2);
    let fx = -1, white = 0, n = 0, miss = 0;
    for (let xx = x - Math.round(1.2 * bw); xx > Math.max(0, x - 14 * bw); xx--) {
      const i = (fy * w + xx) * 4, mn = Math.min(data[i], data[i + 1], data[i + 2]), mx = Math.max(data[i], data[i + 1], data[i + 2]);
      const ok = mx - mn < 30 && mn > 70;     // white, or the grey "MINI MAP" letters
      if (ok) { n++; if (mn > 200) white++; fx = xx; miss = 0; }
      else if (n > 0 && ++miss > 0.3 * bh) break;
    }
    if (n < 1.5 * bw || white / n < 0.6) continue;
    // under the title bar: the window's steel blue
    let blue = 0, tot = 0;
    for (let yy = Math.round(y + 2 * bh); yy < Math.min(h, y + 5 * bh); yy += 2) for (let xx = fx; xx < x; xx += 3) {
      const i = (yy * w + xx) * 4, r = data[i], g = data[i + 1], bl = data[i + 2];
      tot++; if (bl - r >= 25 && bl - r <= 90 && g > 130 && g < 225) blue++;
    }
    if (!tot || blue / tot < 0.3) continue;
    if (!best || n > best.n) best = { button: [x, y, bw, bh], fieldLeft: fx, n };
  }
  return best;
}

/** The two title lines (street, then map) as looks: [street, map] or null. */
export function minimapTitle(img, mm) {
  const [bx, by, bw, bh] = mm.button;
  const x0 = Math.max(0, Math.round(mm.fieldLeft - 6 * bh)), y0 = Math.round(by + 1.4 * bh);
  const y1 = Math.min(img.h, Math.round(by + 5.6 * bh));
  // the window is as wide as its title: look a little right of the button too
  const x1 = Math.min(img.w, Math.round(bx + bw + 1.5 * bh));
  const W = x1 - x0, H = y1 - y0;
  if (W < 10 || H < 10) return null;
  // white, unsaturated letters on the steel blue
  const ink = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ((y0 + y) * img.w + x0 + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    ink[y * W + x] = mx - mn < 45 ? Math.min(1, Math.max(0, (mn - 190) / 45)) : 0;
  }
  // window edges: columns lit from top to bottom
  for (let x = 0; x < W; x++) {
    let lit = 0; for (let y = 0; y < H; y++) if (ink[y * W + x] > 0.3) lit++;
    if (lit > 0.7 * H) for (let y = 0; y < H; y++) ink[y * W + x] = 0;
  }
  // the two text lines: runs of rows with ink
  const rowInk = new Float32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rowInk[y] += ink[y * W + x];
  const thr = Math.max(1.5, 0.08 * Math.max(...rowInk)), bands = [];
  for (let y = 0; y < H;) {
    if (rowInk[y] < thr) { y++; continue; }
    const s0 = y; let mass = 0; while (y < H && rowInk[y] >= thr) mass += rowInk[y++];
    if (y - s0 >= 0.35 * bh) bands.push({ y0: s0, y1: y, mass });
  }
  if (bands.length < 2) return null;
  const two = bands.sort((p, q) => q.mass - p.mass).slice(0, 2).sort((p, q) => p.y0 - q.y0);
  // The emblem sits in a dark frame: text starts right of it.
  let frame = -1;
  {
    const ty0 = two[0].y0, ty1 = two[1].y1;
    for (let x = Math.floor(0.6 * W); x >= 0; x--) {
      let dark = 0;
      for (let y = ty0; y < ty1; y++) {
        const i = ((y0 + y) * img.w + x0 + x) * 4;
        if (Math.max(img.data[i], img.data[i + 1], img.data[i + 2]) < 110) dark++;
      }
      if (dark >= 0.4 * (ty1 - ty0)) { frame = x; break; }
    }
  }
  // per line: its pieces of ink
  const lines = two.map(bd => {
    const lh = bd.y1 - bd.y0, col = new Float32Array(W);
    for (let y = bd.y0; y < bd.y1; y++) for (let x = 0; x < W; x++) col[x] += ink[y * W + x];
    const blobs = [];
    for (let x = frame + 1; x < W;) {
      if (col[x] < 0.3) { x++; continue; }
      const s0 = x; let m = 0; while (x < W && col[x] >= 0.3) m += col[x++];
      if (m >= 0.6 * lh) blobs.push([s0, x]);          // (not a stray speck)
    }
    if (!blobs.length) return null;
    let a = 0, e = blobs.length - 1;
    if (frame >= 0) {
      // words left to right from the emblem; a wide gap ends the line
      let k = 0; while (k + 1 < blobs.length && blobs[k + 1][0] - blobs[k][1] <= 1.6 * lh) k++;
      e = k;
    } else {
      // no emblem frame seen: words right to left, up to a wide gap
      a = e; while (a > 0 && blobs[a][0] - blobs[a - 1][1] <= 0.8 * lh) a--;
    }
    return { bd, lh, blobs, xa: blobs[a][0], xe: blobs[e][1] };
  });
  if (lines.includes(null)) return null;
  // Both lines start at the same spot: an emblem sticking out into one
  // line makes that one start early.
  const start = Math.max(lines[0].xa, lines[1].xa);
  const looks = [];
  for (const ln of lines) {
    const first = ln.blobs.find(b => b[1] > start + 1);
    const xa = first ? Math.max(first[0], start) : start, xe = ln.xe;
    const pad = Math.round(0.35 * ln.lh), ya = Math.max(0, ln.bd.y0 - pad), yb = Math.min(H, ln.bd.y1 + pad), sh = yb - ya;
    if (xe - xa < 4) return null;
    const band = new Float32Array((xe - xa) * sh);
    for (let y = 0; y < sh; y++) for (let x = xa; x < xe; x++) band[y * (xe - xa) + x - xa] = ink[(ya + y) * W + x];
    const l = bandLook({ band, bw: xe - xa, bh: sh });
    if (!l) return null;
    looks.push(l);
  }
  return looks;
}

// ------------------------------------------------------- comparing text

const ROWS = 12;

/** Rows of the x-height (top, baseline) of a line of text. */
function xBand(a, w, h, thr) {
  const rp = new Int32Array(h); let m = 0;
  for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) if (a[y * w + x] > thr) c++; rp[y] = c; if (c > m) m = c; }
  let top = -1, base = -1;
  for (let y = 0; y < h; y++) if (rp[y] > 0.55 * m) { if (top < 0) top = y; base = y; }
  return [top, base];
}

/** Each column's ink in ROWS rows, from above the capitals to below the
 *  descenders, measured in x-heights. -> Float32Array(w * ROWS) */
function columnLook(a, w, h, top, base, x0 = 0, x1 = w) {
  const xh = base - top + 1, r0 = top - 0.6 * xh, r1 = base + 0.5 * xh, n = ROWS * 3, cw = x1 - x0;
  const out = new Float32Array(cw * ROWS);
  for (let i = 0; i < n; i++) {
    const y = r0 + (r1 - r0) * i / (n - 1), y0 = Math.floor(y), fr = y - y0, r = Math.floor(i / 3);
    for (const [yy, ww] of [[y0, 1 - fr], [y0 + 1, fr]]) {
      if (yy < 0 || yy >= h || ww <= 0) continue;
      for (let x = x0; x < x1; x++) out[(x - x0) * ROWS + r] += ww * a[yy * w + x] / 3;
    }
  }
  return out;
}

/** Columns that have ink: [first, last + 1]. */
function inkSpan(a, w, h, thr) {
  let x0 = w, x1 = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (a[y * w + x] > thr) { if (x < x0) x0 = x; x1 = x + 1; break; }
  return x0 < x1 ? [x0, x1] : null;
}
/** A line of text (0-1 per pixel) as a look: how much ink each column has,
 *  row by row, whatever the size. */
function bandLook({ band, bw, bh }) {
  const span = inkSpan(band, bw, bh, 0.3);
  if (!span) return null;
  const [top, base] = xBand(band, bw, bh, 0.5);
  if (top < 0 || base - top < 4) return null;
  // A bar at either end that runs the full height of the band (a window
  // edge beside the text) isn't text: leave it out.
  const full = x => { let a = 0, b = 0; for (let y = 0; y < 2; y++) { a += band[y * bw + x]; b += band[(bh - 1 - y) * bw + x]; } return a > 0.5 && b > 0.5; };
  for (let k = 0; k < 2; k++) {
    let x = span[1] - 1; while (x > span[0] && x > span[1] - 0.6 * (base - top + 1) && !full(x)) x--;
    if (x > span[0] + 4 && full(x)) { let z = x; while (z > span[0] && full(z)) z--; while (z > span[0]) { let c = 0; for (let y = 0; y < bh; y++) c += band[y * bw + z]; if (c > 0.3) break; z--; } span[1] = z + 1; }
  }
  // Specks of the map just past either end of the text: leave them out.
  const xh = base - top + 1, m = [];
  for (let x = span[0]; x < span[1]; x++) { let c = 0; for (let y = 0; y < bh; y++) c += band[y * bw + x]; m.push(c); }
  const blobs = [];
  for (let i = 0; i < m.length;) {
    if (m[i] < 0.3) { i++; continue; }
    const s0 = i; let mass = 0; while (i < m.length && m[i] >= 0.3) mass += m[i++];
    blobs.push([s0, i, mass]);
  }
  if (blobs.length >= 4) {
    const med = blobs.map(b => b[2]).sort((p, q) => p - q)[blobs.length >> 1];
    let a = 0, z = blobs.length - 1;
    while (a < 2 && blobs[a][2] < 0.3 * med && blobs[a + 1][0] - blobs[a][1] >= 0.25 * xh) a++;
    while (z > blobs.length - 3 && blobs[z][2] < 0.3 * med && blobs[z][0] - blobs[z - 1][1] >= 0.25 * xh) z--;
    span[1] = span[0] + blobs[z][1]; span[0] += blobs[a][0];
  }
  return { n: span[1] - span[0], cols: columnLook(band, bw, bh, top, base, span[0], span[1]) };
}

function lookResample(L, n) {
  const m = L.length / ROWS, out = new Float32Array(n * ROWS);
  for (let i = 0; i < n; i++) {
    const p = n > 1 ? i * (m - 1) / (n - 1) : 0, i0 = Math.floor(p), i1 = Math.min(i0 + 1, m - 1), w = p - i0;
    for (let r = 0; r < ROWS; r++) out[i * ROWS + r] = L[i0 * ROWS + r] * (1 - w) + L[i1 * ROWS + r] * w;
  }
  return out;
}
/** Soften by a column each way (keeping every `every`th column). */
function lookSoft(L, every = 1) {
  const m = L.length / ROWS, n = Math.ceil(m / every), out = new Float32Array(n * ROWS);
  for (let i = 0; i < n; i++) {
    const c = every * i;
    for (let r = 0; r < ROWS; r++) {
      let s = L[c * ROWS + r], wsum = 1;
      if (c > 0) { s += 0.5 * L[(c - 1) * ROWS + r]; wsum += 0.5; }
      if (c < m - 1) { s += 0.5 * L[(c + 1) * ROWS + r]; wsum += 0.5; }
      out[i * ROWS + r] = s / 2;
    }
  }
  return out;
}
function lookDtw(A, B, band = 4, step = 0.3) {
  const n = A.length / ROWS, m = B.length / ROWS;
  let prev = new Float64Array(m + 1).fill(Infinity), cur = new Float64Array(m + 1);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    const c = i * m / n, lo = Math.max(1, Math.floor(c - band)), hi = Math.min(m, Math.floor(c + band));
    for (let j = lo; j <= hi; j++) {
      let d = 0;
      for (let r = 0; r < ROWS; r++) d += Math.abs(A[(i - 1) * ROWS + r] - B[(j - 1) * ROWS + r]);
      d *= 12 / ROWS;
      cur[j] = d + Math.min(prev[j - 1], prev[j] + step, cur[j - 1] + step);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / (n + m);
}

/** Names the map from its minimap title by drawing every street and map
 *  name and comparing. maps: [{id, street, name}] */
export class MapMatcher {
  static COST_MAX = 1.1;       // a name this close, or the map stays unknown
  constructor() {
    this.maps = []; this.looks = new Map(); this.widths = new Map();
    const x = drawBold("xo");
    [this.top, this.base] = xBand(x.a, x.w, x.h, 0.4);
  }
  setMaps(maps) {
    const seen = new Set();
    this.maps = maps.filter(m => { const k = m.street + "|" + m.name; if (!m.name || seen.has(k)) return false; seen.add(k); return true; });
  }
  get ready() { return this.maps.length > 0; }
  width(t) { let w = this.widths.get(t); if (w === undefined) { w = widthBold(t); this.widths.set(t, w); } return w; }
  textLook(t) {
    let l = this.looks.get(t);
    if (!l) {
      const r = drawBold(t), span = inkSpan(r.a, r.w, r.h, 0.2);
      l = span ? columnLook(r.a, r.w, r.h, this.top, this.base, span[0], span[1]) : new Float32Array(0);
      this.looks.set(t, l);
    }
    return l;
  }
  /** How well a line matches a name drawn at scale k (or stretched to fit). */
  cost(look, text, k = null) {
    const R = this.textLook(text), rn = R.length / ROWS;
    if (!rn) return 1.5;
    const n = k ? Math.max(4, Math.round(k * rn)) : look.n;
    const Rn = lookResample(R, n);
    let c = lookDtw(lookSoft(look.cols), lookSoft(Rn), Math.max(4, Math.abs(n - look.n) + 3));
    if (k) {
      // Names often differ only at the end ("Sleepy Dungeon I" / "V"): look
      // at the last few letters on their own as well.
      const ta = Math.max(3, Math.round(0.22 * look.n)), tb = Math.max(3, Math.round(0.22 * n));
      c += 0.5 * lookDtw(lookSoft(look.cols.subarray((look.n - ta) * ROWS)), lookSoft(Rn.subarray((n - tb) * ROWS)), Math.max(3, Math.abs(ta - tb) + 2));
    }
    return c;
  }
  /** [streetLook, mapLook] -> {id, street, name, cost, margin} or null */
  identify([sl, nl]) {
    if (!this.ready) return null;
    // Both lines share one scale (even on a stretched screen), so the
    // ratio of their widths has to match the drawn names'.
    const ratio = nl.n / sl.n, sc = new Map(), nc = new Map();
    const ranked = [];
    for (const m of this.maps) {
      const ws = this.width(m.street || " "), wn = this.width(m.name);
      if (!ws || !wn) continue;
      const rp = Math.abs(Math.log(ratio / (wn / ws)));
      if (rp > 0.14) continue;
      if (!sc.has(m.street)) sc.set(m.street, this.cost(sl, m.street));
      // the map name drawn at the street name's scale
      const ls = this.textLook(m.street).length / ROWS, k = ls ? sl.n / ls : null;
      const key = m.name + "|" + (k ? k.toFixed(2) : "");
      if (!nc.has(key)) nc.set(key, this.cost(nl, m.name, k));
      ranked.push([sc.get(m.street) + nc.get(key), m]);
    }
    if (!ranked.length) return null;
    ranked.sort((p, q) => p[0] - q[0]);
    const [cost, m] = ranked[0];
    const other = ranked.find(r => r[1].name !== m.name);
    return { ...m, cost: cost / 2, margin: other ? (other[0] - cost) / 2 : 1 };
  }
}

// ------------------------------------------------------------ bold letters

const letters = new Map();
function letter(ch) {
  let g = letters.get(ch);
  if (!g) {
    const [adv, x0, w, b64] = GLYPHS.bold.glyphs[ch] || GLYPHS.bold.glyphs["?"], bin = b64 ? atob(b64) : "";
    letters.set(ch, g = { adv: Math.round(adv), x0, w, data: Float32Array.from(bin, c => c.charCodeAt(0) / 255) });
  }
  return g;
}
function widthBold(text) { let w = 0; for (const ch of text) w += letter(ch).adv; return w; }
/** Text in 12px bold Arial (its twin, Liberation Sans) with whole-pixel
 *  letter widths and no kerning, like the game's: {w, h, a} (a: 0-1). */
export function drawBold(text) {
  const H = GLYPHS.bold.h, W = widthBold(text) + 8, a = new Float32Array(W * H);
  let pen = 4;
  for (const ch of text) {
    const g = letter(ch);
    for (let y = 0; y < H; y++) for (let x = 0; x < g.w; x++) {
      const X = pen + g.x0 + x;
      if (X >= 0 && X < W) a[y * W + X] = Math.min(1, a[y * W + X] + g.data[y * g.w + x]);
    }
    pen += g.adv;
  }
  return { w: W, h: H, a };
}
