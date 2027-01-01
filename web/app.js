// Maple Tracker - the page. Captures a shared window (or a video file),
// hands its pictures to the engine, and shows the numbers.
import { DigitReader, Session, LOOT_TYPES, expToNext } from "./engine.js?v=__VERSION__";
import { SEEDS } from "./seeds.js?v=__VERSION__";

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: fine */ } },
};
/** An element: el("p", { className: "x" }, "text", child...). */
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
/** Set an element's text, if it's different (setting it anyway makes the
 *  browser lay it out again). Parts in [brackets] of the list are bold. */
function put(e, ...parts) {
  const text = parts.flat().join("");
  if (e.textContent !== text) e.replaceChildren(...parts.map(p => (Array.isArray(p) ? el("strong", { textContent: p[0] }) : p)));
}

const fmt = n => (n === null || n === undefined || Number.isNaN(n) ? "–" : Math.round(n).toLocaleString());
const many = (n, one, more = `${one}s`) => `${fmt(n)} ${n === 1 ? one : more}`;
const clock = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
/** 285 -> "5 min", 16980 -> "4 h 43 min" */
function span(s) {
  const m = Math.round(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return s < 60 ? "under a minute" : h < 1 ? `${m} min` : d < 2 ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${d} days ${h % 24} h`;
}
const compact = n => {
  if (n === null || n === undefined) return "–";
  const a = Math.abs(n);
  return a < 1000 ? String(Math.round(n)) : a < 1e6 ? `${(n / 1e3).toFixed(a < 1e4 ? 1 : 0)}k` : `${(n / 1e6).toFixed(a < 1e7 ? 2 : 1)}M`;
};
function when(t) {
  const d = new Date(t), day = new Date(); day.setHours(0, 0, 0, 0);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }), ago = Math.ceil((day - d) / 864e5);
  return ago <= 0 ? `Today, ${time}` : ago === 1 ? `Yesterday, ${time}` : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

// ---------------------------------------------------------------- engine
const session = new Session(new DigitReader(SEEDS), {
  level: store.get("mt.level", null),
  onLevel: lv => store.set("mt.level", lv),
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
  renderPast();
}
addEventListener("pagehide", () => saveCurrent());
document.addEventListener("visibilitychange", () => { if (document.hidden) saveCurrent({ done: false }); });

// ------------------------------------------------------- loot on or off
// Off for someone's first session (less to take in); on from their second,
// unless they've chosen.
const LOOT_ON_KEY = "mt.loot.on";
let lootLoaded = false;
function applyLoot() {
  const pref = store.get(LOOT_ON_KEY, null), on = session.lootOn = pref !== null ? !!pref : saved.some(s => s.id !== session.id);
  $("loot-on").checked = on;
  if (on && !lootLoaded) { lootLoaded = true; loadItems(); loadMaps(); }   // (the item list is only fetched when wanted)
  lootDrawn = "";
}

// ---------------------------------------------------------------- capture
const video = $("video"), work = $("work");
const wctx = work.getContext("2d", { willReadFrequently: true });
let stream = null, track = null, source = null, captureFull = false, following = false, lastPicture = 0, sharedAt = 0, foundOnce = false;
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
    toast("This browser can't share a window. Use Chrome or Edge on a computer.");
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
      toast("That's a browser tab, which can't show the game. Try again and pick the game's window, or your whole screen.");
      return;
    }
    stopSource();
    stream = s; track = s.getVideoTracks()[0];
    track.addEventListener("ended", stopSharing);     // (the browser's own Stop button)
    source = "window"; lastPicture = 0;
    if (COPIES && "MediaStreamTrackProcessor" in window) follow(track);
    else { video.srcObject = s; await video.play(); }
    begin();
  } catch (e) {
    if (e?.name !== "NotAllowedError") toast(`Couldn't share that window: ${e?.message || e}`);
  }
}

async function openVideo(file) {
  stopSource();
  video.srcObject = null; video.src = URL.createObjectURL(file);
  try { await video.play(); } catch { toast("This browser can't play that video file."); return; }
  source = "file";
  video.addEventListener("ended", stopSharing, { once: true });
  begin();
}

function stopSource() {
  stream?.getTracks().forEach(t => t.stop());
  if (video.srcObject) { video.pause(); video.srcObject = null; }
  stream = track = null; source = null; following = false;
}
/** End the share. The session is saved, and can be picked up again. */
function stopSharing() {
  if (!source) return;
  if (source === "file") { video.pause(); video.removeAttribute("src"); video.load(); }
  stopSource(); session.stop(); saveCurrent(); render();
}

