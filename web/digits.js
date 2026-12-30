// Reading numbers by comparing each character with examples of the game's
// own digits, whatever their size. Used for the meso total in the inventory
// window, and as the backup for HUDs the pixel reader (hud.js) can't place
// or that show only the %.
import { crop, hsv, blocks, components, morph, percentileOfBytes, resize, resizeArea } from "./image.js?v=__VERSION__";
import { levelFromAmount } from "./trackers.js?v=__VERSION__";
import { levelTiles } from "./hud.js?v=__VERSION__";

// ------------------------------------------------------------ the EXP text

/** Find the EXP readout on the bar right of the level tiles, by looking
 *  for a '%' sign among digit-sized shapes. */
export function locateReadout(img, run, reader, diagonal = false, thicken = 0, cut = 0.35, all = false) {
  const [x, y, w, th] = run;
  const y0 = Math.max(0, Math.floor(y - 1.2 * th)), y1 = Math.min(img.h, Math.floor(y + 1.1 * th));
  const x0 = x + w, x1 = Math.min(img.w, Math.round(x0 + 60 * th));   // the HUD bar only
  const band = crop(img, x0, y0, x1 - x0, y1 - y0);
  if (!band.w || !band.h) return null;
  const n = band.w * band.h, g = new Uint8Array(n);
  for (let i = 0; i < n; i++) g[i] = Math.min(band.data[i * 4], band.data[i * 4 + 1], band.data[i * 4 + 2]);
  const lo = percentileOfBytes(g, 50), hi = percentileOfBytes(g, 99.5);
  const mask = new Uint8Array(n);
  // A fairly low cut keeps thin, blurry strokes in one piece.
  for (let i = 0; i < n; i++) mask[i] = (g[i] - lo) / Math.max(8, hi - lo) > cut ? 1 : 0;
  // A stretched picture (a small game filling a big or Retina screen) makes
  // thin grey strokes that fall apart into specks: thicken them so each
  // digit holds together.
  let m = mask;
  for (let k = 0; k < thicken; k++) m = morph(m, band.w, band.h, true);
  const dh = 0.55 * th;   // HUD digits are about half the tile height
  const glyphs = components(m, band.w, band.h, diagonal)
    .filter(c => c.h >= 0.6 * dh && c.h <= 1.6 * dh && c.w <= 2.2 * dh && c.w >= 0.15 * dh)
    .sort((a, b) => a.x - b.x);
  // Group into words on the same text line (commas/points stay inside).
  const words = [];
  for (const c of glyphs) {
    const last = words[words.length - 1];
    const cy = c.y + c.h / 2;
    if (last && c.x - last.x1 <= 0.9 * dh && Math.abs(cy - last.cy) < 0.5 * dh) {
      last.items.push(c); last.x1 = Math.max(last.x1, c.x + c.w);
    } else {
      words.push({ items: [c], x0: c.x, x1: c.x + c.w, cy });
    }
  }
  // A '%' drawn thin can fall into small pieces that the size filter
  // drops: let a word take in small pieces right after it on its line.
  if (thicken) {
    const bits = components(m, band.w, band.h, diagonal).filter(c => c.h < 1.6 * dh && c.w < 1.2 * dh).sort((a, b) => a.x - b.x);
    for (const wd of words) {
      for (const c of bits) {
        if (c.x < wd.x1 || c.x - wd.x1 > 0.5 * dh) continue;
        if (Math.abs(c.y + c.h / 2 - wd.cy) > 0.6 * dh) continue;
        wd.x1 = Math.max(wd.x1, c.x + c.w);
      }
    }
  }
  const medH = wd => { const hs = wd.items.map(c => c.h).sort((a, b) => a - b); return hs[hs.length >> 1]; };
  // Walk along the bar from the level tiles; the first word ending in '%'
  // is the EXP readout (HP and MP end in ']' instead). With `all`, give
  // every candidate, so a look-alike (the character name) can be skipped.
  const found = [];
  for (let i = 0; i < words.length; i++) {
    const wd = words[i];
    if (wd.items.length < 3) continue;
    const pad = Math.round(0.3 * dh);
    const wtop = Math.min(...wd.items.map(c => c.y)), wbot = Math.max(...wd.items.map(c => c.y + c.h));
    const gx = Math.max(wd.x0, wd.x1 - 2.2 * dh) - pad;
    const gcrop = crop(band, gx, wtop - pad, wd.x1 - gx + pad, wbot - wtop + 2 * pad);
    if (!reader.isPercent(gcrop)) continue;
    // Include the EXP amount in front of it, if there is one: digits of the
    // same height, just before (the bracket sits in the gap).
    let left = wd.x0, top = wtop, bot = wbot;
    const h0 = medH(wd);
    // Does a shape look like a digit? (The bold 'EXP.' label sits right
    // next to the amount and is about as tall, so it has to be told apart.)
    const digitLike = c => {
      const p2 = Math.round(0.25 * dh);
      const one = crop(band, c.x - p2, Math.min(c.y, wtop) - p2, c.w + 2 * p2, Math.max(c.y + c.h, wbot) - Math.min(c.y, wtop) + 2 * p2);
      const r = reader.read(one);
      return r.glyphs.length === 1 && reader.bestScore(r.glyphs[0].vec, "0123456789") >= 0.75;
    };
    // Walk left one character at a time over the amount ("441,495"),
    // allowing the comma's gap; stop at the label ("EXP.", taller and
    // bolder) or a wider gap.
    const before = words.slice(0, i).filter(p => Math.abs(p.cy - wd.cy) <= 0.5 * dh).flatMap(p => p.items)
      .sort((p, q) => p.x - q.x);
    let right = wd.x0, gapLimit = 2.5 * dh;           // first gap: the '[' sits there
    for (let k = before.length - 1; k >= 0; k--) {
      const c = before[k], gap = right - (c.x + c.w);
      if (gap > gapLimit) break;
      const dhgt = Math.abs(c.h - h0);
      const hOk = dhgt <= Math.max(1, 0.12 * h0) || (dhgt <= Math.max(1, 0.25 * h0) && digitLike(c));
      if (!hOk) break;
      left = c.x; right = c.x;
      top = Math.min(top, c.y); bot = Math.max(bot, c.y + c.h);
      gapLimit = 1.3 * dh;                            // between digits, a comma at most
    }
    // Little padding on the left: the bold 'EXP.' label is close by.
    const pl = 0.18 * th, pr = 0.4 * th, py = 0.3 * th;
    const box = [Math.round(x0 + left - pl), Math.round(y0 + top - py),
                 Math.round(wd.x1 - left + pl + pr), Math.round(bot - top + 2 * py)];
    if (!all) return box;
    found.push(box);
  }
  return all ? found : null;
}
/** Find the level tiles and the EXP readout beside them, by reading it. */
export function findHud(img, reader, why = {}) {
  const tiles = levelTiles(img, 0, img.h).slice(0, 6);
  Object.assign(why, { frame: `${img.w}x${img.h}`, lvTiles: tiles.length, tried: [] });
  let pctOnly = null;
  for (const run of tiles) {
    // Stream video: blurry digits, pieces touch at edges. The game window
    // itself: crisp 1-pixel digits whose strokes only meet at corners.
    // Last: thickened strokes (stretched pictures), more for bigger HUDs.
    // Big, smoothly stretched HUDs (a Mac in full screen) have dim, soft
    // grey text: a lower cut keeps the strokes of '%' together.
    const passes = [[false, 0], [true, 0], [false, 1], ...(run[3] >= 20 ? [[false, 2], [false, 1, 0.22], [false, 0, 0.22], [false, 2, 0.22]] : [])];
    for (const [diagonal, thicken, cut = 0.35] of passes) {
      const boxes = locateReadout(img, run, reader, diagonal, thicken, cut, true);
      if (!boxes.length) why.tried.push({ tiles: run, box: null, text: null });
      for (const box of boxes.slice(0, 3)) {
        // Only accept a spot whose numbers actually read as an EXP readout,
        // so look-alikes elsewhere on screen are skipped.
        const { rd, parsed: p } = readHud(reader, crop(img, ...box)), text = rd.text;
        why.tried.push({ tiles: run, box, text });
        if (!p) continue;
        if (p[0] !== null) return { tiles: run, exp: box };
        // Only the %: fine for a HUD that shows only the %, but keep looking
        // for a reading with the EXP amount first.
        pctOnly ||= { tiles: run, exp: box };
      }
    }
  }
  return pctOnly;
}

