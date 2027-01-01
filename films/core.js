/* Films in Two on the Couch: data. The screen is in films/app.js.
   Scores, swipes, seen, hidden and the watchlist live in the app's own database (SAApp.db: this phone, or the shared couch), each in a
   collection of its own: film ids (TMDB) and show ids (Trakt) overlap, so films never share one with shows.
   Film data comes from TMDB, watch history and watchlist from the Trakt account that is linked in the app (optional).
   Recommendations use the very same model as the shows (web/model3.js). */
const A = window.SAApp; // the series app: storage, couch, Trakt link
export const CFG = window.TOTC_CONFIG || {};
const tx = window.tx, I18N = window.I18N;
export const DAY = 864e5;
export const SOLO = I18N.solo; // watching alone: only person a counts (web/app.js)
export const P2 = SOLO ? ["a"] : ["a", "b"], ALL = SOLO ? "a" : "s";
export const other = p => p === "a" ? "b" : "a";
/* cinema times and "in the cinema" lists come after 1.4: everything is there, but switched off */
export const CINEMA = false;

const PRE = "totc.f."; // starts with "totc." so leaving the demo clears it too
export const ls = {get: k => A.ls.get(PRE + k), set: (k, v) => A.ls.set(PRE + k, v)};
let hooks = {changed: () => {}, toast: () => {}, progress: () => {}};
export const setHooks = h => { hooks = {...hooks, ...h}; };

/* ---------- settings of this phone; names, seat and streaming services are those of the app ---------- */
export const ST = Object.assign({tWho: "s", rWho: "s", time: "all", mood: "all", where: "home", since: 0, withSeen: false, onlyMine: true, auto: false, told: {}, cinema: ""}, ls.get("set"));
if (!CINEMA) ST.where = "home";
if (SOLO) ST.tWho = ST.rWho = "a";
if (!ST.v) { ST.v = 2; ST.since = 0; } // the first test version left out everything from before 2000
export const saveST = () => { if (!ls.set("set", ST)) hooks.toast(tx("Saving failed. Please try again.")); };
const raw = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
export const nm = p => raw(p === "a" ? "totc.nameA" : "totc.nameB") || tx(p === "a" ? "Partner 1" : "Partner 2");
export const seat = () => (A.ls.get("totc.hh") || {}).seat || null; // which phone of the couch this is
export const me = () => SOLO ? "a" : seat() || (raw("totc.me") === "b" ? "b" : "a");
export const setMe = p => { if (!seat()) try { localStorage.setItem("totc.me", p); } catch (e) {} };
/* one Trakt account for both, or one each */
export const sep = () => !!A.ls.get("totc.sep") && !!seat();

/* ---------- store: ratings {p,id,s,at} (-1 = not seen), swipe {p,id,v,at}, skips {p,id,at}, ticks {id,a,b,at,w,c,by,imp} (c = the date of a check-off here, by = the phone that did it, imp = the phone that brought it in from Trakt; w = when you watched it, 0 = not known, null = taken out of Trakt), watch {id,at,off} ---------- */
const COLLS = ["ratings", "swipe", "skips", "ticks", "watch"];
const isId = x => Number.isInteger(x) && x > 0;
// what the other phone sends is checked before use: anything odd is left out
const VALID = {
  ratings: (k, d) => P2.includes(d.p) && isId(d.id) && Number.isInteger(d.s) && d.s >= -1 && d.s <= 4 && k === d.p + "_" + d.id,
  swipe: (k, d) => P2.includes(d.p) && isId(d.id) && (d.v === 0 || d.v === 1) && Number.isFinite(d.at) && k === d.p + "_" + d.id,
  skips: (k, d) => P2.includes(d.p) && isId(d.id) && k === d.p + "_" + d.id,
  ticks: (k, d) => isId(d.id) && k === String(d.id),
  watch: (k, d) => isId(d.id) && k === String(d.id),
};
export const db = {};
for (const c of COLLS) db[c] = new Map();
const at = (c, id) => "film_" + c + "/" + id;
let DB = null, tickT = null;
export let blocked = false;    // the server doesn't take films (yet)
export let services = [];      // your streaming services, shared with the shows
let complete = false;          // everything has come in from the server. Until then nothing from Trakt is added: it could overwrite what we just don't see yet
let partnerFilms = null;       // has the partner's phone opened films? null = not known yet
/* the partner's phone still has a version without films: nothing done here can reach them */
export const partnerBehind = () => !!seat() && partnerFilms === false;
const same = (m, o) => { if (m.size !== o.size) return false; for (const [k, d] of m) { const x = o.get(k); if (!x || JSON.stringify(x) !== JSON.stringify(d)) return false; } return true; };
/* On a couch: the last known state, kept on this phone, so films can be shown while the couch still has to answer. Only to look at */
const hid = () => { try { return (JSON.parse(localStorage.getItem("totc.hh")) || {}).hid || null; } catch (e) { return null; } };
export function fromSnap() {
  const s = ls.get("snap"); if (!s || !s.c || !hid() || s.hid !== hid()) return false;
  for (const c of COLLS) for (const [k, d] of s.c[c] || []) if (d && typeof d === "object" && VALID[c](k, d)) db[c].set(k, d);
  services = Array.isArray(s.services) ? s.services : []; partnerFilms = s.partner ?? null; dirty(true); return true;
}
let snapT = null; const came = new Set();
const saveSnap = () => { clearTimeout(snapT); snapT = null; if (DB && DB.kind === "shared" && came.size === COLLS.length && hid()) ls.set("snap", {hid: hid(), c: Object.fromEntries(COLLS.map(c => [c, [...db[c]]])), services, partner: partnerFilms}); };
const snapSoon = () => { if (!snapT) snapT = setTimeout(saveSnap, 1500); };
addEventListener("pagehide", () => { if (snapT) saveSnap(); });
/* follow what is stored. Ready once everything has come in for the first time, or after a few seconds without a connection */
export async function open() {
  DB = await A.db();
  const sureOf = [];
  const first = COLLS.map(c => new Promise(res => { let sure; sureOf.push(new Promise(r => { sure = r; })); DB.collection("film_" + c).onSnapshot(q => {
    const m = new Map(); for (const d of q.docs) { const x = d.data(); if (x && typeof x === "object" && VALID[c](d.id, x)) m.set(d.id, x); }
    const first1 = !came.has(c); came.add(c); snapSoon();
    if (first1 || !same(m, db[c])) { db[c].clear(); for (const [k, d] of m) db[c].set(k, d); changed(c); if (c === "watch") wlFromPartner(); if (c === "ticks" && sep() && T.me && complete) { clearTimeout(tickT); tickT = setTimeout(sync, 15000); } }
    res(); if (!q.cached) sure();
  }, e => { console.warn(c, e); if (e && e.code === "permission-denied" && !blocked) { blocked = true; hooks.changed("blocked"); } res(); }, true); }));
  let late = false; Promise.all(sureOf).then(() => { complete = true; if (late) sync(); });
  DB.doc("meta/services").onSnapshot(s => { const l = s.exists && Array.isArray((s.data() || {}).list) ? s.data().list.filter(x => typeof x === "string") : []; if (l.join() !== services.join()) { services = l; snapSoon(); hooks.changed("services"); } }, () => {});
  if (seat()) {
    DB.doc("meta/films_" + seat()).set({at: Date.now()}).catch(() => {});
    DB.doc("meta/films_" + other(seat())).onSnapshot(s => { const v = !!s.exists; if (v !== partnerFilms) { partnerFilms = v; snapSoon(); hooks.changed("partner"); } }, () => {});
  }
  await Promise.race([Promise.all(first), new Promise(z => setTimeout(z, 5000))]);
  await new Promise(z => setTimeout(z, 0)); late = !complete;
}
export function setServices(l) { services = l; DB.doc("meta/services").set({list: l, at: Date.now()}).catch(fail); hooks.changed("services"); }
const svcKey = n => String(n).toLowerCase().replace(/\s*(\+|plus)$/, "").replace(/\s+/g, " ").trim(); // the same service is written in more than one way
export const same1 = (x, y) => svcKey(x) === svcKey(y);
export const mine = n => services.some(s => same1(s, n));
export const toggleService = n => setServices(mine(n) ? services.filter(s => svcKey(s) !== svcKey(n)) : [...services, n]);

