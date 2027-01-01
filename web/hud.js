// The EXP number on the game's bottom bar: "152,225[7.00%]", or only
// "[7.00%]" (the game can show it either way).
//
// It's drawn with a tiny font of its own, 5 x 7 dots, always starting at the
// same place beside the level tiles, so on the game's own pixel grid (see
// pixels.js) every digit is compared exactly where it must be.
import { Grid, layout, GAME_SIZES, NC, RIGHT } from "./pixels.js?v=__VERSION__";
import { NumberReader, shape, grouped } from "./numbers.js?v=__VERSION__";
import { blocks, even } from "./image.js?v=__VERSION__";
import { LevelReader, orange } from "./level.js?v=__VERSION__";
import { goTogether, expToNext } from "./trackers.js?v=__VERSION__";

const START = 30;                            // the grid column where the number starts
export const CRISP = 0.95;                   // (how alike a number is in a picture that isn't compressed much)
const WHOLE = [1, 1.25, 1.5, 1.75, 2];       // the scales of a window shown as it is, or enlarged by the system
const TEXT_X = 420.6, TEXT_Y = 3.3;          // from the level tiles: across to the number, down to its baseline
const LIKE = { 0: "8963", 1: "74", 2: "378", 3: "8925", 4: "19", 5: "6398", 6: "8059", 7: "123", 8: "3096", 9: "8035" };   // digits that look alike

/** Every way the number can be laid out: "1,234,567[89.01%]", "[89.01%]". */
const SHAPES = [];
for (let n = 0; n <= 10; n++) for (const m of ["d", "dd"]) { const q = shape(`${grouped(n)}[${m}.dd%]`, "hud", { start: START }); if (q.to < NC - 4) SHAPES.push(q); }
/** [the amount (null: only the % is shown), the %] */
const value = text => { const [a, p] = text.split("["); return [a ? Number(a.replace(/,/g, "")) : null, parseFloat(p)]; };

// --------------------------------------------------------- the level tiles

/** Is the white "LV." on dark to the left of it? (0: no) */
export function labelScore(img, [x, y, , h]) {
  const x0 = Math.max(0, Math.floor(x - 3.6 * h)), x1 = Math.max(0, Math.floor(x - 0.2 * h)), y0 = Math.max(0, Math.floor(y - 0.25 * h)), y1 = Math.min(img.h, Math.floor(y + 1.25 * h));
  if (x1 - x0 < h) return 0;
  let white = 0, dark = 0;
  for (let r = y0; r < y1; r++) for (let c = x0, i = (r * img.w + c) * 4; c < x1; c++, i += 4) {
    const a = Math.min(img.data[i], img.data[i + 1], img.data[i + 2]), b = Math.max(img.data[i], img.data[i + 1], img.data[i + 2]);
    if (a > 165) white++;
    if (b < 95) dark++;
  }
  const n = (x1 - x0) * (y1 - y0);
  white /= n; dark /= n;
  return white >= 0.04 && white <= 0.45 && dark >= 0.35 ? white + dark : 0;
}
/** What may be the level tiles in this part of the screen (img, taken from
 *  row y0 of a picture H high), likeliest first: the bar is nearly always in
 *  the lower part, and its tiles aren't tiny. */
export function levelTiles(img, y0, H) {
  return blocks(img, orange, 110, 2).filter(([, , w, h, n]) => h >= 7 && h <= 90 && w / h >= 0.55 && w / h <= 3.8 && n >= 0.4 * w * h)
    .map(b => [labelScore(img, b), b]).filter(([s]) => s > 0)
    .map(([s, [x, y, w, h]]) => [s + 0.6 * (y + y0) / H + (h >= 11 ? 0.2 : 0), [x, y + y0, w, h]]).sort((a, b) => b[0] - a[0]).map(a => a[1]);
}

// ---------------------------------------------------------- the EXP number