// ------------------------------------------------------------ meso field
//
// With the Item Inventory window open, the meso total sits in a white field
// next to a gold coin: (coin) [   2,668,039 ] MESOS. Dark digits on white,
// so the crop is inverted and read with the same digit matcher.

const white = (r, g, b) => { const lo = Math.min(r, g, b); return lo >= 228 && Math.max(r, g, b) - lo <= 30; };
/** White fields with a gold coin on their left: candidate meso boxes. */
export function mesoFields(img) {
  const { w, h, data } = img, out = [];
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
  const fields = bands.flatMap(([a, b]) => { const y0 = Math.max(0, a - 8), part = { w, h: Math.min(h, b + 9) - y0, data: data.subarray(y0 * w * 4) }; return blocks(part, white, 228).map(([x, y, ...r]) => [x, y + y0, ...r]); })
    .filter(([, , bw, bh, n]) => bh >= 9 && bh <= 50 && bw / bh >= 5 && bw / bh <= 18 && n >= 0.55 * bw * bh);
  for (const [x0, y0, bw, bh] of fields.sort((a, b) => b[4] - a[4])) {
    const cx0 = Math.max(0, Math.round(x0 - 1.8 * bh)), cx1 = Math.max(0, x0 - 1);
    let gold = 0, n = 0;
    for (let y = y0; y < y0 + bh; y++) for (let x = cx0; x < cx1; x++) {
      const j = (y * w + x) * 4, [H, S, V] = hsv(data[j], data[j + 1], data[j + 2]);
      if (H >= 15 && H <= 35 && S >= 100 && V >= 130) gold++;
      n++;
    }
    if (n && gold / n >= 0.12) out.push([x0 + 2, y0 + 1, bw - 4, bh - 2]);
  }
  return out;
}
/** Is this (still) a white field? */
export function isField(img) {
  let n = 0, all = 0;
  for (let i = 0; i < img.data.length; i += 28) { all++; if (white(img.data[i], img.data[i + 1], img.data[i + 2])) n++; }
  return n > 0.4 * all;
}

