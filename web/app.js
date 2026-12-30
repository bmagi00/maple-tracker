// Maple Tracker - the page. Captures a shared window (or a video file),
// hands its pictures to the engine, and shows the numbers.
import { DigitReader, Session, LOOT_TYPES, expToNext } from "./engine.js?v=__VERSION__";
import { SEEDS } from "./seeds.js?v=__VERSION__";
import { MESO_SEEDS } from "./seeds-meso.js?v=__VERSION__";

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: fine */ } },
};
/** Set an element's text, if it's different (setting it anyway makes the
 *  browser lay it out again). */
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
/** The same, the first part in bold. */
const putStrong = (el, strong, rest) => {
  if (el.textContent === strong + rest) return;
  el.replaceChildren(...(strong ? [Object.assign(document.createElement("strong"), { textContent: strong })] : []), rest);
};
const fmt = n => n === null || n === undefined || Number.isNaN(n) ? "–" : Math.round(n).toLocaleString();
const hms = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

// ---------------------------------------------------------------- engine
const mesoSeeds = {};
for (const src of [MESO_SEEDS, SEEDS]) for (const [c, v] of Object.entries(src)) (mesoSeeds[c] ||= []).push(...v);
const session = new Session(new DigitReader(SEEDS), {
  level: store.get("mt.level", null),
  onLevel: lv => store.set("mt.level", lv),
  mesoReader: new DigitReader(mesoSeeds),
});

// ------------------------------------------------------------ item names
// Item names and icons for MapleStory Classic (MCW/1) come from
// maplestory.io, fetched by your browser and kept for a week.
const ITEMS_KEY = "mt.items.v1", ITEMS_URL = "https://maplestory.io/api/MCW/1/item";
const iconUrl = id => `https://maplestory.io/api/MCW/1/item/${id}/icon`;
// Items new in a game patch that maplestory.io's list doesn't have yet
// (their names as the game shows them, by kind). Once the list has an item,
// its entry there (with the icon) is used instead. An item that's on neither
// goes by the name its message shows.
const EXTRA_ITEMS = [
  // Thanksgiving event, November 2026 patch
  ["Pumpkin Piece", "Etc"], ["Pie Flour", "Etc"], ["Turkey Egg", "Use"], ["Milk Jug", "Etc"],
  ["Pumpkin Pie", "Use"], ["Roasted Turkey", "Use"], ["Cranberry Sauce", "Use"],
  // quest item ("No Questions Asked")
  ["Alston's Ledger Page", "Etc"],
  // Maplemas and the new regions, December 2026 patch
  ["Overdue Storybook", "Etc"], ["Faded Spell Scroll", "Etc"], ["Codex Page", "Etc"], ["Sea Lark Recipe Card", "Etc"],
  ["K&B Chowder Sample", "Etc"], ["Rael's Spice Note", "Etc"], ["Chef's Letter", "Etc"], ["Life-Touched Kindling", "Etc"],
  ["Shane's Stew Recipe", "Etc"], ["Estelle's Spicy Mushroom Sauce", "Etc"], ["Worn Leather Bracer", "Etc"], ["Kirdan's Unsent Letter", "Etc"],
  ["Crested Leather Bracer", "Etc"], ["Parade Invitation", "Etc"], ["Natalie's Spare Glasses", "Etc"], ["Jenny's Storage Ticket", "Etc"],
  ["Blackened Bluebell", "Etc"], ["Glowing Pollen", "Etc"], ["Tamed Rudolph", "Etc"], ["Torr's Antlers", "Etc"],
  ["Delicious Snowball", "Etc"], ["Magic Christmas Socks", "Etc"], ["Cliff's Gift Box", "Etc"], ["Red-Nose Gift Box", "Etc"],
  ["Blessing of the Shining Flower", "Use"], ["Hot Chocolate", "Use"], ["Christmas Candy", "Use"], ["Gingerbread Man Cookie", "Use"],
  ["Gingerbread Woman Cookie", "Use"], ["Maplemas Ham", "Use"], ["Snow Cake Piece", "Use"], ["Hot Coffee", "Use"],
  ["Amazing Hot Chocolate", "Use"], ["Roasted Chestnut", "Use"], ["Roasted Sweet Potato", "Use"], ["Alaskan Ice Candy", "Use"],
  ["Happy New Year! Buff", "Use"], ["Snowman Transformation", "Use"], ["Cliff's Magic Cane", "Use"], ["Winter Box", "Use"],
  ["Maplemas Furniture Box", "Use"], ["Maple Claws' Gift Box", "Use"], ["Mysterious Love Letter", "Use"], ["Small Firework", "Use"],
  ["Big Firework", "Use"], ["Green Christmas Recharger Chair Exchange Coupon", "Use"], ["Red Christmas Recharger Chair Exchange Coupon", "Use"],
  ["Christmas Tree Exchange Coupon", "Use"], ["Snowman Exchange Coupon", "Use"],
  ["Blossom Antennae", "Equip"], ["Moonlight Antennae", "Equip"], ["Sprout Antennae", "Equip"], ["Moss Antennae", "Equip"],
  ["Rudolph's Horn", "Equip"], ["Firefly Earrings", "Equip"], ["Manhole Cover", "Equip"], ["Kaiser", "Equip"], ["Iron Truncheon", "Equip"],
  ["Bardiche", "Equip"], ["Spiked Mace", "Equip"], ["Heavenpiercer", "Equip"], ["Ascetic Path", "Equip"],
  ["Sky Snowboard", "Equip"], ["Aqua Snowboard", "Equip"], ["Silver Snowboard", "Equip"],
];
function useItems(list) {
  const items = list.map(([id, name, t]) => ({ id, name, type: LOOT_TYPES[t] })), have = new Set(items.map(it => it.name));
  for (const [name, type] of EXTRA_ITEMS) if (!have.has(name)) items.push({ id: null, name, type });
  session.feed.names.setItems(items);
}
async function loadItems() {
  const cached = store.get(ITEMS_KEY, null);
  if (cached) useItems(cached.list);
  // checked again twice a day: game patches add items (and the list
  // on maplestory.io catches up with them)
  if (cached && Date.now() - cached.at < 12 * 36e5) return;
  try {
    const res = await fetch(ITEMS_URL);
    if (!res.ok) throw new Error(res.status);
    const list = [];
    for (const it of await res.json()) {
      const t = LOOT_TYPES.indexOf(it.typeInfo?.overallCategory), sub = it.typeInfo?.subCategory;
      // things that can drop: no cash-shop items, hair or faces
      if (t < 0 || it.isCash || sub === "Hair" || sub === "Face" || !it.name?.trim()) continue;
      list.push([it.id, it.name.trim(), t]);
    }
    store.set(ITEMS_KEY, { at: Date.now(), list });
    useItems(list);
  } catch { /* offline or blocked: items go by the names their messages show */ }
}