function changed(c) { if (c === "ratings" || c === "skips" || c === "ticks") dirty(); hooks.changed(c); }
const fail = e => { console.warn(e); hooks.toast(e && e.code === "permission-denied" ? tx("Films can't be shared on your couch yet. Try again later.") : tx("Saving failed. Please try again.")); };
export function put(c, id, d) { id = String(id); db[c].set(id, d); DB.doc(at(c, id)).set(d).catch(fail); changed(c); }
export function merge(c, id, d) { id = String(id); db[c].set(id, {...(db[c].get(id) || {}), ...d}); DB.doc(at(c, id)).merge(d).catch(fail); changed(c); }
export function del(c, id) { id = String(id); if (!db[c].delete(id)) return; DB.doc(at(c, id)).delete().catch(fail); changed(c); }

/* ---------- who saw what, scores, hidden ---------- */
export const rate = (p, id) => { const r = db.ratings.get(p + "_" + id); return r ? r.s : undefined; };
export const seen = (p, id) => { const r = rate(p, id); if (r !== undefined) return r >= 0; const t = db.ticks.get(String(id)); return !!(t && t[p]); };
export const known = id => rate("a", id) !== undefined || rate("b", id) !== undefined || !!(db.ticks.get(String(id)) || {}).a || !!(db.ticks.get(String(id)) || {}).b;
export const hidden = id => db.skips.has("a_" + id) || db.skips.has("b_" + id);
export const nRated = p => { let n = 0; for (const r of db.ratings.values()) if (r.p === p && r.s >= 0) n++; return n; };
const wrote = new Set(); // scores given on this phone: Undo only takes those back, not what your partner just filled in
export const setRate = (p, id, s) => { const at = Date.now(); if (s === null) return del("ratings", p + "_" + id); wrote.add(p + "_" + id + "@" + at); put("ratings", p + "_" + id, {p, id, s, at}); };
export const isMine = r => wrote.has(r.p + "_" + r.id + "@" + r.at);
export const setSeen = (who, id, on, w) => { for (const p of who) if (on && rate(p, id) === -1) del("ratings", p + "_" + id); merge("ticks", id, {id, ...Object.fromEntries(who.map(p => [p, on ? 1 : 0])), at: Date.now(), imp: null, ...(w ? {w, c: w, by: mySeat()} : {})}); };
const mySeat = () => seat() || A.ls.get("totc.own") || "a";
export const hide = (who, id) => { for (const p of who) put("skips", p + "_" + id, {p, id, at: Date.now()}); };
export const unhide = id => { for (const p of P2) del("skips", p + "_" + id); };
/* every film one of you has seen or scored, the last one first */
export function seenIds() {
  const at = new Map(), up = (id, t) => at.set(id, Math.max(at.get(id) || 0, t || 0));
  for (const r of db.ratings.values()) if (r.s >= 0) up(r.id, r.at);
  for (const t of db.ticks.values()) if (seen("a", t.id) || seen("b", t.id)) up(t.id, t.at);
  return [...at].sort((x, y) => y[1] - x[1]).map(x => x[0]);
}
export const unscored = p => { const o = []; for (const t of db.ticks.values()) if (t[p] && rate(p, t.id) === undefined) o.push(t); return o.sort((x, y) => (y.at || 0) - (x.at || 0)).map(t => t.id); };

/* ---------- swipes: a yes or a no counts for a week ---------- */
const WEEK = 7 * DAY;
/* "a*" / "b*" = that person choosing alone tonight: kept by the app on this phone (SAApp.eve), never shared */
export const vote = (p, id) => { if (p[1]) { const y = A.eve.votes("f", p[0])[id]; return y ? y[0] : null; } const x = db.swipe.get(p + "_" + id); return x && Date.now() - x.at < WEEK ? x.v : null; };
export const dropVote = (p, id) => p[1] ? (A.eve.vote("f", p[0], id, null), hooks.changed("films")) : del("swipe", p + "_" + id);
export const setVote = (p, id, v) => p[1] ? (A.eve.vote("f", p[0], id, v), hooks.changed("films")) : put("swipe", p + "_" + id, {p, id, v, at: Date.now()});
export function matches(p) {
  if (p) return Object.entries(A.eve.votes("f", p[0])).filter(([id, [v, at]]) => { const t = db.ticks.get(id); return v === 1 && !hidden(+id) && !(t && t[p[0]] && t.at > at); }).sort((x, y) => y[1][1] - x[1][1]).map(([id]) => +id);
  const out = [];
  for (const x of db.swipe.values()) if (x.p === "a" && vote("a", x.id) === 1 && (SOLO || vote("b", x.id) === 1) && !hidden(x.id)) {
    const at = Math.max(x.at, (db.swipe.get("b_" + x.id) || x).at), t = db.ticks.get(String(x.id));
    if (!(t && t.at > at && (t.a || t.b))) out.push({id: x.id, at}); // watched since: no longer a match
  }
  return out.sort((x, y) => y.at - x.at).map(x => x.id);
}

/* ---------- Trakt: the account that is linked in the app ---------- */
export const T = ls.get("trakt") || {}; // {me: {who, watched: [], wl: [], at}}; only there while an account is linked
const saveT = () => ls.set("trakt", T);
/* whose films this phone's account holds: with an account each only your own, otherwise of you both */
export const slots = () => [{k: "me", own: sep() ? [seat()] : P2}];
export const linked = () => slots().filter(s => T[s.k]);
/* linking happens in the settings: see here whether there is an account, and whether it is still the same one.
   What still waits only goes to the account it was meant for */