export function findMeso(img, reader) {
  for (const box of mesoFields(img))
    if (parseMeso(readMeso(crop(img, ...box), reader).text) !== null) return box;
  return null;
}

/** Read the meso field: invert (dark digits -> light) and match. The
 *  field is wide and the number small, so trim to the digits first. */
export function readMeso(img, reader) {
  let x0 = img.w, x1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    if (Math.min(img.data[i], img.data[i + 1], img.data[i + 2]) < 200) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  }
  if (x1 > x0 && x1 - x0 < img.w - 6) img = crop(img, Math.max(0, x0 - 3), 0, Math.min(img.w, x1 + 4) - Math.max(0, x0 - 3), img.h);
  const plain = invert(img, 1);
  const r = reader.read(plain);
  if (parseMeso(r.text) !== null) return r;
  // A scaled-up or blurry picture turns the thin strokes light grey and
  // broken: try again with the contrast turned up.
  const strong = reader.read(invert(img, 2.2));
  return parseMeso(strong.text) !== null ? strong : r;
}
/** Dark-on-white to light-on-dark, with optional contrast boost. */
function invert(img, gain) {
  const n = img.w * img.h, m = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = Math.min(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  const bg = percentileOfBytes(m, 80);
  const inv = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const v = gain === 1 ? 255 - Math.max(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])   // as before
      : Math.max(0, Math.min(255, (bg - m[i]) * gain + 255 - bg));
    inv[i * 4] = inv[i * 4 + 1] = inv[i * 4 + 2] = v; inv[i * 4 + 3] = 255;
  }
  return { w: img.w, h: img.h, data: inv };
}