// Map names (street and map) for reading the minimap.
const MAPS_KEY = "mt.maps.v1", MAPS_URL = "https://maplestory.io/api/MCW/1/map";
function useMaps(list) { session.maps.setMaps(list.map(([id, street, name]) => ({ id, street, name }))); }
async function loadMaps() {
  const cached = store.get(MAPS_KEY, null);
  if (cached) useMaps(cached.list);
  if (cached && Date.now() - cached.at < 12 * 36e5) return;
  try {
    const res = await fetch(MAPS_URL);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json(), list = [];
    for (const m of Array.isArray(data) ? data : data.items || data.maps || []) {
      const name = (m.name ?? m.mapName ?? "").trim(), street = (m.streetName ?? m.street ?? "").trim();
      if (name) list.push([m.id ?? m.mapId ?? null, street, name]);
    }
    if (!list.length) throw new Error("no maps");
    store.set(MAPS_KEY, { at: Date.now(), list });
    useMaps(list);
  } catch { /* offline or blocked: the map stays unknown */ }
}
// (kept by earlier versions, not needed any more)
for (const k of ["mt.mapLoot", "mt.learned.hud", "mt.learned.meso"]) try { localStorage.removeItem(k); } catch { /* fine */ }

// -------------------------------------------------------- saved sessions
// The session going on is saved by itself every 15 seconds, so little is lost
// if the tab closes; it joins the others when it's paused or over, or the
// next time the page opens.
const SESS_KEY = "mt.sessions", NOW_KEY = "mt.session.now";
const joined = (list, r) => (r ? [r, ...list.filter(s => s.id !== r.id)].sort((a, b) => b.start - a.start).slice(0, 500) : list);
const left = store.get(NOW_KEY, null);         // (one the last page couldn't finish)
let saved = joined(store.get(SESS_KEY, []), left);
if (left) { store.set(SESS_KEY, saved); store.set(NOW_KEY, null); }
let lastSessionSave = 0;
/** Save the current session. */
function saveCurrent({ done = true } = {}) {
  const r = session.record();
  lastSessionSave = Date.now();
  if (!r || r.played < 30) return;
  store.set(NOW_KEY, r);
  if (!done) return;
  saved = joined(store.get(SESS_KEY, saved), r);     // (another tab may have added some)
  store.set(SESS_KEY, saved); store.set(NOW_KEY, null);
  renderSessions();
}
addEventListener("pagehide", () => saveCurrent());

// ------------------------------------------------------- loot on or off
// Off for someone's first session (less to take in, less work for the
// computer); on from their second, unless they've chosen.
const LOOT_ON_KEY = "mt.loot.on";
let lootLoaded = false;
function applyLoot() {
  const pref = store.get(LOOT_ON_KEY, null);
  const on = session.lootOn = pref !== null ? !!pref : saved.some(s => s.id !== session.id);
  $("loot-on").checked = on;
  $("loot").classList.toggle("off", !on);
  $("loot-off").hidden = on;
  if (on && !lootLoaded) { lootLoaded = true; loadItems(); loadMaps(); }   // (the item list is only fetched when wanted)
}
$("loot-on").onchange = e => { store.set(LOOT_ON_KEY, e.target.checked); applyLoot(); };
applyLoot();
document.addEventListener("visibilitychange", () => { if (document.hidden) saveCurrent({ done: false }); });

const compact = n => {
  if (n === null || n === undefined) return "–";
  const a = Math.abs(n);
  if (a < 1000) return String(Math.round(n));
  if (a < 1e6) return `${(n / 1e3).toFixed(a < 1e4 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(a < 1e7 ? 2 : 1)}M`;
};
const playedText = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : m ? `${m}m` : `${s}s`; };
const dayText = t => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const levelText = s => !s.levelStart && !s.levelEnd ? "–"
  : s.levelEnd && s.levelStart && s.levelEnd !== s.levelStart ? `${s.levelStart} → ${s.levelEnd}` : String(s.levelEnd || s.levelStart);

