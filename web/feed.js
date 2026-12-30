// Pickup messages (bottom right):
//
//     You received EXP (+25)
//     You have gained mesos (+11)
//     Lupin's Banana x1 earned. (Etc)
//
// The game writes them in 12px Arial without smoothing, white (or yellow)
// with a soft shadow one pixel to the lower right, 14 pixels apart and flush
// right, newest at the bottom, six at most. They're read on the game's own
// pixel grid (see pixels.js). Lines only ever fade (over 1 to 6 seconds),
// which tells a new line from an old one with the same text.
import { even } from "./image.js?v=__VERSION__";
import { Grid, layout, widthOf, evidence, spent, GAME_SIZES, NC, RIGHT, PITCH, HEAD, FOOT, SHADE } from "./pixels.js?v=__VERSION__";

const SLOTS = 6, BASE = HEAD + PITCH * (SLOTS - 1);   // lines on screen at most; the newest one's baseline on the grid
const LINES = [["meso", "You have gained mesos (+"], ["exp", "You received EXP (+"], ["party", "Bonus EXP for PARTY (+"]];
const OPENING = Object.fromEntries(LINES);
export const LOOT_TYPES = ["Etc", "Use", "Equip", "Setup", "Cash"];
const TAILS = [["Etc", "Etc"], ["Use", "Use"], ["Equip", "Equip"], ["Setup", "Setup"], ["Setup", "Set-up"], ["Cash", "Cash"]];
const DIGIT = 7, CLOSE = 4;                  // widths of a digit and of ")"
const HUD_X = 348.2, HUD_Y = 128.7;          // from the level tiles: across to the lines' end (less half the game's width), up to the newest line

// ------------------------------------------------------------ one line

/** The likeliest digits in n cells ending at column x1. Every digit is tried
 *  along with its neighbours (their edges overlap in the filtered picture).
 *  -> {digits, lead: how much likelier than the second best} */
function readDigits(g, k, x1, n, solid, noise, before, after) {
  const x = i => x1 - DIGIT * (n - i), w = spent(solid, noise), e = (t, x) => g.energyOf(layout(t), k, x);
  // what two neighbours share: the pair's energy less each one's own
  const shared = (p, q, i, wide) => e(p + q, x(i) - wide) - e(p, x(i) - wide) - e(q, x(i));
  const cells = [];
  for (let i = 0; i < n; i++) {
    const c = [];
    for (let d = 0; d < 10; d++) { g.match(layout(String(d)), k, x(i)); c.push({ d: String(d), s: evidence(g.hit, g.full, solid, noise) }); }
    cells.push(c.sort((p, q) => q.s - p.s).slice(0, 5));
  }
  let paths = cells[0].map(c => ({ t: c.d, s: c.s - w * shared(before, c.d, 0, widthOf(before)) }));
  for (let i = 1; i < n; i++) {
    paths = cells[i].flatMap(c => paths.map(p => ({ t: p.t + c.d, s: p.s + c.s - w * shared(p.t.at(-1), c.d, i, DIGIT) }))
      .sort((p, q) => q.s - p.s).slice(0, 2));
  }
  for (const p of paths) p.s -= w * shared(p.t.at(-1), after, n, DIGIT);
  paths.sort((p, q) => q.s - p.s);
  return { digits: paths[0].t, lead: paths[0].s - paths[1].s };
}

const CLEAR = 0.42;                          // a line at least this alike (1: exactly) says what it seems to

/** What line k says, or null: {type, value, text, x (its left column), alike,
 *  solid (1: just arrived), lead (how sure the digits are), noise}. Item
 *  lines: type "item", value how many, kind Etc/Use/...; x is then where the
 *  name ends (it's read on its own). */
export function readLine(g, k, edge = RIGHT) {
  let best = null;
  const cx = edge - CLOSE;
  g.match(layout(")"), k, cx);
  const ch = g.hit, cf = g.full, take = (hit, full, more) => { const s = hit > 0 ? hit * hit / full : 0; if (!best || s > best.s) best = { s, hit, full, ...more }; };
  for (const [type, opening] of LINES) {
    const S = layout(opening);
    for (let n = 1; n <= 7; n++) {
      const x = cx - DIGIT * n - S.w;
      if (x < 1) break;
      g.match(S, k, x);
      take(g.hit + ch, g.full + cf, { type, n, x, w: S.w });
    }
  }
  for (const [kind, label] of TAILS) {
    const S = layout(` earned. (${label})`);
    g.match(S, k, edge - S.w);
    take(g.hit, g.full, { type: "item", kind, label, x: edge - S.w, w: S.w });
  }
  if (best.hit <= 0) return null;
  const item = best.type === "item", e = g.energy(k, best.x - 1, best.x + best.w + 1) + (item ? 0 : g.energy(k, cx, edge + 1));
  const solid = Math.min(1.2, best.hit / best.full / 255), noise = Math.max(6, (e - best.s) / (12 * (best.w + (item ? 0 : CLOSE))));
  if (best.hit / Math.sqrt(best.full * e + 1e-6) < CLEAR || solid < 0.025) return null;
  let out;
  if (item) {
    // " x1", " x12": right before " earned."
    const tries = [1, 2, 3].map(n => {
      const r = readDigits(g, k, best.x, n, solid, noise, "x", " "), S = layout(` x${r.digits}`), x = best.x - S.w;
      g.match(S, k, x);
      return { ...r, x, s: evidence(g.hit, g.full, solid, noise) - (r.digits[0] === "0" ? 30 : 0) - 3 * n };
    }).sort((p, q) => q.s - p.s), [a, b] = tries;
    out = { type: "item", kind: best.kind, value: Number(a.digits), text: ` x${a.digits} earned. (${best.label})`, x: a.x, lead: Math.min(a.lead, a.s - b.s) };
  } else {
    const r = readDigits(g, k, cx, best.n, solid, noise, "+", ")");
    out = { type: best.type, value: Number(r.digits), text: `${OPENING[best.type]}${r.digits})`, x: best.x, lead: r.digits[0] === "0" ? 0 : r.lead };
  }
  const S = layout(out.text), E = g.energy(k, edge - S.w - 1, edge + 1);
  g.match(S, k, edge - S.w);
  return { ...out, slot: k, hit: g.hit, full: g.full, alike: g.hit / Math.sqrt(g.full * E + 1e-6), solid: g.hit / g.full / 255,
           noise: Math.max(6, (E - g.hit * g.hit / g.full) / (12 * S.w)) };
}