function begin() {
  foundOnce = false; sharedAt = Date.now(); lastPreview = 0;
  $("preview-pic").width = 560;                        // (empties it)
  session.relocate();
  session.start();
  applyLoot();
  render();
  $("toggle").focus({ preventScroll: true });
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
let lastSees = 0, lastPreview = 0;
/** Hand a picture to the session. The parts it will want are copied out of
 *  the picture straight away; anything else it asks for is drawn. */
async function read(src, W, H) {
  const now = lastPicture = Date.now();
  if (!session.running) return;
  if (!foundOnce && now - lastPreview >= 1000) {      // (until the game is found, show what's shared)
    const c = $("preview-pic");
    lastPreview = now; c.height = Math.round(c.width * H / W); c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  }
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
let busy = false;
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

// ------------------------------------------------------------ the screen
// The page is in one of these states, and shows only what goes with it:
//   start    nothing shared yet: what it does, and one button
//   finding  shared, looking for the game's bottom bar
//   live     counting
//   paused
//   done     sharing stopped: the session is saved, its numbers stay
let toastTimer = 0;
function pageState(s) {
  if (!source) return s.elapsed > 0 ? "done" : "start";
  foundOnce ||= !!(session.hud.spot || session.oldHud);
  return !s.running ? "paused" : foundOnce ? "live" : "finding";
}
/** A short message at the bottom of the page. */
function toast(text) { put($("toast"), text); $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6000); }

/** What's wrong, if anything, and what to do about it. */
function trouble(s, state) {
  const now = Date.now();
  if (state !== "live" && state !== "finding") return null;
  if (source === "window" && now - Math.max(lastPicture, sharedAt) > 6000) return ["No pictures are coming from the shared window. Is it minimized? Bring it back up and this picks up again.", "No picture"];
  if (session.selfShare) return ["You're sharing this page, not the game. Switch to the game (Pop out keeps your numbers in view), or stop and share the game's window.", "Can't see the game"];
  if (state === "finding" && now - sharedAt > 20000) return [session.miss || "Still looking for the game's bottom bar (LV. and EXP). Is it in the shared window?", "Can't see the game"];
  if (state === "live" && s.stale) return ["Can't read the EXP bar right now. Is something covering the bottom of the game? The clock waits until it's back.", "Can't see the EXP bar"];
  if (state === "live" && !session.feedWorks() && session.feed.spot && now - session.expAt < 60000) return ["EXP is going up, but no messages show in the bottom-right corner, so mesos and items aren't counted. Is something covering them?", "No messages in view"];
  return null;
}

let shown = "", lastRender = 0;
function render() {
  lastRender = Date.now();
  const s = session.snapshot(), state = pageState(s), bad = trouble(s, state);
  if (state !== shown) { document.body.dataset.state = shown = state; renderPast(); lootDrawn = ""; }

  // the bar across the top
  $("dot").classList.toggle("on", s.running && !s.held && !bad);
  put($("clock"), clock(s.elapsed));
  put($("status"), state === "finding" ? "Searching" : state === "paused" ? "Paused" : s.held && s.elapsed > 0 ? "On hold" : "Tracking");
  const paused = state === "paused", tg = $("toggle");
  if (tg.classList.contains("primary") !== paused) {
    tg.classList.toggle("primary", paused);
    tg.querySelector("use").setAttribute("href", paused ? "#i-play" : "#i-pause"); put(tg.lastElementChild, paused ? "Resume" : "Pause");
  }
  $("notice").hidden = !bad;
  if (bad) put($("notice-text"), bad[0]);
  $("notice-see").hidden = $("trouble").open;

  if (state === "finding") {
    const step = (id, ok, doing) => { $(id).className = ok ? "ok" : doing ? "doing" : ""; };
    const pic = source === "file" || lastPicture > sharedAt;
    step("ck-picture", pic, !pic); step("ck-bar", false, pic); step("ck-feed", !!session.feed.spot, false);
    put($("ck-picture").lastElementChild, pic ? "coming in" : "waiting for the first one");
  }
  if (state === "done") {
    put($("done-title"), saved.some(r => r.id === session.id) ? "Session saved" : "Sharing stopped");
    put($("done-text"), `${span(s.elapsed)[0].toUpperCase()}${span(s.elapsed).slice(1)}, `, [s.exp === null && s.pctHr === null ? "no EXP yet" : s.exp === null ? `${(s.pct - session.pctStart).toFixed(2)}% EXP` : `${fmt(s.exp)} EXP`], " and ", [`${fmt(s.mesos ?? 0)} mesos`], ". Keep going adds to this session; a new one starts from zero.");
  }
  if (state === "live" || state === "paused" || state === "done") { renderRates(s, state); renderLevel(s); renderLoot(s); renderLog(); }

  if (s.needsLevel && !asked && $("prompt").hidden) askLevel("Your game shows only the EXP percentage. What level are you? Then the tracker can turn % into EXP.");
  const title = s.running && s.expHr ? `${fmt(s.expHr)} EXP/hr, Maple Tracker` : "Maple Tracker";
  if (document.title !== title) document.title = title;
  renderPip(s, bad);
}

function renderRates(s, state) {
  const wait = Math.ceil(Session.RATE_START - s.elapsed), soon = state === "live" && wait > 0 ? `First numbers in ${wait} s` : null;
  for (const [id, v] of [["exp-hr", expText(s)], ["meso-hr", s.mesoHr]]) {
    const none = v === null || v === undefined;
    put($(id), typeof v === "string" ? v : fmt(v));
    $(id).classList.toggle("wait", none); $(id).classList.toggle("long", fmt(Math.max(s.expHr ?? 0, s.mesoHr ?? 0)).length > 7);
  }
  if (s.exp !== null) put($("exp-total"), [`+${fmt(s.exp)}`], " this session");
  else put($("exp-total"), s.needsLevel ? [`+${session.pct.pctGained.toFixed(2)}%`] : "", s.needsLevel ? " this session" : "");
  put($("exp-now"), soon ?? (s.nowHr !== null && state === "live" ? `${fmt(s.nowHr)}/hr in the last 5 minutes` : ""));
  if (s.mesos !== null) put($("meso-total"), [`+${fmt(s.mesos)}`], " this session"); else put($("meso-total"), state === "live" ? "Waiting for your first pickup" : "");
  put($("meso-bag"), s.mesoTotal !== null ? `${fmt(s.mesoTotal)} in your inventory${s.mesoVisible ? "" : ", last seen"}` : "");
  put($("meso-out"), [s.mesoSpent ? `${fmt(s.mesoSpent)} spent` : "", s.mesoSold ? `${fmt(s.mesoSold)} from selling (not counted)` : ""].filter(Boolean).join(", "));
  renderTrail(s);
}

function renderLevel(s) {
  const lv = s.level ? String(s.level) : "?", tiles = $("lv-tiles");
  if (tiles.textContent !== lv) tiles.replaceChildren(...[...lv].map(ch => el("span", { className: "tile", textContent: ch })));
  const pct = s.pct ?? 0, need = s.level ? expToNext(s.level) : null, rate = s.nowHr || s.expHr;
  const from = session.levelStart === s.level && session.pctStart !== null ? Math.min(session.pctStart, pct) : s.levels ? 0 : pct;
  const hour = !s.running ? pct : need && rate > 0 ? pct + rate / need * 100 : s.pctHr > 0 ? pct + s.pctHr : pct;
  put($("eta"), s.eta ? `Level ${s.level ? s.level + 1 : "up"} in ${span(s.eta)}` : s.level ? `Level ${s.level}` : s.pct === null ? "Waiting for the EXP bar" : `${pct.toFixed(2)}% of this level`);
  put($("togo"), need && s.pct !== null ? `${fmt(need * (1 - pct / 100))} EXP to go` : "");
  $("set-level").hidden = !s.needsLevel || !$("prompt").hidden;
  const g = $("gauge"), at = pct.toFixed(2);
  if (g.dataset.at !== `${from}|${at}|${hour.toFixed(1)}`) {
    g.dataset.at = `${from}|${at}|${hour.toFixed(1)}`; g.setAttribute("aria-valuenow", at);
    $("g-now").style.width = `${pct}%`;
    Object.assign($("g-got").style, { left: `${from}%`, width: `${pct - from}%` });
    Object.assign($("g-hour").style, { left: `${pct}%`, width: `${Math.min(100, hour) - pct}%` });
  }
  put($("g-at"), s.pct === null ? "" : `${at}%`);
  put($("g-up"), s.pct === null ? "" : [s.levels ? `up ${many(s.levels, "level")} this session` : pct - from >= 0.01 ? `up ${(pct - from).toFixed(2)}% this session` : "", s.lost ? `${fmt(s.lost)} EXP lost to deaths` : ""].filter(Boolean).join(", "));
  put($("g-next"), hour <= pct ? "" : hour < 100 ? `${hour.toFixed(1)}% in an hour` : "level up within the hour");
}

// EXP and mesos gathered over the session, for the small lines: the pace all
// along (what came in around each moment, by the hour).
const trail = { id: null, pts: [], step: 5, lastT: -Infinity, drawn: -1 };
function renderTrail(s) {
  if (trail.id !== session.id) Object.assign(trail, { id: session.id, pts: [], step: 5, lastT: -Infinity, drawn: -1 });
  if (s.running && s.elapsed - trail.lastT >= trail.step) {
    trail.lastT = s.elapsed; trail.pts.push([s.elapsed, s.exp ?? 0, s.mesos ?? 0]);
    if (trail.pts.length > 360) { trail.pts = trail.pts.filter((_, i) => i % 2 === 0); trail.step *= 2; }
  }
  const { pts } = trail;
  if (trail.drawn === pts.length) return;
  trail.drawn = pts.length;
  const long = pts.length ? pts.at(-1)[0] - pts[0][0] : 0, wide = Math.max(60, long / 12);
  for (const [id, k] of [["spark-exp", 1], ["spark-meso", 2]]) {
    const [area, line] = $(id).querySelectorAll("path");
    if (long < 20) { area.setAttribute("d", ""); line.setAttribute("d", ""); continue; }
    const pace = pts.map((p, i) => {
      let a = i, b = i;
      while (a > 0 && p[0] - pts[a][0] < wide / 2) a--;
      while (b < pts.length - 1 && pts[b][0] - p[0] < wide / 2) b++;
      return [p[0], (pts[b][k] - pts[a][k]) / Math.max(1, pts[b][0] - pts[a][0])];
    }), top = Math.max(...pace.map(p => p[1])) || 1;
    const d = pace.map(([t, v], i) => `${i ? "L" : "M"}${((t - pts[0][0]) / long * 300).toFixed(1)},${(60 - Math.max(0, v) / top * 54).toFixed(1)}`).join("");
    line.setAttribute("d", d); area.setAttribute("d", `${d}L300,64L0,64Z`);
  }
}

let lootDrawn = "";
const lootRows = new Map();                  // name -> its row, kept so icons don't load again
function renderLoot(s) {
  const list = s.loot, on = session.lootOn, sig = `${on}|${s.map}|${s.running}|` + list.map(e => `${e.name}:${e.count}`).join("|");
  if (sig === lootDrawn) return;
  lootDrawn = sig;
  const total = list.reduce((a, e) => a + e.count, 0);
  put($("loot-count"), [total ? many(total, "item") : "", s.map && on && s.running ? `now on ${s.map}` : ""].filter(Boolean).join(", "));
  $("loot-empty").hidden = !!list.length;
  put($("loot-empty"), on ? "Items you pick up show up here, named from the game's messages." : "Turn this on to list the items you pick up.");
  for (const name of lootRows.keys()) if (!list.some(e => e.name === name)) lootRows.delete(name);
  $("loot-list").replaceChildren(...list.map(e => {
    let row = lootRows.get(e.name);
    if (!row || row.id !== e.id) {
      const pic = el("span", { className: e.id ? "pic" : "pic none" }), count = el("span", { className: "count" });
      if (e.id) { const img = el("img", { src: iconUrl(e.id), alt: "", loading: "lazy" }); img.onerror = () => { img.remove(); pic.classList.add("none"); }; pic.append(img); }
      lootRows.set(e.name, row = { id: e.id, n: null, count, li: el("li", {}, pic, el("span", { className: "name", textContent: e.name }), count) });
    }
    if (row.n !== e.count) {
      put(row.count, fmt(e.count));
      if (s.running) { row.li.classList.add("up"); clearTimeout(row.timer); row.timer = setTimeout(() => row.li.classList.remove("up"), 1500); }     // (lit up for a moment)
      row.n = e.count;
    }
    return row.li;
  }));
}

let logDrawn = "", logAll = false;
function renderLog() {
  const ev = session.events, key = `${ev.length}|${ev.at(-1)?.t}|${ev.at(-1)?.text}|${logAll}`;
  if (key === logDrawn) return;
  logDrawn = key;
  const list = ev.slice(logAll ? -200 : -9).reverse();
  $("log-list").replaceChildren(...list.map(e => el("li", { className: `ev-${e.kind}` },
    el("time", { dateTime: new Date(e.t).toISOString(), textContent: new Date(e.t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) }), el("span", { textContent: e.text }))));
  $("log-empty").hidden = ev.some(e => !["start", "hud", "pause"].includes(e.kind));
  $("log-more").hidden = ev.length <= 9;
  put($("log-more"), logAll ? "Show fewer" : `Show all ${ev.length}`);
}
$("log-more").onclick = () => { logAll = !logAll; renderLog(); };

// -------------------------------------------------------- past sessions
const PAST = 8;
let pastAll = false;
const pastOpen = new Set();                  // the ones opened up
function renderPast() {
  // (the session going on is up there already)
  const rows = saved.filter(s => !(source && s.id === session.id)), rate = s => (s.exp !== null && s.played ? s.exp / (s.played / 3600) : 0);
  $("sessions-body").closest(".past").hidden = !rows.length;
  document.documentElement.toggleAttribute("data-back", !!saved.length);
  if (!rows.length) return;
  // best EXP an hour among those long enough for it to mean something
  const long = rows.filter(s => s.played >= 300 && s.exp !== null), best = long.length > 1 ? long.reduce((b, s) => (rate(s) > rate(b) ? s : b)) : null;
  $("sessions-body").closest(".past").classList.toggle("noitems", !rows.some(s => s.loot?.length));
  renderCharts(long);
  $("sessions-body").replaceChildren(...rows.slice(0, pastAll ? 500 : PAST).flatMap(s => {
    const hrs = s.played / 3600, open = pastOpen.has(s.id), items = (s.loot || []).reduce((a, e) => a + e[1], 0);
    const level = !s.levelStart && !s.levelEnd ? "–" : s.levelStart && s.levelEnd && s.levelStart !== s.levelEnd ? `${s.levelStart} to ${s.levelEnd}` : `${s.levelEnd || s.levelStart}`;
    const name = el("button", { className: "open", type: "button", textContent: when(s.start) }); name.setAttribute("aria-expanded", open);
    name.onclick = () => { open ? pastOpen.delete(s.id) : pastOpen.add(s.id); renderPast(); $("sessions-body").querySelector(`[data-id="${s.id}"] .open`)?.focus(); };
    const pace = s.exp !== null ? compact(rate(s)) : s.pctGained !== null ? `${(s.pctGained / hrs).toFixed(1)}%` : "–";
    const tr = el("tr", {}, el("td", {}, name), el("td", { textContent: span(s.played) }), el("td", { textContent: level }), el("td", {}, s === best ? el("span", { className: "pill", textContent: "best" }) : null, pace),
      el("td", { textContent: s.mesos !== null && hrs ? compact(s.mesos / hrs) : "–" }), el("td", { className: "its", textContent: items ? fmt(items) : "–" }));
    tr.dataset.id = s.id;
    if (!open) return [tr];
    const what = [s.exp !== null ? `${fmt(s.exp)} EXP` : null, s.mesos !== null ? `${fmt(s.mesos)} mesos` : null, s.mesoSpent ? `${fmt(s.mesoSpent)} mesos spent` : null, s.levelUps ? many(s.levelUps, "level-up") : null, s.expLost ? `${fmt(s.expLost)} EXP lost to deaths` : null].filter(Boolean).join(", ");
    const del = el("button", { className: "link", type: "button", textContent: "Delete this session" });
    del.onclick = () => { saved = saved.filter(x => x.id !== s.id); store.set(SESS_KEY, saved); pastOpen.delete(s.id); renderPast(); };
    const td = el("td", { colSpan: 6 }, el("p", {}, el("strong", { textContent: what }), s.pctStart !== null && s.pctEnd !== null ? `, from ${s.pctStart.toFixed(2)}% to ${s.pctEnd.toFixed(2)}%` : "", s === best ? ". Your best EXP/hr so far." : ""),
      s.maps?.length ? el("p", { textContent: `On ${s.maps.join(", ")}` }) : null, s.loot?.length ? el("ul", {}, ...s.loot.map(([n, c]) => el("li", {}, `${n} `, el("strong", { textContent: fmt(c) })))) : null, del);
    return [tr, el("tr", { className: "detail" }, td)];
  }));
  const sum = k => rows.reduce((a, s) => a + (s[k] || 0), 0);
  put($("totals"), `${many(rows.length, "session")}, ${span(sum("played"))}, ${compact(sum("exp"))} EXP, ${compact(sum("mesos"))} mesos`);
  $("sessions-more").hidden = rows.length <= PAST;
  put($("sessions-more"), pastAll ? "Show fewer" : `Show all ${rows.length}`);
}
$("sessions-more").onclick = () => { pastAll = !pastAll; renderPast(); };

// EXP and mesos per hour, session by session, oldest first. The table under
// them has every number too.
const CHARTED = 24;
let charted = "", chartList = [], chartAt = -1;
function renderCharts(long) {
  chartList = long.slice(0, CHARTED).reverse();
  const sig = JSON.stringify(chartList.map(s => [s.id, s.played, s.exp, s.mesos])), day = s => new Date(s.start).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  $("charts").hidden = chartList.length < 3 || !chartList.some(s => s.exp > 0 || s.mesos > 0);
  if (sig === charted || chartList.length < 3) return;
  charted = sig; pointAt(-1);
  for (const [id, of, name] of [["chart-exp", s => s.exp, "EXP"], ["chart-meso", s => s.mesos, "Mesos"]]) {
    const fig = $(id), vals = chartList.map(s => (of(s) ?? 0) / (s.played / 3600)), max = Math.max(...vals), best = vals.indexOf(max);
    fig.hidden = max <= 0;                             // (a game that shows only the % has no EXP amounts)
    if (fig.hidden) continue;
    // two or three round steps, up to the highest
    const ten = 10 ** Math.floor(Math.log10(max)), step = [0.2, 0.25, 0.5, 1, 2, 2.5, 5].map(k => k * ten).find(k => max / k <= 3.6), top = max * 1.02;
    const rules = []; for (let v = 0; v <= top; v += step) { const r = el("div", { className: "rule" }, el("span", { textContent: v ? compact(v).replace(/\.0(?=[kM])/, "") : "0" })); r.style.bottom = `${v / top * 100}%`; rules.push(r); }
    const cols = el("div", { className: "cols" }, ...vals.map((v, i) => { const c = el("i", { className: i === best ? "best" : "" }, i === best ? el("b", { textContent: compact(v) }) : null); c.style.setProperty("--v", `${v / top * 100}%`); return c; }));
    fig.querySelector(".plot").replaceChildren(...rules, cols, el("div", { className: "ends" }, el("span", { textContent: day(chartList[0]) }), el("span", { textContent: day(chartList.at(-1)) })));
    fig.setAttribute("aria-label", `${name} per hour in your last ${chartList.length} sessions. The highest was ${compact(max)}, on ${day(chartList[best])}. The table below has every number.`);
    fig.onpointermove = e => { const r = cols.getBoundingClientRect(); pointAt(Math.max(0, Math.min(vals.length - 1, Math.floor((e.clientX - r.left) / r.width * vals.length))), fig); };
    fig.onpointerleave = fig.onblur = () => pointAt(-1);
    fig.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); pointAt(Math.max(0, Math.min(vals.length - 1, chartAt < 0 ? vals.length - 1 : chartAt + d)), fig); } };
  }
}
/** Point at a session in both charts, and say what it was. */
function pointAt(i, fig) {
  if (i !== chartAt) for (const c of document.querySelectorAll(".cols")) { c.children[chartAt]?.classList.remove("on"); c.children[i]?.classList.add("on"); }
  chartAt = i;
  const tip = $("chart-tip"), s = chartList[i];
  tip.hidden = !s;
  if (!s) return;
  const per = v => (v === null ? "–" : compact(v / (s.played / 3600))), row = (cls, v, label) => el("p", { className: cls }, el("strong", { textContent: v }), el("span", { textContent: ` ${label}` }));
  tip.replaceChildren(el("p", {}, el("span", { textContent: `${when(s.start)}, ${span(s.played)}${s.levelEnd ? `, level ${s.levelEnd}` : ""}` })), row("e", per(s.exp), "EXP/hr"), row("m", per(s.mesos), "mesos/hr"));
  const box = $("charts").getBoundingClientRect(), col = fig.querySelectorAll(".cols > i")[i].getBoundingClientRect(), plot = fig.querySelector(".plot").getBoundingClientRect();
  tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, col.left + col.width / 2 - box.left - tip.offsetWidth / 2))}px`;
  tip.style.top = `${plot.bottom - box.top + 9}px`;
}

// ---------------------------------------------------------- what it sees
function drawSees(src) {
  const last = session.log.at(-1);
  for (const [id, box] of [["see-exp", session.hud.box || session.oldHud?.exp], ["see-meso", session.bag.box], ["see-feed", session.feed.box]]) {
    const c = $(id), ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    if (!box) continue;
    const [x, y, w, h] = box, k = Math.min(c.width / w, c.height / h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, x, y, w, h, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k);
  }
  put($("see-exp-text"), "EXP: ", [!last ? "–" : last.pct ? `${last.exp !== "" ? fmt(last.exp) + " " : ""}[${Number(last.pct).toFixed(2)}%]` : last.text ? `not sure yet, looks like ${last.text}` : "not found yet"]);
  put($("see-feed-text"), "Pickup messages: ", [!session.feed.spot ? "not found yet" : session.messages().join(", ") || "none on screen"]);
  put($("see-meso-text"), "Meso total: ", [!last ? "–" : last.meso ? fmt(last.meso) : last.mesoText ? `not sure yet, looks like ${last.mesoText}` : "the inventory isn't open"]);
}

// ---------------------------------------------------------------- the level
let asked = false;
function askLevel(label = "What level is your character right now?") {
  asked = true;
  put($("prompt-label"), label); put($("prompt-error"), "");
  $("prompt-input").value = session.currentLevel() ?? store.get("mt.level", "") ?? "";
  $("prompt").hidden = false; $("prompt-input").focus();
}
$("prompt").onsubmit = e => {
  e.preventDefault();
  const lv = parseInt($("prompt-input").value, 10);
  if (!(lv >= 1 && lv <= 200)) { put($("prompt-error"), "Type your level as a number, like 55."); return; }
  session.setLevel(lv, true); store.set("mt.level", lv); $("prompt").hidden = true; render();
};
$("prompt-cancel").onclick = () => { $("prompt").hidden = true; };

// ---------------------------------------------------------------- pop-out
// A small always-on-top window to lay over the game on one screen.
// Chrome and Edge: a real little page (Document Picture-in-Picture).
// Elsewhere: the same numbers drawn into a video, shown with the browser's
// ordinary video picture-in-picture.
let pip = null;
const OV_SIZE = "mt.overlay.size";
async function popOut() {
  if (pip) { pip.focus?.(); return; }
  if (!("documentPictureInPicture" in window)) return popOutVideo();
  try { pip = await window.documentPictureInPicture.requestWindow(store.get(OV_SIZE, { width: 210, height: 80 })); }
  catch { return popOutVideo(); }
  const doc = pip.document;
  for (const sheet of document.styleSheets) try {
    // (the fonts' addresses are relative to the style sheet)
    const css = [...sheet.cssRules].map(r => r.cssText).join("\n").replace(/url\("?(fonts\/[^")]+)"?\)/g, (_, u) => `url("${new URL(u, location.href)}")`);
    doc.head.append(Object.assign(doc.createElement("style"), { textContent: css }));
  } catch { /* another site's (a browser extension's): not ours to read, nor needed */ }
  doc.documentElement.dataset.theme = document.documentElement.dataset.theme;
  doc.title = "Maple Tracker"; doc.body.className = "pip";
  doc.body.append($("mini").content.cloneNode(true));
  doc.querySelector("[data-k=toggle]").onclick = toggle;
  doc.querySelector("[data-k=stop]").onclick = stopSharing;
  // remember the size the player chose, for next time
  pip.addEventListener("resize", () => store.set(OV_SIZE, { width: pip.innerWidth, height: pip.innerHeight }));
  pip.addEventListener("pagehide", () => { pip = null; });
  overlayTip();
  render();
}
/** Sharing the whole screen with the pop-out on it: it would cover the game
 *  in the picture the tracker reads. Say so once. */
function overlayTip() {
  if (track?.getSettings?.().displaySurface === "monitor") toast("You're sharing your whole screen, so the pop-out is in the picture too. Keep it away from the game's bottom bar and bottom-right corner.");
}
/** EXP an hour; in % while the game shows only that and the level isn't set. */
const expText = s => (s.expHr === null && s.pctHr !== null && s.pctHr !== undefined ? `${s.pctHr.toFixed(1)}%` : s.expHr);
const overlayText = (s, v) => (v === null || v === undefined ? (s.running ? "…" : "–") : typeof v === "string" ? v : fmt(v));
function renderPip(s, bad) {
  if (pipVideo) drawOverlayCanvas(s);
  if (!pip) return;
  const q = k => pip.document.querySelector(`[data-k=${k}]`);
  const ov = pip.document.querySelector(".ov"), texts = [expText(s), s.mesoHr].map(v => overlayText(s, v)), note = !source ? "Not sharing" : !s.running ? "Paused" : bad?.[1] ?? "";
  ov.classList.toggle("paused", !s.running); ov.classList.toggle("noted", !!note);
  ov.style.setProperty("--n", Math.max(5, ...texts.map(t => t.length)));
  put(q("exphr"), texts[0]); put(q("mesohr"), texts[1]); put(q("note"), note); q("note").hidden = !note;
  put(q("toggle"), s.running ? "Pause" : "Resume"); q("toggle").hidden = q("stop").hidden = !source;
}

// Fallback: the overlay drawn on a canvas, streamed into a video, popped
// out with video picture-in-picture (Safari and older browsers). Firefox
// has no button for websites to call, but shows its own pop-out button on
// the video.
let pipVideo = null, pipCanvas = null;
async function popOutVideo() {
  if (!pipCanvas) {
    pipCanvas = el("canvas", { width: 400, height: 150 });
    pipVideo = el("video", { muted: true, playsInline: true, autoplay: true, className: "ov-video" });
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
  const c = pipCanvas, g = c.getContext("2d"), look = getComputedStyle(document.body), ink = look.color, mark = id => getComputedStyle(document.querySelector(`${id} .mark`)).backgroundColor;
  g.globalAlpha = 1; g.fillStyle = isDark() ? "#1b2630" : "#ffffff"; g.fillRect(0, 0, c.width, c.height);
  g.globalAlpha = s.running ? 1 : 0.55; g.textBaseline = "top";
  for (const [y, v, id, label] of [[8, expText(s), ".rate.exp", "EXP/hr"], [78, s.mesoHr, ".rate.meso", "mesos/hr"]]) {
    const text = overlayText(s, v);
    g.fillStyle = mark(id); g.fillRect(16, y + 12, 6, 38);
    g.font = "800 58px Nunito, system-ui, sans-serif"; g.fillStyle = ink; g.fillText(text, 34, y);
    const w = g.measureText(text).width;
    g.font = `600 22px ${look.fontFamily}`; g.globalAlpha *= 0.75; g.fillText(label, 44 + w, y + 28); g.globalAlpha /= 0.75;
  }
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
function newSession() {
  saveCurrent();                             // (the finished one stays in the history)
  const kept = saved.some(s => s.id === session.id);
  session.reset(); session.log = []; logAll = false;
  render(); renderPast();
  if (source) toast(kept ? "Saved. Counting from zero again." : "Counting from zero again.");
}
function help() { $("trouble").open = true; $("trouble").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }
/** Hand over a file. */
function save(name, blob) { const a = el("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
const csv = rows => new Blob([rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });

$("share").onclick = $("share-again").onclick = shareWindow;
$("done-new").onclick = () => { newSession(); shareWindow(); };
$("stop").onclick = stopSharing;
$("toggle").onclick = toggle;
$("reset").onclick = newSession;
$("popout").onclick = popOut;
$("notice-see").onclick = help;
$("loot-on").onchange = e => { store.set(LOOT_ON_KEY, e.target.checked); applyLoot(); render(); };
$("set-level").onclick = $("set-level-2").onclick = () => { askLevel(); $("prompt").scrollIntoView({ block: "center" }); };
$("refind").onclick = () => { session.relocate(); toast("Looking for the game again."); };
$("file").onchange = e => { const f = e.target.files[0]; if (f) openVideo(f); e.target.value = ""; };
$("sessions-csv").onclick = () => save("maple-tracker-sessions.csv", csv([
  ["start", "end", "played_s", "level_start", "level_end", "pct_start", "pct_end", "exp", "pct_gained", "exp_per_hr", "mesos", "mesos_per_hr", "mesos_spent", "level_ups", "exp_lost", "items", "maps"],
  ...saved.map(s => [new Date(s.start).toISOString(), new Date(s.end).toISOString(), s.played, s.levelStart, s.levelEnd,
    s.pctStart, s.pctEnd, s.exp, s.pctGained, s.exp !== null && s.played ? Math.round(s.exp / (s.played / 3600)) : "",
    s.mesos, s.mesos !== null && s.played ? Math.round(s.mesos / (s.played / 3600)) : "", s.mesoSpent, s.levelUps, s.expLost,
    (s.loot || []).map(([name, n]) => `${n} ${name}`).join("; "), (s.maps || []).join("; ")])]));
$("sessions-clear").onclick = () => {
  if (!saved.length || !confirm("Delete all past sessions? This can't be undone.")) return;
  saved = []; store.set(SESS_KEY, saved); renderPast();
};
$("download").onclick = () => {
  const cols = ["time", "text", "exp", "pct", "decision", "gained", "mesoText", "meso", "mesoDecision", "pickups", "pickupMesos", "note", "item", "itemResult", "itemDetail", "itemPicture"];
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
  const secs = (Date.now() - spent.since) / 1000, r = n => Math.round(n * 100) / 100, spot = p => (p ? `${Math.round(p.x ?? p.xr)},${Math.round(p.y ?? p.yb)} x${r(p.sy)}` : "not found");
  rows.unshift({ time: new Date().toISOString(), decision: "info", note: `version __VERSION__; picture ${session.size?.join("x") ?? "none"}; EXP at ${spot(session.hud.spot)}; messages at ${spot(session.feed.spot)}; `
    + `${COPIES ? "copied" : "drawn"}, ${r(spent.pictures / Math.max(1, secs))} pictures a second, ${r(spent.ms / Math.max(1, spent.pictures))} ms each, at most ${r(spent.worst)} ms; ${navigator.userAgent}${spent.error ? `; error ${spent.error}` : ""}` });
  save(`maple-tracker-readings-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`, csv([cols, ...rows.map(q => cols.map(c => q[c]))]));
};
$("snapshot").onclick = async () => {
  if (!source) { toast("Share the game window first."); return; }
  // On one screen the page itself covers the game: give time to switch back.
  toast("Saving a picture in 5 seconds. Switch to the game now.");
  await new Promise(r => setTimeout(r, 5000));
  let src = video;
  if (following) {                           // (a look of our own at the share)
    const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
    src = (await reader.read()).value; reader.cancel().catch(() => {});
  }
  const w = src?.codedWidth || src?.videoWidth, h = src?.codedHeight || src?.videoHeight;
  if (!source || !w) { toast("Share the game window first."); return; }
  const c = el("canvas", { width: w, height: h });
  c.getContext("2d").drawImage(src, 0, 0);
  src.close?.();
  c.toBlob(b => save("maple-tracker-what-it-sees.png", b), "image/png");
};

// ------------------------------------------------------------ light or dark
const isDark = () => document.documentElement.dataset.theme !== "light";
function showTheme() {
  $("theme").querySelector("use").setAttribute("href", isDark() ? "#i-sun" : "#i-moon");
  document.querySelector("meta[name=theme-color]").content = isDark() ? "#141c24" : "#ffffff";
  if (pip) pip.document.documentElement.dataset.theme = document.documentElement.dataset.theme;
}
$("theme").onclick = () => { const t = isDark() ? "light" : "dark"; document.documentElement.dataset.theme = t; store.set("mt.theme", t); showTheme(); };
showTheme();

if (!navigator.mediaDevices?.getDisplayMedia) {
  put($("start-title"), "Open this page on a computer");
  put($("start-text"), "Phones and tablets can't share a window with a page. On a computer, Chrome or Edge works best.");
  $("share").hidden = true; document.querySelector(".start .fine").hidden = true;
}
applyLoot();
const over = () => document.querySelector(".bar").classList.toggle("over", scrollY > 6);      // (it gets a background once something's under it)
addEventListener("scroll", over, { passive: true }); over();
window.__mapleTracker = { session };       // (for the browser tests)
renderPast(); render();