/** One session as a row of the table. */
function sessionRow(s, best) {
  const tr = document.createElement("tr");
  if (s.current) tr.className = "current";
  const hrs = s.played / 3600;
  const expTxt = s.exp !== null ? `+${compact(s.exp)}` : s.pctGained !== null ? `+${s.pctGained}%` : "–";
  const cells = [
    [dayText(s.start), ""], [playedText(s.played), ""], [levelText(s), ""],
    [expTxt, "num exp-cell"], [s.exp !== null && hrs > 0 ? compact(s.exp / hrs) : "–", "num"],
    [s.mesos !== null ? `+${compact(s.mesos)}` : "–", "num meso-cell"],
    [s.mesos !== null && hrs > 0 ? compact(s.mesos / hrs) : "–", "num"],
    [s.loot?.length ? String(s.loot.reduce((a, e) => a + e[1], 0)) : "–", "num"],
  ];
  for (const [text, cls] of cells) { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; tr.append(td); }
  if (s.loot?.length) tr.children[7].title = s.loot.slice(0, 12).map(([name, n]) => `${n} × ${name}`).join("\n");
  const tag = (td, cls, text) => td.append(Object.assign(document.createElement("span"), { className: `tag ${cls}`, textContent: text }));
  if (s.current) tag(tr.children[0], "now", "Now");
  if (best && s.id === best) tag(tr.children[4], "best", "Best");
  const td = document.createElement("td");
  if (!s.current) {
    const del = Object.assign(document.createElement("button"), { className: "del", type: "button", textContent: "✕", title: "Delete this session" });
    del.setAttribute("aria-label", `Delete the session from ${dayText(s.start)}`);
    del.onclick = () => { saved = saved.filter(x => x.id !== s.id); store.set(SESS_KEY, saved); renderSessions(); };
    td.append(del);
  }
  tr.append(td);
  return tr;
}
/** The rows of the table: the session going on, then the saved ones. */
function sessionRows() {
  const cur = session.record();
  return [...(cur && cur.played >= 30 ? [{ ...cur, current: true }] : []), ...saved.filter(s => !cur || s.id !== cur.id)];
}
function bestOf(rows) {
  // best EXP/hr among sessions long enough for the rate to mean something
  const rated = rows.filter(s => s.exp !== null && s.played >= 300);
  return rated.length > 1 ? rated.reduce((b, s) => s.exp / s.played > b.exp / b.played ? s : b).id : null;
}
let sessionsDrawn = null;
function renderSessions() {
  const rows = sessionRows(), best = bestOf(rows);
  $("sessions-body").replaceChildren(...rows.map(s => sessionRow(s, best)));
  $("sessions-table").hidden = !rows.length;
  $("sessions-empty").hidden = !!rows.length;
  sessionsDrawn = { best, now: !!rows[0]?.current };
  renderTotals(rows);
}
function renderTotals(rows) {
  const sum = k => rows.reduce((a, s) => a + (s[k] || 0), 0);
  put($("totals"), rows.length ? `${rows.length} session${rows.length > 1 ? "s" : ""}, ${playedText(sum("played"))} played, ${compact(sum("exp"))} EXP, ${compact(sum("mesos"))} mesos` : "");
}
/** Keep the row of the session going on up to date (the others don't change). */
function refreshSessions() {
  const rows = sessionRows(), best = bestOf(rows);
  if (!sessionsDrawn || best !== sessionsDrawn.best || !!rows[0]?.current !== sessionsDrawn.now) { renderSessions(); return; }
  if (!sessionsDrawn.now) return;
  $("sessions-body").firstChild.replaceWith(sessionRow(rows[0], best));
  renderTotals(rows);
}