/** Is the right edge a whole digit (or two) off? A number read with a digit
 *  too few still reads well; the true edge explains the most of the picture.
 *  -> how many digits to move it to the right (0: it's fine) */
export function digitsOff(g, k, r) {
  if (r.type === "item") return 0;
  let best = 1.02 * r.hit * r.hit / r.full, off = 0;
  for (const j of [1, -1, -2]) {
    const q = readLine(g, k, RIGHT + DIGIT * j);
    if (q && q.type === r.type && q.hit * q.hit / q.full > best) { best = q.hit * q.hit / q.full; off = j; }
  }
  return off;
}

// ---------------------------------------------------------- item names

const NAME_MAX = 95;                         // a name wider than this is cut short with "..."
/** An item's name as the game writes it in these messages. */
export function shownName(name) {
  if (widthOf(name) <= NAME_MAX) return name;
  let k = name.length - 1;
  while (k > 1 && widthOf(name.slice(0, k).trimEnd() + "...") > NAME_MAX) k--;
  return name.slice(0, k).trimEnd() + "...";
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.-&%()!,:/+\"";
const WIDTH = Array.from(LETTERS, ch => widthOf(ch)), SPACE = widthOf(" "), COLS = NAME_MAX + 8, PLACES = 12;

/** Finds the item name written in front of " x1 earned. (Etc)": the best fit
 *  among all names on the list, or, if none fits, what the letters spell. */
export class ItemNames {
  constructor() { this.byType = new Map(); this.words = new Map(); this.pairs = new Map(); this.odd = new Map(); }
  /** items: [{id, name, type}] */
  setItems(items) {
    const byType = new Map(), words = new Map();
    for (const it of items) {
      if (!byType.has(it.type)) byType.set(it.type, new Map());
      const m = byType.get(it.type), shown = shownName(it.name);
      if (!m.has(shown)) m.set(shown, { shown, items: [], w: widthOf(shown), codes: Int8Array.from(shown, ch => LETTERS.indexOf(ch)) });
      const e = m.get(shown);
      if (!e.items.some(o => o.name === it.name)) e.items.push(it);
      for (const word of it.name.split(" ")) { const w = widthOf(word); if (!words.has(w)) words.set(w, new Set()); words.get(w).add(word); }
    }
    this.byType = new Map([...byType].map(([t, m]) => [t, [...m.values()]])); this.words = words;
    // how often each letter follows another
    this.pairs = new Map(); this.odd = new Map();
    for (const it of items) for (let t = it.name, i = 1; i < t.length; i++) this.pairs.set(t[i - 1] + t[i], (this.pairs.get(t[i - 1] + t[i]) || 0) + 1);
  }
  /** How much a spelled-out text is worth of its score: less for letters
   *  that never follow each other in item names ("Wl", "cn"). */
  likely(text) {
    let v = this.odd.get(text);
    if (v === undefined) {
      v = 1;
      if (this.pairs.size > 500) for (let i = 1; i < text.length; i++) if (/^[A-Za-z']{2}$/.test(text[i - 1] + text[i])) v -= [0.06, 0.03, 0.015][this.pairs.get(text[i - 1] + text[i]) || 0] || 0;
      if (this.odd.size > 2000) this.odd.clear();
      this.odd.set(text, v = Math.max(0.5, v));
    }
    return v;
  }
  get ready() { return this.byType.size > 0; }

  /** How likely every letter is at every column left of the line's " x1"
   *  (this.fit[letter * COLS + how far left of it the letter starts]). */
  letters(g, line) {
    const fit = (this.fit ||= new Float32Array(LETTERS.length * COLS)).fill(-1e9), k = line.slot, o0 = (BASE - k * PITCH) * NC + line.x, { P, Q } = g;
    // Each letter's own energy depends on how it falls between the screen's
    // pixels (a thin "l" can come out half as strong): worked out once for
    // each line and a dozen places in between.
    if (this.epoch !== g.epoch) { this.epoch = g.epoch; this.energy = []; }
    const b = g.light(k, line.x - NAME_MAX, line.x), lit = 1 - b, dim = SHADE * b, place = Int8Array.from({ length: COLS }, (_, d) => { const u = g.xr + (line.x - d - RIGHT) * g.sx; return PLACES * (u - Math.floor(u)); });
    for (let l = 0; l < LETTERS.length; l++) {
      const S = layout(LETTERS[l]), { ink, shade } = S, own = (this.energy[k * 100 + l] ||= []);
      for (let d = WIDTH[l]; d < COLS && line.x - d > 1; d++) {
        const o = o0 - d, [ii, is, ss] = (own[place[d]] ||= g.own(S, k, line.x - d));
        let m = 0;
        for (let i = 0; i < ink.length; i++) m += P[o + ink[i]];
        for (let i = 0; i < shade.length; i++) m += Q[o + shade[i]];
        fit[l * COLS + d] = evidence(m, lit * lit * ii - 2 * lit * dim * is + dim * dim * ss, line.solid, line.noise);
      }
    }
    return fit;
  }
  /** Quick score of a name, letter by letter. */
  quick(e, fit) {
    let s = 0, d = e.w;
    if (d >= COLS) return -Infinity;
    for (const l of e.codes) { if (l >= 0) { s += fit[l * COLS + d]; d -= WIDTH[l]; } else d -= SPACE; }
    return s;
  }
  /** Exact score of a text ending where the line's name ends. keep: it'll be
   *  asked for again. */
  exact(g, line, text, keep = false) {
    const S = layout(text, "pixel", keep), x = line.x - S.w;
    if (x < 1) return -Infinity;
    g.match(S, line.slot, x);
    this.most = evidence(255 * line.solid * g.full, g.full, line.solid, line.noise);   // (what it would score if all of it were there)
    return evidence(g.hit, g.full, line.solid, line.noise);
  }
  /** One more look at a line's name. L: what earlier looks gave (or null). */
  look(g, line, L) {
    L ||= { n: 0, tries: new Map() };
    const fit = this.letters(g, line), all = this.byType.get(line.kind) || [];
    const add = (shown, e) => { if (!L.tries.has(shown)) L.tries.set(shown, { shown, items: e?.items || [], s: 0, most: 0, n: 0 }); };
    // the likeliest names on the list, taken letter by letter...
    if (L.n < 2 || L.n % 4 === 0) {
      let top = [], least = -Infinity;
      const trim = () => { top = top.sort((p, q) => q[0] - p[0]).slice(0, 12); least = top.length === 12 ? top[11][0] : -Infinity; };
      for (const e of all) { const s = this.quick(e, fit); if (s > least) { top.push([s, e]); if (top.length > 36) trim(); } }
      trim();
      for (const [, e] of top) add(e.shown, e);
    }
    // ...then exactly
    const now = new Map();
    let listed = -Infinity;
    const score = t => { const s = this.exact(g, line, t.shown, true); now.set(t, [s, this.most]); return s; };
    for (const t of L.tries.values()) { const s = score(t); if (t.items.length) listed = Math.max(listed, s); }
    // Does something not on the list fit better? Spell it out, and see.
    const raw = L.n < 8 && tidy(this.spell(fit));
    if (raw && !L.tries.get(raw)?.items.length && this.exact(g, line, raw) > listed - 15) {
      const text = this.polish(g, line, raw, fit);
      if (!L.tries.has(text)) { add(text); score(L.tries.get(text)); }
    }
    // A name first tried now is taken to have compared with the best one so
    // far as it does now.
    let lead = null;
    for (const t of now.keys()) if (t.n && (!lead || t.s > lead.s)) lead = t;
    const [ls, lm] = lead ? now.get(lead) : [1, 1], past = lead && { s: lead.s, most: lead.most };
    for (const [t, [s, most]] of now) {
      if (!t.n && past) { t.s = ls > 0 && past.s > 0 ? past.s * Math.min(1.5, Math.max(-1, s / ls)) : Math.min(0, s) * L.n; t.most = past.most * (lm > 0 ? most / lm : 1); }
      t.s += s; t.most += most; t.n = L.n + 1;
    }
    L.n++;
    if (L.tries.size > 30) L.tries = new Map([...L.tries].sort((p, q) => q[1].s - p[1].s).slice(0, 16));
    return L;
  }
  /** The likeliest letters ending at the " x1", from right to left. */
  spell(fit) {
    const best = new Float64Array(COLS).fill(-Infinity), from = new Int16Array(COLS), by = new Int8Array(COLS);
    let top = 0;
    best[0] = 0; by[0] = -1;
    for (let d = 0; d < COLS; d++) {
      if (best[d] === -Infinity) continue;
      if (best[d] > best[top] && by[d] >= 0) top = d;
      for (let l = 0; l < LETTERS.length; l++) {
        const e = d + WIDTH[l], s = e < COLS ? best[d] + fit[l * COLS + e] - 4 : -Infinity;
        if (s > best[e]) { best[e] = s; from[e] = d; by[e] = l; }
      }
      // (a space: never at the end, nor two in a row)
      if (by[d] >= 0 && d + SPACE < COLS && best[d] - 3 > best[d + SPACE]) { best[d + SPACE] = best[d] - 3; from[d + SPACE] = d; by[d + SPACE] = -1; }
    }
    if (!top) return "";
    let text = "";
    for (let d = top; d > 0; d = from[d]) text += by[d] < 0 ? " " : LETTERS[by[d]];
    return text;
  }
  /** Improve a spelled-out name: known words, look-alike letters, exactly. */
  polish(g, line, text, fit) {
    const score = t => this.exact(g, line, t) * this.likely(t);
    let best = score(text);
    // whole words first: one from the item list that fits about as well
    const parts = text.split(" ");
    for (let i = 0; i < parts.length; i++) {
      const end = widthOf(parts.slice(i + 1).map(w => " " + w).join("")), dots = parts[i].endsWith("..."), w = widthOf(parts[i]);
      if (dots || w < 14) continue;
      const near = [...(this.words.get(w) || [])].map(word => [this.quick({ w: end + w, codes: Array.from(word, ch => LETTERS.indexOf(ch)) }, fit), word]).sort((p, q) => q[0] - p[0]).slice(0, 2);
      for (const [, word] of near) {
        const t = [...parts.slice(0, i), word, ...parts.slice(i + 1)].join(" "), s = score(t);
        if (word !== parts[i] && s > best - 8) { best = Math.max(best, s); parts[i] = word; text = t; break; }
      }
    }
    // then letter by letter, those as wide (a thin letter that was missed
    // left a gap)
    for (let i = 0; i < text.length; i++) {
      const l = LETTERS.indexOf(text[i]), d = widthOf(text.slice(i)), w = l < 0 ? SPACE : WIDTH[l], now = l < 0 ? 0 : fit[l * COLS + d];
      if (text[i] === ".") continue;
      const others = [...LETTERS].map((ch, j) => [WIDTH[j] === w && j !== l && (l >= 0 || /\w/.test(ch)) ? fit[j * COLS + d] : -Infinity, ch]).sort((p, q) => q[0] - p[0]).slice(0, 7);
      for (const [s0, ch] of others) {
        if (s0 < now - 100 - 0.12 * Math.abs(best)) break;
        const t = tidy(text.slice(0, i) + ch + text.slice(i + 1)), s = score(t);
        if (s > best + (l < 0 ? 0.03 * Math.abs(best) : 1)) { best = s; text = t; }
      }
    }
    return text;
  }
  /** What the looks so far say, or null: {shown, name, item (null if it's
   *  not on the list), sure, share (how much of the name is there, 1: all),
   *  score, second (the next best) and lead (over that), looks}. */
  result(L) {
    if (!L) return null;
    for (const t of L.tries.values()) t.v = t.s * (t.items.length || t.s < 0 ? 1 : this.likely(t.shown));
    const c = [...L.tries.values()].filter(t => t.items.length || looksLikeName(t.shown)).sort((p, q) => q.v - p.v);
    const listed = c.find(t => t.items.length), free = c.find(t => !t.items.length);
    let top = listed || free;
    // A name on the list is preferred. A spelled-out one that's nearly the
    // same is that one, misread; a different one has to fit clearly better.
    if (listed && free && free.v > 0 && free.v > listed.s + (alikeNames(listed.shown, free.shown) >= 0.8 ? 0.35 : 0.12) * Math.abs(listed.s)) top = free;
    if (!top) return null;
    const second = c.find(t => t !== top && (t.items.length || !top.items.length)), share = top.s / top.most, item = top.items[0] || null;
    // Sure enough? Most of the name is there, and no quite different name
    // comes close; nor is there a good deal more text than it explains
    // ("Egg" fits the end of "Turkey Egg").
    const rival = c.find(t => t !== top && alikeNames(t.shown, top.shown) < 0.75)?.s ?? 0, longer = [...L.tries.values()].some(t => t.s > 1.3 * top.s && widthOf(t.shown) > widthOf(top.shown) + 7);
    const sure = top.s > 40 && (share > 0.8 || (share > 0.6 && top.s - rival > 0.2 * top.s) || (share > 0.45 && top.s - rival > 0.5 * top.s)) && !longer;
    return { shown: top.shown, name: item ? oneName(top) : top.shown, item, sure, share, score: top.s, second: second?.shown ?? "", lead: top.s - (second?.s ?? 0), looks: L.n };
  }
  /** The item on the list a spelled-out name must be, or null. */
  closest(shown, kind) {
    let best = null, most = 0.84;
    for (const e of this.byType.get(kind) || []) { const a = e.learned ? 0 : alikeNames(e.shown, shown); if (a > most) { most = a; best = e; } }
    return best && { name: oneName(best), item: best.items[0] };
  }
  /** A new name, clearly read: from now on it's on the list (as spelled,
   *  until a line reads better). -> the name it goes by */
  learn(r, kind) {
    const all = this.byType.get(kind) || [];
    const old = all.find(e => e.learned && alikeNames(e.shown, r.shown) >= 0.8);
    if (old && r.score / r.looks <= old.score) return old.items[0].name;
    const e = old || { learned: true }, was = old?.items[0].name;
    Object.assign(e, { shown: r.shown, w: widthOf(r.shown), codes: Int8Array.from(r.shown, ch => LETTERS.indexOf(ch)), items: [{ id: null, name: r.shown, type: kind }], score: r.score / r.looks });
    if (!old) { all.push(e); this.byType.set(kind, all); }
    if (was && was !== r.shown) this.renamed?.(was, r.shown);
    return r.shown;
  }
}

/** A capital I and a small l are the same picture: which one makes sense. */
const tidy = t => t.replace(/[Il]/g, (c, i) => i === 0 || t[i - 1] === " " ? "I" : "l").replace(/\b[IlVX]{2,}\b/g, w => w.replace(/l/g, "I"));
/** How alike two names are: 1 the same, 0 nothing in common (edit distance). */
export function alikeNames(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1);
}
/** Could a spelled-out text be an item's name? Words start with a capital
 *  (or a digit), but for "of", "the" and the like, with small letters after. */
function looksLikeName(t) {
  const words = t.replace(/\.\.\.$/, "").split(" ").filter(Boolean);
  return words.length > 0 && t.length >= 3 && words.every((w, i) =>
    /^\(?([A-Z][a-z']+(-[A-Z]?[a-z']+)*|[A-Z][A-Z&]+|[A-Z][a-z]*\.|[0-9]+%?|[IVX]+|[A-Z]|"[A-Z0-9!?&]")[):,!]?$/.test(w) || (i > 0 && /^(of|the|for|with|in|to|a|an|and|on|from|by)$/.test(w)) || (i === words.length - 1 && i > 0 && t.endsWith("...") && /^[a-z]{1,3}$/.test(w)));
}
/** The name to go by when a cut-off text fits several items ("Hat Accuracy
 *  S..." is any of four scrolls): the words they share. */
function oneName(e) {
  const names = e.items.map(i => i.name);
  if (names.length === 1) return names[0];
  const words = names[0].split(" ");
  let n = 0;
  while (n < words.length && names.every(m => m.split(" ")[n] === words[n])) n++;
  const same = words.slice(0, n).join(" ");
  return names.includes(same) || n < 2 ? names[0] : `${same.replace(/[:,]$/, "")} …`;
}

// ----------------------------------------------------- lines over time

const FADE = [0.10, 1.1];                    // how much a line can fade in a second: at least, at most (in a burst they go fast)
const LINE = 60, NEW_COST = 12, HIDDEN_COST = 25;   // what a line that's all there is worth; the cost of assuming a new one, or a new one that can't be read
const weight = solid => Math.max(0, Math.min(1, (solid - 0.04) / 0.2));   // (lines nearly gone count for less)
let lineId = 0;

/** One message, from coming in to fading out. */
class Line {
  constructor(now, slot, solid) {
    this.id = ++lineId; this.born = now; this.slot = slot;
    this.solid = solid; this.at = this.seen = now;   // how solid it was, and when
    this.past = [[now, solid]];
    this.votes = new Map(); this.looks = 0; this.text = this.type = null; this.lead = 0;
    this.counted = null;                     // {type, value} once it's in the totals
    this.old = false;                        // was there before we started
  }
  /** Add a reading; the text with the most evidence so far is what it says. */
  vote(r) {
    const v = this.votes.get(r.text) || { r, s: 0, n: 0 };
    v.s += Math.min(20, Math.max(0.5, r.lead)); v.n++;
    if (r.alike > v.r.alike) v.r = r;
    this.votes.set(r.text, v); this.looks++; this.clear = Math.max(this.clear || 0, r.alike);
    const [a, b] = [...this.votes.values()].sort((p, q) => q.s - p.s);
    ({ text: this.text, type: this.type, value: this.value, kind: this.kind } = a.r);
    this.lead = a.s - (b?.s || 0); this.agree = a.n / this.looks;
  }
  /** How solid it should be by now: [least, most]. */
  range(now, slack = 0.08) {
    const dt = (now - this.at) / 1000;
    return [this.solid - FADE[1] * dt - slack, this.solid - FADE[0] * dt + slack];
  }
}

/** Follows the lines from picture to picture, and says what came in. */
export class FeedLines {
  constructor(names = null) { this.names = names; this.restart(); }
  /** Forget the lines. What the next picture shows was there before, so it
   *  doesn't count, except lines that must have come in after `since`. */
  restart(since = null) {
    this.lines = []; this.seen = []; this.last = this.began = null; this.since = since;
    this.fresh = this.fresh || []; this.glow = []; this.blackUntil = 0;
  }
  /** How solid lines are when they come in (less with the game's UI fade). */
  get newest() { const s = [...this.fresh].sort((p, q) => p - q); return s.length >= 3 ? s[s.length >> 1] : null; }

  /** The next picture (a loaded Grid). -> events: {type: "meso", "exp",
   *  "party" or "item", value, line, corrected: what it was counted as} */
  update(now, g) {
    if (this.blackout(now, g.glow())) { this.seen = []; return []; }
    const seen = this.seen = Array.from({ length: SLOTS }, (_, k) => readLine(g, k)), lines = this.lines, first = this.last === null;
    const shift = this.cameIn(now, g, seen);
    if (shift === null) return [];           // (covered by something: keep them in mind)
    const waking = now < this.blackUntil, full = this.newest;
    this.began ??= now;
    if (shift < 0) lines.splice(0, -shift);  // (the newest weren't there after all)
    for (const l of lines) l.slot += shift;
    for (let k = shift - 1; k >= 0; k--) {
      const r = seen[k], l = new Line(now, k, r ? r.solid : full ?? 1);
      // Lines on the first picture, or first readable when already faded,
      // may have come in before we started: then they don't count.
      if (first || (r && r.solid < 0.75 * (full ?? 0.8))) l.old = !(r && now - 1000 * Math.max(0, (full ?? 1) - r.solid + 0.1) / 0.14 > (this.since ?? this.began));
      l.unread = !r;
      if (r && r.alike > 0.6 && !first && now - this.last < 350) { this.fresh.push(r.solid); if (this.fresh.length > 15) this.fresh.shift(); }
      lines.unshift(l);
    }
    // what each line says now
    for (const l of lines) {
      const r = seen[l.slot];
      if (!r || (l.text && r.text !== l.text && r.alike < 0.55)) continue;    // (hardly readable: no vote)
      l.vote(r);
      l.seen = now;
      if (l.unread || !waking) {             // (while the screen comes back from black, brightness says nothing)
        const [lo, hi] = l.range(now, 0.1);
        l.solid = l.unread ? r.solid : Math.min(Math.max(r.solid, lo - (shift > 0 ? 0.2 : 0)), hi); l.at = now; l.unread = false;
        l.past.push([now, l.solid]); if (l.past.length > 12) l.past.shift();
      }
      if (r.type === "item" && r.text === l.text && r.solid > 0.12 && this.names && !l.old) {
        if (l.nameOf !== r.text) { l.nameOf = r.text; l.name = null; l.pic = null; }
        if ((l.name?.n || 0) < 12) l.name = this.names.look(g, r, l.name);
        if (!l.pic || r.alike > l.picAlike + 0.01) { l.pic = g.picture(l.slot, r.x - NAME_MAX - 3); l.picAlike = r.alike; }
      }
    }
    this.last = now;
    const events = [];
    for (const l of lines) {
      const leaving = l.slot >= SLOTS || now - l.seen > 1500 || l.solid < 0.05, was = l.counted;
      if (l.old || !l.text || l.clear < 0.58) continue;   // (noise at best comes to 0.5)
      if (!was) {
        // (a line that's leaving counts as what it most likely said)
        if (leaving ? l.looks < 2 && l.clear < 0.7 : !this.settled(l)) continue;
      } else if (l.type === "item" || was.type === "item" || (was.type === l.type && was.value === l.value) || l.lead < 12) continue;
      const { value, doubt } = this.howMany(l);
      l.counted = { type: l.type, value };
      events.push({ type: l.type, value, doubt, line: l, corrected: was });
    }
    this.lines = lines.filter(l => l.slot < SLOTS && now - l.at < 7000 && !(l.solid < 0.03 && now - l.born > 2500));
    return events;
  }
  /** Read well enough to count? */
  settled(l) {
    if (l.type !== "item") return l.lead >= 12 && l.looks >= (l.type === "meso" && l.value >= 1000 ? 4 : 2);
    if (l.lead < 12 || l.looks < (l.value >= 10 ? 5 : 2)) return false;
    if (!this.names) return true;
    const n = l.name?.n || 0;
    if (n < 4) return false;
    const r = this.names.result(l.name);
    return n >= 12 || !!(r?.sure && r.lead > 0.04 * r.score);
  }
  /** How many came in with an item line. A large stack is odd for a single
   *  pickup: it has to read the same nearly every time, or it counts as 1. */
  howMany(l) {
    if (l.type !== "item" || l.value < 10) return { value: l.value };
    return l.looks >= 4 && l.agree >= (l.value > 50 ? 1 : 0.8) ? { value: l.value } : { value: 1, doubt: l.value };
  }
  /** Changing maps, the screen goes black and comes back with the same lines
   *  on it: go by how solid they were before it did. */
  blackout(now, glow) {
    this.glow = this.glow.filter(([t]) => now - t < 700);
    if (glow >= 12 || !this.glow.some(([, v]) => v > 4 * glow + 4)) { this.glow.push([now, glow]); return false; }
    if (now > this.blackUntil) for (const l of this.lines) [l.at, l.solid] = l.past.find(([t]) => now - t <= 900) || l.past[0];
    this.blackUntil = now + 900;
    return true;
  }
  /** How many lines came in since the last picture: the number that explains
   *  best what's where now (less than 0: the newest were a mistake; null:
   *  can't tell, the lines are covered). */
  cameIn(now, g, seen) {
    const lines = this.lines, dt = this.last === null ? Infinity : (now - this.last) / 1000;
    // How much of line l is at place k, if s lines came in: from all of it
    // (1) to nothing (-1).
    const place = (l, k, s) => {
      if (!l.text || k < 0 || k >= SLOTS) return 0;
      let [lo, hi] = l.range(now);
      if (hi < 0.1) return 0;                // (faded away by now)
      if (s) lo -= 0.2;                      // (being pushed up can dim a line at once)
      const S = layout(l.text), r = seen[k];
      g.match(S, k, RIGHT - S.w);
      const solid = g.hit / g.full / 255, want = Math.min(Math.max(solid, lo, 0.05), hi);
      let v = Math.max(-1, Math.min(1, 2 * solid / want - 1));
      if (solid > hi) v -= Math.min(1.2, ((solid - hi) / 0.2) ** 2);      // (lines never get more solid)
      if (r && r.text !== l.text) {
        if (!l.counted && l.looks < 3 && r.type === l.type && r.solid <= hi) v = Math.max(v, 0.5);   // (misread at first, most likely)
        else if (r.lead >= 6) v -= 0.4;      // (it clearly says something else)
      }
      return LINE * weight(want) * v;
    };
    // And a new line there: readable, and as solid as new lines are?
    const least = Math.max(0, (this.newest ?? 0.6) - FADE[1] * dt - 0.2);
    const fresh = (r, k) => {
      if (!r) return -HIDDEN_COST;
      // (the same text where it was a moment ago: most likely the same line)
      const off = Math.max(0, least - r.solid) / 0.1, same = lines.some(l => l.slot === k && l.text === r.text) ? 15 : 0;
      return LINE * weight(r.solid) * Math.max(-1, Math.min(1, (r.alike - 0.45) / 0.2)) - NEW_COST - same - Math.min(LINE, 5 * off * off);
    };
    const sure = lines.findIndex(l => l.counted || l.looks > 2), back = sure < 0 ? Math.min(lines.length, SLOTS) : sure;
    let best = -Infinity, shift = 0, stay = 0;
    for (let s = -back; s <= SLOTS; s++) {
      let t = s < 0 ? -10 : 0;
      for (const l of lines) t += place(l, l.slot + s, s);
      for (let k = 0; k < s; k++) t += fresh(seen[k], k);
      if (s === 0) stay = t;
      if (t > best) { best = t; shift = s; }
    }
    if (best > stay + 6 && best > 0) return shift;
    return stay < 0 && lines.some(l => l.text && l.range(now)[0] > 0.2) ? null : 0;
  }
}

// ----------------------------------------------- finding the messages

const PROBES = [...LINES.flatMap(([, t]) => [1, 2, 3, 4].map(n => [t, CLOSE + DIGIT * n])), ...["Etc", "Use", "Equip"].map(t => [` earned. (${t})`, 0])];

/** Finds where the messages are and how big: {xr, yb, sx, sy} (see
 *  Grid.place). They have a fixed place in the game's own layout, so the
 *  bottom bar (or the size of the window) all but gives it away; the rest is
 *  trying the likely places until a message reads, then moving the spot
 *  about until it reads best. A few milliseconds of work per step. */
export class FeedFinder {
  constructor() { this.grid = new Grid(SLOTS); this.key = this.tuning = null; this.queue = []; }
  /** The picture to take for messages at p: [x, y, w, h]. */
  static box(p, W, H) {
    const x0 = Math.max(0, p.xr - (RIGHT + 1) * p.sx - 2), y0 = Math.max(0, p.yb - (BASE + 1) * p.sy - 2);
    const x1 = Math.min(W, p.xr + 9 * p.sx + 2), y1 = Math.min(H, p.yb + FOOT * p.sy + 3), box = even([x0, y0, x1 - x0, y1 - y0]);
    return box[2] > 60 && box[3] > 30 ? box : null;
  }
  /** Places to try: [the likeliest, other likely ones, any others]. at: what
   *  the bottom bar says (see HudReader): {spot} where its EXP number is and how big, or
   *  {tiles, aspect} the level tiles and how much wider than tall the game is
   *  drawn; or nothing. */
  plan(W, H, at) {
    const { spot, tiles, aspect = 1 } = at || {}, first = [], likely = [], others = [], halves = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]];
    if (spot) {
      // Everything is known but how wide the game is.
      const { x, y, sx, sy, exact } = spot, mid = x - 64.6 * sx, room = 2 * (Math.min(W - mid, mid) + 0.02 * W + 4) / sx;
      // (near: at the widths games have, the spot is right to within a pixel)
      const add = (list, w, near) => { if (w <= room) for (const [fx] of halves.slice(0, 2)) list.push({ sx, sy, fx, fy: 0, xr: x + (w / 2 - 72.1) * sx, yb: y - 132 * sy, near, exact }); };
      // (likeliest: a size as high as the picture)
      const fills = GAME_SIZES.filter(([, h]) => Math.abs(h * sy / H - 1) < 0.015).map(z => z[0]);
      for (const w of new Set(fills)) add(first, w, true);
      for (const w of new Set(GAME_SIZES.map(z => z[0]))) if (!fills.includes(w)) add(likely, w, true);
      for (let w = 800; w <= room; w += 18) add(others, w, false);
      return [first, likely, others];
    }
    const sizes = GAME_SIZES.map(([w, h]) => [w, H / h]);
    if (!tiles) {
      for (const [w, s] of sizes) for (const [fx, fy] of halves) likely.push({ sx: s, sy: s, fx, fy, xr: W / 2 + (w / 2 - 7.5) * s, yb: H - 153 * s });
      return [first, likely, others];
    }
    const [x, y, tw, th] = tiles, add = (list, s, w) => {
      const sx = s * aspect, mid = x + 356 * sx, half = w / 2 * sx, slack = 0.02 * W + 4;
      if (mid + half < W + slack && mid - half > -slack) for (const [fx, fy] of halves) list.push({ sx, sy: s, fx, fy, xr: x + (w / 2 + HUD_X) * sx, yb: y - HUD_Y * s });   // (the game fits in the window)
    };
    // the tiles' size gives the scale to within some 5%
    const s0 = (tw / (tw / th > 1.3 ? 24.1 : 12.3) / aspect + th / 13.4) / 2;
    for (const [w, s] of sizes.filter(([, s]) => Math.abs(s / s0 - 1) < 0.09).sort((p, q) => Math.abs(p[1] - s0) - Math.abs(q[1] - s0))) add(likely, s, w);
    for (let j = 0; j <= 16; j++) for (const d of j ? [j, -j] : [0]) for (const w of new Set(GAME_SIZES.map(z => z[0]))) add(others, s0 * (1 + 0.005 * d), w);
    return [first, likely, others];
  }
  /** One step, a few milliseconds: the spot once it's found, else null.
   *  busy: a message must be on screen right now (EXP just came in). */
  step(now, get, W, H, at, busy) {
    if (this.tuning) return this.tune();
    const key = [W, H, ...(at?.spot ? Object.values(at.spot) : at?.tiles || [])].join();
    if (key !== this.key) { this.key = key; this.places = this.plan(W, H, at); this.turns = [0, 0, 0]; this.round = this.rest = 0; this.queue = []; this.since = now; }
    // Again and again (there may be no message on screen yet): the likeliest
    // places every time, the other likely ones in turn, and now and then
    // some of the rest.
    if (!this.queue.length) {
      if (now < this.rest && !busy) return null;
      const take = (k, n) => { const list = this.places[k]; for (let i = Math.min(n, list.length); i > 0; i--) this.queue.push(list[this.turns[k]++ % list.length]); };
      take(0, 8); take(1, 8);
      if (this.round++ % 3 === 2) take(2, 8);
      this.rest = now + (now - this.since > 60000 ? 1500 : 250);
    }
    const p = this.queue.shift();
    if (p) this.tuning = this.probe(get, p, W, H);
    return null;
  }
  /** Is there a message within a few pixels of this spot? (fx, fy: from
   *  whole pixels, or half a pixel over) */
  probe(get, p, W, H) {
    const box = FeedFinder.box({ ...p, xr: p.xr + 22 * p.sx, yb: p.yb + 4 * p.sy }, W, H), img = box && get(box), g = this.grid;
    if (!img) return null;
    const { fx, fy } = p, { P, Q } = g;
    g.place(img.w, img.h, p.xr - box[0] + fx * p.sx, p.yb - box[1] + fy * p.sy, p.sx, p.sy); g.load(img.data);
    this.probes ||= PROBES.map(([text, off]) => { const S = layout(text), fifth = a => a.filter((_, i) => i % 5 === 0); return { S, off, ink: fifth(S.ink), shade: fifth(S.shade) }; });
    let best = 0.44, found = null;
    for (const t of this.probes) {
      const { S } = t;
      if (t.sx !== p.sx) { t.sx = p.sx; t.own = g.own(S, 1, RIGHT - t.off - S.w); }
      const [ii, is, ss] = t.own;
      for (let k = 0; k < 2; k++) for (let dx = p.near ? -1 : -8; dx <= 1; dx++) {
        const x = RIGHT + dx - t.off - S.w;
        if (x < 1) continue;
        const b = g.light(k, x, x + S.w), lit = 1 - b, dim = SHADE * b, full = lit * lit * ii - 2 * lit * dim * is + dim * dim * ss, need = Math.sqrt(full * g.energy(k, x, x + S.w) + 1e-6);
        for (let dy = p.near ? -1 : -3; dy <= (p.near ? 1 : 2); dy++) {
          const o = (BASE - k * PITCH + dy) * NC + x;
          let m = 0;
          for (let i = 0; i < t.ink.length; i++) m += P[o + t.ink[i]];
          for (let i = 0; i < t.shade.length; i++) m += Q[o + t.shade[i]];
          if (5 * m < 0.2 * need) continue;  // (a fifth of the pixels already says no)
          m = 0;
          for (let i = 0; i < S.ink.length; i++) m += P[o + S.ink[i]];
          for (let i = 0; i < S.shade.length; i++) m += Q[o + S.shade[i]];
          if (m / need > best && m / full > 0.12 * 255) { best = m / need; found = { xr: p.xr + (fx + dx) * p.sx, yb: p.yb + (fy + dy) * p.sy, sx: p.sx, sy: p.sy }; }
        }
      }
    }
    return found && { p: { ...found, near: p.near, exact: p.exact }, box, img: { w: img.w, h: img.h, data: img.data.slice() }, stage: 0, k: 0, texts: [], digits: 0 };
  }
  /** Check a spot already in use on the picture there now (steps follow). */
  recheck(p, box, img) { this.tuning = { p, box, img: { w: img.w, h: img.h, data: img.data.slice() }, stage: 0, k: 0, texts: [], digits: 9, again: true }; }

  /** Take the picture in with the messages at p. */
  put(p) {
    const { img, box } = this.tuning;
    this.grid.place(img.w, img.h, p.xr - box[0], p.yb - box[1], p.sx, p.sy); this.grid.load(img.data);
    return this.grid;
  }
  /** How well the lines read so far fit with the messages at p. */
  score(p) {
    const g = this.put(p), { texts } = this.tuning;
    let s = 0;
    for (const [k, text] of texts) {
      const S = layout(text);
      g.match(S, k, RIGHT - S.w);
      s += Math.max(0, g.hit) / Math.sqrt(g.full * g.energy(k, RIGHT - S.w - 1, RIGHT + 1) + 1e-6);
    }
    return s / texts.length;
  }
  tune(steps = 4) {
    const t = this.tuning, moved = ([dx, dy, ds]) => ({ ...t.p, xr: t.p.xr + dx * t.p.sx, yb: t.p.yb + dy * t.p.sy, sx: t.p.sx * (1 + ds), sy: t.p.sy * (1 + ds) });
    if (t.stage === 0) {                     // what do the lines say? (one or two per step)
      const g = this.put(t.p);
      for (let i = 0; i < 2 && t.k < SLOTS; i++, t.k++) { const r = readLine(g, t.k); if (r && r.solid > 0.15 && r.alike > 0.45) t.texts.push([t.k, r.text, r.alike]); }
      if (t.k < SLOTS) return null;
      if (!t.texts.length) { this.tuning = null; return null; }
      t.texts.sort((p, q) => q[2] - p[2]);
      Object.assign(t, { stage: 1, best: this.score(t.p), size: t.again ? 0.25 : 1, todo: [], better: true });
      return null;
    }
    if (t.stage === 2) {                     // is the right edge a digit off?
      const g = this.put(t.p), offs = (t.p.near ? [] : t.texts.slice(0, 3)).map(([k]) => { const r = readLine(g, k); return r ? digitsOff(g, k, r) : 0; }).sort((p, q) => p - q), off = offs[offs.length >> 1] || 0;
      if (off && t.digits++ < 5) { t.p = moved([off * DIGIT, 0, 0]); return null; }
      Object.assign(t, { stage: 0, k: 0, texts: [], again: true });
      return null;
    }
    // Move it about in ever smaller steps while the lines read better.
    for (let i = 0; i < steps; i++) {
      if (!t.todo.length) {
        if (!t.better) t.size /= 2;
        if (!t.again && t.size < 0.5) { t.stage = 2; return null; }
        if (t.size < 0.12) { this.tuning = null; this.quality = t.best; return t.best > 0.58 ? t.p : null; }
        const d = t.size;
        t.better = false;
        t.todo.push([0.5 * d, 0, 0], [-0.5 * d, 0, 0], [0, 0.5 * d, 0], [0, -0.5 * d, 0]);
        if (!t.p.exact) t.todo.push([0, 0, 0.004 * d], [0, 0, -0.004 * d], [0.4 * d, 0, 0.004 * d], [-0.4 * d, 0, -0.004 * d]);
      }
      const step = t.todo.shift(), p = moved(step), s = this.score(p);
      if (s > t.best + 1e-4) { t.best = s; t.p = p; t.better = true; t.todo.push(step); }
    }
    return null;
  }
}

