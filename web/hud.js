// The EXP number on the game's bottom bar: "152,225[7.00%]".
//
// It's drawn with a tiny font of its own, 5 x 7 dots, always starting at the
// same place beside the level tiles, so on the game's own pixel grid (see
// pixels.js) every digit is compared exactly where it must be.
import { Grid, layout, evidence, GAME_SIZES, NC, RIGHT } from "./pixels.js?v=__VERSION__";
import { blocks, even } from "./image.js?v=__VERSION__";
import { goTogether } from "./trackers.js?v=__VERSION__";

const START = 30;                            // the grid column where the number starts
const TEXT_X = 420.6, TEXT_Y = 3.3;          // from the level tiles: across to the number, down to its baseline
const NOISE = 60;
const LIKE = { 0: "8963", 1: "74", 2: "378", 3: "8925", 4: "19", 5: "6398", 6: "8059", 7: "123", 8: "3096", 9: "8035" };   // digits that look alike

/** Every way the number can be laid out ("d" is a digit): "1,234,567[89.01%]",
 *  and where each character starts. */
const SHAPES = [];
for (let n = 1; n <= 10; n++) for (let m = 1; m <= 2; m++) {
  let t = "";
  for (let i = n; i > 0; i--) t += "d" + (i > 1 && i % 3 === 1 ? "," : "");
  t += "[" + "d".repeat(m) + ".dd%]";
  let x = 0;
  const at = [...t].map(ch => { const a = x; x += layout(ch === "d" ? "0" : ch, "hud").w; return a; });
  if (START + x < NC - 4) SHAPES.push({ t, at });
}
const value = text => { const [a, p] = text.split("["); return [Number(a.replace(/,/g, "")), parseFloat(p)]; };

// --------------------------------------------------------- the level tiles