// cumulative EXP and mesos over the session, for the small charts under the rates
const trail = { id: null, pts: [], step: 5, lastT: -Infinity, drawn: -1 };
function sampleTrail(s) {
  if (trail.id !== session.id) Object.assign(trail, { id: session.id, pts: [], step: 5, lastT: -Infinity, drawn: -1 });
  if (!s.running || s.elapsed - trail.lastT < trail.step) return;
  trail.lastT = s.elapsed;
  trail.pts.push([s.elapsed, s.exp, s.mesos]);
  if (trail.pts.length > 360) { trail.pts = trail.pts.filter((_, i) => i % 2 === 0); trail.step *= 2; }
}
function drawSpark(svg, k) {
  const pts = trail.pts.filter(p => p[k] !== null && p[k] !== undefined);
  if (pts.length < 2) { svg.replaceChildren(); return; }
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  let lo = Math.min(0, ...pts.map(p => p[k])), hi = Math.max(...pts.map(p => p[k]));
  if (hi - lo < 1) hi = lo + 1;
  const W = 300, H = 64, pad = 3;
  const xy = pts.map(p => [((p[0] - t0) / Math.max(1, t1 - t0)) * W, H - pad - ((p[k] - lo) / (hi - lo)) * (H - 2 * pad)]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const ns = "http://www.w3.org/2000/svg";
  const area = document.createElementNS(ns, "path"); area.setAttribute("class", "area"); area.setAttribute("d", `${d}L${W},${H}L0,${H}Z`);
  const line = document.createElementNS(ns, "path"); line.setAttribute("class", "line"); line.setAttribute("d", d);
  svg.replaceChildren(area, line);
}
function renderTrail(s) {
  sampleTrail(s);
  if (trail.drawn === trail.pts.length) return;
  trail.drawn = trail.pts.length;
  drawSpark($("spark-exp"), 1);
  drawSpark($("spark-meso"), 2);
}

let renderedEvents = -1;
function renderLog() {
  const ev = session.events;
  const key = ev.length + (ev[ev.length - 1]?.t || 0);
  if (key === renderedEvents) return;
  renderedEvents = key;
  const list = $("log-list");
  list.replaceChildren(...ev.slice(-200).reverse().map(e => {
    const li = document.createElement("li");
    li.className = `ev-${e.kind}`;
    const time = document.createElement("time");
    time.dateTime = new Date(e.t).toISOString();
    time.textContent = new Date(e.t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const mark = document.createElement("span"); mark.className = "mark"; mark.setAttribute("aria-hidden", "true");
    const text = document.createElement("span"); text.textContent = e.text;
    li.append(time, mark, text);
    return li;
  }));
  $("log-empty").hidden = ev.length > 0;
}

// ---------------------------------------------------------------- capture
const video = $("video"), work = $("work");
const wctx = work.getContext("2d", { willReadFrequently: true });
let stream = null, track = null, source = null, captureFull = false, following = false, lastPicture = 0;
// Pictures a second. Lines stay on screen for a few seconds, so this is
// plenty, and taking more costs the game too.
const CAPTURE_FPS = 8;
/** Can the browser copy just a part of a picture, as RGBA? (Chrome, Edge) */
const COPIES = (() => {
  try {
    const f = new VideoFrame(new Uint8Array(24), { format: "I420", codedWidth: 4, codedHeight: 4, timestamp: 0 }), ok = f.allocationSize({ format: "RGBA" }) === 64;
    f.close();
    return ok;
  } catch { return false; }
})();

async function shareWindow() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    showStatus("This browser can't share a window. Use Chrome or Edge on a computer.", true);
    return;
  }
  try {
    // Ask for the screen's real pixels: on a Mac (Retina) browsers otherwise
    // send half-size pictures, too blurry for the game's small digits.
    // Open the picker on "Window"; browser tabs are refused below.
    const opts = { audio: false, selfBrowserSurface: "exclude", surfaceSwitching: "include", preferCurrentTab: false };
    const vopts = { frameRate: { ideal: CAPTURE_FPS, max: CAPTURE_FPS }, displaySurface: "window" };
    let s;
    try { s = await navigator.mediaDevices.getDisplayMedia({ ...opts, video: { ...vopts, resizeMode: "none" } }); captureFull = true; }
    catch (e) {
      if (e?.name !== "OverconstrainedError" && e?.name !== "TypeError") throw e;
      s = await navigator.mediaDevices.getDisplayMedia({ ...opts, video: vopts }); captureFull = false;
    }
    // A browser tab can't show the game: say so and stop.
    if (s.getVideoTracks()[0]?.getSettings?.().displaySurface === "browser") {
      s.getTracks().forEach(t => t.stop());
      showStatus("That's a browser tab. Click Share game window again and pick the MapleStory window (or your entire screen).", true);
      return;
    }
    stopSource();
    stream = s; track = s.getVideoTracks()[0];
    track.addEventListener("ended", () => { stopSource(); session.stop(); saveCurrent(); render(); });
    source = "window"; lastPicture = Date.now();
    if (COPIES && "MediaStreamTrackProcessor" in window) follow(track);
    else { video.srcObject = s; await video.play(); }
    begin();
  } catch (e) {
    if (e?.name !== "NotAllowedError") showStatus(`Couldn't share: ${e?.message || e}`, true);
  }
}

async function openVideo(file) {
  stopSource();
  video.srcObject = null; video.src = URL.createObjectURL(file);
  try { await video.play(); } catch (e) { showStatus("This browser can't play that video file.", true); return; }
  source = "file";
  video.addEventListener("ended", () => { session.stop(); render(); }, { once: true });
  begin();
}

function stopSource() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  if (video.srcObject) { video.pause(); video.srcObject = null; }
  stream = track = null; source = null; following = false;
  $("share").textContent = "Share game window";
  $("stop").hidden = true;
}
/** The Stop sharing button: end the share and pause (the session is kept). */
function stopSharing() {
  if (!source) return;
  if (source === "file") { video.pause(); video.removeAttribute("src"); video.load(); }
  stopSource(); session.stop(); saveCurrent(); render();
}

function begin() {
  session.relocate();
  session.start();
  applyLoot();
  $("share").textContent = "Share a different window";
  $("stop").hidden = false;
  render();
}

/** Read the share's pictures as they come, one at a time (Chrome, Edge).
 *  If reading one takes long, the ones that came meanwhile are skipped. */
async function follow(t) {
  following = true;
  const reader = new MediaStreamTrackProcessor({ track: t, maxBufferSize: 1 }).readable.getReader();
  try {
    for (;;) {
      const { value: f, done } = await reader.read();
      if (done) break;
      try { if (track === t) await read(f, f.visibleRect.width, f.visibleRect.height); } finally { f.close(); }
    }
  } catch (e) { console.error(e); }
  if (track === t && track.readyState === "live") { following = false; video.srcObject = stream; await video.play().catch(() => {}); }     // (then the ordinary way)
}
/** Part of a picture: {w, h, data}, by drawing it. */
function region(src, W, H, [x, y, w, h]) {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y)); w = Math.min(W - x, Math.round(w)); h = Math.min(H - y, Math.round(h));
  if (w <= 0 || h <= 0) return null;
  if (work.width < w || work.height < h) { work.width = Math.max(work.width, w); work.height = Math.max(work.height, h); }
  wctx.drawImage(src, x, y, w, h, 0, 0, w, h);
  return { w, h, data: wctx.getImageData(0, 0, w, h).data };
}
const spent = { pictures: 0, ms: 0, worst: 0, since: 0, error: "" };   // (for the readings file)
let lastSees = 0;
/** Hand a picture to the session. The parts it will want are copied out of
 *  the picture straight away; anything else it asks for is drawn. */