/** The pickup messages: finds them, reads them, says what came in. */
export class PickupFeed {
  constructor() { this.names = new ItemNames(); this.finder = new FeedFinder(); this.grid = new Grid(SLOTS); this.lines = new FeedLines(this.names); this.spot = null; this.seenAt = 0; }
  get box() { return this.spot && this.size ? FeedFinder.box(this.spot, ...this.size) : null; }
  /** What's on screen now: [{slot, type, value}]. */
  get showing() { return this.spot ? this.lines.seen.filter(Boolean) : []; }
  /** Whether to name the items picked up. */
  set naming(on) { this.lines.names = on ? this.names : null; }
  /** Tracking (re)starts: lines from before don't count. */
  restart(since) { this.since = since; this.lines.restart(this.spot ? null : since); this.trial = null; }

  /** One look, several times a second. get(box): that part of a W x H
   *  picture; at, busy: see FeedFinder; ms: how long to spend on finding the
   *  messages. -> events, or null while they haven't been found. */
  look(now, get, W, H, at = null, busy = false, ms = 10) {
    const place = [W, H, ...(at?.spot ? [at.spot.x, at.spot.y] : at?.tiles || [])];
    if (this.spot) {                         // has the window moved, or changed size?
      const same = place.length === this.place.length;
      if (place.some((v, i) => (i < 2 || same) && Math.abs(v - this.place[i]) > (i < 2 ? 0 : 2))) this.lose();
      else if (!same) this.place = place;
    }
    if (!this.spot) {
      const until = performance.now() + ms;
      let p;
      do p = this.finder.step(now, get, W, H, at, busy); while (!p && performance.now() < until && (this.finder.tuning || this.finder.queue.length));
      if (p) this.settle(now, p, place);
      return null;
    }
    const box = FeedFinder.box(this.spot, W, H), img = box && get(box), g = this.grid;
    if (!img) return null;
    this.size = [W, H];
    g.place(img.w, img.h, this.spot.xr - box[0], this.spot.yb - box[1], this.spot.sx, this.spot.sy); g.load(img.data);
    let events = this.lines.update(now, g);
    const clear = this.lines.seen.filter(r => r && r.alike > 0.6 && r.solid > 0.3);
    if (this.lines.seen.some(Boolean)) this.seenAt = now;
    // A new spot is on trial until two numbers prove the edge isn't a digit off.
    if (this.trial) {
      this.trial.events.push(...events); events = [];
      const { offs, done } = this.trial;
      for (const l of this.lines.lines) {
        const r = this.lines.seen[l.slot];
        if (r && r.type !== "item" && r.alike > 0.5 && r.solid > 0.2 && l.looks > 1 && !done.has(l.id)) { done.add(l.id); offs.push(digitsOff(g, l.slot, r)); }
      }
      if (offs.length > 1 && offs.at(-1) && offs.at(-1) === offs.at(-2)) { this.settle(now, { ...this.spot, xr: this.spot.xr + offs.at(-1) * DIGIT * this.spot.sx }, place, this.trial.since); return []; }
      if (offs.filter(o => !o).length > 1) this.proven = true;
      if (this.proven || now - this.trial.at > 8000) { events = this.trial.events; this.trial = null; }
    }
    // Now and then, with a few clear lines showing: does it still fit best?
    if (this.finder.tuning) {
      const p = this.finder.tune();
      if (p) this.spot = p;
    } else if (now > this.checkAt && clear.length >= 2) { this.checkAt = now + 60000; this.finder.recheck(this.spot, box, img); }
    // Never sure of this spot, and nothing there for a while? Look
    // elsewhere too, without giving it up.
    else if (!this.proven && now - this.seenAt > 20000) {
      this.scout ||= new FeedFinder();
      const p = this.scout.step(now, get, W, H, at, busy);
      if (p && Math.abs(p.xr - this.spot.xr) + Math.abs(p.yb - this.spot.yb) > 2) this.settle(now, p, place);
      else if (p) this.seenAt = now;
    }
    return events;
  }
  settle(now, p, place, since = this.since ?? null) {
    this.spot = p; this.place = place; this.checkAt = now + 5000; this.seenAt = now; this.foundAt ||= now; this.proven = !!p.near;
    this.lines.restart(since); this.trial = this.proven ? null : { at: now, offs: [], done: new Set(), events: [], since };
    this.finder.tuning = null;
  }
  lose() { this.spot = null; this.trial = null; this.finder.key = null; this.finder.tuning = null; this.scout = null; }
}