/** Is this the orange of the level tiles? */
function orange(r, g, b) {
  if (r < 110 || g > r || r - b < 50) return false;
  const lo = g < b ? g : b, d = r - lo;
  return d * 255 >= 90 * r && (g - b) * 30 >= 4 * d && (g - b) * 30 <= 24 * d;   // (hue 8 to 48 degrees, not pale)
}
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
    this.grid = new Grid(1, { sharp: 0, below: 2 });
    this.spot = this.tiles = null;           // where the number is, and the level tiles
    this.job = this.queue = this.before = null; this.round = this.nextRound = 0;
  }
  /** Forget where it was. */
  lose() { this.spot = this.tiles = this.job = this.queue = this.before = this.now = this.sawTiles = null; this.round = this.nextRound = 0; }
  /** The picture to take for a number at p: [x, y, w, h]. */
  static box(p, W, H) {
    const x0 = Math.max(0, p.x - 8 * p.sx - 2), y0 = Math.max(0, p.y - 13 * p.sy - 2), x1 = Math.min(W, p.x + 125 * p.sx + 2), y1 = Math.min(H, p.y + 5 * p.sy + 2), box = even([x0, y0, x1 - x0, y1 - y0]);
    return box[2] > 40 && box[3] > 8 ? box : null;
  }
  get box() { return this.spot && this.size ? HudReader.box(this.spot, ...this.size) : null; }
  put(img, box, p) { const g = this.grid; g.place(img.w, img.h, p.x - box[0] + (RIGHT - START) * p.sx, p.y - box[1], p.sx, p.sy); g.load(img.data); return g; }

  /** What the picture says of each character at each place: {look(ch, x):
   *  {ch, hit, full, s}, digit(x): the likeliest there}. rough: with
   *  energies that are about right (while searching). */
  places(rough) {
    const g = this.grid, memo = new Map(), look = (ch, x) => {
      const key = ch + x;
      let v = memo.get(key);
      if (!v) { g.match(layout(ch, "hud"), 0, START + x, rough); memo.set(key, v = { ch, hit: g.hit, full: g.full, s: evidence(g.hit, g.full, ch === "[" || ch === "]" ? 0.5 : 0.95, NOISE) }); }
      return v;
    }, digit = x => {
      let v = memo.get(x);
      if (!v) { v = look("0", x); for (let d = 1; d < 10; d++) { const q = look(String(d), x); if (q.s > v.s) v = q; } memo.set(x, v); }
      return v;
    };
    return { look, digit };
  }
  /** The likeliest layouts, going by each character on its own: [{s, text,
   *  at (where each character starts), alike}]. */
  guesses({ look, digit }) {
    const g = this.grid;
    return SHAPES.map(({ t, at }) => {
      let s = 0, hit = 0, full = 0, text = "";
      for (let i = 0; i < t.length; i++) { const c = t[i] === "d" ? digit(at[i]) : look(t[i], at[i]); s += c.s; hit += c.hit; full += c.full; text += c.ch; }
      return { s, text, at, alike: hit / Math.sqrt(full * g.energy(0, START - 1, START + at.at(-1) + 3) + 1e-6) };
    }).sort((a, b) => b.s - a.s);
  }
  /** What the number says with the grid as placed: {text, exp, pct, alike,
   *  solid, lead (over the next best), fits (the two go together)}. */
  read() {
    const g = this.grid, P = this.places(), all = new Map();
    if (this.pairsOf !== g.epoch) { this.pairsOf = g.epoch; this.pairs = new Map(); }
    // Neighbours blur into each other, so the likeliest layouts are compared
    // as a whole, trying other digits in every place. (shared: what two
    // neighbours have in common: the pair's energy less each one's own)
    const shared = (p, q, x, y) => {
      const key = p + q + x;
      let v = this.pairs.get(key);
      if (v === undefined) this.pairs.set(key, v = g.own(layout(p + q, "hud"), 0, START + x)[0] - g.own(layout(p, "hud"), 0, START + x)[0] - g.own(layout(q, "hud"), 0, START + y)[0]);
      return v;
    };
    const whole = (text, at) => {
      let v = all.get(text);
      if (v === undefined) {
        let hit = 0, full = 0;
        for (let i = 0; i < text.length; i++) {
          const c = P.look(text[i], at[i]), lit = 1 - g.light(0, START + at[i], START + at[i] + 6);
          hit += c.hit; full += c.full + (i ? lit * lit * shared(text[i - 1], text[i], at[i - 1], at[i]) : 0);
        }
        all.set(text, v = evidence(hit, full, Math.min(1.3, Math.max(0.5, hit / full / 255)), NOISE));
      }
      return v;
    };
    for (const { text: t0, at } of this.guesses(P).slice(0, 2)) {
      let text = t0, s = whole(text, at);
      for (let i = 0, still = 0; still < text.length; i = (i + 1) % text.length, still++) {
        const others = [...(LIKE[text[i]] || "")].map(d => text.slice(0, i) + d + text.slice(i + 1)).sort((a, b) => whole(b, at) - whole(a, at));
        if (others.length && whole(others[0], at) > s) { text = others[0]; s = whole(text, at); still = -1; i--; }     // (this place again: its new digit has other look-alikes)
      }
    }
    const top = [...all].sort((a, b) => b[1] - a[1]);
    let best = top[0], fits = goTogether(...value(best[0]));
    // The amount and the % have to go together: that settles close calls.
    if (fits === false) { const q = top.find(([t, s]) => s > best[1] - 15 && goTogether(...value(t))); if (q) { best = q; fits = true; } }
    const rival = top.find(t => t !== best && !(fits && goTogether(...value(t[0])) === false)), [exp, pct] = value(best[0]);
    return { text: best[0], exp, pct, fits, ...this.quality(best[0]), lead: best[1] - (rival?.[1] ?? 0) };
  }
  /** How well a text matches the picture, as placed. */
  quality(text) {
    const g = this.grid, S = layout(text, "hud", false);
    g.match(S, 0, START);
    return { alike: g.hit / Math.sqrt(g.full * g.energy(0, START - 1, START + S.w) + 1e-6), solid: g.hit / g.full / 255 };
  }
  /** A look at the number: what read() gives, or null (nothing there). */
  look(get, W, H) {
    if (!this.spot) return null;
    this.size = [W, H];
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
    // First the sizes the game runs at, as they are, then stretched to fill
    // the picture...
    for (const { s0 } of guesses) for (const s of GAME_SIZES.map(z => H / z[1]).filter(s => Math.abs(s / s0 - 1) < 0.09).sort((p, q) => Math.abs(p - s0) - Math.abs(q - s0))) add(s, s);
    stops.push(list.length);
    for (const { sx0 } of guesses) for (const [gw, gh] of GAME_SIZES) if (Math.abs(W / gw / sx0 - 1) < 0.1 && Math.abs(H / gh / sy0 - 1) < 0.1) add(W / gw, H / gh);
    stops.push(list.length);
    // ...and then any others.
    for (const { sx0, s0, stretch } of guesses) for (let j = 0; j <= 8; j++) for (const d of j ? [j, -j] : [0]) {
      if (stretch < 0.2) add(s0 * (1 + 0.01 * d), s0 * (1 + 0.01 * d));
      if (stretch > 0.12 && j <= 4) add(sx0 * (1 + 0.01 * d), sy0 * (1 + 0.01 * d));
    }
    this.job = { todo: list, stops, tried: 0, best: null };
  }
  /** Some milliseconds of looking. -> true: found (see spot), false: it's
   *  not here, null: not done yet */
  step(get, W, H, ms = 8) {
    const J = this.job, until = performance.now() + ms;
    if (!J) return false;
    for (;;) {
      if (J.fit) { const r = this.fit(J); if (r !== null) { this.job = null; if (r) { this.spot = this.exact(J.fit, W, H); this.size = [W, H]; this.before = null; } return r; } }
      else {
        // rough places first: every half pixel around where it should be
        if (!J.places) {
          const p = J.todo.shift();
          if (!p) { if (!this.promising(J)) { this.job = null; return false; } continue; }
          J.p = p; J.box = HudReader.box({ ...p, x: p.x + 1 * p.sx, y: p.y + p.sy }, W, H);
          const img = J.box && get(J.box);
          if (!img) continue;
          J.img = { w: img.w, h: img.h, data: img.data.slice() }; J.places = [];
          for (let a = -4; a <= 4; a++) for (let b = -3; b <= 3; b++) J.places.push([a / 2, b / 2]);
          J.places.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
        }
        const [dx, dy] = J.places.shift(), p = { ...J.p, x: J.p.x + dx * J.p.sx, y: J.p.y + dy * J.p.sy };
        this.put(J.img, J.box, p);
        const [q] = this.guesses(this.places(true));
        if (!J.best || q.alike > J.best.alike) J.best = { alike: q.alike, p, from: J.p, img: J.img, box: J.box };
        if (!J.places.length) { J.places = null; if (J.stops.includes(++J.tried) || J.best.alike > 0.8) this.promising(J); }
      }
      if (performance.now() > until) return null;
    }
  }
  promising(J) {
    const b = J.best;
    if (!b || b.alike < 0.6) return false;
    J.best = null; J.fit = { p: b.p, from: b.from, img: b.img, box: b.box, size: 1, round: 0, text: null };
    return true;
  }
  /** The game's scale is nearly always an exact one: the picture's height by
   *  the game's own, or pixel for pixel. If the spot found is all but that,
   *  take it exactly (this short number alone gives it to some 0.2%). */
  exact({ p, img, box, text }, W, H) {
    const near = (list, s) => list.filter(q => Math.abs(q / s - 1) < 0.006).sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0], whole = [1, 1.25, 1.5, 1.75, 2];
    const sy = near([...GAME_SIZES.map(z => H / z[1]), ...whole], p.sy), sx = Math.abs(p.sx / p.sy - 1) < 0.006 ? sy : near([...GAME_SIZES.map(z => W / z[0]), ...whole], p.sx);
    if (!sx || !sy) return p;
    const score = q => { this.put(img, box, q); return this.quality(text).alike; }, was = score(p), mid = layout(text, "hud").w / 2;
    let q = { x: p.x + mid * (p.sx - sx), y: p.y, sx, sy, exact: true }, s = score(q);
    for (let d = 0.2; d > 0.02; d /= 2) for (let more = true; more;) {
      more = false;
      for (const [a, b] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const t = { ...q, x: q.x + a * sx, y: q.y + b * sy }, v = score(t); if (v > s + 1e-4) { q = t; s = v; more = true; } }
    }
    return s > was - 0.004 ? q : p;           // (a true one costs at most 0.0035, one that merely happens to be near some 0.01)
  }
  /** Move the spot about in ever smaller steps while the number reads
   *  better. -> null: not done, else whether it's there. */
  fit(J) {
    const F = J.fit, score = p => { this.put(F.img, F.box, p); return this.quality(F.text).alike; };
    if (!F.text) {
      this.put(F.img, F.box, F.p);
      const r = this.read();
      F.text = r.text;
      if (F.done) {
        if (r.text === F.last) {
          // (an amount and a % that go together are hardly a coincidence)
          if (r.fits ? r.alike > 0.6 : r.alike > 0.85 && r.lead > 25) return true;
          J.fit = null; return J.todo.length ? null : false;
        }
        if (++F.round > 3) { J.fit = null; return J.todo.length ? null : false; }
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
    const [a, b, c] = F.moves.shift(), q = F.from;
    // (it can't be far from where it should be: the tiles are found to
    // within a pixel; a digit further, a number reads well too)
    if (Math.abs(F.p.x + a * F.p.sx - q.x) > 1.4 * q.sx + 1 || Math.abs(F.p.y + b * F.p.sy - q.y) > 1.4 * q.sy + 1) return null;
    const p = { x: F.p.x + a * F.p.sx, y: F.p.y + b * F.p.sy, sx: F.p.sx * (1 + c), sy: F.p.sy * (1 + c) }, s = score(p);
    if (s > F.s + 1e-4) { F.s = s; F.p = p; F.better = true; F.moves.unshift([a, b, c]); }
    return null;
  }
}
