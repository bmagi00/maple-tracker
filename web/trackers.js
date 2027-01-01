// What the readings add up to: EXP, levels, deaths and mesos. A reading that
// doesn't fit with the ones before it has to repeat before it's believed.

// ------------------------------------------------------------- EXP table

/** EXP needed to finish `level` (MeowDB's MapleStory Classic formulas).
 *  Levels 1-49 match live Classic play; 50-89 follow the historical curve. */
export function expToNext(level) {
  if (!Number.isInteger(level) || level < 1 || level > 89) return null;
  if (level <= 5) return (Math.floor(level * level / 2) + 15) * level;
  if (level <= 50) { const q = Math.floor(level * level / 3); return (q + 19) * q; }
  let v = expToNext(50);
  for (let l = 51; l <= level; l++) v = Math.floor(v * 10548 / 10000);
  return v;
}
/** The single level whose requirement matches this amount and %. */
export function levelFromAmount(exp, pct, slack = 0.011) {
  let hit = null;
  for (let l = 1; l < 90; l++) {
    const req = expToNext(l);
    if (exp >= req || Math.abs(exp / req * 100 - pct) > slack) continue;
    if (hit !== null) return null;
    hit = l;
  }
  return hit;
}
const NEAR = 0.0055;                         // (the % is rounded to two decimals)
/** Do an EXP amount and the % beside it go together at some level? null:
 *  they'd be of a level beyond the table. */
export function goTogether(exp, pct) {
  if (!(pct < 100)) return false;
  for (let l = 1; l < 90; l++) { const req = expToNext(l); if (exp < req && Math.abs(exp / req * 100 - pct) <= NEAR) return true; }
  return exp > expToNext(89) * pct / 100 ? null : false;
}

// ------------------------------------------------------------------- EXP

/** Readings the trackers went along with. */
export const ACCEPTED = new Set(["gain", "same", "gain-confirmed", "jump-confirmed", "baseline", "level-up", "death", "undo", "fix"]);

/** HUD shows the amount: 152,225 [7.00%]. EXP and % must agree on the
 *  level total; drops and level-ups must repeat; misread events are undone. */