/** Finds and reads the EXP number beside the level tiles. */
export class HudReader {
  constructor() {
    this.num = new NumberReader(new Grid(1, { sharp: 0, below: 2 }), "hud", SHAPES, { like: LIKE, solid: ch => (ch === "[" || ch === "]" ? 0.5 : 0.95) });
    this.tile = new LevelReader();           // (reads the level)
    this.spot = this.tiles = null;           // where the number is, and the level tiles
    this.job = this.queue = this.before = null; this.round = this.nextRound = 0;
  }
  /** Forget where it was. */
  lose() { this.spot = this.tiles = this.job = this.queue = this.before = this.now = this.sawTiles = null; this.round = this.nextRound = 0; this.tile.reset(); }
  /** The picture to take for a number at p: [x, y, w, h]. */
  static box(p, W, H) {
    const x0 = Math.max(0, p.x - 8 * p.sx - 2), y0 = Math.max(0, p.y - 13 * p.sy - 2), x1 = Math.min(W, p.x + 125 * p.sx + 2), y1 = Math.min(H, p.y + 5 * p.sy + 2), box = even([x0, y0, x1 - x0, y1 - y0]);
    return box[2] > 40 && box[3] > 8 ? box : null;
  }
  get box() { return this.spot && this.size ? HudReader.box(this.spot, ...this.size) : null; }
  put(img, box, p) { const g = this.num.grid; g.place(img.w, img.h, p.x - box[0] + (RIGHT - START) * p.sx, p.y - box[1], p.sx, p.sy); g.load(img.data); }

  /** The level on the tiles (null: not sure, or not there), and the part of
   *  the picture the next look will read it from, if any. */
  get level() { return this.tile.level; }
  get levelBox() { return this.spot && this.size && this.tile.rest <= 0 ? LevelReader.box(this.spot, ...this.size) : null; }
  lookLevel(get) {
    const box = this.levelBox, img = box && get(box);
    this.tile.rest--;
    if (img) this.tile.look(img, box, this.spot);
  }
  /** Do an amount and its % go together? null: can't tell (only the % is
   *  shown, a level beyond the table, or the table is a little off). */
  together(text) {
    const [exp, pct] = value(text);
    if (exp === null) return null;
    const ok = goTogether(exp, pct), req = this.level && expToNext(this.level);
    return ok === false && req && pct >= 1 && Math.abs(exp / req * 100 / pct - 1) < 0.1 ? null : ok;
  }

  /** What the number says with the grid as placed: {text, shape, exp, pct,
   *  alike, solid, lead (over the next best), fits (the two go together)}. */
  read() {
    const top = this.num.likeliest();
    let best = top[0], fits = this.together(best[0]);
    // The amount and the % have to go together: that settles close calls.
    if (fits === false) { const q = top.find(([t, s]) => s > best[1] - 15 && this.together(t)); if (q) { best = q; fits = true; } }
    const rival = top.find(t => t !== best && !(fits && this.together(t[0]) === false)), [exp, pct] = value(best[0]);
    return { text: best[0], shape: best[2], exp, pct, fits, ...this.num.quality(best[0], best[2]), lead: best[1] - (rival?.[1] ?? 0) };
  }
  /** A look at the number: what read() gives, or null (nothing there). */
  look(get, W, H) {
    if (!this.spot) return null;
    this.size = [W, H];
    this.lookLevel(get);
    const box = this.box, img = box && get(box);
    if (!img) return null;
    // (most of the time nothing has changed)
    const was = this.before, d = img.data;
    if (was && was.length === d.length) { let i = 0; while (i < d.length && d[i] === was[i]) i++; if (i === d.length) return this.now; }
    this.before = d.slice();
    this.put(img, box, this.spot);
    const r = this.read();
    return this.now = r.alike > 0.6 && r.lead > 3 ? r : null;
  }

  // ------------------------------------------------------------- finding