async function read(src, W, H) {
  const now = lastPicture = Date.now();
  if (!session.running) return;
  const parts = new Map();
  if (COPIES && src instanceof VideoFrame) await Promise.all(session.parts(now, W, H).map(async box => {
    const [x, y, width, height] = box, opts = { rect: { x: x + src.visibleRect.x, y: y + src.visibleRect.y, width, height }, format: "RGBA" };
    try { const data = new Uint8ClampedArray(width * height * 4); await src.copyTo(data, opts); parts.set(box.join(), { w: width, h: height, data }); } catch { /* drawn, then */ }
  }));
  const t = performance.now();
  // (one picture that goes wrong mustn't stop the tracking)
  try { session.look(now, { w: W, h: H, get: box => parts.get(box.join()) || region(src, W, H, box) }); }
  catch (e) { if (!spent.error) console.error(e); spent.error = String(e?.stack || e).slice(0, 300); }
  const ms = performance.now() - t;
  if (!spent.pictures++) spent.since = now;
  spent.ms += ms; spent.worst = Math.max(spent.worst, ms);
  if (now - lastSees >= 480 && $("trouble").open) { lastSees = now; drawSees(src); }
}

// A worker keeps time even when this tab is in the background (browsers
// slow down timers in hidden tabs, but not in workers).
const metronome = new Worker(URL.createObjectURL(new Blob(
  [`setInterval(() => postMessage(0), ${Math.round(1000 / CAPTURE_FPS)});`], { type: "text/javascript" })));
let busy = false, lastRender = 0;
metronome.onmessage = async () => {
  if (busy) return;
  busy = true;
  try {
    // (video files, and browsers that can't hand over the share's pictures)
    if (session.running && source && !following && video.readyState >= 2 && video.videoWidth) {
      const f = COPIES ? new VideoFrame(video, { timestamp: 0 }) : video;
      try { await read(f, video.videoWidth, video.videoHeight); } finally { f.close?.(); }
    }
    if (session.running && Date.now() - lastSessionSave > 15000) saveCurrent({ done: false });
  } finally {
    busy = false;
    if (Date.now() - lastRender >= 240) render();
  }
};

// --------------------------------------------------------------- display
function drawSees(src) {
  const last = session.log.at(-1);
  for (const [id, box] of [["see-exp", session.hud.box || session.oldHud?.exp], ["see-meso", session.mesoBox], ["see-feed", session.feed.box]]) {
    const c = $(id), ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    if (!box) continue;
    const [x, y, w, h] = box, k = Math.min(c.width / w, c.height / h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, x, y, w, h, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k);
  }
  const expShown = !last ? "–" : last.pct ? `${last.exp !== "" ? fmt(last.exp) + " " : ""}[${Number(last.pct).toFixed(2)}%]`
    : last.text ? `not sure yet (reads “${last.text}”)` : (session.miss || "not found");
  const mesoShown = !last ? "–" : last.meso ? fmt(last.meso) : last.mesoText ? `not sure yet (reads “${last.mesoText}”)` : "inventory not visible";
  put($("see-exp-text"), `EXP: ${expShown}`);
  put($("see-meso-text"), `Mesos: ${mesoShown}`);
  put($("see-feed-text"), !session.feed.spot ? "Pickup messages: not found yet" : `Pickup messages: ${session.messages().join(", ") || "none on screen"}`);
}

let statusOverride = null, searchingSince = null;
function showStatus(msg, warn = false) { statusOverride = { msg, warn, until: Date.now() + 8000 }; render(); }