export class ExpTracker {
  constructor() {
    this.CONFIRM = 3; this.REBASELINE = 20;
    this.last = null; this.pending = []; this.rejects = 0;
    this.gained = 0; this.lost = 0; this.levels = 0; this.undo = null;
    this.level = null;                       // worked out once, then +1 per level-up
    // The level's total: from the table (exact), or, for levels it doesn't
    // have, worked out from the largest % seen.
    this.req = null; this.reqPct = null; this.exact = false;
  }
  static req(exp, pct) { return pct >= 0.5 ? exp / (pct / 100) : null; }
  /** Do an amount and % belong to a level with this total? null: can't tell. */
  static fits(exp, pct, req, reqPct) {
    if (req === null) return null;
    if (reqPct === null) return exp <= req && Math.abs(exp / req * 100 - pct) <= NEAR;
    const r = ExpTracker.req(exp, pct);
    return r === null ? null : Math.abs(r - req) / req <= 0.006 / pct + 0.006 / reqPct + 0.0003;
  }
  fits(exp, pct) { return ExpTracker.fits(exp, pct, this.req, this.exact ? null : this.reqPct); }
  /** The level up from this one (1, 2, 3) an amount and % belong to, or 0. */
  up(exp, pct) {
    if (this.level !== null && expToNext(this.level + 1)) {
      for (let k = 1; k <= 3; k++) if (ExpTracker.fits(exp, pct, expToNext(this.level + k), null)) return k;
      if (this.exact) return 0;
    }
    const r = ExpTracker.req(exp, pct), ratio = r && this.req ? r / this.req : null;
    return ratio !== null ? (ratio > 1.005 && ratio <= 3.5 ? 1 : 0) : this.last[1] >= 70 ? 1 : 0;
  }
  snap() { return ["last", "req", "reqPct", "exact", "gained", "lost", "levels", "level"].map(k => [k, this[k]]); }
  /** Go on from here: only the % was shown until now. */
  resume(r, level) { this.level = level; this.req = this.reqPct = this.undo = null; this.exact = false; this.pending = []; this.rejects = 0; this.setLast(r, true); }
  setLast(r, newLevel = false) {
    const [exp, pct] = this.last = r, q = ExpTracker.req(exp, pct);
    if (this.level === null) this.level = levelFromAmount(exp, pct, NEAR);
    const total = this.level !== null ? expToNext(this.level) : null;
    if (total && ExpTracker.fits(exp, pct, total, null)) { this.req = total; this.exact = true; return; }
    if (newLevel || this.exact) { this.req = q; this.reqPct = q ? pct : null; this.exact = false; }
    else if (q && (this.req === null || pct > (this.reqPct || 0))) { this.req = q; this.reqPct = pct; }
  }
  /** Two readings in a row that could be the same run of play? */
  static agree(a, b) {
    return b[0] >= a[0] && b[1] >= a[1] - 0.011 && ExpTracker.fits(b[0], b[1], ExpTracker.req(...a), a[1]) !== false;
  }
  tryUndo([exp, pct]) {
    if (!this.undo) return false;
    const was = Object.fromEntries(this.undo);
    if (!was.last || exp < was.last[0] || pct < was.last[1] - 0.011 || !ExpTracker.fits(exp, pct, was.req, was.exact ? null : was.reqPct)) return false;
    if (this.fits(exp, pct)) return false;   // (it fits just as well as things are)
    Object.assign(this, was); this.undo = null; this.pending = [];
    return true;
  }
  update(r) {
    if (!r) return "unreadable";
    const undone = this.tryUndo(r), [exp, pct] = r;
    if (!this.last) return this.pend(r, "start", 2);
    const [oe, op] = this.last, fit = this.fits(exp, pct);
    if (exp >= oe && pct >= op - 0.011) {
      if (fit) {
        this.pending = []; this.rejects = 0; this.gained += exp - oe; this.setLast(r);
        if (exp > oe) this.undo = null;
        return undone ? "undo" : exp > oe ? "gain" : "same";
      }
      return fit === false ? this.reject() : this.pend(r, "unverified");
    }
    return fit === false && !this.up(exp, pct) ? this.reject() : this.pend(r, "drop");
  }
  reject() {
    this.pending = []; this.rejects++;
    if (this.rejects < this.REBASELINE) return "rejected";
    this.undo = this.undo || this.snap();
    this.last = this.req = this.reqPct = this.level = null; this.exact = false; this.rejects = 0;
    return "rebaseline";
  }
  pend(r, why, need = this.CONFIRM) {
    if (this.pending.length && ExpTracker.agree(this.pending.at(-1), r)) this.pending.push(r); else this.pending = [r];
    return this.pending.length < need ? `wait-${why}` : this.resolve();
  }
  resolve() {
    const first = this.pending[0], latest = this.pending.at(-1);
    this.pending = []; this.rejects = 0;
    if (!this.last) { this.setLast(latest, true); return "baseline"; }
    const [oe, op] = this.last, [le, lp] = latest;
    if (le >= oe && lp >= op - 0.011) { this.gained += le - oe; this.setLast(latest); return "gain-confirmed"; }
    const fit = this.fits(le, lp), up = this.up(le, lp);
    if (up && (fit !== true || op - lp > 30)) {
      this.undo = this.snap();
      if (this.req) this.gained += Math.max(0, this.req - oe);
      for (let k = 1; k < up; k++) this.gained += expToNext(this.level + k) || 0;
      this.gained += le; this.levels += up;
      if (this.level !== null) this.level += up;
      this.exact = false; this.setLast(latest, true);
      return "level-up";
    }
    if (fit === false) return "rejected-pattern";
    // Dying costs a good part of a level. A little less than before: the
    // reading before was a little off.
    if (this.req && oe - first[0] < 0.003 * this.req) { this.gained = Math.max(0, this.gained - (oe - le)); this.setLast(latest); return "fix"; }
    this.undo = this.snap(); this.lost += Math.max(0, oe - first[0]);
    this.gained += le - first[0]; this.setLast(latest);
    return "death";
  }
}

/** HUD shows only the %: [65.99%]. EXP = % x the level's requirement.
 *  There's no amount to check a reading against, so only small steps up are
 *  believed at once. */