async function readLink() {
  if (A.demo() || !(await A.linked())) { if (T.me) { ls.set("last", T.me.who); delete T.me; saveT(); hooks.changed("trakt"); } return false; }
  let who = A.ls.get("totc.slug") || null; // empty after linking again: it can be another account now, so ask
  if (!who) { who = await A.whoami().catch(() => null); if (who) A.ls.set("totc.slug", who); }
  if (!who) throw new Error(tx("Can't reach Trakt")); // send nothing until we know whose account this is
  if (T.me && T.me.who === who) return true;
  if ((T.me ? T.me.who : ls.get("last")) !== who) { QU = []; saveQ(); }
  T.me = {who, watched: [], wl: [], at: 0}; ls.set("last", who); saveT(); hooks.changed("trakt"); return true;
}
async function api(k, method, path, body) {
  const t = await A.token();
  const r = await A.http(method, "https://api.trakt.tv" + path, {"Content-Type": "application/json", "User-Agent": "TwoOnTheCouch", "trakt-api-version": "2", "trakt-api-key": CFG.traktClientId, Authorization: "Bearer " + t.access_token}, body);
  if (r.status === 401) throw Object.assign(new Error(tx("Please link Trakt again")), {code: "relogin"});
  if (r.status >= 400) throw Object.assign(new Error(tx("Trakt error {code}", {code: r.status})), {status: r.status});
  return r;
}
async function pages(k, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await api(k, "GET", `${path}${path.includes("?") ? "&" : "?"}page=${page}&limit=250`);
    const l = Array.isArray(r.data) ? r.data : []; out.push(...l);
    if (page >= +(r.headers["x-pagination-page-count"] || 1) || !l.length) return out;
  }
}
const tmdbId = x => x && x.movie && x.movie.ids && x.movie.ids.tmdb;
async function fetchWatched(k) { const m = new Map(); for (const x of await pages(k, "/sync/watched/movies")) if (isId(tmdbId(x))) m.set(tmdbId(x), Date.parse(x.last_watched_at) || 0); return m; }
/* films seen in Trakt. With one shared account Trakt can't tell who watched: both, unless this app already knows something about that film */
function importSeen(slot, dates) {
  const rows = [];
  for (const [id, when] of dates) {
    const who = sep() ? slot.own.filter(p => rate(p, id) === undefined && !(db.ticks.get(String(id)) || {})[p]) : known(id) || db.ticks.has(String(id)) ? [] : slot.own;
    // the date counts for the watch time. Watched again on Trakt: the last time
    const t = db.ticks.get(String(id)) || {}, w = when > 0 && (t.w == null || t.w > 0 && when > t.w + DAY) ? {w: when} : null;
    if (who.length || w) rows.push([String(id), {id, ...Object.fromEntries(who.map(p => [p, 1])), at: t.at || Date.now(), ...w, ...(who.length === 2 ? {imp: mySeat()} : {})}]);
  }
  if (!rows.length) return;
  for (const [k, d] of rows) db.ticks.set(k, {...(db.ticks.get(k) || {}), ...d});
  DB.bulk(rows.map(([k, d]) => [at("ticks", k), d])).catch(fail);
  changed("ticks");
}
let syncing = null;
export function sync() { return syncing || (syncing = doSync().finally(() => { syncing = null; hooks.changed("trakt"); })); }
async function doSync() {
  let err = null;
  try { await readLink(); } catch (e) { return e; }
  await flush();
  for (const s of linked()) {
    try {
      const w = await fetchWatched(s.k), wl = (await pages(s.k, "/sync/watchlist/movies")).map(tmdbId).filter(isId);
      if (!T[s.k]) continue; // unlinked meanwhile
      const had = new Set(T[s.k].wl), gone = T[s.k].watched.filter(id => !w.has(id)), firstTime = !T[s.k].at;
      Object.assign(T[s.k], {watched: [...w.keys()], wl, at: Date.now()}); saveT();
      if (!complete || blocked) continue;
      importSeen(s, w); noLonger(gone); if (sep()) eachOwn(w);
      // taken off the watchlist on Trakt itself
      for (const d of [...db.watch.values()]) {
        if (QU.some(q => q.id === d.id && q.kind !== "history")) continue;
        if (!sep() && !d.off && had.has(d.id) && !wl.includes(d.id)) del("watch", d.id);
        if (!firstTime && d.off && !had.has(d.id) && wl.includes(d.id)) del("watch", d.id); // put on again on Trakt
      }
      wlFromPartner();
    } catch (e) { console.warn(e); err = e; if (e.code === "relogin") A.markRelogin(); }
  }
  return err;
}
/* waiting line to Trakt: survives closing the app; a film is never added twice */
let QU = ls.get("q") || []; // {kind: history|add|remove, id, at, k, tried, w}: at = when it was put in line, w = when you watched it, if that was earlier
const seenAt = q => q.w || q.at;
const dateOf = id => { const w = (db.ticks.get(String(id)) || {}).w; return w > 0 ? w : 0; };
const saveQ = () => ls.set("q", QU.length ? QU : null);
export const waiting = () => { const k = linked().map(s => s.k); return QU.filter(q => k.includes(q.k)).length; };
const HOLD = 6000; // time to undo
/* sent by itself after a score: wait longer, and not at the same moment as the other phone, so one of them sees that Trakt already has it */
const hold = q => q.auto === 2 ? 1000 : q.auto ? (seat() === "b" ? 45000 : 20000) : HOLD;
let flushT = null;
function enqueue(kind, id, ks, at, auto, w) { for (const k of ks) if (!QU.some(q => q.k === k && q.id === id && q.kind === kind)) QU.push({kind, id, at, k, ...(auto ? {auto} : {}), ...(w ? {w} : {})}); saveQ(); later(auto === 2 ? 1500 : 0); }
function later(ms) { clearTimeout(flushT); flushT = setTimeout(() => flush(), ms || HOLD + 200); }
let flushing = null;
export function flush() { return flushing || (flushing = doFlush().finally(() => { flushing = null; })); }
async function doFlush() {
  if (!QU.length) return;
  try { await readLink(); } catch (e) { return later(60000); }
  let again = false;
  for (const s of linked()) for (const kind of ["history", "add", "remove"]) {
    const todo = QU.filter(q => q.k === s.k && q.kind === kind && Date.now() - q.at >= hold(q)); if (!todo.length) continue;
    const done = l => { QU = QU.filter(q => !l.includes(q)); saveQ(); };
    try {
      let l = todo;
      if (kind === "history" && (seat() || l.some(q => q.tried || q.auto))) {
        // sent before without an answer, or the other phone was first: maybe Trakt has it
        const w = await fetchWatched(s.k), have = l.filter(q => w.has(q.id) && (q.auto || q.tried && Math.abs(w.get(q.id) - seenAt(q)) < 2000 || seat() && !sep() && Math.abs(w.get(q.id) - seenAt(q)) < DAY / 2)); done(have); l = l.filter(q => !have.includes(q));
        if (have.length && T[s.k]) { T[s.k].watched = [...new Set([...T[s.k].watched, ...have.map(q => q.id)])]; saveT(); }
      }
      for (let i = 0; i < l.length; i += 100) {
        const part = l.slice(i, i + 100); part.forEach(q => { q.tried = 1; }); saveQ();
        const movies = part.map(q => ({ids: {tmdb: q.id}, ...(kind === "history" ? {watched_at: new Date(seenAt(q)).toISOString()} : {})}));
        const r = await api(s.k, "POST", {history: "/sync/history", add: "/sync/watchlist", remove: "/sync/watchlist/remove"}[kind], {movies});
        done(part);
        const miss = new Set((((r.data || {}).not_found || {}).movies || []).map(m => m.ids && m.ids.tmdb)), ok = part.map(q => q.id).filter(id => !miss.has(id)), t = T[s.k];
        if (miss.size) hooks.toast(tx(miss.size === 1 ? "Trakt doesn't know 1 film" : "Trakt doesn't know {n} films", {n: miss.size}));
        if (t) { if (kind === "history") t.watched = [...new Set([...t.watched, ...ok])]; if (kind === "add") t.wl = [...new Set([...t.wl, ...ok])]; if (kind === "remove") t.wl = t.wl.filter(id => !ok.includes(id)); saveT(); }
        
      }
    } catch (e) {
      console.warn(e);
      if (e.code === "relogin") { A.markRelogin(); break; }
      if ([400, 404, 420, 422].includes(e.status)) { done(todo.filter(q => q.tried)); hooks.toast(e.status === 420 ? tx("Your Trakt watchlist is full") : e.message); }
      else again = true; // offline, busy or refused for now: keep waiting
    }
  }
  const nx = QU.filter(q => linked().some(s => s.k === q.k)).map(q => hold(q) - Date.now() + q.at).filter(x => x > 0); if (nx.length) later(Math.min(...nx) + 200); else if (again) later(60000);
  hooks.changed("trakt");
}
const histSlots = who => linked().filter(s => s.own.some(p => who.includes(p))).map(s => s.k);
/* an account each. Before that was switched on, films from one account counted for both: take back the other person, unless they scored it.
   And what the other phone checked off for you both goes to this account too */
