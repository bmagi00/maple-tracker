// Quick checks run before each publish: node web/selftest.mjs
//
// The big one draws a make-believe game (scenery, bottom bar, pickup
// messages coming in and fading) at several window sizes, plays it to the
// engine picture by picture, and checks that everything was counted.
import fs from "node:fs";
import { Session, looksLikeTracker, PAGE } from "./engine.js";
import * as T from "./trackers.js?v=__VERSION__";
import { DigitReader, parseHudText } from "./digits.js?v=__VERSION__";
import { BagReader } from "./bag.js?v=__VERSION__";
import { DIGITS } from "./level.js?v=__VERSION__";
import { layout, NC } from "./pixels.js?v=__VERSION__";
import { shownName, ItemNames, alikeNames } from "./feed.js?v=__VERSION__";
import { drawBold } from "./map.js?v=__VERSION__";
import { SEEDS } from "./seeds.js";
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) fail++; };
const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// --------------------------------------------------------- numbers and text
const table = { 1: 15, 5: 135, 6: 372, 10: 1716, 20: 20216, 30: 95700, 49: 655200, 50: 709716, 51: 748608, 60: 1209994, 70: 2062925, 89: 5684790 };
check("EXP table matches MeowDB", Object.entries(table).every(([l, v]) => T.expToNext(Number(l)) === v));
check("level from EXP amount", T.levelFromAmount(108229, 16.52) === 49);
check("EXP and % go together", T.goTogether(490853, 52.97) === true && T.goTogether(490653, 52.99) === false && T.goTogether(3000000, 43.2) === null);
const parse = { "65.99%": [null, 65.99], "152.2257.00%": [152225, 7], "1218.629 33 37%": [218629, 33.37], "74.60714.98%": [74607, 4.98], "?5.99%": null, "152.225 9.00%": null };
for (const [t, want] of Object.entries(parse)) check(`parse ${JSON.stringify(t)}`, JSON.stringify(parseHudText(t)) === JSON.stringify(want));
{
  const r = new DigitReader(SEEDS);
  let hits = 0, total = 0;
  for (const [c, list] of Object.entries(SEEDS)) for (const v of list) { total++; if (r.classify(Float32Array.from(v))[0] === c) hits++; }
  check(`digit examples recognise themselves (${hits}/${total})`, hits === total);
}
check("long names are cut the way the game does", shownName("Mushroom Spore") === "Mushroom Spore" && shownName("Blue Sauna Robe") === "Blue Sauna Ro..." && shownName("Dark Stone Golem Rubble") === "Dark Stone Gol...");
check("the line that shows a map change is there at any size", [[2560, 1392], [1920, 1080], [1283, 721], [800, 600]].every(([W, H]) => { const [x, y, w, h] = new Session().middle(W, H); return h === 2 && w > 0.5 * W && x + w <= W && y + h <= H && (x | y | w) % 2 === 0; }));
check("bold letters for map names", drawBold("Forgotten Hollow").w > 90 && drawBold("I").a.some(v => v > 0.5));

{
  const css = fs.readFileSync(new URL("style.css", import.meta.url), "utf8"), both = name => css.match(new RegExp(`--${name}: light-dark\\(#(\\w{6}), #(\\w{6})\\)`)).slice(1).map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)));
  const [page, panel] = [both("page"), both("panel")], now = JSON.stringify({ night: [page[1], panel[1]], day: [page[0], panel[0]] });
  // a window: something else (a browser's own bars) on top, then the background with a panel on it
  const shown = ([around, on], shift = 0) => { const w = 240, h = 120, data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { const x = i % w, y = i / w | 0, c = y < 18 ? [120, 90, 60] : x > 24 && x < 216 && y > 30 ? on : around; data.set([...c.map(v => v + shift), 255], i * 4); } return { w, h, data }; };
  check("knows its own page when that's what is shared", now === JSON.stringify(PAGE) && Object.values(PAGE).every(c => looksLikeTracker(shown(c)) && looksLikeTracker(shown(c, 3)) && looksLikeTracker(shown(c, -3))));
  check("a grey, white or black window isn't it", [[240, 240, 240], [255, 255, 255], [32, 32, 32], [0, 0, 0], [49, 51, 56], [14, 14, 16], [242, 243, 245]].every(c => !looksLikeTracker(shown([c, c])) && !looksLikeTracker(shown([c, [255, 255, 255]]))));
}