  /** One step of looking for the bar on a W x H picture, about ms long:
   *  what may be its level tiles, then the number beside them.
   *  -> true once it's found (see spot and tiles) */
  search(now, get, W, H, ms = 12) {
    if (this.job) {
      const r = this.step(get, W, H, ms);
      if (r) this.tiles = this.trying;
      if (r !== false) return !!r;
    }
    if (this.queue?.length) { this.seek(this.trying = this.queue.shift(), W, H); return false; }
    if (now < this.nextRound) return false;
    // the bottom of the picture first; now and then all of it
    this.nextRound = now + (this.round < 12 ? 500 : 2000);
    const whole = this.round++ % 3 === 2, y0 = whole ? 0 : Math.max(0, H - Math.max(90, Math.round(0.09 * H))), img = get([0, y0, W, H - y0]);
    this.queue = img ? levelTiles(img, y0, H).slice(0, whole ? 5 : 3) : [];
    this.sawTiles = this.queue[0] || (whole ? null : this.sawTiles);     // (to say what's wrong)
    return false;
  }
  /** Look for the number beside these level tiles ([x, y, w, h]). */
  seek([x, y, w, h], W, H) {
    const list = [], stops = [], sy0 = h / 13.4;
    const add = (sx, sy) => { if (!list.some(p => Math.abs(p.sx / sx - 1) < 0.002 && Math.abs(p.sy / sy - 1) < 0.002)) list.push({ x: x + TEXT_X * sx, y: y + TEXT_Y * sy, sx, sy }); };
    // The tiles' size gives the scale to within some 5%, for one, two or
    // three digits, whichever their shape allows.
    const guesses = [1, 2, 3].map(n => w / (12.05 * n)).filter(sx => sx > 0.72 * sy0 && sx < 1.42 * sy0).sort((p, q) => Math.abs(Math.log(p / sy0)) - Math.abs(Math.log(q / sy0)))
      .map(sx0 => ({ sx0, s0: (w * w * sx0 + h * h * sy0) / (w * w + h * h), stretch: Math.abs(sx0 / sy0 - 1) }));
    // First pixel for pixel (the game's own window), then the sizes the game
    // runs at filling the picture's height, then stretched to fill all of it...
    for (const { s0 } of guesses) for (const s of WHOLE) if (Math.abs(s / s0 - 1) < 0.09) add(s, s);
    stops.push(list.length);
    for (const { s0 } of guesses) for (const s of GAME_SIZES.map(z => H / z[1]).filter(s => Math.abs(s / s0 - 1) < 0.09).sort((p, q) => Math.abs(p - s0) - Math.abs(q - s0))) add(s, s);
    stops.push(list.length);
    for (const { sx0 } of guesses) for (const [gw, gh] of GAME_SIZES) if (Math.abs(W / gw / sx0 - 1) < 0.1 && Math.abs(H / gh / sy0 - 1) < 0.1) add(W / gw, H / gh);
    stops.push(list.length);
    // ...and then any others.
    for (const { sx0, s0, stretch } of guesses) for (let j = 0; j <= 8; j++) for (const d of j ? [j, -j] : [0]) {
      if (stretch < 0.2) add(s0 * (1 + 0.01 * d), s0 * (1 + 0.01 * d));
      if (stretch > 0.12 && j <= 4) add(sx0 * (1 + 0.01 * d), sy0 * (1 + 0.01 * d));
    }
    this.job = { x, y, todo: list, stops, tried: 0, best: null };
  }
  /** Some milliseconds of looking. -> true: found (see spot), false: it's
   *  not here, null: not done yet */
  step(get, W, H, ms = 8) {
    const J = this.job, until = performance.now() + ms;
    if (!J) return false;
    for (;;) {
      if (J.fit) {
        const there = this.fit(J);
        if (there) return this.settle(J.fit, W, H);
        if (there === false) J.fit = null;
      } else if (J.places) {
        // rough places first: every half pixel around where it should be
        const [dx, dy] = J.places.shift(), p = { ...J.p, x: J.p.x + dx * J.p.sx, y: J.p.y + dy * J.p.sy };
        this.put(J.img, J.box, p);
        const [q] = this.num.guesses(this.num.places(true));
        if (!J.best || q.alike > J.best.alike) J.best = { alike: q.alike, p, img: J.img, box: J.box };
        if (!J.places.length) { J.places = null; if (J.stops.includes(++J.tried) || J.best.alike > 0.8) this.promising(J); }
      } else if (J.todo.length) {
        const p = J.p = J.todo.shift(), box = J.box = HudReader.box({ ...p, x: p.x + p.sx, y: p.y + p.sy }, W, H), img = box && get(box);
        if (!img) continue;
        J.img = { w: img.w, h: img.h, data: img.data.slice() }; J.places = [];
        for (let a = -4; a <= 4; a++) for (let b = -3; b <= 3; b++) J.places.push([a / 2, b / 2]);
        J.places.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
      } else if (!this.promising(J)) {
        if (J.spare) return this.settle(J.spare, W, H);
        this.job = null;
        return false;
      }
      if (performance.now() > until) return null;
    }
  }
  /** This is it. */
  settle(F, W, H) {
    this.spot = this.exact(F, W, H); this.size = [W, H];
    this.job = this.before = null; this.tile.reset();
    return true;
  }
  /** Look closer at the best of the rough places. */
  promising(J) {
    const b = J.best;
    if (!b || b.alike < 0.6) return false;
    J.best = null; J.fit = { p: b.p, img: b.img, box: b.box, size: 1, round: 0, text: null };
    return true;
  }
  /** The game's scale is nearly always an exact one: the picture's height by
   *  the game's own, or pixel for pixel. If the spot found is all but that,
   *  take it exactly (this short number alone gives it to some 0.2%). */
  exact({ p, img, box, text, shape }, W, H) {
    const near = (list, s) => list.filter(q => Math.abs(q / s - 1) < 0.006).sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0];
    const sy = near([...GAME_SIZES.map(z => H / z[1]), ...WHOLE], p.sy), sx = Math.abs(p.sx / p.sy - 1) < 0.006 ? sy : near([...GAME_SIZES.map(z => W / z[0]), ...WHOLE], p.sx);
    if (!sx || !sy) return p;
    const score = q => { this.put(img, box, q); return this.num.quality(text, shape).alike; }, was = score(p), mid = layout(text, "hud").w / 2;
    let q = { x: p.x + mid * (p.sx - sx), y: p.y, sx, sy, exact: true }, s = score(q);
    for (let d = 0.2; d > 0.02; d /= 2) for (let more = true; more;) {
      more = false;
      for (const [a, b] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const t = { ...q, x: q.x + a * sx, y: q.y + b * sy }, v = score(t); if (v > s + 1e-4) { q = t; s = v; more = true; } }
    }
    return s > was - 0.004 ? q : p;           // (a true one costs at most 0.0035, one that merely happens to be near some 0.01)
  }
  /** Move the spot about in ever smaller steps while the number reads
   *  better. -> null: not done yet, else whether the number is there. */
  fit(J) {
    const F = J.fit, score = p => { this.put(F.img, F.box, p); return this.num.quality(F.text, F.shape).alike; };
    if (!F.text) {
      this.put(F.img, F.box, F.p);
      const r = this.read();
      F.text = r.text; F.shape = r.shape;
      if (F.done) {
        if (r.text === F.last) {
          // An amount and a % that go together are hardly a coincidence. Two
          // that don't are a misread, mostly a digit off to the side: only if
          // it's crisp and there's nothing else has the game's table changed.
          if (r.fits ? r.alike > 0.6 : r.fits === null && r.alike > 0.85 && r.lead > 25) return true;
          if (r.fits === false && r.alike > CRISP && r.lead > 25) J.spare ||= F;
          return false;
        }
        if (++F.round > 3) return false;
      }
      F.s = score(F.p); F.size = F.done ? 0.25 : 1; F.done = false; F.moves = [];
      return null;
    }
    if (!F.moves.length) {
      if (F.better === false) F.size /= 2;
      if (F.size < 0.1) { F.last = F.text; F.text = null; F.done = true; F.better = undefined; return null; }
      const d = F.size;
      F.better = false; F.moves = [[0.25 * d, 0, 0], [-0.25 * d, 0, 0], [0, 0.25 * d, 0], [0, -0.25 * d, 0], [0, 0, 0.004 * d], [0, 0, -0.004 * d]];
    }
    const [a, b, c] = F.moves.shift(), p = { x: F.p.x + a * F.p.sx, y: F.p.y + b * F.p.sy, sx: F.p.sx * (1 + c), sy: F.p.sy * (1 + c) };
    // It can't be far from where it should be at this very scale (the tiles
    // are found to within a pixel): a digit or two further, a number reads
    // well too.
    if (Math.abs(p.x - J.x - TEXT_X * p.sx) > 1.5 * p.sx + 1.2 || Math.abs(p.y - J.y - TEXT_Y * p.sy) > 1.4 * p.sy + 1) return null;
    const s = score(p);
    if (s > F.s + 1e-4) { F.s = s; F.p = p; F.better = true; F.moves.unshift([a, b, c]); }
    return null;
  }
}
