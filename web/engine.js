// Maple Tracker - what the page runs. A Session looks at the screen several
// times a second, reads the bottom bar (hud.js) and the pickup messages
// (feed.js), and keeps the totals. No DOM here, so the same files run in the
// page and in Node tests.
import { expToNext, levelFromAmount, ACCEPTED, ExpTracker, PctTracker, MesoTracker } from "./trackers.js?v=__VERSION__";
import { HudReader, CRISP } from "./hud.js?v=__VERSION__";
import { PickupFeed } from "./feed.js?v=__VERSION__";
import { BagReader } from "./bag.js?v=__VERSION__";
import { DigitReader, findHud, readHud } from "./digits.js?v=__VERSION__";
import { MapMatcher, findMinimap, minimapTitle } from "./map.js?v=__VERSION__";

export { expToNext, DigitReader, MapMatcher };
export { LOOT_TYPES } from "./feed.js?v=__VERSION__";

/** This page's own colours (style.css): around the panels, and on them. */
export const PAGE = { night: [[19, 27, 34], [27, 38, 48]], day: [[230, 238, 243], [255, 255, 255]] };

/** Is the shared picture this page instead of the game? By night all of it is
 *  one blue-grey, lighter and darker; by day it's white panels on pale blue.
 *  (With some room: screen capture shifts colours a little, on a Mac most.) */
export function looksLikeTracker({ w, h, data }) {
  const [R, G, B] = PAGE.night[1], red = R / G, blue = B / G, [r1, g1, b1] = PAGE.day[0];
  let n = 0, night = 0, around = 0, white = 0;
  for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x += 6) {
    const i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
    n++;
    if (g >= 20 && g <= 72 && Math.abs(r - g * red) <= 4 && Math.abs(b - g * blue) <= 5) night++;
    else if (Math.min(r, g, b) >= 246) white++;
    else if (Math.abs(g - g1) <= 9 && Math.abs(g - r - (g1 - r1)) <= 3 && Math.abs(b - g - (b1 - g1)) <= 3) around++;
  }
  return n > 0 && (night / n > 0.5 || (around / n > 0.08 && (around + white) / n > 0.6));
}

/** Plain-language reason the EXP numbers weren't found, for the page. */
export function explainMiss(tiles) {
  if (!tiles) return "Can't find the game's bottom bar (LV. and EXP) in the shared window. Is it in view, and big enough?";
  if (tiles[3] < 10) return "The game looks too small to read. Make the stream bigger or full screen.";
  return "Found your level, but can't read the EXP numbers next to it yet. A bigger, sharper picture helps.";
}

const fmtN = n => Math.round(n).toLocaleString("en-US");

/** Ties it together: looks at the screen, feeds the trackers, keeps the log.
 *  The page calls look(now, frame) for every picture it takes; a frame is
 *  {w, h, get(box)}: its size, and [x, y, w, h] of it as {w, h, data}. */
export class Session {
  static RATE_START = 15;     // seconds before the first per-hour estimate
  static HOLD = 10;           // seconds without a reading before the clock stops
  static LOOT_LOG = 300;      // item lines kept for troubleshooting (oldest dropped)
  static INV_WAIT = 3000;     // how long a rise of the inventory total waits for its pickup message
  static INV_BEFORE = 8000;   // a message this long before the rise backs it too