/** '2.668.039' -> 2668039 (commas read as points). */
export function parseMeso(text) {
  if (!text) return null;
  // Read with gaps between the groups, every group after the first must
  // have three digits: "139 26" is "139 2?6" with a digit hidden, not 13,926.
  const sp = text.trim().replace(/\s+/g, " ");
  if (sp.includes(" ") && !/^\d{1,3}( \d{3})+$/.test(sp)) return null;
  const t = sp.replace(/ /g, "");
  if (!/^\d{1,3}(\.\d{3})*$/.test(t) && !/^\d{1,10}$/.test(t)) return null;
  return parseInt(t.replace(/\./g, ""), 10);
}
// ---------------------------------------------------------- digit reader

export const NORM_H = 22;
export const GW = 12, GH = 18;

/** Split a readout crop into characters. Returns {band, sat, bw, bh, boxes}. */
export function segment(img, cut = 0.45) {
  const { w: W, h: H, data } = img, n = W * H;
  if (n === 0) return null;
  const g = new Uint8Array(n), sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], gg = data[i * 4 + 1], b = data[i * 4 + 2];
    g[i] = Math.min(r, gg, b);
    const mx = Math.max(r, gg, b);
    sat[i] = mx ? (mx - g[i]) / mx : 0;
  }
  const lo = percentileOfBytes(g, 30), hi = percentileOfBytes(g, 99.5);
  const wv = new Float32Array(n);
  for (let i = 0; i < n; i++) wv[i] = Math.min(1, Math.max(0, (g[i] - lo) / Math.max(8, hi - lo)));
  // Rows with text: some ink, but not a solid bar.
  const ink = [];
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = 0; x < W; x++) if (wv[y * W + x] > 0.5) c++;
    const fill = c / W;
    ink.push(fill > Math.max(1 / W, 0.03) && fill < 0.8);
  }
  let best = [0, 0, 0], run = 0, start = 0;
  for (let i = 0; i <= H; i++) {
    if (i < H && ink[i]) { if (run === 0) start = i; run++; }
    else { if (run > best[0]) best = [run, start, i]; run = 0; }
  }
  const [, r0, r1] = best;
  if (r1 - r0 < 4) return null;
  const pad = Math.max(1, Math.floor((r1 - r0) / 4));
  const ya = Math.max(0, r0 - pad), yb = Math.min(H, r1 + pad), sh = yb - ya;
  const scale = NORM_H / (r1 - r0);
  const bw = Math.max(1, Math.round(W * scale)), bh = Math.max(1, Math.round(sh * scale));
  const band = resize(wv.subarray(ya * W, yb * W), W, sh, bw, bh);
  const satb = resize(sat.subarray(ya * W, yb * W), W, sh, bw, bh);
  const col = new Int32Array(bw);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (band[y * bw + x] > cut) col[x]++;
  const segs = [];
  let x = 0;
  while (x < bw) {
    if (col[x] === 0) { x++; continue; }
    let s = x;
    while (x < bw && col[x] > 0) x++;
    if (x - s > 3 * NORM_H) return null;          // a bar or smear, not characters
    while (x - s > 1.05 * NORM_H) {               // two characters stuck together
      const a = s + Math.floor(0.35 * NORM_H), b = Math.min(x - Math.floor(0.3 * NORM_H), s + Math.floor(0.85 * NORM_H));
      if (b <= a) break;
      let cut = a;
      for (let k = a; k < b; k++) if (col[k] < col[cut]) cut = k;
      segs.push([s, cut]); s = cut;
    }
    segs.push([s, x]);
  }
  const boxes = [];
  for (const [s, e] of segs) {
    let top = -1, bot = -1;
    for (let y = 0; y < bh; y++) {
      let any = false;
      for (let xx = s; xx < e; xx++) if (band[y * bw + xx] > cut) { any = true; break; }
      if (any) { if (top < 0) top = y; bot = y; }
    }
    if (top >= 0 && (e - s) * (bot - top + 1) >= 4) boxes.push([s, top, e - s, bot - top + 1]);
  }
  return { band, sat: satb, bw, bh, boxes, cut };
}

