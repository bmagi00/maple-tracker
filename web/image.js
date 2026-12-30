// Small helpers for looking at pictures: {w, h, data} with RGBA bytes (what
// a canvas gives).

export function crop(img, x, y, w, h) {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
  w = Math.min(img.w - x, Math.round(w)); h = Math.min(img.h - y, Math.round(h));
  const out = new Uint8ClampedArray(Math.max(0, w * h * 4));
  for (let r = 0; r < h; r++) {
    const s = ((y + r) * img.w + x) * 4;
    out.set(img.data.subarray(s, s + w * 4), r * w * 4);
  }
  return { w, h, data: out };
}

/** The box [x, y, w, h] within this one on even pixels (video frames keep
 *  colour for every other pixel, and can only be cut there). */
export function even([x, y, w, h]) {
  const x0 = 2 * Math.ceil(x / 2), y0 = 2 * Math.ceil(y / 2);
  return [x0, y0, 2 * Math.floor((x + w - x0) / 2), 2 * Math.floor((y + h - y0) / 2)];
}

/** OpenCV-style HSV: H 0..180, S and V 0..255. */
export function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = 60 * ((g - b) / d);
    else if (mx === g) h = 60 * ((b - r) / d) + 120;
    else h = 60 * ((r - g) / d) + 240;
    if (h < 0) h += 360;
  }
  return [h / 2, mx === 0 ? 0 : (d / mx) * 255, mx];
}

/** Blocks of touching pixels for which test(r, g, b) holds: [[x, y, w, h,
 *  how many]]. least: the least red they have (a quick first check); gap:
 *  pixels up to this far apart, across or down, touch too. Works from runs
 *  along the rows, so a whole screen takes a few milliseconds when few
 *  pixels match. */
export function blocks({ w, h, data }, test, least = 0, gap = 0, rows = h) {
  const up = [], found = [], top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const before = [];                         // the runs in the last few rows: [from, to, block]
  for (let y = 0; y < rows; y++) {
    const runs = [];
    let last = null;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      if (data[i] < least || !test(data[i], data[i + 1], data[i + 2])) continue;
      if (last && x - last[1] <= gap + 1) last[1] = x; else runs.push(last = [x, x, -1]);
    }
    for (const run of runs) {
      let id = -1;
      for (const row of before) for (const [a, b, other] of row) {
        if (b < run[0]) continue;
        if (a > run[1]) break;
        const o = top(other);
        if (id < 0) id = o;
        else if (o !== id) {
          const p = found[id], q = found[o];
          up[o] = id; p[0] = Math.min(p[0], q[0]); p[1] = Math.min(p[1], q[1]); p[2] = Math.max(p[2], q[2]); p[4] += q[4];
        }
      }
      if (id < 0) { id = up.length; up.push(id); found.push([w, y, 0, 0, 0]); }
      const b = found[id];
      b[0] = Math.min(b[0], run[0]); b[2] = Math.max(b[2], run[1]); b[3] = y; b[4] += run[1] - run[0] + 1; run[2] = id;
    }
    before.unshift(runs); if (before.length > gap + 1) before.pop();
  }
  return found.filter((_, i) => up[i] === i).map(([x0, y0, x1, y1, n]) => [x0, y0, x1 - x0 + 1, y1 - y0 + 1, n]);
}

/** Connected components of a 0/1 mask: [{x, y, w, h, area}]. */
export function components(mask, w, h, diagonal = false) {
  const seen = new Uint8Array(w * h), out = [], stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || seen[i]) continue;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0, sp = 0;
    seen[i] = 1; stack[sp++] = i;
    while (sp) {
      const p = stack[--sp], px = p % w, py = (p - px) / w;
      area++;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      if (px > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (px < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (py > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (py < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      // Diagonal neighbours too: the game's own 1-pixel digits join at corners.
      if (!diagonal) continue;
      if (px > 0 && py > 0 && mask[p - w - 1] && !seen[p - w - 1]) { seen[p - w - 1] = 1; stack[sp++] = p - w - 1; }
      if (px < w - 1 && py > 0 && mask[p - w + 1] && !seen[p - w + 1]) { seen[p - w + 1] = 1; stack[sp++] = p - w + 1; }
      if (px > 0 && py < h - 1 && mask[p + w - 1] && !seen[p + w - 1]) { seen[p + w - 1] = 1; stack[sp++] = p + w - 1; }
      if (px < w - 1 && py < h - 1 && mask[p + w + 1] && !seen[p + w + 1]) { seen[p + w + 1] = 1; stack[sp++] = p + w + 1; }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  return out;
}

/** 3x3 dilate or erode, done as a horizontal then a vertical pass. */
export function morph(mask, w, h, dilate) {
  const a = new Uint8Array(w * h), out = new Uint8Array(w * h);
  const pick = dilate ? (p, q, r) => p | q | r : (p, q, r) => p & q & r;
  const edge = dilate ? 0 : 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++)
      a[o + x] = pick(x > 0 ? mask[o + x - 1] : edge, mask[o + x], x < w - 1 ? mask[o + x + 1] : edge);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    out[i] = pick(y > 0 ? a[i - w] : edge, a[i], y < h - 1 ? a[i + w] : edge);
  }
  return out;
}

export function percentileOfBytes(values, p) {
  const hist = new Uint32Array(256);
  for (const v of values) hist[v]++;
  const target = (p / 100) * (values.length - 1);
  let acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > target) return i; }
  return 255;
}

/** Bilinear resize of a float array (cv2-style pixel centres). */
export function resize(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh), fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    let sy = (y + 0.5) * fy - 0.5; sy = Math.min(Math.max(sy, 0), sh - 1);
    const y0 = Math.floor(sy), y1 = Math.min(y0 + 1, sh - 1), wy = sy - y0;
    for (let x = 0; x < dw; x++) {
      let sx = (x + 0.5) * fx - 0.5; sx = Math.min(Math.max(sx, 0), sw - 1);
      const x0 = Math.floor(sx), x1 = Math.min(x0 + 1, sw - 1), wx = sx - x0;
      out[y * dw + x] = (src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx) * (1 - wy) +
                        (src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx) * wy;
    }
  }
  return out;
}

/** Area-average resize (for shrinking a glyph to the comparison grid). */
export function resizeArea(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh), fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const ax = x * fx, bx = (x + 1) * fx, ay = y * fy, by = (y + 1) * fy;
    let sum = 0, wsum = 0;
    for (let yy = Math.floor(ay); yy < Math.ceil(by); yy++) {
      const wy = Math.min(by, yy + 1) - Math.max(ay, yy);
      if (wy <= 0 || yy >= sh) continue;
      for (let xx = Math.floor(ax); xx < Math.ceil(bx); xx++) {
        const wx = Math.min(bx, xx + 1) - Math.max(ax, xx);
        if (wx <= 0 || xx >= sw) continue;
        sum += src[yy * sw + xx] * wx * wy; wsum += wx * wy;
      }
    }
    out[y * dw + x] = wsum ? sum / wsum : 0;
  }
  return out;
}