  /** reader: a DigitReader, the backup for the bottom bar (without it,
   *  there is none). */
  constructor(reader = null, { level = null, onLevel = () => {} } = {}) {
    this.reader = reader; this.onLevel = onLevel; this.startLevel = level;
    this.hud = new HudReader(); this.oldHud = null;          // (oldHud: where the backup reader found it)
    this.feed = new PickupFeed(); this.feed.names.renamed = (was, now) => this.renameLoot(was, now);
    this.bag = new BagReader();              // (the inventory window's meso total)
    this.maps = new MapMatcher();
    this.lootOn = true;                      // name picked-up items (and read the map for them)
    this.status = "idle"; this.miss = null; this.log = [];
    this.lastOk = this.nextHud = this.seeking = this.nextBackup = 0;
    this.mesoOk = this.mesoReadAt = this.mesoSearch = 0; this.mesoSeen = false;
    this.map = null; this.mapStale = true; this.mapDark = false; this.mapNext = this.mapTries = 0;
    this.reset();
  }
  reset() {
    this.resetCount = (this.resetCount || 0) + 1;
    // A new saved session: its id, when it began, and what happened in it.
    this.id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.events = []; this.startedWall = null;
    this.levelStart = this.pctStart = this.lastDecile = null;
    this.announced = this.lostAnnounced = false;
    this.exp = new ExpTracker(); this.pct = new PctTracker(this.startLevel); this.mode = null; this.votes = []; this.history = []; this.expAt = -Infinity;
    this.kind = null; this.sameKind = 0; this.pctSince = null; this.levelByHand = false;
    // Mesos come from the pickup messages. The inventory total, while it's
    // open, shows what was spent or sold, and stands in when the messages
    // can't be seen: rises wait in invHeld to be told apart.
    this.meso = new MesoTracker(); this.mesoGained = this.mesoFromFeed = this.mesoFromInv = this.mesoSold = 0;
    this.feedSeen = false; this.mesoRecent = []; this.mesoLog = []; this.invHeld = []; this.soldEvent = null; this.mesoLineAt = -Infinity;
    // Items picked up this session: name -> {name, id, type, count}
    this.loot = new Map(); this.itemsSeen = 0; this.lootLog = []; this.lootWaiting = [];
    this.mapsVisited = new Set(this.map ? [this.map.name] : []);
    this.elapsedBanked = 0; this.startedAt = this.seenAt = null;
    if (this.running) { this.startedWall = Date.now(); this.event(this.startedWall, "start", "Started a new session"); this.feed.restart(this.startedWall); }
  }
  start(now = Date.now()) {
    if (this.running) return;
    if (this.startedWall === null) { this.startedWall = now; this.event(now, "start", "Started tracking"); }
    else this.event(now, "pause", "Resumed");
    this.exp.last = null; this.exp.pending = [];
    this.meso.last = null; this.meso.pending = [];
    this.pct.last = null; this.pct.pending = []; this.pct.undo = null;
    this.running = true; this.lastOk = now; this.seeking = now;
    this.feed.restart(now);
  }
  stop(now = Date.now()) {
    if (!this.running) return;
    this.event(now, "pause", "Paused");
    this.elapsedBanked = this.elapsed(now); this.startedAt = this.seenAt = null; this.running = false;
  }

  // ----------------------------------------------------------- the clock
  // It starts with the first reading, not while the game is still being
  // looked for, and stops when nothing could be read for a while (the stream
  // closed, the game minimized): a tracker left on mustn't spoil the rates.

  /** Seconds played. */
  elapsed(now = Date.now()) {
    if (this.startedAt === null) return this.elapsedBanked;
    const end = this.mode === null ? now : Math.min(now, this.seenAt + Session.HOLD * 1000);     // (no EXP number to go by: just run)
    return this.elapsedBanked + Math.max(0, end - this.startedAt) / 1000;
  }
  /** Is the clock waiting for the game? */
  held(now = Date.now()) { return this.running && (this.startedAt === null || (this.mode !== null && now - this.seenAt > Session.HOLD * 1000)); }
  /** What the EXP number has added up to, as an amount or in %. */
  progress() { return this.mode === "pct" ? this.pct.pctGained : this.exp.gained; }
  /** Something of the game was read; sure: an EXP reading to rely on, that
   *  added `gain`. Back after the clock had stopped, the time away counts if
   *  EXP came in then at anything like the pace before. */
  seen(now, sure, gain = 0) {
    if (this.startedAt === null) { if (!sure) return; this.startedAt = now; }
    else if (this.held(now)) {
      if (!sure) return;
      const away = now - this.seenAt - Session.HOLD * 1000, el = this.elapsed(now), pace = el > 0 ? (this.progress() - gain) / el : 0;
      if (!(gain > 0 && gain / (away / 1000) >= 0.25 * pace)) this.startedAt += away;
    }
    this.seenAt = now;
  }
  /** The level, when only the % is shown: read off the level tiles, or
   *  typed in (then that's the one). */
  setLevel(level, byHand = false) {
    this.startLevel = level; this.pct.setLevel(level); this.levelByHand ||= byHand;
    if (this.levelStart === null || this.mode === "pct") this.levelStart = Math.max(1, level - this.levels);
  }
  /** Another window, or the numbers moved: look for everything again. */
  relocate() { this.hud.lose(); this.oldHud = null; this.feed.lose(); this.bag.lose(); this.seeking = Date.now(); this.nextBackup = 0; }