/** Characters: ['tall', box] digits/% , ['dot', box], ['gap', null]. */
export function characters(img, ink = 0.45) {
  const seg = segment(img, ink);
  if (!seg) return null;
  const { band, sat, bw, boxes } = seg;
  const isBracket = ([x, y, w, h]) => {
    if (w < 0.22 * NORM_H) return true;
    let s = 0, c = 0;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (band[yy * bw + xx] > seg.cut) { s += sat[yy * bw + xx]; c++; }
    }
    return c > 0 && s / c > 0.32;
  };
  let tall = boxes.filter(b => b[3] >= 0.55 * NORM_H && !isBracket(b));
  if (!tall.length) return { seg, chars: [] };
  const hs = tall.map(b => b[3]).sort((a, b) => a - b);
  const med = hs.length % 2 ? hs[(hs.length - 1) / 2] : (hs[hs.length / 2 - 1] + hs[hs.length / 2]) / 2;
  const kept = tall.filter(b => !(b[2] < 0.36 * NORM_H && b[3] > 1.08 * med));
  if (kept.length) tall = kept;
  const first = tall[0][0], last = tall[tall.length - 1][0];
  const chars = [];
  let prevEnd = null;
  for (const b of boxes) {
    const [x, y, w, h] = b;
    let kind;
    if (tall.includes(b)) kind = "tall";
    else if (h < 0.4 * NORM_H && w < 0.4 * NORM_H && x > first && x < last && y > 0.45 * NORM_H) kind = "dot";
    else continue;
    if (prevEnd !== null && x - prevEnd > 0.55 * NORM_H) chars.push(["gap", null]);
    chars.push([kind, b]);
    prevEnd = x + w;
  }
  return { seg, chars };
}

export function glyphVec(seg, [x, y, w, h]) {
  const { band, bw } = seg, target = GW / GH;
  let pw = w, ph = h, ox = 0, oy = 0;
  if (w / h < target) { const p = Math.round(h * target - w); pw = w + p; ox = Math.floor(p / 2); }
  else { const p = Math.round(w / target - h); ph = h + p; oy = Math.floor(p / 2); }
  const g = new Float32Array(pw * ph);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    g[(yy + oy) * pw + xx + ox] = band[(y + yy) * bw + x + xx];
  }
  return resizeArea(g, pw, ph, GW, GH);
}

function normalized(v) {
  let m = 0; for (const a of v) m += a; m /= v.length;
  const out = new Float32Array(v.length); let s = 0;
  for (let i = 0; i < v.length; i++) { out[i] = v[i] - m; s += out[i] * out[i]; }
  s = Math.sqrt(s) + 1e-6;
  for (let i = 0; i < v.length; i++) out[i] /= s;
  return out;
}

function shifted(v) {
  const out = [];
  for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
    const s = new Float32Array(GW * GH);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const yy = y + dy, xx = x + dx;
      s[y * GW + x] = (yy >= 0 && yy < GH && xx >= 0 && xx < GW) ? v[yy * GW + xx] : 0;
    }
    out.push(normalized(s));
  }
  return out;
}

/** Reads numbers by comparing each character with examples of the game's
 *  own digits: {char: [pictures of it, GW x GH]}. */