function eachOwn(w) {
  const me = seat(), o = other(me), rows = [], tried = ls.get("both") || {};
  for (const t of db.ticks.values()) {
    if (t.imp === me && t[o] && rate(o, t.id) === undefined) rows.push([String(t.id), {id: t.id, [o]: 0, imp: null}]);
    if (t[me] && t.by === o && t.c > 0 && t.c === t.w && Date.now() - t.c > 10000 && Date.now() - t.c < 30 * DAY && !w.has(t.id) && tried[t.id] !== t.c) { tried[t.id] = t.c; enqueue("history", t.id, ["me"], Date.now(), 2, t.c); }
  }
  ls.set("both", tried);
  if (!rows.length) return;
  for (const [k, d] of rows) db.ticks.set(k, {...db.ticks.get(k), ...d});
  DB.bulk(rows.map(([k, d]) => [at("ticks", k), d])).catch(fail); changed("ticks");
}
/* taken out of the history on Trakt itself: no watch time any more. Scores and "seen" stay. When it comes back, so does the date */
function noLonger(ids) { const rows = ids.filter(id => (db.ticks.get(String(id)) || {}).w > 0 && !QU.some(q => q.id === id && q.kind === "history")).map(id => [String(id), {id, w: null}]); if (!rows.length) return; for (const [k, d] of rows) db.ticks.set(k, {...db.ticks.get(k), ...d}); DB.bulk(rows.map(([k, d]) => [at("ticks", k), d])).catch(fail); changed("ticks"); }
/* sent to Trakt because of a score, with today's date: that isn't when you watched it, so it doesn't count as watch time */
function noDate(ids) { const rows = ids.filter(id => (db.ticks.get(String(id)) || {}).w == null).map(id => [String(id), {id, w: 0, at: (db.ticks.get(String(id)) || {}).at || Date.now()}]); if (!rows.length) return; for (const [k, d] of rows) db.ticks.set(k, {...(db.ticks.get(k) || {}), ...d}); DB.bulk(rows.map(([k, d]) => [at("ticks", k), d])).catch(fail); }
export function toHistory(who, id, at, auto) { if (auto) noDate([id]); enqueue("history", id, histSlots(who), at, auto, auto && dateOf(id)); }
/* not seen after all: take back what still waits */
export function cancelHistory(id) { QU = QU.filter(q => { const s = slots().find(x => x.k === q.k); return !(q.kind === "history" && q.id === id && !q.tried && s && !s.own.some(p => seen(p, id))); }); saveQ(); }
export function undoHistory(id, at) { QU = QU.filter(q => !(q.kind === "history" && q.id === id && q.at === at && !q.tried)); saveQ(); }
/* seen or scored here, not in Trakt yet */
export const toSend = s => { const have = new Set(T[s.k].watched), w = new Set(QU.filter(q => q.k === s.k && q.kind === "history").map(q => q.id)); return seenIds().filter(id => s.own.some(p => seen(p, id)) && !have.has(id) && !w.has(id)); };
export async function sendSeen(k) {
  const s = linked().find(x => x.k === k); if (!s) return;
  const e = await sync(); if (e) throw e; // look first what is there
  const at = Date.now() - HOLD, ids = toSend(s); noDate(ids); for (const id of ids) if (!QU.some(q => q.k === k && q.id === id && q.kind === "history")) QU.push({kind: "history", id, at, k, ...(dateOf(id) ? {w: dateOf(id)} : {})});
  saveQ(); await flush();
  if (QU.some(q => q.k === k && q.kind === "history" && q.at === at)) throw new Error(tx("Can't reach Trakt"));
  return ids.length;
}
/* watchlist: yours in Trakt plus what you add here. Taking a film off leaves a note ("off"), so the other phone and its Trakt follow */
const wlDoc = id => db.watch.get(String(id));
export const onWl = id => { const d = wlDoc(id); return d ? !d.off : !QU.some(q => q.kind === "remove" && q.id === id) && linked().some(s => T[s.k].wl.includes(id)); };
export const wlIds = () => [...new Set([...[...db.watch.values()].sort((x, y) => (y.at || 0) - (x.at || 0)).map(d => d.id), ...linked().flatMap(s => T[s.k].wl)])].filter(onWl);
export function setWl(id, on) {
  const l = linked();
  if (on) { QU = QU.filter(q => !(q.kind === "remove" && q.id === id)); put("watch", id, {id, at: Date.now()}); enqueue("add", id, l.filter(s => !T[s.k].wl.includes(id)).map(s => s.k), Date.now()); }
  else { const inT = l.filter(s => T[s.k].wl.includes(id) || QU.some(q => q.k === s.k && q.kind === "add" && q.id === id && q.tried)).map(s => s.k); QU = QU.filter(q => !(q.kind === "add" && q.id === id)); put("watch", id, {id, off: 1, at: Date.now()}); enqueue("remove", id, inT, Date.now()); }
  hooks.changed("watch");
}
/* the other phone took something off the shared list, or put it on: the shared Trakt account follows. Nobody's own account does */
function wlFromPartner() {
  if (sep()) return;
  for (const s of linked()) for (const d of db.watch.values()) {
    if (QU.some(q => q.id === d.id && q.k === s.k && q.kind !== "history")) continue;
    if (d.off && T[s.k].wl.includes(d.id)) enqueue("remove", d.id, [s.k], Date.now());
  }
}