// -------------------------------------------------------------- the trackers
{
  const m = new T.MesoTracker(); m.update(13926); m.update(13926);
  const d = [m.update(139284), m.update(139284), m.update(139300)];
  const m2 = new T.MesoTracker(); m2.update(94236); m2.update(94236);
  for (let i = 0; i < 20; i++) m2.update(94);
  check("a total read as just its start (\"94\" after 94 236) is never spending", m2.spent === 0 && m2.last === 94236 && m2.update(94250) === "gain" && m2.gained === 14);
  check(`a huge jump that holds starts again, not counted (${d.join(" ")}, gained ${m.gained})`, d[1] === "jump-ignored" && m.gained === 16);
}
{
  // a noisy percentage-only session: 2% error at most
  const t = new T.PctTracker(30), rand = random(7);
  let pct = 40;
  for (let i = 0; i < 3000; i++) {
    pct += 0.01 + rand() * 0.02;
    if (pct >= 100) pct -= 100;
    const shown = Math.floor(pct * 100) / 100;
    t.update(rand() < 0.05 ? null : rand() < 0.03 ? shown + 5 : shown);
  }
  const truth = 0.6 * T.expToNext(30) + pct / 100 * T.expToNext(31);
  const u = new T.PctTracker(55), go = (...list) => list.map(p => u.update(p)).at(-1);
  go(40, 40, 40, 40.05); const g = u.pctGained; go(40.25, 40.05, 40.06, 40.06);
  check(`a % misread and put right adds nothing (+${(u.pctGained - g).toFixed(2)})`, Math.abs(u.pctGained - g - 0.01) < 1e-9 && u.lost === 0);
  go(35.06, 35.06, 35.07); check(`a death with only the % (lost ${Math.round(u.lost)})`, Math.abs(u.lost - 0.05 * T.expToNext(55)) < 1 && Math.abs(u.pctGained - g - 0.02) < 1e-9);
  check(`percentage tracker within 2% (${(t.gained / truth * 100 - 100).toFixed(2)}%)`, Math.abs(t.gained / truth - 1) < 0.02 && t.levels === 1);
}
{
  const at = (lv, exp) => [exp, Math.round(exp / T.expToNext(lv) * 10000) / 100], t = new T.ExpTracker(), go = (r, n = 1) => { let d; while (n--) d = t.update(r); return d; };
  go(at(49, 643000), 3); go(at(49, 650000)); go(at(50, 2100), 4);
  check(`a level-up counts what was left and the new level is known (+${t.gained}, level ${t.level})`, t.gained === 655200 - 643000 + 2100 && t.level === 50 && t.levels === 1);
  go(at(50, 300000)); const before = t.gained;
  go(at(50, 300080)); go(at(50, 300030), 4);
  check(`a last digit misread isn't a death (${t.gained - before}, lost ${t.lost})`, t.gained - before === 30 && t.lost === 0);
  go(at(50, 300030 - 70971), 4);
  check(`a death is (lost ${t.lost})`, t.lost === 70971 && t.gained - before === 30);
  check("a misread that doesn't add up is refused", go([229959, 32.29]) === "rejected" && t.gained - before === 30);
  const u = new T.ExpTracker(); for (const r of [at(55, 900000), at(55, 900000), at(56, 5000), at(56, 5000), at(56, 5000), at(55, 900100)]) u.update(r);
  check(`a level-up that turns out to be a misread is undone (+${u.gained})`, u.gained === 100 && u.levels === 0 && u.level === 55);
}
{
  // Shop sales: an inventory rise with no meso pickup message isn't earnings.
  // the clock, with made-up readings twice a second
  const run = () => {
    const s = new Session(), S = 1000;
    let t = 0, exp = 100000;
    s.hud.look = () => (exp === null ? null : { text: "", exp, pct: Math.round(exp / T.expToNext(55) * 1e4) / 100, fits: true, lead: 99 }); s.hud.spot = {};
    return { s, go(secs, gain, seen = true) { const now = exp; for (let i = 0; i < secs * 2; i++) { t += S / 2; exp = seen ? now + Math.round(gain * (i + 1) / (secs * 2)) : null; s.lookExp(t, () => null, 100, 100); } exp = now + gain; return s.elapsed(t); }, start() { s.start(t); }, stop() { s.stop(t); }, rate: () => s.gained() / s.elapsed(t), held: () => s.held(t) };
  };
  const a = run(); a.start(); a.go(30, 0, false); const looking = a.held(), e1 = a.go(60, 600);
  check(`the clock waits for the first reading (${e1} s of 60)`, looking && e1 > 58 && e1 <= 60);
  const e2 = a.go(3600, 0, false), heldThen = a.held(), e3 = a.go(60, 600);
  check(`a tracker left on without the game doesn't count that hour (${e2 - e1} s, then ${e3 - e2})`, heldThen && e2 - e1 <= 10 && e3 - e2 >= 59 && e3 - e2 <= 61 && Math.abs(a.rate() - 10) < 1);
  const b = run(); b.start(); b.go(120, 1200); const e4 = b.go(600, 6000, false), e5 = b.go(60, 600);
  check(`time out of sight counts if EXP came in then (${e4} s, then ${e5}; ${b.rate().toFixed(2)} a second)`, e4 < 131 && e5 > 775 && e5 <= 780 && Math.abs(b.rate() - 10) < 0.2);
  b.stop(); b.go(300, 3000, false); b.start(); b.go(20, 0, false); const e6 = b.go(60, 600);
  check(`a pause doesn't count, nor finding the game again (${e6 - e5} s of 60)`, e6 - e5 > 58 && e6 - e5 <= 60);
}
{
  const s = new Session(); s.feed.spot = {}; s.feed.seenAt = 0; s.expAt = 0;
  s.mesoLineAt = 1000; s.invHeld.push({ at: 2000, d: 37 }); s.settleInv(6000);             // that pickup is counted already
  s.invHeld.push({ at: 60000, d: 5200 }); s.settleInv(61000);
  const waiting = s.invHeld.length === 1;
  s.settleInv(64000); s.invHeld.push({ at: 64000, d: 800 }); s.settleInv(68000);           // a sale, and another
  const sold = s.mesoSold, log = s.events.filter(e => /no pickup/.test(e.text)).length;
  s.expAt = 90000; s.invHeld.push({ at: 90000, d: 500 }); s.settleInv(94000);              // EXP but no messages: they can't be seen
  check(`shop sales are left out, and rises count when the messages can't be seen (sold ${sold}, gained ${s.mesoGained})`, waiting && sold === 6000 && log === 1 && s.mesoGained === 500);
}