let pip = null;
function render() {
  lastRender = Date.now();
  const s = session.snapshot();
  // HUD block
  const tiles = $("lv-tiles");
  const lvText = s.level ? String(s.level) : "?";
  if (tiles.dataset.v !== lvText) {
    tiles.dataset.v = lvText;
    tiles.replaceChildren(...[...lvText].map(ch => Object.assign(document.createElement("span"), { className: "tile", textContent: ch })));
  }
  const pctEl = $("pct");
  if (s.pct !== null) { put(pctEl, `${s.pct.toFixed(2)}%`); pctEl.classList.add("live"); }
  else { put(pctEl, s.status === "searching" ? "getting ready…" : "waiting for the game"); pctEl.classList.remove("live"); }
  const bar = $("gauge-bar"), at = String(s.pct ?? 0);
  if (bar.getAttribute("aria-valuenow") !== at) { bar.setAttribute("aria-valuenow", at); $("gauge-fill").style.width = `${at}%`; }
  const eta = $("eta");
  if (s.eta) { put(eta, `Next level in ${hms(s.eta)}${s.level ? ` (${fmt(expToNext(s.level) * (1 - s.pct / 100))} EXP to go)` : ""}`); eta.classList.add("live"); }
  else if (s.needsLevel) { put(eta, "Your HUD shows only the %. Set your level to see EXP."); eta.classList.remove("live"); }
  else if (!source) { put(eta, "Share the window that shows the game, and keep its bottom bar visible."); eta.classList.remove("live"); }
  else if (s.status === "searching") { put(eta, "Calibrating…"); eta.classList.remove("live"); }
  else { put(eta, "Working out your pace…"); eta.classList.remove("live"); }

  // rates
  const rateText = (el, v) => {
    const pending = v === null || v === undefined;
    put(el, pending ? (source && s.running ? "Measuring…" : "–") : fmt(v));
    el.classList.toggle("pending", pending);
  };
  rateText($("exp-hr"), s.expHr);
  put($("exp-now"), s.nowHr ? `${fmt(s.nowHr)}/hr over the last 5 minutes` : "\u00a0");
  if (s.exp !== null) putStrong($("exp-total"), `+${fmt(s.exp)}`, " EXP this session");
  else put($("exp-total"), s.needsLevel ? "Set your level to count EXP" : "\u00a0");
  rateText($("meso-hr"), s.mesoHr);
  put($("meso-now"), s.mesoVisible && s.mesoTotal !== null ? `Total ${fmt(s.mesoTotal)}, read from your inventory`
    : s.feedActive ? `Counting the pickup messages${s.mesoTotal !== null ? ` (last total seen ${fmt(s.mesoTotal)})` : ""}`
    : s.mesoTotal !== null ? `Total ${fmt(s.mesoTotal)} (inventory not visible)` : "\u00a0");
  if (s.mesos !== null) putStrong($("meso-total"), `+${fmt(s.mesos)}`, ` mesos this session${s.mesoSpent ? `, ${fmt(s.mesoSpent)} spent` : ""}${s.mesoSold ? `, ${fmt(s.mesoSold)} from selling (not counted)` : ""}`);
  else put($("meso-total"), "Pick up some mesos, or open your Item Inventory for your total.");

  // session line
  put($("clock"), hms(s.elapsed));
  $("dot").classList.toggle("on", s.running);
  const st = $("status");
  let msg, warn = false;
  if (statusOverride && Date.now() < statusOverride.until) ({ msg, warn } = statusOverride);
  else if (!source) msg = "Not tracking";
  else if (!s.running) msg = "Paused";
  else if (s.status === "searching") {
    // Finding the game's bar can take a little while: say so plainly. Only
    // after a long time, a gentle nudge (the details are in Troubleshooting).
    searchingSince ??= Date.now();
    if (session.selfShare) {
      msg = "Right now the shared screen shows this tracker, not the game. Switch back to MapleStory: tracking picks up as soon as the game is on screen (Picture-in-Picture keeps your numbers in view). With two screens, share the one with the game.";
      warn = true;
    } else msg = Date.now() - searchingSince < 120000
      ? "Kill some mobs to start tracking. It can take 30 seconds to a minute while it calibrates to MapleStory's heads-up display."
      : "Still calibrating. Check that the screen or window you shared shows the game, including its bottom bar.";
  }
  else if (source === "window" && Date.now() - lastPicture > 6000) { msg = "No pictures are coming from the shared window. Is it minimized?"; warn = true; }
  else if (s.stale) { msg = "Can't read the EXP right now. Is something covering the bottom bar?"; warn = true; }
  else msg = source === "file" ? "Tracking the video" : "Tracking";
  if (s.status !== "searching") searchingSince = null;
  put(st, msg); st.classList.toggle("warn", warn);
  const ev = [];
  if (s.levels) ev.push(`${s.levels} level-up${s.levels > 1 ? "s" : ""}`);
  if (s.lost) ev.push(`${fmt(s.lost)} EXP lost to deaths`);
  put($("events"), ev.join(", "));
  const tg = $("toggle");
  tg.disabled = !source; put(tg, s.running ? "Pause" : "Resume");

  // prompts
  if (s.needsLevel && !asked.level && !promptOpen) askLevel("Your HUD shows only the EXP percentage. What level is your character? I'll turn % into EXP from here.");

  document.body.classList.toggle("idle", !source && !s.elapsed);
  renderTrail(s);
  renderLoot(s);
  renderLog();
  if (Date.now() - (render.sessionsAt || 0) > 5000) { render.sessionsAt = Date.now(); refreshSessions(); }
  const title = s.running && s.expHr ? `${fmt(s.expHr)} EXP/hr · Maple Tracker` : "Maple Tracker";
  if (document.title !== title) document.title = title;
  renderPip(s);
}

// ---------------------------------------------------------------- prompts
const asked = { level: false, meso: false };
let promptOpen = null;
function openPrompt(kind, label, initial, onSave) {
  promptOpen = kind;
  $("prompt-label").textContent = label;
  $("prompt-input").value = initial ?? "";
  $("prompt-error").textContent = "";
  $("prompt").hidden = false;
  $("prompt-input").focus();
  $("prompt-form").onsubmit = async e => {
    e.preventDefault();
    const err = await onSave($("prompt-input").value.trim());
    if (err) { $("prompt-error").textContent = err; return; }
    closePrompt();
  };
}
function closePrompt() { $("prompt").hidden = true; promptOpen = null; render(); }
$("prompt-cancel").onclick = () => { if (promptOpen) asked[promptOpen] = true; closePrompt(); };