/* ---------- TMDB ---------- */
/* no country chosen (travellers): the one of the phone */
export const CC = () => { if (I18N.country !== "ALL") return I18N.country; const m = /-([A-Z]{2})$/i.exec(navigator.language || ""); return m ? m[1].toUpperCase() : "US"; };
async function tmdb(path, params) {
  const u = new URL(CFG.tmdbProxy ? location.origin + CFG.tmdbProxy + path : "https://api.themoviedb.org/3" + path), key = CFG.tmdbKey || "", h = {};
  for (const [k, v] of Object.entries({language: I18N.lang === "en" ? "en-US" : I18N.lang + "-" + (I18N.lang === "nl" ? "NL" : CC()), ...params})) u.searchParams.set(k, v);
  if (CFG.tmdbProxy) { /* web version: the server adds the key */ } else if (key.startsWith("ey")) h.Authorization = "Bearer " + key; else u.searchParams.set("api_key", key);
  for (let i = 0; ; i++) {
    const r = await fetch(u, {headers: h});
    if (r.status === 429 && i < 3) { await new Promise(z => setTimeout(z, 1500 * (i + 1))); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("TMDB " + r.status);
    return r.json();
  }
}
const GENRE = {28: "action", 12: "adventure", 16: "animation", 35: "comedy", 80: "crime", 99: "documentary", 18: "drama", 10751: "family", 14: "fantasy", 36: "history",
  27: "horror", 10402: "music", 9648: "mystery", 10749: "romance", 878: "science-fiction", 10770: "tv-movie", 53: "thriller", 10752: "war", 37: "western"};
export const GN = {action: "Action", adventure: "Adventure", animation: "Animation", comedy: "Comedy", crime: "Crime", documentary: "Documentary", drama: "Drama", family: "Family", fantasy: "Fantasy", history: "History", horror: "Horror",
  music: "Music", mystery: "Mystery", romance: "Romance", "science-fiction": "Science fiction", "tv-movie": "TV film", thriller: "Thriller", war: "War", western: "Western"};
const KW_STOP = new Set(["based on novel or book", "duringcreditsstinger", "aftercreditsstinger", "woman director", "sequel", "remake"]);
const PV = {"Amazon Prime Video": "Prime Video", "Amazon Prime Video with Ads": "Prime Video", "Netflix Standard with Ads": "Netflix", "Disney Plus": "Disney+", "Apple TV Plus": "Apple TV+", "Max": "HBO Max", "Paramount Plus": "Paramount+", "Paramount Plus Premium": "Paramount+", "Paramount Plus Essential": "Paramount+", "Paramount+ with Showtime": "Paramount+", "Peacock Premium": "Peacock", "Peacock Premium Plus": "Peacock"};
const pvName = n => PV[String(n).trim()] || String(n).trim();
const notService = n => /channel|store|google play|youtube|rakuten|microsoft|apple tv$|fandango|vudu|plex|pathé thuis|meJane|cineville/i.test(n) && !/^apple tv\+?$/i.test(n);
/* streaming services in this country, best known first */
export let SERV = ls.get("serv"); // {cc, at, l: [{n, ids}]}
export async function fetchServices() {
  if (SERV && SERV.cc === CC() && Date.now() - SERV.at < 7 * DAY) return SERV.l;
  const r = await tmdb("/watch/providers/movie", {watch_region: CC()}), m = new Map(), pr = x => (x.display_priorities || {})[CC()] ?? x.display_priority ?? 999;
  for (const x of ((r || {}).results || []).sort((x, y) => pr(x) - pr(y))) { const n = pvName(x.provider_name); if (notService(n)) continue; if (!m.has(n)) m.set(n, {n, ids: []}); m.get(n).ids.push(x.provider_id); }
  SERV = {cc: CC(), at: Date.now(), l: [...m.values()].slice(0, 24)}; ls.set("serv", SERV);
  return SERV.l;
}

/* film data, kept on the phone. Language and country are part of it, so a change starts over */
const FKEY = I18N.lang + "-" + I18N.country, FV = 2;
const F = new Map();
{ const c = ls.get("films"); if (c && c.key === FKEY && c.v === FV) for (const f of c.l) if (!/[\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/.test(f.t)) F.set(f.id, f); } // unreadable title from before 1.4.1: fetch again
let saveFT = null;
const saveF = () => { if (!saveFT) saveFT = setTimeout(storeF, 1500); };
const storeF = () => { clearTimeout(saveFT); saveFT = null;
  if (F.size > 1200) { const keep = new Set([...seenIds(), ...wlIds(), ...pool.ids]); const spare = [...F.values()].filter(f => !keep.has(f.id)).sort((x, y) => x.at - y.at); for (const f of spare.slice(0, F.size - 900)) F.delete(f.id); }
  ls.set("films", {key: FKEY, v: FV, l: [...F.values()]}); };
addEventListener("pagehide", () => { if (saveFT) storeF(); });
const MINI = new Map(); // from lists and search: enough for a card
const mini = x => { const f = {id: x.id, t: x.title || x.original_title || "?", o: x.overview || "", y: +(x.release_date || "").slice(0, 4) || 0, rd: x.release_date || "", pp: x.poster_path || "", r: x.vote_count ? x.vote_average : null, v: x.vote_count || 0, g: (x.genre_ids || []).map(i => GENRE[i]).filter(Boolean)}; MINI.set(f.id, f); return f; };
function keep(d) {
  const loc = ((d.release_dates || {}).results || []).find(x => x.iso_3166_1 === CC()), rds = ((loc || {}).release_dates || []).filter(x => [2, 3, 4, 5].includes(x.type)).map(x => x.release_date.slice(0, 10)).sort();
  const w = ((d["watch/providers"] || {}).results || {})[CC()] || {}, vids = ((d.videos || {}).results || []).filter(v => v.site === "YouTube" && v.type === "Trailer");
  const f = {id: d.id, t: d.title || d.original_title || "?", o: (d.overview || "").slice(0, 500), y: +(d.release_date || "").slice(0, 4) || 0, rd: rds[0] || d.release_date || "", min: d.runtime || 0, pp: d.poster_path || "",
    r: d.vote_count ? Math.round(d.vote_average * 10) / 10 : null, v: d.vote_count || 0, fam: d.belongs_to_collection ? "c" + d.belongs_to_collection.id : "f" + d.id,
    g: (d.genres || []).map(x => GENRE[x.id]).filter(Boolean), kw: ((d.keywords || {}).keywords || []).map(k => k.name).filter(k => !KW_STOP.has(k)).slice(0, 15),
    cr: ((d.credits || {}).crew || []).filter(c => c.job === "Director").map(c => c.name).slice(0, 3), rel: ((d.recommendations || {}).results || []).map(x => x.id).slice(0, 20),
    pv: [...new Set([...(w.flatrate || []), ...(w.free || []), ...(w.ads || [])].map(x => pvName(x.provider_name)).filter(n => !notService(n)))], yt: (vids.find(v => v.iso_639_1 === I18N.lang) || vids[0] || {}).key || "", at: Date.now()};
  F.set(f.id, f); saveF(); return f;
}
export const fetchFilm = async id => { const d = await tmdb("/movie/" + id, {append_to_response: "watch/providers,keywords,credits,recommendations,videos,release_dates", include_video_language: "en,null," + I18N.lang}); if (!d || d.adult) { GONE.add(id); return null; }
  if (foreign(d)) { const e = await tmdb("/movie/" + id, {language: "en-US"}).catch(() => null); if (e && e.title) d.title = e.title; }
  return keep(d); };
/* no Dutch title on TMDB? Then it gives the original one: fine for French, unreadable for Japanese. Show the English one */
const SCRIPT = new Set(["ja", "ko", "zh", "cn", "th", "hi", "ta", "te", "ml", "kn", "bn", "mr", "pa", "ru", "uk", "bg", "sr", "mk", "el", "he", "ar", "fa", "ur", "ka", "hy"]);
const foreign = d => SCRIPT.has(d.original_language) && d.original_language !== I18N.lang && (!d.title || d.title === d.original_title);

const GONE = new Set(); // no longer on TMDB
async function batches(ids, fn, tick) { let i = 0, n = 0; const out = []; await Promise.all(Array.from({length: 8}, async () => { while (i < ids.length) { const id = ids[i++]; out.push(await fn(id).catch(e => { if (/Failed to fetch|Load failed|Network/i.test(String(e))) i = ids.length; return null; })); if (tick) tick(++n); } })); return out; }
/* a film for the screen; when it isn't here yet it is fetched in the background and the screen draws again */
const want = new Set(); let fetching = false;
export function film(id) { if (!isId(id)) return null; const f = F.get(id); if (f) return f; if (!GONE.has(id)) { want.add(id); if (!fetching) { fetching = true; setTimeout(fetchWanted, 0); } } return MINI.get(id) || (GONE.has(id) ? {id, t: tx("Film no longer available"), o: "", y: 0, rd: "", pp: "", r: null, v: 0, g: [], pv: [], gone: true} : null); }
export const peek = id => F.get(id) || MINI.get(id) || null; // without fetching
export const load = ids => batches(ids.filter(id => !F.has(id) && !GONE.has(id)), fetchFilm);
async function fetchWanted() {
  const ids = [...want].slice(0, 40); ids.forEach(id => want.delete(id));
  const got = await batches(ids, fetchFilm);
  fetching = false;
  if (got.some(Boolean)) hooks.changed("films"); // nothing came in (offline)? Then wait until something asks again
}
export const full = id => F.has(id);
export const isStale = id => { const f = F.get(id); return !f || Date.now() - f.at > 7 * DAY; };

/* ---------- lists for Discover ---------- */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
export { today };
export async function list(mode, page) {
  const cc = CC(), res = r => ({ids: ((r || {}).results || []).filter(x => !x.adult).map(x => mini(x).id), more: !!r && page < Math.min(r.total_pages || 1, 20)});
  if (mode === "cinema") return res(await tmdb("/movie/now_playing", {region: cc, page}));
  if (mode === "soon") { const r = await tmdb("/movie/upcoming", {region: cc, page}); const o = res(r); o.ids = o.ids.filter(id => MINI.get(id).rd > today()); return o; }
  return res(await tmdb("/discover/movie", {sort_by: "popularity.desc", "vote_count.gte": 50, page, watch_region: cc}));
}
export async function search(q) { const r = await tmdb("/search/movie", {query: q, include_adult: "false"}); return ((r || {}).results || []).filter(x => !x.adult).map(x => mini(x).id); }
/* films to score: what you have seen but not scored first, then by turns a popular and a highly rated one */
export async function toScore(p, n) {
  const out = unscored(p).slice(0, n), done = id => out.includes(id) || rate(p, id) !== undefined;
  await batches(out.filter(id => !full(id)), fetchFilm);
  const since = ST.since ? {"primary_release_date.gte": ST.since + "-01-01"} : {};
  const src = [{sort_by: "popularity.desc", "vote_count.gte": 3000}, {sort_by: "vote_average.desc", "vote_count.gte": 2500}].map(q => ({q, page: 1, l: []}));
  const next = async s => { for (;;) { while (s.l.length) { const id = s.l.shift(); if (!done(id)) return id; } if (!s.page) return null;
    const r = await tmdb("/discover/movie", {...s.q, ...since, page: s.page}); s.l = ((r || {}).results || []).map(x => mini(x).id); s.page = r && s.page < Math.min(r.total_pages || 1, 500) ? s.page + 1 : 0; } };
  for (let i = 0, dry = 0; out.length < n && dry < 2; i++) { const id = await next(src[i % 2]); if (id === null) { dry++; continue; } dry = 0; out.push(id); }
  return out;
}

const CLASSIC = {"primary_release_date.lte": "1999-12-31", "vote_average.gte": 6.8, "vote_count.gte": 1000};
/* ---------- candidates: watchlist, films like the ones you rate highly, on your services, in the cinema ---------- */
export let pool = ls.get("pool") || {ids: [], playing: [], at: 0}; if (pool.key !== FKEY) pool = {ids: [], playing: [], at: 0, key: FKEY};
export const playing = id => pool.playing.includes(id);
const POOL_AGE = 20 * 3600e3;
const likedSig = () => [...db.ratings.values()].filter(r => r.s >= 3).length;
// the list without its films (closed too soon, or the cache made room) is as good as no list
export const poolOld = () => pool.ids.filter(id => F.has(id)).length < Math.max(1, pool.ids.length / 2) || Date.now() - pool.at > POOL_AGE || Math.abs(likedSig() - (pool.liked || 0)) >= 5 || pool.svc !== services.join() || pool.since !== ST.since;
const mix = lists => { const o = new Set(); for (let i = 0; i < Math.max(...lists.map(l => l.length)); i++) for (const l of lists) if (i < l.length) o.add(l[i]); return [...o]; };
const provIds = serv => (services.length ? serv.filter(s => mine(s.n)) : serv.slice(0, 8)).flatMap(s => s.ids);
const onServices = ids => ({watch_region: CC(), with_watch_monetization_types: "flatrate|free|ads", with_watch_providers: ids.join("|"), sort_by: "popularity.desc", "vote_count.gte": 200});
/* Keeps the list filled: as you score and swipe, films drop out. Looks through your services, by turns well known and highly rated, until enough films are left
   that `who` hasn't seen (and `me` hasn't swiped yet) within the filters. Remembers per filter how far it got, so the next call goes on from there */
export const GOAL = 60, LOW = 25;
const POOL_MAX = 500, busyKeys = new Set(); let pauseTill = 0;
const moreKey = (who, me) => [who, me || "", ST.mood, ST.time, ST.mood === "old" ? 0 : ST.since].join("|");
const newTo = (id, who, me) => !hidden(id) && !(who === "s" ? seen("a", id) || seen("b", id) : seen(who, id)) && !(me && vote(me, id) !== null);
export const left = (who, me) => pool.ids.filter(id => F.has(id) && newTo(id, who, me) && fits(F.get(id), who)).length;
export const looking = (who, me) => busyKeys.has(moreKey(who, me));
export const ended = (who, me) => !!((pool.src || {})[moreKey(who, me)] || {}).end;
const minsLeft = () => { const lim = new Date(); if (lim.getHours() < 5) return 0; lim.setHours(23, 0, 0, 0); return Math.floor((lim - Date.now()) / 60000); };
export async function more(who, me, low = LOW, now) {
  const key = moreKey(who, me), max = ST.time === "120" ? 120 : ST.time === "23" ? minsLeft() : 0;
  if (!pool.ids.length || refreshing || busyKeys.has(key) || ended(who, me) || ST.where === "cinema" || (!now && Date.now() < pauseTill) || (ST.time === "23" && max < 40) || left(who, me) >= low) return;
  busyKeys.add(key);
  try {
    const ids = provIds(await fetchServices()), m = MOOD[ST.mood], fit = f => f && newTo(f.id, who, me) && fits(f, who);
    const st = {p: [1, 1], end: !ids.length, ...(pool.src || {})[key]}, base = {...onServices(ids), ...(ST.since && ST.mood !== "old" ? {"primary_release_date.gte": ST.since + "-01-01"} : {}), ...(m ? m.q : {}), "with_runtime.gte": 40, ...(max ? {"with_runtime.lte": max} : {})};
    const src = [base, {...base, sort_by: "vote_average.desc", "vote_count.gte": 1000}], add = new Set(), at = pool.at; st.p = [...st.p];
    let have = left(who, me), n = 0, tried = 0;
    for (let i = 0; i < 12 && have + n < GOAL && st.p.some(Boolean); i++) {
      const k = st.p[i % 2] ? i % 2 : 1 - i % 2, r = await tmdb("/discover/movie", {...src[k], page: st.p[k]});
      st.p[k] = r && st.p[k] < Math.min(r.total_pages || 1, 500) ? st.p[k] + 1 : 0;
      const l = ((r || {}).results || []).map(x => mini(x).id).filter(id => newTo(id, who, me) && !pool.ids.includes(id) && !add.has(id));
      await batches(l.filter(isStale), fetchFilm);
      for (const id of l) if (F.has(id)) { tried++; add.add(id); if (fit(F.get(id))) n++; }
    }
    if (!st.p.some(Boolean) || (tried >= 20 && !n)) st.end = true; // looked through everything, or nothing here fits
    if (pool.at !== at) return; // a new list came in meanwhile
    // films you've both seen make room
    const both = id => seen("a", id) && seen("b", id);
    pool = {...pool, ids: [...pool.ids.filter(id => !both(id)), ...[...add].filter(id => !pool.ids.includes(id))].slice(-POOL_MAX), src: {...pool.src, [key]: st}}; storeF(); ls.set("pool", pool); dirty(true);
  } catch (e) { pauseTill = Date.now() + 60000; throw e; }
  finally { busyKeys.delete(key); hooks.changed("films"); }
}
const fill = async () => { for (let i = 0; i < 5 && left("s") < GOAL && !ended("s"); i++) await more("s", null, GOAL); }; // after a new list: enough that is new to both of you
let refreshing = null;
export function refresh() { return refreshing || (refreshing = doRefresh().finally(() => { refreshing = null; hooks.progress(null); })); }
async function doRefresh() {
  hooks.progress(0);
  const mark = {liked: likedSig(), svc: services.join(), since: ST.since}; // may change while this runs: then it is done again
  const serv = await fetchServices(), cc = CC();
  const ids = provIds(serv);
  const start = 1 + (Math.floor(Date.now() / DAY) % 6) * 3; // other pages every day
  const home = [], now = [];
  const q = {...onServices(ids), ...(ST.since ? {"primary_release_date.gte": ST.since + "-01-01"} : {})};
  if (ids.length) for (const page of [1, start + 1, start + 2, start + 3]) home.push(...(((await tmdb("/discover/movie", {...q, page})) || {}).results || []).map(x => mini(x).id));
  const old = ids.length && !ST.since ? (((await tmdb("/discover/movie", {...onServices(ids), ...CLASSIC, page: 1 + Math.floor(Date.now() / DAY) % 3})) || {}).results || []).map(x => mini(x).id) : []; // well-known films from before 2000
  for (const page of [1, 2]) now.push(...(((await tmdb("/movie/now_playing", {region: cc, page})) || {}).results || []).map(x => mini(x).id));
  // everything you scored or hid is needed by the model
  const rel = {a: new Map(), b: new Map()}, rated = [...new Set([...db.ratings.values()].filter(r => r.s >= 0).map(r => r.id)), ...[...db.skips.values()].map(d => d.id)];
  const missing = [...new Set(rated)].filter(id => !F.has(id) && !GONE.has(id));
  await batches(missing, fetchFilm, n => hooks.progress(.3 * n / missing.length));
  for (const r of db.ratings.values()) if (r.s >= 3 && F.has(r.id)) F.get(r.id).rel.forEach((id, i) => rel[r.p].set(id, (rel[r.p].get(id) || 0) + (r.s - 2) / Math.sqrt(i + 1)));
  // for each of you apart: a film one of you knows by heart must not take the place of something new for that person
  const nw = (l, p) => [...new Set(l)].filter(id => free(id) && !seen(p, id)), like = p => nw([...rel[p]].sort((x, y) => y[1] - x[1]).map(x => x[0]), p).slice(0, 70), free = id => !hidden(id) && !(seen("a", id) && seen("b", id));
  const all = [...new Set([...wlIds().slice(0, 60), ...mix([like("a"), like("b"), nw(home, "a"), nw(home, "b"), [...new Set(now)].filter(free), old.filter(free)])])].filter(free).slice(0, 260);
  const todo = all.filter(isStale);
  await batches(todo, fetchFilm, n => hooks.progress(.3 + .7 * n / todo.length));
  const got = all.filter(id => F.has(id));
  if (!got.length) throw new Error("Failed to fetch");
  pool = {ids: got, playing: now, at: Date.now(), key: FKEY, ...mark}; storeF(); ls.set("pool", pool);
  dirty(true); hooks.changed("films"); setTimeout(() => fill().catch(e => console.warn(e)), 0);
  batches(seenIds().filter(id => !F.has(id) && !GONE.has(id)).slice(0, 120), fetchFilm).then(l => { if (l.some(Boolean)) hooks.changed("films"); }); // a long history comes in bit by bit
}

/* ---------- watch time: every film you watched on a known date, once ---------- */
export function watchTime() {
  const months = {}; // "2026-12" -> [{id, min}]
  for (const t of db.ticks.values()) {
    if (!(Number.isFinite(t.w) && t.w > 0) || t.w > Date.now() + DAY || !(seen("a", t.id) || seen("b", t.id))) continue;
    const d = new Date(t.w), k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); (months[k] = months[k] || []).push({id: t.id, w: t.w});
  }
  return months;
}
/* ---------- recommendations ---------- */
export const MIN = 5, FULL = 12; // scores before there is something to say; before the model adapts to someone
export const sure = p => nRated(p) >= MIN;
let REC = null, recT = null;
/* Working it all out again takes a moment on a phone, so not after every tap: the last result stays until you pause. Seen and hidden films are always left out at once */
export function dirty(now) { clearTimeout(recT); if (now || !REC) { REC = null; return; } recT = setTimeout(() => { REC = null; hooks.changed("rec"); }, 900); }
/* rows {f, A, B, S} with pr = expected score 0-4 (null while there are too few scores), srcs = films it looks like */
export function rec() {
  if (REC) return REC;
  const ids = [...F.keys()], isRated = id => rate("a", id) >= 0 || rate("b", id) >= 0;
  // public film scores on TMDB run about 0.6 lower than Trakt's for shows, which the model is set to
  const item = (id, x) => ({id, t: x.fam, fam: x.fam, y: x.y, g: x.g, r: x.r === null ? null : x.r + .6, v: x.v, l: []});
  const W = ids.filter(isRated).map(id => item(id, F.get(id))), META = {}, RW = {}, r = {a: {}, b: {}};
  // a candidate gets a negative id: a film only one of you has seen can still be predicted for the other
  const cand = new Set([...pool.ids, ...wlIds()]), C = ids.filter(id => cand.has(id) && !hidden(id)).map(id => { const x = F.get(id), c = item(-id, x);
    for (const w of W) { if (w.id === id) continue; const i = [F.get(w.id).rel.indexOf(id), x.rel.indexOf(w.id)].filter(n => n >= 0); if (i.length) c.l.push([w.id, Math.min(...i)]); } return c; });
  // parts of a film series: the first one someone hasn't seen goes up, not part 5
  const parts = {}, news = (p, id) => !seen(p, id);
  for (const c of C) { const x = F.get(-c.id); if (x.fam[0] === "c" && x.rd && x.rd <= today()) (parts[x.fam] = parts[x.fam] || []).push(x); }
  for (const c of C) { const x = F.get(-c.id), l = parts[x.fam]; if (l) c.later = {a: l.some(y => y.rd < x.rd && news("a", y.id)), b: l.some(y => y.rd < x.rd && news("b", y.id))}; }
  for (const id of ids) META[id] = META[-id] = F.get(id);
  const hid = p => new Set([...db.skips.values()].filter(d => d.p === p && F.has(d.id)).map(d => -d.id));
  for (const id of new Set([...hid("a"), ...hid("b")])) C.push(item(id, F.get(-id))); // known to the model, filtered out below
  for (const w of W) { RW[w.id] = F.get(w.id).rel.map((id, i) => [id, i]); for (const p of P2) r[p][w.id] = rate(p, w.id) ?? -1; }
  const M = window.TOTCModel(W, C, META, RW, {r, skip: {a: hid("a"), b: hid("b"), s: new Set()}}, () => ({k: ""}), undefined, {minYear: () => 0});
  const ok = {a: sure("a"), b: sure("b")}, who = P2.filter(p => ok[p]);
  const rows = M.recommend().rows.filter(x => !hidden(-x.c.id)).map(x => {
    const f = F.get(-x.c.id), o = {f, c: x.c};
    for (const p of P2) { const q = x[p.toUpperCase()], v = rate(p, f.id); o[p.toUpperCase()] = {...q, pr: v >= 0 ? v : ok[p] ? q.pr : null}; }
    for (const p of P2) { const q = o[p.toUpperCase()]; q.tot = q.pr ?? pub(f); }
    const v = who.map(p => o[p.toUpperCase()].pr);
    o.S = {...(who.length === 1 ? o[who[0].toUpperCase()] : x.S), pr: v.length ? 1 : null, tot: v.length ? Math.min(...v) * .6 + v.reduce((a, b) => a + b, 0) / v.length * .4 : pub(f)}; // nobody should dislike it
    return o;
  });
  return REC = {rows, tuned: M.tuned(), diversify: M.diversify, n: W.length};
}
const pub = f => f.r === null ? 0 : (f.r - 5) * Math.min(1, Math.log10(f.v + 1) / 3.5); // nothing known about you yet: well liked by many
/* what you're in the mood for. q = how to ask TMDB for more of them, ok = which films fit */
const has = (f, ...g) => g.some(x => f.g.includes(x));
export const MOOD = {
  rom: {q: {with_genres: "10749", without_genres: "27"}, ok: f => has(f, "romance") && !has(f, "horror")},
  feel: {q: {with_genres: "35", without_genres: "27,53,80,28,10752"}, ok: f => has(f, "comedy") && !has(f, "horror", "thriller", "crime", "action", "war")},
  fam: {q: {with_genres: "10751", without_genres: "27"}, ok: f => has(f, "family")},
  tense: {q: {with_genres: "53|9648|27"}, ok: f => has(f, "thriller", "mystery", "horror")},
  old: {q: CLASSIC, ok: f => f.y > 0 && f.y < 2000 && f.r >= 6.8 && f.v >= 1000},
};
if (!MOOD[ST.mood]) ST.mood = "all";
/* filters: how long, where, how old, seen before */
export const homeOk = f => f.pv && f.pv.some(n => !services.length || mine(n));
export const endsAt = min => new Date(Date.now() + min * 60000);
export function fits(f, who) {
  const h = homeOk(f), c = playing(f.id);
  if (!f.min || f.min < 40 || f.rd > today()) return false;
  if (ST.time === "120" && f.min > 120) return false;
  if (ST.time === "23" && !(c && ST.where === "cinema")) { // when a cinema showing ends, we can't know
    if (!h) return false; const lim = new Date(); lim.setHours(23, 0, 0, 0); if (Date.now() >= lim || new Date().getHours() < 5 || endsAt(f.min) > lim) return false; }
  if (ST.mood !== "all" && !MOOD[ST.mood].ok(f)) return false;
  if (ST.since && f.y < ST.since && ST.mood !== "old" && !onWl(f.id)) return false;
  if (ST.where === "home" ? !h : ST.where === "cinema" ? !c : !(h || c)) return false;
  if (!ST.withSeen && (who === "s" ? seen("a", f.id) && seen("b", f.id) : seen(who, f.id))) return false;
  return true;
}
/* best first, not five of the same kind in a row. A film one of you has seen goes further down */
export function ranked(who, all) {
  const R = rec(), k = who === "s" ? "S" : who.toUpperCase();
  let rows = R.rows.filter(r => !hidden(r.f.id) && (all ? all(r) : fits(r.f, who)));
  if (who === "s") rows = rows.map(r => seen("a", r.f.id) || seen("b", r.f.id) ? {...r, S: {...r.S, tot: r.S.tot - 1}} : r);
  return R.diversify(rows, k);
}
/* a round: first what your partner already said yes to, then the best new ones */
export function deck(me, n) {
  if (me[1]) return ranked(me[0]).map(r => r.f.id).filter(id => vote(me, id) === null).slice(0, n);
  const o = other(me), open = id => vote(me, id) === null && !hidden(id);
  const yes = [...db.swipe.values()].filter(x => x.p === o && vote(o, x.id) === 1 && open(x.id) && !(seen("a", x.id) && seen("b", x.id))).sort((x, y) => x.at - y.at).map(x => x.id);
  return [...new Set([...yes, ...ranked("s").map(r => r.f.id).filter(open)])].slice(0, n);
}
export const rowOf = id => hidden(id) ? undefined : rec().rows.find(r => r.f.id === id);

/* ---------- start ---------- */
export async function init() {
  await open();
  await readLink().catch(e => console.warn(e));
  if (QU.length) later(1500);
}
export const queued = () => !!(ls.get("q") || []).length;