export class DigitReader {
  constructor(seeds) {
    this.MIN = 0.72; this.MARGIN = 0.07; this.SURE = 0.85;
    this.tpl = Object.entries(seeds).flatMap(([c, list]) => list.map(v => [c, normalized(Float32Array.from(v))]));
  }
  /** All labels, best first: [[char, score], ...] */
  rank(vec) {
    const sh = shifted(vec), best = {};
    for (const [c, t] of this.tpl) {
      let m = -1;
      for (const s of sh) { let d = 0; for (let i = 0; i < t.length; i++) d += s[i] * t[i]; if (d > m) m = d; }
      if (!(c in best) || m > best[c]) best[c] = m;
    }
    return Object.entries(best).sort((a, b) => b[1] - a[1]);
  }
  /** -> [the likeliest character ("?": can't tell), how alike] */
  classify(vec) {
    const [[c, s] = ["?", 0], [, second] = [null, 0]] = this.rank(vec);
    return [s >= this.MIN && s - second >= this.MARGIN ? c : "?", s];
  }
  /** A '%' can fall apart into two pieces (slash and circles) at some
   *  sizes. Join neighbouring pieces when together they look like '%'. */
  joinPercent(r) {
    const out = [];
    for (let i = 0; i < r.chars.length; i++) {
      const a = r.chars[i];
      let joined = false;
      // Two or three neighbouring pieces (slash, circles, a circle taken
      // for a dot) that together look like '%'.
      if (a[0] === "tall") for (const n of [2, 3]) {
        const parts = r.chars.slice(i, i + n);
        if (parts.length < n || parts.some(p => p[0] === "gap") || parts[n - 1][0] !== "tall") continue;
        let ok = true;
        for (let k = 1; k < n; k++) {
          const [px, , pw] = parts[k - 1][1];
          if (parts[k][1][0] - (px + pw) > 0.35 * NORM_H) ok = false;
        }
        const ax = a[1][0], x1 = Math.max(...parts.map(p => p[1][0] + p[1][2])), w = x1 - ax;
        if (!ok || w < 0.6 * NORM_H || w > 1.2 * NORM_H) continue;
        const y = Math.min(...parts.map(p => p[1][1])), box = [ax, y, w, Math.max(...parts.map(p => p[1][1] + p[1][3])) - y];
        const sp = this.scoreFor(glyphVec(r.seg, box), "%");
        if (sp >= 0.7 && parts.every(p => p[0] !== "tall" || sp > this.classify(glyphVec(r.seg, p[1]))[1])) {
          out.push(["tall", box]); i += n - 1; joined = true; break;
        }
      }
      if (!joined) out.push(a);
    }
    r.chars = out;
    return r;
  }
  isPercent(img) {
    const r = characters(img);
    if (!r || !r.chars.length) return false;
    this.joinPercent(r);
    const tall = r.chars.filter(c => c[0] === "tall");
    if (!tall.length) return false;
    const b = tall[tall.length - 1][1];
    if (b[2] < 0.65 * b[3]) return false;               // '%' is wider than digits
    return this.scoreFor(glyphVec(r.seg, b), "%") >= 0.6;
  }
  bestScore(vec, chars) {
    let m = -1;
    for (const c of chars) m = Math.max(m, this.scoreFor(vec, c));
    return m;
  }
  scoreFor(vec, char) {
    const sh = shifted(vec); let m = -1;
    for (const [c, t] of this.tpl) {
      if (c !== char) continue;
      for (const s of sh) { let d = 0; for (let i = 0; i < t.length; i++) d += s[i] * t[i]; if (d > m) m = d; }
    }
    return m;
  }
  /** -> {text: '152.225 7.00%', glyphs: [{c, score, vec}], sure} */
  read(img, ink = 0.45) {
    const r = characters(img, ink);
    if (!r || !r.chars.length) return { text: null, glyphs: [], sure: false };
    this.joinPercent(r);
    let text = "", alt = ""; const glyphs = [];
    for (const [kind, b] of r.chars) {
      if (kind === "gap") text += " ";
      else if (kind === "dot") text += ".";
      else {
        const vec = glyphVec(r.seg, b), [c, score] = this.classify(vec);
        text += c; glyphs.push({ c, score, vec });
        // A best guess for doubtful characters (soft, stretched pictures
        // make 6, 8 and 9 look alike); only used where the numbers check out.
        if (c === "?") { const [g, gs] = this.rank(vec)[0]; alt += gs >= 0.65 ? g : "?"; } else alt += c;
        continue;
      }
      alt += text.slice(-1);
    }
    const sure = glyphs.length > 0 && glyphs.every(g => g.c !== "?" && g.score >= this.SURE);
    return { text: text.trim(), glyphs, sure, alt: alt.trim() };
  }
}