function askLevel(label = "What level is your character right now?") {
  asked.level = true;
  openPrompt("level", label, session.snapshot().level ?? store.get("mt.level", ""), v => {
    const lv = parseInt(v, 10);
    if (!(lv >= 1 && lv <= 89)) return "Type a level from 1 to 89.";
    session.setLevel(lv); store.set("mt.level", lv);
    return null;
  });
}
// ------------------------------------------------------------------ loot
let lootDrawn = "";
const lootRows = new Map();                  // name -> its row, kept so icons don't load again
function renderLoot(s) {
  const list = s.loot, sig = `${s.map}|` + list.map(e => `${e.name}:${e.count}`).join("|");
  if (sig === lootDrawn) return;
  lootDrawn = sig;
  const total = list.reduce((a, e) => a + e.count, 0);
  put($("loot-count"), [s.map, total ? `${total} item${total > 1 ? "s" : ""}` : ""].filter(Boolean).join(", "));
  $("loot-empty").hidden = !!list.length;
  for (const name of lootRows.keys()) if (!list.some(e => e.name === name)) lootRows.delete(name);
  $("loot-list").replaceChildren(...list.map(e => {
    let row = lootRows.get(e.name);
    if (!row || row.id !== e.id) {
      const li = document.createElement("li"), pic = document.createElement("span"), n = document.createElement("span");
      pic.className = "loot-pic"; n.className = "loot-n";
      if (e.id) {
        const img = Object.assign(document.createElement("img"), { src: iconUrl(e.id), alt: "", loading: "lazy", width: 32, height: 32 });
        img.onerror = () => img.remove();
        pic.append(img);
      } else pic.textContent = "?";
      li.append(pic, Object.assign(document.createElement("span"), { className: "loot-name", textContent: e.name }), n);
      lootRows.set(e.name, row = { id: e.id, li, n });
    }
    put(row.n, `×${e.count.toLocaleString()}`);
    return row.li;
  }));
}

// ---------------------------------------------------------------- pop-out
// A small always-on-top window to lay over the game on one screen.
// Chrome and Edge: a real little page (Document Picture-in-Picture).
// Elsewhere: the same numbers drawn into a video, shown with the browser's
// ordinary video picture-in-picture.
const OV_SIZE = "mt.overlay.size";
async function popOut() {
  if (pip) { pip.focus?.(); return; }
  if (!("documentPictureInPicture" in window)) return popOutVideo();
  const size = store.get(OV_SIZE, { width: 210, height: 80 });
  pip = await window.documentPictureInPicture.requestWindow(size);
  for (const sheet of document.styleSheets) {
    try {
      const style = document.createElement("style");
      style.textContent = [...sheet.cssRules].map(r => r.cssText).join("\n");
      pip.document.head.append(style);
    } catch {
      const link = document.createElement("link"); link.rel = "stylesheet"; link.href = sheet.href;
      pip.document.head.append(link);
    }
  }
  pip.document.title = "Maple Tracker";
  pip.document.body.className = "pip";
  pip.document.body.append($("mini").content.cloneNode(true));
  // remember the size the player chose, for next time
  pip.addEventListener("resize", () => store.set(OV_SIZE, { width: pip.innerWidth, height: pip.innerHeight }));
  pip.addEventListener("pagehide", () => { pip = null; render(); });
  overlayTip();
  render();
}
/** Sharing the whole screen with the overlay on it: it would cover the game
 *  in the picture the tracker reads. Say so once. */
function overlayTip() {
  const surface = track?.getSettings?.().displaySurface;
  if (surface === "monitor") showStatus("You're sharing your whole screen, so the pop-out is in the picture too. Share just the game window, or keep the pop-out away from the bottom bar and the bottom-right corner.", true);
}
function overlayText(s) {
  const rate = v => v === null || v === undefined ? (s.running ? "…" : "–") : fmt(v);
  return { exphr: rate(s.expHr), mesohr: rate(s.mesoHr) };
}
function renderPip(s) {
  if (pipVideo) drawOverlayCanvas(s);
  if (!pip) return;
  const q = k => pip.document.querySelector(`[data-k=${k}]`), t = overlayText(s);
  pip.document.querySelector(".ov").classList.toggle("paused", !s.running);
  put(q("exphr"), t.exphr);
  put(q("mesohr"), t.mesohr);
}