// --------------------------------------------------------- a make-believe game
const ITEMS = [["Mushroom Spore", "Etc"], ["Red Snail Shell", "Etc"], ["Squishy Liquid", "Etc"], ["Tree Branch", "Etc"], ["Animal Fur Bundle", "Etc"], ["Stirge Wing", "Etc"], ["Orange Potion", "Use"],
  ["Arrows for Crossbows", "Use"], ["Blue Sauna Robe", "Equip"], ["Curse Eye Tail", "Etc"], ["Cold Eye Tail", "Etc"], ["Egg", "Etc"], ["Leaf", "Etc"], ["Turkey", "Etc"], ["Firewood", "Etc"]].map(([name, type], id) => ({ id, name, type }));
/** The game: gw x gh of its own pixels, drawn s times as big (sx across, if
 *  it's stretched) on a W x H picture, its middle and bottom at (mx, by). */
class Game {
  constructor({ gw, gh, s, sx = s, W, H, mx = W / 2, by = H, seed = 3 }) {
    Object.assign(this, { gw, gh, s, sx, W, H, mx, by, lines: [], exp: 400000, level: 55, mesos: 0, gained: 0, items: {}, rand: random(seed), t: 0, pan: 0 });
    // scenery: a big patchwork that slides by
    this.S = 512; this.tex = new Uint8Array(this.S * this.S * 3);
    for (let y = 0; y < this.S; y++) for (let x = 0; x < this.S; x++) {
      const v = 90 + 45 * Math.sin(x / 23) * Math.cos(y / 17) + (((x >> 4) * 7 + (y >> 4) * 13) % 5) * 12 + (((x * 31 + y * 17) ^ (x * y)) % 7);
      for (let c = 0; c < 3; c++) this.tex[(y * this.S + x) * 3 + c] = Math.max(0, Math.min(255, v + (c - 1) * 18));
    }
  }
  say(text) { this.lines.unshift({ text, at: this.t }); }
  kill(exp) {
    this.exp += exp; this.gained += exp; this.say(`You received EXP (+${exp})`);
    const all = T.expToNext(this.level);
    if (this.exp >= all) { this.exp -= all; this.level++; }
  }
  meso(n) { this.mesos += n; this.say(`You have gained mesos (+${n})`); }
  item(it, n = 1) { this.items[it.name] = (this.items[it.name] || 0) + n; this.say(`${shownName(it.name)} x${n} earned. (${it.type})`); }
  /** What's drawn over the scenery: game pixel -> [r, g, b, how solid]. */
  paint() {
    const over = this.over = new Map(), { gw, gh } = this, put = (x, y, c) => over.set(y * 8192 + x, c), T0 = Math.round(gw / 2) - 356, dark = [38, 44, 48, 1], white = [235, 235, 235, 1];
    const text = (t, font, x, yb, ink, shade) => { const S = layout(t, font); for (const [list, c] of [[S.shade, shade], [S.ink, ink]]) if (c) for (const p of list) { const r = Math.floor((p + 8) / NC); put(x + p - r * NC, yb + r, c); } return S.w; };
    for (let y = gh - 34; y < gh; y++) for (let x = T0 - 60; x < T0 + 560; x++) put(x, y, y >= gh - 18 && y < gh - 12 && x > T0 + 380 ? [170, 190, 60, 1] : dark);
    for (let y = 0; y < 11; y++) for (let x = 0; x < 3; x++) for (const at of [0, y > 7 ? 3 : 0, y > 7 ? 5 : 0, 11 + (y >> 2), 19 - (y >> 2)]) put(T0 - 34 + at + x, gh - 23 + y, white);     // LV
    [...String(this.level)].forEach((d, i) => { for (let y = 0; y < 13; y++) for (let x = 0; x < 11; x++) put(T0 + 12 * i + x, gh - 24 + y, x > 1 && x < 9 && y > 2 && y < 10 && DIGITS[d][y - 3] >> (8 - x) & 1 ? [255, 250, 232, 1] : [244 - y, 134 - 2 * y, 24, 1]); });
    if (this.bag !== undefined) {            // the inventory window's meso total
      const [bx, by] = this.bagAt = [Math.round(gw / 2) + 60, gh - 260];
      for (let y = -4; y < 17; y++) for (let x = -26; x < 150; x++) put(bx + x, by + y, x >= 0 && x < 142 && y >= 0 && y < 13 ? [252, 253, 255, 1] : Math.hypot(x + 14, y - 6) < 7 ? [240, 198, 45, 1] : [150, 170, 196, 1]);
      const t = this.bag.toLocaleString("en-US");
      text(t, "bag", bx + 140 - layout(t, "bag").w, by + 10, [25, 25, 32, 1]);
      this.front?.(put, bx, by);             // (something over it)
    }
    const pct = (Math.round(this.exp / T.expToNext(this.level) * 10000) / 100).toFixed(2), num = `${this.only ? "" : this.exp.toLocaleString("en-US")}[${pct}%]`;     // (only: the % alone)
    let x = T0 + 420;
    for (const ch of num) x += text(ch, "hud", x, gh - 21, "[]".includes(ch) ? [150, 185, 60, 1] : [225, 228, 228, 1]);
    this.lines = this.lines.filter(l => this.t - l.at < 5800).slice(0, 6);
    this.lines.forEach((l, k) => {
      const a = Math.max(0, 1 - 0.17 * (this.t - l.at) / 1000), S = layout(l.text);
      text(l.text, "pixel", T0 + Math.round(gw / 2) + 348 - S.w, gh - 153 - 14 * k, [255, 255, 255, a], [0, 0, 0, 0.35 * a]);
    });
  }
  /** Part of the picture: every pixel is a mix of the game's pixels around
   *  it, the way graphics cards scale. */
  get([x0, y0, w, h]) {
    const { s, sx, mx, by, gw, gh, S, tex, over, pan } = this, d = new Uint8ClampedArray(w * h * 4);
    const cover = (n, from) => Array.from({ length: n }, (_, i) => { const u = from(i), k = Math.floor(u); return u > k ? [[k, 1 - u + k], [k + 1, u - k]] : [[k, 1]]; });
    const X = cover(w, i => (x0 + i + 0.5 - mx) / sx + gw / 2 - 0.5), Y = cover(h, i => (y0 + i + 0.5 - by) / s + gh - 0.5);
    // the game's own pixels first
    const gx0 = X[0][0][0], gy0 = Y[0][0][0], GW = X.at(-1).at(-1)[0] - gx0 + 1, GH = Y.at(-1).at(-1)[0] - gy0 + 1, G = new Float32Array(GW * GH * 3), mod = v => ((v % S) + S) % S;
    for (let y = 0, i = 0; y < GH; y++) for (let x = 0; x < GW; x++, i += 3) {
      const t = (mod((y + gy0) * 3 >> 1) * S + mod(x + gx0 + pan)) * 3, o = over.get((y + gy0) * 8192 + x + gx0);
      for (let c = 0; c < 3; c++) G[i + c] = o ? tex[t + c] + (o[c] - tex[t + c]) * o[3] : tex[t + c];
    }
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      let r = 0, g = 0, b = 0;
      for (const [gy, fy] of Y[y]) for (const [gx, fx] of X[x]) { const f = fx * fy, k = ((gy - gy0) * GW + gx - gx0) * 3; r += f * G[k]; g += f * G[k + 1]; b += f * G[k + 2]; }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
    return { w, h, data: d };
  }
}
/** Play some seconds of it to a session, `fps` pictures a second. */
function play(size, { secs = 36, fps = 8, seed = 5, list = ITEMS, exp = 400000, only = () => false } = {}) {
  const game = Object.assign(new Game(size), { exp }), s = new Session(), rand = random(seed), t0 = 1e12;
  s.feed.names.setItems(list); s.start(t0); s.pace = () => Infinity;     // (however slow this computer)
  let next = 9000, first = true;
  for (let i = 1; i <= secs * fps; i++) {
    game.t = i * 1000 / fps; game.pan += rand() < 0.5 ? 3 : 0;
    if (first && game.t > 5000) { first = false; game.kill(10); }        // (then there's something to find the messages by)
    if (game.t >= next && game.t < secs * 1000 - 5000) {
      next = game.t + 200 + rand() * 1500;
      const n = 1 + Math.floor(rand() * 2.5);
      for (let k = 0; k < n; k++) { const r = rand(); if (r < 0.4) game.kill(20 + Math.floor(rand() * 200)); else if (r < 0.7) game.meso(1 + Math.floor(rand() * 180)); else game.item(ITEMS[Math.floor(rand() * ITEMS.length)], rand() < 0.15 ? 2 + Math.floor(rand() * 12) : 1); }
    }
    game.only = only(game.t / 1000); game.paint();
    s.look(t0 + game.t, { w: size.W, h: size.H, get: box => game.get(box) });
  }
  return { game, s };
}
const sizes = {
  "1366x768 filling a 1392-pixel-high window": { gw: 1366, gh: 768, s: 1.8125, W: 2560, H: 1392 },
  "1920x1200 on a 1080p screen": { gw: 1920, gh: 1200, s: 0.9, W: 1920, H: 1080 },
  "1920x1200 in its own window, title bar and all": { gw: 1920, gh: 1200, s: 1, W: 1922, H: 1232, mx: 961, by: 1231 },
  "1366x768 in a window, the display at 125%": { gw: 1366, gh: 768, s: 1.25, W: 1710, H: 1000, mx: 855, by: 999 },
  "1280x720, pixel for pixel": { gw: 1280, gh: 720, s: 1, W: 1280, H: 720 },
  "a stream in part of the picture": { gw: 1366, gh: 768, s: 0.83, W: 1600, H: 900, mx: 860, by: 740 },
  "an unusual width (bigger UI)": { gw: 1536, gh: 864, s: 1.25, W: 1920, H: 1080 },
  "4:3 stretched over a wide screen": { gw: 1024, gh: 768, s: 1080 / 768, sx: 1920 / 1024, W: 1920, H: 1080 },
};
for (const [name, size] of Object.entries(sizes)) {
  const { game, s } = play(size), got = Object.fromEntries(s.lootList().map(e => [e.name, e.count])), ok = Object.keys({ ...got, ...game.items }).every(k => got[k] === game.items[k]);
  const miss = Object.keys({ ...got, ...game.items }).filter(k => got[k] !== game.items[k]).map(k => `${k} ${got[k] || 0}/${game.items[k] || 0}`);
  check(`${name}: mesos ${s.mesoGained}/${game.mesos}, EXP ${s.gained()}/${game.gained}, items ${s.itemsSeen}/${Object.values(game.items).reduce((a, b) => a + b, 0)}${miss.length ? ` (${miss.join(", ")})` : ""}`, s.mesoGained === game.mesos && s.gained() === game.gained && ok && s.currentLevel() === 55);
}
{
  // The game can show only the % on its bar: then the level, read off its
  // tiles, says how much EXP that is (to within the last digit shown).
  const own = sizes["1920x1200 in its own window, title bar and all"], one = T.expToNext(56) / 10000, near = ({ game, s }, n = 1.5) => Math.abs(s.gained() - game.gained) <= n * one;
  const told = ({ game, s }) => `EXP ${Math.round(s.gained())}/${game.gained}, level ${s.currentLevel()}, mesos ${s.mesoGained}/${game.mesos}`, same = ({ game, s }) => s.mesoGained === game.mesos && s.currentLevel() === game.level;
  for (const [name, size] of Object.entries(sizes).slice(1, 3)) { const r = play(size, { only: () => true }); check(`${name}, only the %: ${told(r)}`, near(r) && same(r) && r.s.mode === "pct" && r.s.levels === 0); }
  const up = play(own, { only: () => true, exp: T.expToNext(55) - 300 });
  check(`a level-up with only the %: ${told(up)}`, near(up, 3) && same(up) && up.game.level === 56 && up.s.levels === 1 && up.s.lost === 0);
  const both = play(own, { only: t => t > 14 && t < 26, exp: T.expToNext(55) - 300 });
  check(`the amount goes away and comes back, with a level-up: ${told(both)}`, near(both, 3) && same(both) && both.game.level === 56 && both.s.levels === 1 && both.s.levelStart === 55 && both.s.mode === "amount" && both.s.lost === 0);
}
{
  // items that aren't on the list go by the name shown (a cut-off name as it's cut)
  const { game, s } = play(sizes["1280x720, pixel for pixel"], { list: ITEMS.slice(0, 3), seed: 11 }), got = s.lootList();
  const right = got.filter(e => Object.keys(game.items).some(n => shownName(n) === e.name || n === e.name)).length;
  check(`items not on the list are read letter by letter (${right} of ${got.length} names right)`, right >= 0.8 * got.length && got.length >= 0.8 * Object.keys(game.items).length && s.itemsSeen === Object.values(game.items).reduce((a, b) => a + b, 0));
}
{
  // Changing maps: the screen goes black, and the same lines come back.
  const size = sizes["1280x720, pixel for pixel"], game = new Game(size), s = new Session(), t0 = 1e12;
  s.feed.names.setItems(ITEMS); s.start(t0); s.pace = () => Infinity;
  for (let i = 1; i <= 100; i++) {
    game.t = i * 125;
    if (i === 24) game.kill(50);
    if (i === 48) { game.meso(77); game.meso(77); game.item(ITEMS[6]); }
    game.paint();
    const black = i > 56 && i < 62;
    s.look(t0 + game.t, { w: size.W, h: size.H, get: box => { const p = game.get(box); if (black) p.data.fill(2); return p; } });
  }
  check(`lines seen again after a map change count once (mesos ${s.mesoGained}, items ${s.itemsSeen})`, s.mesoGained === 154 && s.itemsSeen === 1);
}
check("names: a near miss is the item on the list", (() => { const n = new ItemNames(); n.setItems(ITEMS); return n.closest("Stirqe Wing", "Etc")?.name === "Stirge Wing" && n.closest("Codex Page", "Etc") === null; })() && alikeNames("Egg", "Egg") === 1);
{
  // the meso total in the inventory window
  const rand = random(8), wrong = [], tried = [0, 0], taken = [];
  for (const [name, { gw, gh, s, sx = s, W, H, mx = W / 2, by = H }] of Object.entries(sizes)) {
    // (only the part of the screen around it, as if that were all)
    const x0 = 2 * Math.round((mx + 30 * sx) / 2), y0 = 2 * Math.round((by - 270 * s) / 2), game = new Game({ gw, gh, s, sx, W, H, mx, by }), bag = new BagReader();
    const pic = () => { game.paint(); return game.get([x0, y0, Math.round(200 * sx), Math.round(40 * s)]); };
    const get = p => ([x, y, w, h]) => { const data = new Uint8ClampedArray(w * h * 4); for (let r = 0; r < h; r++) data.set(p.data.subarray(((y + r) * p.w + x) * 4, ((y + r) * p.w + x + w) * 4), r * w * 4); return { w, h, data }; };
    for (let i = 0; i < 12; i++) {
      game.bag = Math.floor(10 ** (1 + rand() * 8)); game.front = null;
      const p = pic(), found = (i > 0 && !!bag.spot) || bag.find(p, { sx, sy: s }), r = found && bag.look(get(p));
      tried[0]++; if (!r?.sure || r.value !== game.bag) wrong.push(`${name}: ${game.bag} read ${r ? `${r.text} (${r.alike.toFixed(2)}, ${r.lead.toFixed(0)}, ${r.stray.toFixed(3)})` : "not found"}`);
      // a pointer or a window over some of it: maybe unreadable, never wrong
      const px = 142 - rand() * 60, py = -8 + rand() * 14, edge = i % 2;
      game.front = (put, bx, fy) => { for (let y = 0; y < 24; y++) for (let x = 0; x < (edge ? 90 : Math.min(y, 14)); x++) if (edge || y < 16) put(bx + Math.round(px) + x, fy + Math.round(edge ? y - 5 : py + y), x === 0 || (!edge && x === y - 1) ? [15, 15, 20, 1] : [235, 238, 245, 1]); };
      const q = bag.look(get(pic()));
      tried[1]++; if (q && q.value !== null && q.value !== game.bag) taken.push(`${game.bag} read ${q.text}${q.sure ? ", sure" : ""}`);
    }
  }
  check(`the inventory's total is read at every size (${tried[0] - wrong.length} of ${tried[0]})${wrong.length ? ` ${wrong.slice(0, 3).join("; ")}` : ""}`, !wrong.length);
  check(`one with something in front is never taken for another (${taken.length} of ${tried[1]})${taken.length ? ` ${taken.slice(0, 3).join("; ")}` : ""}`, !taken.length);
}
console.log(fail ? `RESULT: FAIL (${fail})` : "RESULT: PASS");
process.exit(fail ? 1 : 0);