/** '152.225 7.00%' -> [152225, 7.0]; '65.99%' -> [null, 65.99]; else null.
 *  The % always has two decimals and is below 100, so a lost decimal point
 *  or a bracket read as '1'/'?' can be undone; amounts must fit the table. */
export function parseHudText(text) {
  if (!text || !text.includes("%")) return null;
  let s = text.slice(0, text.lastIndexOf("%")).trimEnd();
  if (s.length < 2 || !/^\d\d$/.test(s.slice(-2))) return null;
  const dec = s.slice(-2); s = s.slice(0, -2);
  if (s.endsWith(".") || s.endsWith(" ")) s = s.slice(0, -1);
  for (const drop of [0, 1]) for (const k of [2, 1]) {
    const ip = s.slice(-k); let rest = s.slice(0, s.length - k);
    if (ip.length !== k || !/^\d+$/.test(ip)) continue;
    const unsureTens = k === 1 && rest.slice(-1) === "?";
    if (drop) {
      if (!rest || !"1?".includes(rest.slice(-1))) continue;
      rest = rest.slice(0, -1);
    }
    const pct = parseFloat(`${ip}.${dec}`);
    if (!/\d/.test(rest)) {
      if (unsureTens) continue;
      return [null, pct];
    }
    const words = rest.replace(/\?/g, " ").split(/\s+/).filter(Boolean);
    const amountTxt = words.length ? words[words.length - 1].replace(/^\.+|\.+$/g, "") : "";
    if (!/^\d[\d.]*$/.test(amountTxt)) continue;
    // A faint comma can drop out and leave a gap: "2 162" is 2,162.
    const grouped = rest.trimEnd().match(/(?:^|[^\d.])(\d{1,3}(?: \d{3})+)$/);
    // A stray '1' in front can be the edge of the 'EXP.' label; the EXP
    // table decides which reading is real.
    const g = grouped ? grouped[1].replace(/ /g, "") : null;
    for (const t of [g, g?.startsWith("1") ? g.slice(1) : null, amountTxt, amountTxt.startsWith("1") ? amountTxt.slice(1).replace(/^\./, "") : null]) {
      if (!t || !/^\d[\d.]*$/.test(t)) continue;
      const amount = parseInt(t.replace(/\./g, ""), 10);
      if (levelFromAmount(amount, pct)) return [amount, pct];
    }
  }
  return null;
}

/** Parse a reading; where doubtful characters stop it, try the reader's
 *  best guesses (the EXP table still has to agree with the amount). */
export function bestParse(rd) {
  const p = parseHudText(rd.text);
  if (p && p[0] !== null) return p;
  if (rd.alt && rd.alt !== rd.text) {
    const q = parseHudText(rd.alt);
    if (q && (!p || q[0] !== null)) return q;
  }
  return p;
}

/** Read the EXP readout. Soft, stretched text (a Mac in full screen) has
 *  faint strokes that a lower ink cut keeps whole, so when the first
 *  reading doesn't give the amount, try lower cuts. -> {rd, parsed} */
export function readHud(reader, img) {
  let first = null, pctOnly = null;
  for (const cut of [0.45, 0.35, 0.25]) {
    const rd = reader.read(img, cut), parsed = bestParse(rd);
    first ||= { rd, parsed };
    if (parsed && parsed[0] !== null) return { rd, parsed };
    if (parsed) pctOnly ||= { rd, parsed };
  }
  return pctOnly || first;
}