// Fallback: the overlay drawn on a canvas, streamed into a video, popped
// out with video picture-in-picture (Safari and older browsers). Firefox
// has no button for websites to call, but shows its own pop-out button on
// the video.
let pipVideo = null, pipCanvas = null;
async function popOutVideo() {
  if (!pipCanvas) {
    pipCanvas = Object.assign(document.createElement("canvas"), { width: 400, height: 150 });
    pipVideo = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true });
    pipVideo.className = "ov-video";
    pipVideo.srcObject = pipCanvas.captureStream(4);
    drawOverlayCanvas(session.snapshot());
  }
  await pipVideo.play().catch(() => {});
  if (pipVideo.requestPictureInPicture) {
    try { await pipVideo.requestPictureInPicture(); overlayTip(); return; } catch { /* fall through */ }
  }
  // Firefox: show the video on the page; its own pop-out button does the rest.
  const holder = $("ov-fallback");
  holder.hidden = false;
  if (!holder.contains(pipVideo)) holder.prepend(pipVideo);
}
function drawOverlayCanvas(s) {
  const c = pipCanvas, g = c.getContext("2d"), t = overlayText(s), css = getComputedStyle(document.documentElement);
  const v = n => css.getPropertyValue(n).trim();
  g.fillStyle = v("--slate-800"); g.fillRect(0, 0, c.width, c.height);
  g.globalAlpha = s.running ? 1 : 0.55; g.textBaseline = "top";
  const num = (y, text, color, label) => {
    g.font = "800 60px 'Baloo 2', system-ui, sans-serif"; g.fillStyle = color; g.fillText(text, 18, y);
    const w = g.measureText(text).width;
    g.font = "400 22px 'Atkinson Hyperlegible', system-ui, sans-serif"; g.fillStyle = v("--muted"); g.fillText(label, 28 + w, y + 30);
  };
  num(10, t.exphr, v("--gauge"), "EXP/hr");
  num(80, t.mesohr, v("--gold"), "mesos/hr");
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- controls
function toggle() {
  if (!source) return;
  session.running ? session.stop() : session.start();
  captureRate(session.running ? CAPTURE_FPS : 1);
  saveCurrent(); render();
}
/** How many pictures a second the share takes: one while paused, so a
 *  paused share costs the game next to nothing. */
function captureRate(fps) {
  if (source !== "window" || !track?.applyConstraints) return;
  const c = { frameRate: { ideal: fps, max: fps } };
  if (captureFull) c.resizeMode = "none";
  track.applyConstraints(c).catch(() => {});
}
$("share").onclick = shareWindow;
$("stop").onclick = stopSharing;
$("share-2").onclick = shareWindow;
$("toggle").onclick = toggle;
$("reset").onclick = () => {
  saveCurrent();                       // the finished session stays in the history
  session.reset(); session.log = [];
  render(); renderSessions();
};
$("sessions-csv").onclick = () => {
  const cols = ["start", "end", "played_s", "level_start", "level_end", "pct_start", "pct_end", "exp", "pct_gained", "exp_per_hr", "mesos", "mesos_per_hr", "mesos_spent", "level_ups", "exp_lost", "items", "maps"];
  const rows = saved.map(s => [new Date(s.start).toISOString(), new Date(s.end).toISOString(), s.played, s.levelStart, s.levelEnd,
    s.pctStart, s.pctEnd, s.exp, s.pctGained, s.exp !== null && s.played ? Math.round(s.exp / (s.played / 3600)) : "",
    s.mesos, s.mesos !== null && s.played ? Math.round(s.mesos / (s.played / 3600)) : "", s.mesoSpent, s.levelUps, s.expLost,
    (s.loot || []).map(([name, n]) => `${n} ${name}`).join("; "), (s.maps || []).join("; ")]);
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...rows.map(r => r.map(esc).join(","))].join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "maple-tracker-sessions.csv" });
  a.click(); URL.revokeObjectURL(a.href);
};
$("sessions-clear").onclick = () => {
  if (!saved.length || !confirm("Delete all saved sessions? This can't be undone.")) return;
  saved = []; store.set(SESS_KEY, saved); renderSessions();
};
$("set-level").onclick = () => askLevel();
$("refind").onclick = () => { session.relocate(); showStatus("Looking for the HUD again"); };
$("file").onchange = e => { const f = e.target.files[0]; if (f) openVideo(f); e.target.value = ""; };
$("download").onclick = () => {
  const cols = ["time", "text", "exp", "pct", "decision", "gained", "mesoText", "meso", "mesoDecision", "pickups", "pickupMesos", "note",
                "item", "itemResult", "itemDetail", "itemPicture"];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  // Item lines get rows of their own (the latest few hundred, kept only
  // while this tab is open): the name given, what became of it, and a small
  // picture of the line as read, to check the name against.
  const items = session.lootLog.map(l => ({
    time: l.time, item: l.name && l.count > 1 ? `${l.name} x${l.count}` : l.name, itemResult: l.verdict,
    itemDetail: `line seen ${l.born.slice(11, 22)}; looks ${l.looks}; there ${l.share}; next best ${l.second || "none"} (by ${l.lead})${l.countDoubt ? `; stack read as x${l.countDoubt}, not sure: counted 1` : ""}`,
    itemPicture: l.pic,
  }));
  const rows = [...session.log, ...items].sort((p, q) => (p.time < q.time ? -1 : p.time > q.time ? 1 : 0));
  // First a row on how it's running here: which version, and how fast.
  const secs = (Date.now() - spent.since) / 1000, r = n => Math.round(n * 100) / 100, spot = p => p ? `${Math.round(p.x ?? p.xr)},${Math.round(p.y ?? p.yb)} x${r(p.sy)}` : "not found";
  rows.unshift({ time: new Date().toISOString(), decision: "info", note: `version __VERSION__; picture ${session.size?.join("x") ?? "none"}; EXP at ${spot(session.hud.spot)}; messages at ${spot(session.feed.spot)}; `
    + `${COPIES ? "copied" : "drawn"}, ${r(spent.pictures / Math.max(1, secs))} pictures a second, ${r(spent.ms / Math.max(1, spent.pictures))} ms each, at most ${r(spent.worst)} ms; ${navigator.userAgent}${spent.error ? `; error ${spent.error}` : ""}` });
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => esc(r[c])).join(","))].join("\n");
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })),
    download: `maple-tracker-readings-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`,
  });
  a.click(); URL.revokeObjectURL(a.href);
};
$("snapshot").onclick = async () => {
  if (!source) { showStatus("Share the game window first.", true); return; }
  // On one screen the page itself covers the game: give time to switch back.
  showStatus("Saving a picture in 5 seconds: switch to the game now.");
  await new Promise(r => setTimeout(r, 5000));
  let src = video;
  if (following) {                           // (a look of our own at the share)
    const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
    src = (await reader.read()).value; reader.cancel().catch(() => {});
  }
  const w = src?.codedWidth || src?.videoWidth, h = src?.codedHeight || src?.videoHeight;
  if (!source || !w) { showStatus("Share the game window first.", true); return; }
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(src, 0, 0);
  src.close?.();
  c.toBlob(b => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: "maple-tracker-what-it-sees.png" });
    a.click(); URL.revokeObjectURL(a.href);
  }, "image/png");
};
// Every browser gets the button: Chrome and Edge get the small page,
// others the video version.
$("popout").hidden = false; $("popout").onclick = popOut;
if (!navigator.mediaDevices?.getDisplayMedia) showStatus("Window sharing needs Chrome or Edge on a computer.", true);

window.__mapleTracker = { session }; // for the browser test
render();