export class PctTracker {
  static STEP = 0.3;                         // a step up taken at once; a step back this small is a misread put right
  static NEAR = 2;                           // readings this close (in order) are the same run of play
  constructor(startLevel = null) {
    this.CONFIRM = 3;
    this.startLevel = startLevel; this.offset = 0; this.pctBy = {}; this.lostBy = {}; this.levels = 0;
    this.last = null; this.pending = []; this.undo = null; this.sinceEvent = 0;
  }
  get level() { return this.startLevel ? this.startLevel + this.offset : null; }
  expOf(table) {
    if (!this.startLevel) return null;
    let t = 0;
    for (const [off, p] of Object.entries(table)) {
      const req = expToNext(this.startLevel + Number(off));
      if (req === null) return null;
      t += p / 100 * req;
    }
    return t;
  }
  get gained() { return this.expOf(this.pctBy); }
  get lost() { return this.expOf(this.lostBy) || 0; }
  get pctGained() { return Object.values(this.pctBy).reduce((a, b) => a + b, 0); }
  setLevel(level) { this.startLevel = Math.max(1, level - this.offset); }
  /** Go on from here: the amount was shown until now. */
  resume(level, pct) {
    if (level) { if (this.startLevel && this.pctGained) this.offset = level - this.startLevel; else this.setLevel(level); }
    this.last = pct; this.pending = []; this.undo = null;
  }
  add(p, table = this.pctBy, off = this.offset) { table[off] = (table[off] || 0) + p; }
  snap() { return [this.last, this.offset, { ...this.pctBy }, { ...this.lostBy }, this.levels]; }
  tryUndo(p) {
    if (!this.undo) return false;
    const old = this.undo[0];
    if (old === null || !(p - old >= -0.011 && p - old <= PctTracker.NEAR)) return false;
    [this.last, this.offset, this.pctBy, this.lostBy, this.levels] = this.undo;
    this.undo = null; this.pending = []; return true;
  }
  /** level: the one on the level tiles, if it can be read; "soon": it's
   *  being read, and worth waiting for. */
  update(p, level = null) {
    if (p === null || p === undefined) return "unreadable";
    const undone = this.tryUndo(p);
    if (this.last === null) return this.pend(p, "start", level);
    const d = p - this.last;
    if (d >= -0.011 && d <= PctTracker.STEP) {
      this.pending = [];
      if (d > 0) {
        this.add(d); this.last = p; this.sinceEvent += d;
        if (this.sinceEvent >= 0.3) this.undo = null;
      }
      return undone ? "undo" : d > 0 ? "gain" : "same";
    }
    return this.pend(p, d > 0 ? "jump" : "drop", level);
  }
  pend(p, why, level) {
    const prev = this.pending.at(-1);
    if (this.pending.length && p - prev >= -0.011 && p - prev <= PctTracker.NEAR) this.pending.push(p);
    else this.pending = [p];
    if (this.pending.length < this.CONFIRM || (level === "soon" && this.pending.length < 8)) return `wait-${why}`;
    return this.resolve(level > 0 ? level : null);
  }
  resolve(level) {
    const first = this.pending[0], latest = this.pending.at(-1), old = this.last;
    this.pending = [];
    if (old === null) { this.last = latest; return "baseline"; }
    const up = level && this.level ? level - this.level : old - latest > 30 && latest < 50 ? 1 : 0;
    if (up <= 0 && latest < old && old - first <= PctTracker.STEP) { this.add(latest - old); this.last = latest; return "fix"; }
    this.undo = this.snap(); this.sinceEvent = 0;
    if (up > 0 && up <= 5) {
      this.add(100 - old);
      for (let k = 1; k < up; k++) this.add(100, this.pctBy, this.offset + k);
      this.offset += up; this.levels += up; this.add(latest); this.last = latest;
      return "level-up";
    }
    if (latest >= old) { this.add(latest - old); this.last = latest; return "jump-confirmed"; }
    this.add(old - first, this.lostBy); this.add(latest - first); this.last = latest;
    return "death";
  }
}
// ----------------------------------------------------------------- mesos

/** Meso total from the inventory window. Increases count as gained;
 *  drops (buying, repairs) are spending and don't count against you.
 *  Big jumps must repeat; a doubtful reading must repeat. */
export class MesoTracker {
  constructor() {
    this.CONFIRM = 2; this.BIG = 100000;
    this.last = null; this.pending = []; this.gained = 0; this.spent = 0;
  }
  update(v, sure = true) {
    if (v === null || v === undefined) return "unreadable";
    if (this.last === null) return this.pend(v, "start");
    const d = v - this.last;
    if (d === 0) { this.pending = []; return "same"; }
    if (d > 0 && d <= this.BIG && sure) { this.gained += d; this.last = v; this.pending = []; return "gain"; }
    return this.pend(v, d > 0 ? "jump" : "drop");
  }
  pend(v, why) {
    // A total that reads as just the start of the last one ("94" after
    // "94 236") has its end hidden (by a window, the mouse): never spending.
    if (why === "drop" && String(this.last).startsWith(String(v))) { this.pending = []; return "wait-drop"; }
    if (this.pending.length && this.pending[this.pending.length - 1] === v) this.pending.push(v);
    else this.pending = [v];
    // A total that suddenly has 2+ fewer (or more) digits is almost always
    // a misread (part of the number hidden or blurred): it must hold for a
    // good while before it's believed.
    const odd = this.last !== null && Math.abs(String(v).length - String(this.last).length) >= 2;
    if (this.pending.length < (odd ? 12 : this.CONFIRM)) return `wait-${why}`;
    this.pending = [];
    if (this.last === null) { this.last = v; return "baseline"; }
    const d = v - this.last;
    // A huge jump that holds is a total misread before (a digit hidden):
    // start again from the new total rather than count it.
    if (d > this.BIG) { this.last = v; return "jump-ignored"; }
    if (d > 0) this.gained += d; else this.spent -= d;
    this.last = v;
    return d > 0 ? "gain-confirmed" : "spent";
  }
}