  // ------------------------------------------------------------- the log

  /** Something worth showing in the session log. */
  event(now, kind, text) {
    const e = { t: now, kind, text };
    this.events.push(e); if (this.events.length > 500) this.events.shift();
    return e;
  }
  currentLevel() {
    if (this.mode === "amount" && this.exp.last) return this.exp.level ?? levelFromAmount(...this.exp.last);
    return this.mode === "pct" ? this.pct.level : null;
  }
  currentPct() {
    if (this.mode === "amount" && this.exp.last) return this.exp.last[1];
    return this.mode === "pct" ? this.pct.last : null;
  }
  // (the two kinds of bar add up: the game can go from one to the other)
  gained() { const p = this.pct.gained; return p === null && this.mode !== "amount" ? null : this.exp.gained + (p || 0); }
  get lost() { return this.exp.lost + this.pct.lost; }
  get levels() { return this.exp.levels + this.pct.levels; }
  get mesos() { return this.mesoSeen || this.feedSeen ? this.mesoGained : null; }
  lootList() { return [...this.loot.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)); }
  /** The summary kept in the saved-sessions history. */
  record(now = Date.now()) {
    if (this.startedWall === null) return null;
    const g = this.gained();
    return {
      id: this.id, start: this.startedWall, end: now, played: Math.round(this.elapsed(now)),
      levelStart: this.levelStart, levelEnd: this.currentLevel(),
      pctStart: this.pctStart, pctEnd: this.currentPct(),
      exp: g === null ? null : Math.round(g),
      pctGained: this.mode === "pct" ? Math.round(this.pct.pctGained * 100) / 100 : null,
      mesos: this.mesos, mesoSpent: this.meso.spent, mesoSold: this.mesoSold,
      levelUps: this.levels, expLost: Math.round(this.lost),
      loot: this.lootList().map(e => [e.name, e.count, e.id]), maps: [...this.mapsVisited],
    };
  }
  /** Turn a tracker decision into session-log entries. */
  noteDecision(now, decision, lostBefore) {
    const lv = this.currentLevel(), pct = this.currentPct();
    if (pct === null || !ACCEPTED.has(decision)) return;
    const dec = Math.floor(pct / 10);
    if (!this.announced) {
      this.announced = true;
      this.levelStart = this.levelStart ?? lv; this.pctStart = pct;
      this.event(now, "info", lv ? `Tracking level ${lv} from ${pct.toFixed(2)}%` : `Tracking from ${pct.toFixed(2)}%`);
    } else if (decision === "undo") {
      // The last level-up or death was a misread after all.
      const i = this.events.findLastIndex(e => e.kind === "level" || e.kind === "death");
      if (i >= 0) this.events.splice(i, 1);
    } else if (decision === "level-up") {
      this.event(now, "level", lv ? `Level up! Now level ${lv}` : "Level up!");
    } else if (decision === "death") {
      const d = this.lost - lostBefore;
      this.event(now, "death", d > 0 ? `Died: lost ${fmtN(d)} EXP` : "Died");
    } else {
      if (this.lastDecile !== null && dec > this.lastDecile) this.event(now, "milestone", `Reached ${dec * 10}%${lv ? ` of level ${lv}` : ""}`);
      this.lastDecile = Math.max(this.lastDecile ?? dec, dec);
      return;
    }
    this.lastDecile = dec;
  }

  // ----------------------------------------------------------- one look

  /** The parts of a W x H picture the next look will read: the page can get
   *  them ready beforehand. */
  parts(now, W, H) {
    const sure = this.size && this.size[0] === W && this.size[1] === H, out = sure ? [this.feed.box] : [];
    if (now >= this.nextHud) out.push(this.lootOn && this.middle(W, H), ...(sure ? [this.hud.box, this.hud.levelBox, this.bag.box] : []));
    return out.filter(Boolean);
  }
  /** A thin line across the middle: enough to see the screen go dark. */
  middle(W, H) { return [2 * Math.round(0.1 * W), 2 * Math.round(0.225 * H), 2 * Math.round(0.3 * W), 2]; }

  /** Called with every picture. The pickup messages come and go quickly, so
   *  they're read every time; the rest twice a second. */
  look(now, frame) {
    if (!this.running) return;
    const { w: W, h: H } = frame, get = box => frame.get(box);
    if (this.size && (this.size[0] !== W || this.size[1] !== H)) { this.hud.lose(); this.oldHud = null; this.bag.lose(); this.seeking = now; }
    this.size = [W, H];
    this.findBar(now, get, W, H);
    if (now >= this.nextHud) {
      this.nextHud = now + 480;
      this.lookMap(now, get, W, H);
      this.lookExp(now, get, W, H);
    }
    this.lookFeed(now, get, W, H);
  }
  /** Where the bottom bar is, for finding the messages. */
  get bar() {
    if (this.hud.spot) return { spot: this.hud.spot };
    if (!this.oldHud) return null;
    const [, , w, h] = this.oldHud.tiles, a = w / (w / h > 1.3 ? 2 : 1) / h / 0.885;     // (a tile is 0.885 as wide as tall)
    return { tiles: this.oldHud.tiles, aspect: a > 0.7 && a < 1.45 ? a : 1 };
  }
  /** Look for the bottom bar until its EXP number reads, and again when it
   *  hasn't for a while. */
  findBar(now, get, W, H) {
    const found = this.hud.spot || this.oldHud, lost = now - this.lastOk > 6000;
    if (found && lost && !this.lostAnnounced) { this.lostAnnounced = true; this.seeking = now; this.event(now, "lost", "Lost sight of the EXP bar, looking for it"); }
    if (this.hud.spot && !lost) return;
    if (!found) this.status = "searching";
    // (with the backup reader at work, only now and then)
    if (this.oldHud && !lost && !this.hud.job && now < this.nextBackup) return;
    if (this.oldHud && !lost) this.nextBackup = now + 10000;
    if (this.hud.search(now, get, W, H, this.pace(now))) { this.oldHud = null; this.foundBar(now); return; }
    // Nothing for a while: try reading it the other way, whole screen.
    if (this.reader && (!found || lost) && now - this.seeking > 8000 && now >= this.nextBackup) {
      this.nextBackup = now + 5000;
      const full = get([0, 0, W, H]), old = full && findHud(full, this.reader);
      if (old) { this.oldHud = old; this.hud.lose(); this.foundBar(now); return; }
      this.selfShare = !!full && looksLikeTracker(full);
      this.miss = this.selfShare ? "The shared picture shows this tracker, not the game." : explainMiss(this.hud.sawTiles);
      this.addRow({ time: new Date(now).toISOString(), decision: "hud-not-found", note: `${W}x${H}; tiles ${JSON.stringify(this.hud.sawTiles || null)}` });
    }
  }
  /** Milliseconds to spend looking for things per picture: more at first. */
  pace(now) { return now - this.seeking < 5000 ? 25 : 10; }
  foundBar(now) {
    this.event(now, "hud", this.hadHud ? "Found the EXP bar again" : "Found the EXP bar");
    this.hadHud = true; this.lostAnnounced = false; this.miss = null; this.selfShare = false; this.status = "tracking"; this.lastOk = now;
  }
  /** Keep a reading for the readings file (not the same thing twice a second). */
  addRow(row) {
    const last = this.log.at(-1), t = Date.parse(row.time);
    if (last && t - Date.parse(last.time) < 5000 && Object.keys(row).every(k => k === "time" || row[k] === last[k])) return;
    this.log.push(row); if (this.log.length > 20000) this.log.shift();
  }

  /** Read the EXP number (twice a second). */
  lookExp(now, get, W, H) {
    let text = "", parsed = null;
    if (this.hud.spot) {
      const r = this.hud.look(get, W, H);
      if (r) {
        text = r.text;
        // The amount and % go together, or it's very clear, or the same
        // twice (a % alone, or a level beyond the table).
        const again = this.lastText === r.text && (r.fits === null ? r.lead > 10 : r.lead > 25 && r.alike > CRISP);
        if (r.fits || again || (r.exp === null && r.lead > 60)) parsed = [r.exp, r.pct];
        this.lastText = r.text;
      }
    } else if (this.oldHud) {
      const img = get(this.oldHud.exp), { rd, parsed: p } = img ? readHud(this.reader, img) : { rd: { text: "" }, parsed: null };
      text = rd.text || ""; parsed = p;
      // (a % alone has no arithmetic to check it: a doubtful one must repeat)
      if (p && p[0] === null && !rd.sure) { if (this.lastText !== `${p[1]}`) parsed = null; this.lastText = `${p[1]}`; }
    } else return;
    if (parsed) {
      if (this.lostAnnounced) this.foundBar(now);
      this.lastOk = now; this.status = "tracking";
    }
    const lostBefore = this.lost, mode = this.mode, had = this.progress(), decision = this.track(now, parsed), more = mode === this.mode ? this.progress() - had : 0;
    if (parsed) this.seen(now, ACCEPTED.has(decision), more);
    if (more > 0) this.expAt = now;
    this.noteDecision(now, decision, lostBefore);
    const lv = this.currentLevel();
    if (lv && lv !== this.toldLevel) this.onLevel(this.toldLevel = lv);
    const el = this.elapsed(now), g = this.gained();
    if (g !== null && (!this.history.length || el - this.history.at(-1)[0] >= 5)) { this.history.push([el, g]); if (this.history.length > 80) this.history.shift(); }
    const m = this.lookMeso(now, get, W, H);
    this.addRow({ time: new Date(now).toISOString(), text, exp: parsed?.[0] ?? "", pct: parsed?.[1] ?? "", decision, gained: g === null ? "" : Math.round(g),
                  mesoText: m?.text ?? "", meso: m?.value ?? "", mesoDecision: m?.decision ?? "",
                  pickups: this.feed.showing.map(o => `${o.slot}:${o.type}${o.value}`).join(" "), pickupMesos: this.mesoFromFeed });
  }
  /** Give a reading to the right tracker: the game can show the amount and
   *  the %, or only the %. */
  track(now, parsed) {
    const kind = parsed && (parsed[0] === null ? "pct" : "amount"), { spot, tile } = this.hud;
    if (kind) { this.sameKind = kind === this.kind ? this.sameKind + 1 : 1; this.kind = kind; }
    if (kind && this.mode === null) {
      // (the backup reader misses an amount now and then: the best of three)
      this.votes.push(kind);
      if (!spot && kind === "pct" && this.votes.length < 3) return "wait-mode";
      this.mode = spot || this.votes.filter(v => v === "pct").length * 2 > this.votes.length ? kind : "amount";
    } else if (kind && kind !== this.mode && spot && this.sameKind >= 4) this.changeMode(kind, parsed);
    if (this.mode === "amount") return this.exp.update(kind === "amount" ? parsed : null);
    if (this.mode !== "pct") return "unreadable";
    this.pctSince ??= now;
    // The level tiles say how much EXP a % is.
    const level = spot ? tile.level : null;
    if (level) {
      if (level !== this.pct.level && !this.levelByHand && (this.pct.last === null || !this.pct.pending.length)) this.setLevel(level);
      this.hadLevel = true;
    }
    const d = this.pct.update(parsed ? parsed[1] : null, level ?? (spot && this.hadLevel ? "soon" : null));
    if (d === "wait-drop" && this.pct.pending.length === 1) tile.again();     // (a new level?)
    return d;
  }
  /** The game now shows the amount too, or no longer: go on from there. */
  changeMode(kind, [exp, pct]) {
    if (kind === "pct") this.pct.resume(this.currentLevel() ?? this.hud.level, this.exp.last?.[1] ?? pct);
    else { const level = levelFromAmount(exp, pct, 0.0055) ?? this.pct.level; if (level) this.pct.setLevel(level); this.exp.resume([exp, pct], level); }
    this.mode = kind;
  }

  // -------------------------------------------------- the pickup messages

  lookFeed(now, get, W, H) {
    const bar = this.bar;
    // (without the bottom bar, only once that has been looked for a while)
    if (!bar && !this.feed.spot && now - this.seeking < 4000) return;
    const had = !!this.feed.spot;
    this.feed.naming = this.lootOn;
    const events = this.feed.look(now, get, W, H, bar, now - this.expAt < 1500, this.pace(now));
    if (!had && this.feed.spot) this.event(now, "hud", "Found the pickup messages");
    if (this.feed.showing.some(o => o.type === "meso")) this.mesoLineAt = now;
    if (this.feed.showing.length) this.seen(now, this.startedAt === null && !!events?.length);     // (a pickup starts the clock too)
    for (const ev of events || []) {
      if (ev.type === "meso" || ev.corrected?.type === "meso") this.addMesos(now, ev);
      if (ev.type === "item" && this.lootOn) this.lootWaiting.push({ ev, at: now });
    }
    if (this.lootWaiting.length) this.nameLoot(now);
  }
  /** The messages on screen now, as read, oldest first. */
  messages() {
    const { names, lines, showing } = this.feed;
    return [...showing].sort((a, b) => b.slot - a.slot).map(o => o.type === "item"
      ? `${names.result(lines.lines.find(l => l.slot === o.slot)?.name)?.name ?? "item"} x${o.value}` : `+${o.value} ${{ meso: "mesos", exp: "EXP", party: "party EXP" }[o.type]}`);
  }
  addMesos(now, ev) {
    const { line } = ev, before = line.mesos || 0;           // (what this line has added so far)
    let v = ev.type === "meso" ? ev.value : 0;
    // A pickup many times bigger than this session's usual ones, not read
    // the same every time, is a misread, not a jackpot: leave it out.
    const usual = this.usualMeso();
    if (v >= 1000 && usual && v > 20 * usual && (line.looks < 4 || line.agree < 0.8)) { this.event(now, "meso", `Left out an unlikely +${fmtN(v)} mesos reading`); v = 0; }
    line.mesos = v;
    if (v === before) return;
    this.feedSeen = true; this.mesoGained += v - before; this.mesoFromFeed += v - before;
    if (v && !before) { this.mesoRecent.push(v); if (this.mesoRecent.length > 25) this.mesoRecent.shift(); if (v >= 1000) this.event(now, "meso", `+${fmtN(v)} mesos`); }
    this.mesoLog.push([now, v - before]); while (now - this.mesoLog[0][0] > 60000) this.mesoLog.shift();
  }
  /** The usual meso pickup this session (once there have been a few). */
  usualMeso() { const r = [...this.mesoRecent].sort((p, q) => p - q); return r.length >= 5 ? r[r.length >> 1] : null; }
  /** Can the messages be relied on? Not while EXP comes in but no message
   *  shows (covered by a window, or turned off in the game). */
  feedWorks() { return !!this.feed.spot && this.expAt - this.feed.seenAt < 5000; }

  /** Name the items picked up, and count the ones that are sure. */
  nameLoot(now) {
    const { names } = this.feed;
    this.lootWaiting = this.lootWaiting.filter(({ ev, at }) => {
      if (!names.ready && now - at < 15000) return true;     // (the item list is still loading)
      const { line, value, doubt } = ev, r = names.result(line.name);
      let name = r?.name, item = r?.item, verdict = !r ? "not readable" : !r.sure ? "not sure" : "counted";
      if (verdict === "counted") {
        if (!item) {                         // not on the list: a new item, by the name it shows
          const known = names.ready && names.closest(r.shown, line.kind);
          if (known) ({ name, item } = known); else { name = names.learn(r, line.kind); verdict = "counted (new name)"; }
        }
        const e = this.loot.get(name) || { name, id: item?.id ?? null, type: line.kind, count: 0 };
        e.count += value; e.id ??= item?.id ?? null; this.loot.set(name, e); this.itemsSeen += value;
        if (doubt) this.event(now, "item", `Read ${name} x${doubt}: odd for one pickup and not clear, counted as 1`);
      }
      this.lootLog.push({ time: new Date(now).toISOString(), born: new Date(line.born).toISOString(), verdict, name: name ?? "", count: value, countDoubt: doubt ?? "",
                          second: r?.second ?? "", share: r ? +r.share.toFixed(2) : "", lead: r ? Math.round(r.lead) : "", looks: r?.looks ?? 0, pic: line.pic || "" });
      if (this.lootLog.length > Session.LOOT_LOG) this.lootLog.shift();
      return false;
    });
  }
  /** A new item's name was read better: move its count over. */
  renameLoot(was, now) {
    const e = this.loot.get(was), t = this.loot.get(now);
    if (!e) return;
    this.loot.delete(was);
    if (t) t.count += e.count; else this.loot.set(now, { ...e, name: now });
  }

  // -------------------------------------------------- the inventory total

  /** The meso total, if the Item Inventory window is open. */
  lookMeso(now, get, W, H) {
    this.settleInv(now);
    const { bag } = this, { spot } = this.hud;     // (the bottom bar gives the scale)
    if (spot && (!bag.box || now - this.mesoOk > 4000) && now - this.mesoSearch > (this.mesoSeen ? 4000 : 6000)) {
      this.mesoSearch = now;                 // (a search of the whole picture: only now and then)
      const full = get([0, 0, W, H]);
      if (full && bag.find(full, spot)) this.mesoOk = now;
    }
    const r = bag.look(get);
    if (!r) return null;                     // (closed, or something in front of it)
    const { text, value, sure } = r;
    if (value !== null) {
      // Back after being hidden while pickups came in: those are counted
      // already, so start again from the new total.
      if (now - this.mesoReadAt > 3000 && this.mesoFromFeed !== this.feedAtRead) { this.meso.last = null; this.meso.pending = []; }
      this.mesoOk = this.mesoReadAt = now; this.feedAtRead = this.mesoFromFeed; this.mesoSeen = true;
    }
    const { gained, spent } = this.meso, decision = this.meso.update(value, sure);
    if (decision === "spent") this.event(now, "meso", `Spent ${fmtN(this.meso.spent - spent)} mesos`);
    if (decision === "jump-ignored") this.event(now, "meso", `Left out a jump to ${fmtN(value)} mesos (the total before was misread); counting from here`);
    if (this.meso.gained > gained) this.invHeld.push({ at: now, d: this.meso.gained - gained });
    this.settleInv(now);
    return { text, value: value ?? "", decision };
  }
  /** A rise of the inventory total with a pickup message around then is that
   *  pickup, counted already. With none, it's a sale or a trade, not
   *  earnings. While the messages can't be seen, every rise counts. */
  settleInv(now) {
    const keep = [];
    for (const h of this.invHeld) {
      if (now - h.at < Session.INV_WAIT) { keep.push(h); continue; }
      if (!this.feedWorks()) {
        this.mesoGained += h.d; this.mesoFromInv += h.d;
        if (h.d >= 1000) this.event(h.at, "meso", `+${fmtN(h.d)} mesos`);
        continue;
      }
      if (this.mesoLineAt >= h.at - Session.INV_BEFORE) {
        // (a rise far beyond the pickups seen then: the total was misread before)
        const seen = this.mesoLog.reduce((a, [t, v]) => a + (t >= h.at - Session.INV_BEFORE ? v : 0), 0);
        if (h.d > 3000 && h.d > 10 * (seen + 100)) this.event(h.at, "meso", `Left out +${fmtN(h.d)} mesos: far more than the pickups seen then (+${fmtN(seen)}); the total was misread before`);
        continue;
      }
      this.mesoSold += h.d;
      // One log line per spell of selling, kept up to date.
      if (this.soldEvent && this.events.at(-1) === this.soldEvent && h.at - this.soldEvent.t < 60000) this.soldEvent.amount += h.d;
      else { this.soldEvent = this.event(h.at, "meso", ""); this.soldEvent.amount = h.d; }
      this.soldEvent.text = `Left out +${fmtN(this.soldEvent.amount)} mesos with no pickup message (selling to a shop or a trade)`;
    }
    this.invHeld = keep;
  }

  // -------------------------------------------------------------- the map

  /** Read the map's name once; again after the screen went dark (changing
   *  maps does that). */
  lookMap(now, get, W, H) {
    if (!this.lootOn) return;
    const mid = get(this.middle(W, H));
    if (!mid) return;
    let most = 0;
    for (let i = 0; i < mid.data.length; i += 28) most = Math.max(most, mid.data[i], mid.data[i + 1], mid.data[i + 2]);
    if (most < 28 || now < this.feed.lines.blackUntil) { this.mapDark = true; return; }
    if (this.mapDark) { this.mapDark = false; this.mapStale = true; this.mapTries = 0; this.mapNext = now + 1200; }     // (the fade is over)
    if (!this.mapStale || !this.maps.ready || now < this.mapNext) return;
    const full = get([0, 0, W, Math.round(0.7 * H)]), mm = full && findMinimap(full), looks = mm && minimapTitle(full, mm), r = looks && this.maps.identify(looks);
    if (r && r.cost < MapMatcher.COST_MAX) {
      this.mapStale = false;
      const changed = this.map?.name !== r.name || this.map?.street !== r.street;
      this.map = r; this.mapsVisited.add(r.name);
      if (changed) this.event(now, "map", `On ${r.name}`);
    } else {
      // no minimap in view (or unreadable): try a few more times, then rarely
      this.mapNext = now + (++this.mapTries < 4 ? 3000 : 30000);
    }
  }

  // ---------------------------------------------------------- the numbers

  /** EXP, % and mesos per hour at elapsed time `el` (seconds). */
  computeRates(el, g) {
    if (el < Session.RATE_START) return { expHr: null, nowHr: null, pctHr: null, mesoHr: null };
    const hrs = el / 3600;
    let nowHr = null;                        // recent pace: the last 5 minutes (or all of it, if shorter)
    if (g !== null && this.history.length && el >= 2 * Session.RATE_START) {
      const old = this.history.find(h => el - h[0] <= 300);
      if (old && el - old[0] >= Session.RATE_START) nowHr = (g - old[1]) / ((el - old[0]) / 3600);
    }
    return { expHr: g !== null ? g / hrs : null, nowHr, pctHr: this.mode === "pct" ? this.pct.pctGained / hrs : null, mesoHr: this.mesos !== null ? this.mesos / hrs : null };
  }
  snapshot(now = Date.now()) {
    const el = this.elapsed(now), g = this.gained();
    // Per-hour rates start after 15 seconds, then update once a second.
    const step = el < Session.RATE_START ? -1 : Math.floor(el);
    if (this.rates?.step !== step || this.rates.reset !== this.resetCount) this.rates = { step, reset: this.resetCount, ...this.computeRates(el, g) };
    const { expHr, nowHr, pctHr, mesoHr } = this.rates, level = this.currentLevel(), pct = this.currentPct();
    let eta = null;
    const req = level ? expToNext(level) : null, rate = nowHr || expHr;
    if (req && pct !== null && rate > 0) eta = (100 - pct) / 100 * req / rate * 3600;
    else if (pct !== null && pctHr > 0) eta = (100 - pct) / pctHr * 3600;
    return {
      running: !!this.running, status: this.status, elapsed: el, held: this.held(now), mode: this.mode, stale: this.running && now - this.lastOk > Session.HOLD * 1000,
      exp: g, expHr, nowHr, pctHr, level, pct, eta, needsLevel: this.mode === "pct" && !this.pct.startLevel && now - this.pctSince > 8000, levels: this.levels, lost: this.lost,
      mesos: this.mesos, mesoHr, mesoTotal: this.meso.last, mesoSpent: this.meso.spent, mesoSold: this.mesoSold,
      mesoVisible: !!this.bag.box && now - this.mesoReadAt < 6000, feedActive: !!this.feed.spot && now - this.feed.seenAt < 60000,
      loot: this.lootList(), itemsSeen: this.itemsSeen, map: this.map ? this.map.name : null,
    };
  }
}
