/* Two on the Couch: the layer between the screen (web/app.js) and the engine (engine.js).
   - window.SAApp.db()       -> shared couch (Firestore) or local storage (this phone only)
   - window.SAApp.runSync    -> checked-off episodes and watchlist changes to Trakt
   - window.SAApp.runRefresh -> refresh data from Trakt and TMDB
   - fetch("shows.json")     -> the locally updated data
   - welcome flow and settings: Trakt, couch, names, notifications, language, look, data, about */
import {initializeApp} from "firebase/app";
import {initializeAuth, indexedDBLocalPersistence, signInAnonymously, onAuthStateChanged, connectAuthEmulator} from "firebase/auth";
import {initializeFirestore, persistentLocalCache, connectFirestoreEmulator, getDoc, doc as fdoc, collection as fcol, onSnapshot as fsnap, setDoc, deleteDoc, getDocs, getDocsFromServer, getDocFromServer, writeBatch, increment} from "firebase/firestore";
import {Capacitor, CapacitorHttp, SystemBars, registerPlugin} from "@capacitor/core";
import {LocalNotifications} from "@capacitor/local-notifications";
import {App} from "@capacitor/app";
import {Share} from "@capacitor/share";
import {InAppReview} from "@capacitor-community/in-app-review";

const BackgroundRunner = registerPlugin("BackgroundRunner");
const SaIcon = registerPlugin("SaIcon");
const SaHaptic = registerPlugin("SaHaptic");
// a short buzz: checking off, a match and giving a score (only in the Android app)
window.SABuzz = strong => { if (NATIVE) SaHaptic.buzz({strong: !!strong}).catch(() => {}); };
const ICONS = [["standaard", "Classic"], ["licht", "Light"], ["zwart", "Black"], ["oranje", "Orange"],
  ["blauw", "Blue"], ["paars", "Purple"], ["roze", "Pink"], ["zonsondergang", "Sunset"], ["retro", "Retro"], ["popcorn", "Popcorn"]];
// badges: a thank-you with its own icons. Two need a code; only the hashes are here, because this source is public.
// "Sharp eyes" comes by itself when you find the credits, and the credits give the code of "Stayed seated" at the very end
const BADGES = [{id: "alfa", name: "Front row", hash: ["d7c0d4fe0bd9793985299c3809404b809cd21d1fc7a6ba52652542ab6e414089"], icons: [["testbeeld", "Test card"], ["goud", "Gold"]]},
  {id: "speurneus", name: "Sharp eyes", icons: [["klapper", "Clapper"]]},
  {id: "blijfzitter", name: "Stayed seated", hash: ["0e0a0853e12c14abfb67f9d3d9a247c4c09a11a5ba60a2e93076321bc39b0034", "14468c8206f2dd1c642827c65fd995fc612273ccd29615c1d0f6c2086b0705b8"], icons: [["doek", "Curtain"]]},
  {id: "valentijn", name: "Valentine", days: ["02-07", "02-14"], icons: [["hart", "Heart"]]}];   // days: comes by itself when you open the app then, and stays
const badgeIds = () => { const v = ls.get("totc.badges"); return Array.isArray(v) ? v : []; };
const giveBadge = id => { const have = badgeIds(); if (have.includes(id)) return false; ls.set("totc.badges", [...have, id]); return true; };
const badgeHash = async c => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("totc-badge:" + c)))].map(b => b.toString(16).padStart(2, "0")).join("");
const myBadges = () => { const have = badgeIds(); return BADGES.filter(b => have.includes(b.id)); };
const badgeName = b => { const y = +(ls.get("totc.badgeYear") || {})[b.id]; return tx(b.name) + (y ? " " + y : ""); };
function seasonBadge() {
  if (!NATIVE || DEMO() || document.getElementById("welcome")) return;
  if (tourStep || document.getElementById("credits") || document.querySelector(".sheet:not([hidden])")) { setTimeout(seasonBadge, 3000); return; } // the message must not hide behind something
  const d = new Date(), md = String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  for (const b of BADGES) if (b.days && md >= b.days[0] && md <= b.days[1] && giveBadge(b.id)) {
    ls.set("totc.badgeYear", {...(ls.get("totc.badgeYear") || {}), [b.id]: d.getFullYear()}); window.SABuzz(true);
    if (!$("#settings").hidden && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) renderAppSettings(); // never while someone is typing
    toastApp(tx("New badge: {b}, with a secret icon. See Settings → Look on this phone.", {b: badgeName(b)}));
  }
}
// an icon you already use always stays in the list: Gold was for everyone until 1.3.5
const myIcons = icon => { const st = iconParts(icon)[0], b = BADGES.flatMap(x => x.icons).find(([k]) => k === st);
  if (b && !myBadges().some(x => x.icons.includes(b))) ls.set("totc.keepIcon", st);   // also after trying another icon
  const keep = ls.get("totc.keepIcon"), kept = keep && BADGES.flatMap(x => x.icons).find(([k]) => k === keep);
  const l = I18N.solo ? [["me", "Me"], ...ICONS.filter(([k]) => k !== "standaard" || st === k)] : st === "me" ? [["me", "Me"], ...ICONS] : ICONS; // the icon with one dot takes the place of the classic one
  return kept && !myBadges().some(x => x.icons.includes(kept)) ? [...l, kept] : l; };
const DOTS = [["", "Pink & blue"], ["_bb", "Blue & blue"], ["_pp", "Pink & pink"]];   // the two of you, for the styles with coloured dots
const DOT_STYLES = ["standaard", "licht", "zwart"];
const iconParts = k => { const m = /^(.*?)(_bb|_pp)?$/.exec(k || "standaard"); return [m[1], m[2] || ""]; };
const NATIVE = Capacitor.isNativePlatform();
const RUNNER = "io.github.twoonthecouch.check";

/* ---------- engine storage (localStorage) ---------- */
const ls = {
  get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
  // true when it is really stored. Full? Then drop the cached history (every refresh fetches it again) and try once more
  set(k, v) {
    const put = () => { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; };
    try { return put(); } catch (e) {}
    try { if (k !== "totc.f.films") { localStorage.removeItem("totc.f.films"); return put(); } } catch (e) {} // film data can be fetched again too
    try { if (k !== "totc.hist") localStorage.removeItem("totc.hist"); return put(); } catch (e) { console.warn("storage full?", e); return false; }
  },
};

/* ---------- http: native (no CORS) in the app, fetch in a browser ---------- */
async function http(method, url, headers, body) {
  if (NATIVE) {
    const r = await CapacitorHttp.request({method, url, headers, data: body == null ? undefined : body,
      responseType: "json", connectTimeout: 30000, readTimeout: 60000});
    let data = r.data; if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) {} }
    const h = {}; for (const k in (r.headers || {})) h[k.toLowerCase()] = r.headers[k];
    return {status: r.status, data, headers: h};
  }
  const hh = {...headers}; delete hh["User-Agent"];
  const r = await fetch(url, {method, headers: hh, body: body == null ? undefined : (typeof body === "string" ? body : JSON.stringify(body))});
  const txt = await r.text(); let data = null; try { data = JSON.parse(txt); } catch (e) { data = txt; }
  const h = {}; r.headers.forEach((v, k) => h[k] = v);
  return {status: r.status, data, headers: h};
}
const E = window.SAEngine.make({http, get: async k => ls.get(k), set: async (k, v) => ls.set(k, v), log: m => console.log("[engine]", m)});

/* ---------- data (shows.json) ---------- */
const realFetch = window.fetch.bind(window);
let bundled = null;
async function loadBundled() { if (!bundled) bundled = await (await realFetch("shows.json")).json(); return bundled; }
let Dmem = null; // read once; every part works on the same object
async function currentData() { if (!Dmem) Dmem = ls.get("totc.D") || JSON.parse(JSON.stringify(await loadBundled())); return Dmem; }
function saveData(D) { Dmem = D; ls.set("totc.D", D); }
window.fetch = async (input, init) => {
  const u = typeof input === "string" ? input : (input && input.url) || "";
  if (/(^|\/)shows\.json(\?|$)/.test(u)) return new Response(JSON.stringify(couchView(await currentData())), {status: 200, headers: {"Content-Type": "application/json"}});
  if (/(^|\/)posters\.json(\?|$)/.test(u)) return new Response("{}", {status: 200, headers: {"Content-Type": "application/json"}});
  return realFetch(input, init);
};

/* ---------- local db (no couch) with the same small API as the shared one ---------- */
function localDb() {
  const KEY = "totc.db"; let all = ls.get(KEY) || {};
  const subs = new Set();
  const save = () => { const ok = ls.set(KEY, all); for (const s of subs) s(); rsvSoon(); if (!ok) throw new Error("storage full"); }; // the caller then says that saving failed
  const docsOf = c => Object.keys(all).filter(p => p.startsWith(c + "/") && p.split("/").length === c.split("/").length + 1)
    .map(p => ({id: p.split("/").pop(), data: () => all[p]}));
  const ref = path => ({path, id: path.split("/").pop(),
    set: async d => { all[path] = JSON.parse(JSON.stringify(d)); save(); },
    merge: async d => { const cur = all[path] || {}; const x = JSON.parse(JSON.stringify(d));
      for (const k in x) cur[k] = x[k] && typeof x[k] === "object" && !Array.isArray(x[k]) && cur[k] && typeof cur[k] === "object" ? {...cur[k], ...x[k]} : x[k];
      all[path] = cur; save(); },
    delete: async () => { delete all[path]; save(); },
    onSnapshot(fn) { const run = () => fn({exists: path in all, data: () => all[path]}); subs.add(run); setTimeout(run, 0); return () => subs.delete(run); }});
  return {
    kind: "lokaal",
    doc: ref,
    collection: c => ({path: c,
      doc: id => ref(c + "/" + (id || Math.random().toString(36).slice(2, 12) + Date.now().toString(36))),
      onSnapshot(fn) { const run = () => fn({docs: docsOf(c)}); subs.add(run); setTimeout(run, 0); return () => subs.delete(run); }}),
    async bulk(rows) { for (const [p, d] of rows) all[p] = {...(all[p] || {}), ...d}; save(); }, // many at once: store only once
    async dump() { return all; },
    async getAll(c) { return docsOf(c).map(d => ({id: d.id, ...d.data(), key: d.id})); }, // key: where it is stored; a score has an id of its own (the show)
  };
}

/* ---------- shared space (Firestore): anonymous sign-in + a "household" per couple ----------
   households/{hid}            {code, created}            readable only by members
   households/{hid}/joins/{uid} {code, seat, at}          proves the member knew the invite code
   households/{hid}/<data>/...                            ratings, ticks, watch, skips, paused, swipe, meta
   codes/{CODE}                {hid}                       look up a household by its invite code (get only, no listing)
   No names, emails or other personal data are stored: names stay on the phone. See firestore.rules. */
let fb = null; // {app, auth, fs}
const CFG = window.TOTC_CONFIG || {};
const PLAY = CFG.store === "play"; // Google Play build: Play handles updates, no outside tip links
const WEBAPP = !NATIVE && CFG.store === "web"; // web version (iPhone and browsers)
function firebaseConfig() { return CFG.firebase && CFG.firebase.apiKey ? CFG.firebase : null; }
function initFirebase() {
  const cfg = firebaseConfig(); if (!cfg || fb) return fb;
  const app = initializeApp(cfg);
  const auth = initializeAuth(app, {persistence: indexedDBLocalPersistence});
  const fs = initializeFirestore(app, {localCache: persistentLocalCache()});
  if (cfg.emulator) { connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings: true}); connectFirestoreEmulator(fs, "127.0.0.1", 8080); } // tests only
  fb = {app, auth, fs};
  return fb;
}
function fireDb(hid) {
  const {fs} = fb; const base = "households/" + hid + "/";
  const ref = path => {
    const r = fdoc(fs, base + path);
    return {path, id: r.id,
      set: d => setDoc(r, d),
      merge: d => setDoc(r, d, {merge: true}),
      delete: () => { gone(hid, path); return deleteDoc(r); },
      onSnapshot: (fn, err) => fsnap(r, s => fn({exists: s.exists(), data: () => s.data()}), err)};
  };
  return {
    kind: "shared",
    doc: ref,
    collection: c => ({path: c,
      doc: id => ref(c + "/" + (id || fdoc(fcol(fs, base + c)).id)),
      // meta: also say when what came from this phone's copy has been confirmed by the server (cached: not yet)
      onSnapshot: (fn, err, meta) => fsnap(fcol(fs, base + c), {includeMetadataChanges: !!meta}, s => { keepMine(hid, c, s.docs); fn({cached: !!(s.metadata && s.metadata.fromCache), docs: s.docs.map(d => ({id: d.id, data: () => d.data()}))}); }, err)}),
    async bulk(rows) { for (let i = 0; i < rows.length; i += 400) { const b = writeBatch(fs); for (const [p, d] of rows.slice(i, i + 400)) b.set(fdoc(fs, base + p), d, {merge: true}); await b.commit(); } },
    async getAll(c) { const s = await getDocs(fcol(fs, base + c)); return s.docs.map(d => ({id: d.id, ...d.data(), key: d.id})); }, // key: where it is stored; a score has an id of its own (the show)
  };
}
async function waitAuth() {
  return new Promise(res => { const off = onAuthStateChanged(fb.auth, u => { off(); res(u); }); });
}
async function signedIn() { initFirebase(); let u = await waitAuth(); if (!u) u = (await signInAnonymously(fb.auth)).user; return u; }
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
function newCode() { const a = new Uint32Array(8); crypto.getRandomValues(a); return [...a].map(x => CODE_CHARS[x % CODE_CHARS.length]).join(""); }
/* a code nobody has: couches and reserve codes share one list, and the server refuses to overwrite a code that exists. Fails when the server can't be reached */
async function freeCode() { for (let i = 0; i < 5; i++) { const c = newCode(); if (!(await within(getDoc(fdoc(fb.fs, "codes/" + c)))).exists()) return c; } throw new Error("codes"); }
const fmtCode = c => c ? c.slice(0, 4) + "-" + c.slice(4) : "";
/* the server may never answer (no connection): don't wait forever */
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms || 20000); })]).finally(() => clearTimeout(t)); };
/* Whose scores are "a" and "b" on this phone? totc.own = the letter of this phone's owner: a, or the seat in the last couch.
   When a couch gives the owner the other letter, what is on this phone changes letter too, and so do the names. */
const swapP = p => p === "a" ? "b" : p === "b" ? "a" : p;
function swapLetters(all) {
  const out = {};
  for (const [k, d] of Object.entries(all)) {
    const m = /^((?:film_)?(?:ratings|skips|swipe))\/([ab])_(.+)$/.exec(k);
    if (m) out[`${m[1]}/${swapP(m[2])}_${m[3]}`] = {...d, p: swapP(m[2])};
    else if (d && k.startsWith("film_ticks/")) { const x = {...d}; delete x.a; delete x.b; if ("a" in d) x.b = d.a; if ("b" in d) x.a = d.b; for (const f of ["by", "imp"]) if (x[f]) x[f] = swapP(x[f]); out[k] = x; } // who has seen the film
    else if (d && /^(ticks|watch)\//.test(k)) { const x = {...d}; for (const f of ["by", "ph"]) if (x[f]) x[f] = swapP(x[f]); out[k] = x; }
    else out[k] = d;
  }
  return out;
}
{ const hh = ls.get("totc.hh"); // in a couch since before 1.3.4: what was saved here before joining as b still has the letter a
  if (hh && hh.seat && !ls.get("totc.own")) { if (hh.seat === "b" && ls.get("totc.db")) ls.set("totc.db", swapLetters(ls.get("totc.db"))); ls.set("totc.own", hh.seat); } }
const localFor = seat => { const all = ls.get("totc.db") || {}; return (ls.get("totc.own") || "a") === seat ? all : swapLetters(all); };
/* An invite link: <web address>/join#ABCD2345. The code sits behind the #, so it never reaches a server.
   The code is only filled in: joining always takes a tap, or a link from a stranger could put you on their couch. */
const cleanCode = raw => String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const inviteUrl = code => { const web = CFG.webUrl || (WEBAPP ? location.origin : ""); return web ? web.replace(/\/+$/, "") + "/join#" + code : ""; };
function inviteFrom(url) {
  const m = /\/join\/?#([A-Za-z0-9-]{8,9})$/.exec(url || "") || /^twoonthecouch:\/\/join\/([A-Za-z0-9-]{8,9})\/?$/.exec(url || "") || /#join=([A-Za-z0-9-]{8,9})$/.exec(url || "");
  const c = m ? cleanCode(m[1]) : ""; return c.length === 8 && [...c].every(x => CODE_CHARS.includes(x)) ? c : null;
}
const invited = () => { const i = ls.get("totc.invite"); return i && Date.now() - i.at < 7 * 864e5 ? i.code : ""; };
/* everything is on the server: from now on this phone uses the couch */
function enterCouch(hh, all) {
  if ((ls.get("totc.own") || "a") !== hh.seat) try { const a = localStorage.getItem("totc.nameA"), b = localStorage.getItem("totc.nameB");
    for (const [k, v] of [["totc.nameA", b], ["totc.nameB", a]]) v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {}
  const keep = {...all}; for (const k of Object.keys(keep)) if (/^(ticks|watch)\//.test(k)) delete keep[k]; // now in the couch: a copy here would be sent again after leaving
  ls.set("totc.db", keep); ls.set("totc.own", hh.seat); ls.set("totc.moved", {hid: hh.hid, at: Date.now(), seat: hh.seat});
  ls.set("totc.hh", hh); setSeat(hh.seat); ls.set("totc.invite", null); ls.set("totc.solo", null); // on a couch you are never alone
  DB = null; // read and write the shared couch, not this phone's local storage
}
/* ---------- Me on the Couch: watching alone (1.5) ----------
   totc.solo = true: the app shows and uses only you. You are always person a then, so everything else can stay as it is.
   What this phone holds of a second person is hidden, never deleted; it only goes when you had left a couch and start again as two. */
function goSolo() {
  if (ls.get("totc.hh")) return false;
  const me = ls.get("totc.own") || (ls.get("totc.moved") ? "a" : localStorage.getItem("totc.me") === "b" && !Object.keys(ls.get("totc.db") || {}).some(k => /ratings\/a_/.test(k)) ? "b" : "a");
  if (me === "b") {
    if (ls.get("totc.db") && !ls.set("totc.db", swapLetters(ls.get("totc.db")))) return false;
    const a = localStorage.getItem("totc.nameA"), b = localStorage.getItem("totc.nameB");
    for (const [k, v] of [["totc.nameA", b], ["totc.nameB", a]]) v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
  }
  ls.set("totc.own", "a"); setSeat("a"); return ls.set("totc.solo", true);
}
function endSolo() {
  if (ls.get("totc.left") && ls.get("totc.db")) ls.set("totc.db", withoutFormer(ls.get("totc.db"), "b"));
  forgetFormer("b"); ls.set("totc.solo", null);
  const f = ls.get("totc.f.set"); if (f) ls.set("totc.f.set", {...f, tWho: "s", rWho: "s"});
  ls.set("totc.eve", null);
}
const modeHtml = solo => `<div class="modepick" role="group" aria-label="${esc(tx("How do you watch?"))}">
  <button type="button" data-mode="two" aria-pressed="${solo === false}"><b>${esc(tx("Together"))}</b><span class="small muted">${esc(tx("Pick together and see what suits you both."))}</span></button>
  <button type="button" data-mode="me" aria-pressed="${solo === true}"><b>${esc(tx("On my own"))}</b><span class="small muted">${esc(tx("Picks, scores and tips just for you. The app is then called Me on the Couch."))}</span></button></div>`;
/* create a household; this phone becomes seat a */
async function createHousehold() {
  const u = await within(signedIn()), code = await freeCode();
  const hid = fdoc(fcol(fb.fs, "households")).id, all = withoutFormer(localFor("a"), "b");
  await within(setDoc(fdoc(fb.fs, "households/" + hid), {code, created: Date.now()}));
  await within(setDoc(fdoc(fb.fs, `households/${hid}/joins/${u.uid}`), {code, seat: "a", at: Date.now()}));
  await within(setDoc(fdoc(fb.fs, `households/${hid}/meta/one`), {at: Date.now()})); // from 1.5 on every second phone leaves meta/two, so without it there never was one
  await copyToCouch(hid, Object.entries(all));
  await within(setDoc(fdoc(fb.fs, "codes/" + code), {hid})); // last: nobody can join a half-filled couch
  enterCouch({hid, code, seat: "a"}, all); forgetFormer("b"); ls.set("totc.keepCode", code); // remind them to keep the code outside the app, until it's shared or copied
  rsvStop(); // the couch keeps your scores now
  return code;
}
/* join with the partner's code; this phone takes the free seat (usually b).
   want = "a" or "b" when the couch already has two phones and this one takes over a seat (e.g. after reinstalling) */
async function joinHousehold(raw, want, back) {
  const code = cleanCode(raw);
  if (code.length !== 8) throw new Error(tx("The code has 8 characters, like ABCD-2345."));
  const u = await within(signedIn());
  const c = await within(getDoc(fdoc(fb.fs, "codes/" + code)));
  if (!c.exists()) throw new Error(tx("No couch found with that code. Check it and try again."));
  const hid = c.data().hid, base = `households/${hid}`, join = fdoc(fb.fs, `${base}/joins/${u.uid}`), first = want || "b";
  const sit = seat => within(setDoc(join, {code, seat, at: Date.now()})), up = () => within(deleteDoc(join)).catch(() => {});
  await sit(first).catch(async e => { if (!e || e.code !== "permission-denied") throw e; await within(deleteDoc(join)); await sit(first); }); // still a member after an earlier try that broke off
  // now a member: see what is there
  const meta = Object.fromEntries((await within(getDocs(fcol(fb.fs, base + "/meta")))).docs.map(d => [d.id, d.data() || {}]));
  if (meta.reserve) { await up(); throw Object.assign(new Error("reserve"), {code: "reserve"}); } // someone's reserve code without the ME: not a couch
  const flip = !!(meta.couch || {}).flip, eff = p => flip ? swapP(p) : p; // the phones may have been switched since the couch started (see "whose phone"): the seat in joins stays, what it means turns round
  let seat = first;
  if (!want) {
    const others = (await within(getDocs(fcol(fb.fs, base + "/joins")))).docs.filter(d => d.id !== u.uid).map(d => d.data().seat), free = ["b", "a"].filter(x => !others.includes(x));
    const was = [ls.get("totc.left"), ls.get("totc.moved")].find(x => x && x.hid === hid && x.seat); // this phone was here before
    // never guess whose scores these are: with the wrong seat your partner's scores would become yours (independent test, 28-12-2026)
    const ask = async (m, fresh) => { await up(); throw Object.assign(new Error(m), {code: "full", couchCode: code, fresh}); };
    const used = async p => { for (const x of ["ratings", "film_ratings"]) if ((await within(getDocs(fcol(fb.fs, `${base}/${x}`)))).docs.some(d => d.id.startsWith(p + "_"))) return true; return false; };
    if (was && !others.includes(eff(was.seat))) seat = eff(was.seat);
    else if (!free.length) await ask(tx("This couch already has two phones. Are you taking over a seat, for example after reinstalling?"));
    else if (back || was || !others.length || (invited() !== code && await used(eff(free[0])))) await ask(tx("Who are you on this couch? That decides which scores are yours."), !back && others.length > 0);
    else seat = free[0];
    if (seat !== first) { await within(deleteDoc(join)); await sit(seat); }
  }
  if (seat === "b") await within(setDoc(fdoc(fb.fs, base + "/meta/two"), {at: Date.now()})); // stays, also after this phone leaves: there are two people's scores here
  seat = eff(seat);
  const gone = (ls.get("totc.left") || {}).hid === hid, all = gone ? localFor(seat) : withoutFormer(localFor(seat), swapP(seat)); await copyToCouch(hid, await joinRows(hid, seat, all));
  enterCouch({hid, code, seat, flip}, all); if (gone) ls.set("totc.left", null); else forgetFormer(swapP(seat));
  rsvStop(); // the couch keeps your scores now
}
/* what comes along when joining: your own scores, hidden shows and swipes (the newest wins), and check-offs. What you filled in here for your partner
   stays behind: they have their own. After leaving and coming back to the same couch, only what is new since then. */
async function joinRows(hid, seat, all) {
  const moved = ls.get("totc.moved"), since = moved && moved.hid === hid ? moved.at : 0, has = {}, rows = [];
  for (const [k, d] of Object.entries(all)) {
    const [c, id] = k.split("/"); if (!d || !id) continue;
    const own = ["ratings", "skips", "swipe", "film_ratings", "film_skips", "film_swipe"].includes(c) && id.startsWith(seat + "_"), both = c === "paused" || c === "watch" || c === "film_watch" || (c === "skips" && id.startsWith("s_"));
    if (c === "ticks") { rows.push([k, d]); continue; }
    if (c === "film_ticks") { // seen by you; what the couch knows about your partner stays
      if (!d[seat] || (since && (d.at || 0) <= since)) continue;
      if (!has[c]) has[c] = new Map((await within(getDocs(fcol(fb.fs, `households/${hid}/${c}`)))).docs.map(x => [x.id, x.data()]));
      const o = has[c].get(id), w = d.w > 0 && !(o && o.w > 0) ? {w: d.w} : null; // the date you watched it comes along
      if (!o || !o[seat] || w) rows.push([k, {...(o || {id: d.id, at: d.at || Date.now()}), [seat]: 1, ...w}]); continue;
    }
    if (!own && !both) continue;
    if (c !== "watch" && since && (d.at || 0) <= since) continue;
    if (!has[c]) has[c] = new Map((await within(getDocs(fcol(fb.fs, `households/${hid}/${c}`)))).docs.map(x => [x.id, x.data()]));
    const old = has[c].get(id); if (!old || (own && (d.at || 0) > (old.at || 0))) rows.push([k, d]);
  }
  return rows;
}
/* ---------- what is yours on the couch ----------
   Your own scores, hidden titles and seen films stay yours: they come along when you leave, and when the couch is deleted (1.5).
   totc.mine {hid, seat, all, d} is a copy of them on this phone, kept up to date while the couch is in use. Only you remove something from it:
   a couch that is being deleted looks like everything vanishing, and by then it is too late to ask the server.
   totc.left {hid, at, name}: when you left the last couch, and what your partner was called. Nothing of theirs from before that goes into a new couch. */
const MINE = ["ratings", "skips", "paused", "film_ratings", "film_skips", "film_ticks", "film_watch"];
const PERSONAL = /^(?:film_)?(?:ratings|skips)$|^film_ticks$/; // the rest is shared: paused shows and the film watchlist
/* the part of a stored item that belongs to one seat, or null. everything = you were the only phone: then the partner's scores were filled in here too */
function partOf(c, id, d, seat, everything) {
  if (!d || typeof d !== "object") return null;
  if (everything) return d;
  if (/ratings$|skips$/.test(c)) return id.startsWith(seat + "_") || (c === "skips" && id.startsWith("s_")) ? d : null;
  if (c === "film_ticks") { if (!d[seat]) return null; const x = {...d}; delete x[swapP(seat)]; return x; }
  return d;
}
const split = k => { const i = k.indexOf("/"); return [k.slice(0, i), k.slice(i + 1)]; };
const isScore = (k, d) => /^(film_)?ratings\//.test(k) && d && d.s >= 0;
let MEM = null, memT = null;
function mineCopy() {
  const hh = ls.get("totc.hh"); if (!hh) return null;
  if (!MEM) MEM = ls.get("totc.mine");
  if (!MEM || !MEM.d || MEM.hid !== hh.hid || MEM.seat !== hh.seat) MEM = {hid: hh.hid, seat: hh.seat, all: false, d: {}};
  return MEM;
}
const saveMine = () => { clearTimeout(memT); memT = null; if (MEM && ls.get("totc.hh")) ls.set("totc.mine", MEM); };
const mineSoon = () => { if (!memT) memT = setTimeout(saveMine, 1200); };
addEventListener("pagehide", () => { if (memT) saveMine(); });
function keepMine(hid, c, docs) {
  if (!MINE.includes(c)) return;
  try {
    const m = mineCopy(); if (!m || m.hid !== hid) return;
    const had = Object.keys(m.d).filter(k => k.startsWith(c + "/")); let n = 0;
    if (!docs.length && had.length > 1) return; // all at once: the couch is being deleted
    const now = new Set();
    for (const x of docs) { const k = c + "/" + x.id, d = partOf(c, x.id, x.data(), m.seat); now.add(k);
      if (d) { if (JSON.stringify(m.d[k]) !== JSON.stringify(d)) { m.d[k] = d; n++; } } else if (k in m.d) { delete m.d[k]; n++; } }
    if (!PERSONAL.test(c)) for (const k of had) if (!now.has(k)) { delete m.d[k]; n++; }
    if (n) mineSoon();
  } catch (e) { console.warn("mine", e); }
}
function gone(hid, path) { const m = mineCopy(); if (m && m.hid === hid && path in m.d) { delete m.d[path]; mineSoon(); } }
/* films are only followed once someone opens them: fetch everything once, so the copy is complete */
async function fillMine() {
  const hh = ls.get("totc.hh"), m = mineCopy(); if (!hh || !m || m.all) return;
  try {
    await signedIn(); const l = await within(Promise.all(MINE.map(c => getDocsFromServer(fcol(fb.fs, `households/${hh.hid}/${c}`)))), 30000);
    if (mineCopy() !== m) return;
    MINE.forEach((c, i) => keepMine(hh.hid, c, l[i].docs)); m.all = true; saveMine();
  } catch (e) { console.warn("mine", e); }
}
const nScores = d => Object.entries(d || {}).filter(([k, x]) => isScore(k, x)).length;
/* put what is yours in this phone's own storage. sure = it came straight from a couch that is whole: then it replaces the copy from before the couch.
   Otherwise nothing is taken away and the newest wins. Checked by reading it back; throws when the phone has no room. Returns the number of scores */
function toPhone(rows, seat, sure, everything) {
  const all = {...localFor(seat)};
  if (sure) for (const [k, d] of Object.entries(all)) { const [c, id] = split(k);
    if (!MINE.includes(c) || k in rows || !partOf(c, id, d, seat, everything)) continue;
    if (c === "film_ticks" && !everything && d[swapP(seat)]) { const x = {...d}; delete x[seat]; all[k] = x; } else delete all[k]; }
  for (const [k, d] of Object.entries(rows)) { const o = all[k];
    if (o && !sure && isFinite(o.at) && (o.at || 0) > (d.at || 0)) continue;
    all[k] = k.startsWith("film_ticks/") ? {...(o || {}), ...d} : d; }
  const ok = ls.set("totc.db", all) && ls.set("totc.own", seat), back = ls.get("totc.db") || {};
  if (!ok || Object.keys(rows).some(k => !(k in back))) throw Object.assign(new Error(tx("Your scores don't fit on this phone: the storage is full. Nothing has changed.")), {stop: true});
  setSeat(seat); return nScores(rows);
}
/* what is yours, straight from the server */
async function freshMine(hh, del) {
  const u = await signedIn(), base = `households/${hh.hid}`, at = p => fdoc(fb.fs, base + "/" + p);
  const [joins, meta, code, ...l] = await Promise.all([getDocsFromServer(fcol(fb.fs, base + "/joins")), getDocsFromServer(fcol(fb.fs, base + "/meta")),
    getDocFromServer(fdoc(fb.fs, "codes/" + hh.code)), ...MINE.map(c => getDocsFromServer(fcol(fb.fs, `${base}/${c}`)))]);
  const m = Object.fromEntries(meta.docs.map(d => [d.id, d.data() || {}])), flip = m.couch ? !!m.couch.flip : !!hh.flip, o = swapP(hh.seat); // no meta/couch: half deleted, or never switched
  if (flip !== !!hh.flip) throw Object.assign(new Error(tx("The phones were just switched. Close the settings, wait a moment and try again.")), {stop: true});
  const others = joins.docs.filter(d => d.id !== u.uid).length;
  // was there ever a second person's phone? Certain only for couches started with 1.5 (meta/one). In doubt: only what is yours comes along,
  // and when the couch is deleted everything, so nothing is lost; it then counts as a former partner's (totc.left)
  const one = !joins.docs.some(d => (d.data() || {}).seat === "b") && !m.two && !["can_", "seen_", "films_"].some(x => m[x + o]) && ls.get("totc.two") !== hh.hid, alone = one && !!m.one, all = alone || (one && !!del);
  let theirs = 0;
  const rows = {}; MINE.forEach((c, i) => { for (const d of l[i].docs) { if (/ratings$/.test(c) && d.id.startsWith(o + "_") && (d.data() || {}).s >= 0) theirs++; const x = partOf(c, d.id, d.data(), hh.seat, all); if (x) rows[c + "/" + d.id] = x; } });
  return {rows, alone, all, theirs, sure: code.exists() && (code.data() || {}).hid === hh.hid && ls.get("totc.wiping") !== hh.hid, // a couch that is half deleted can miss things
    doubt: flip && others > 0 && !m["can_" + o]}; // a phone with an old version doesn't know about the switch and may write under your letter
}
/* the copy on this phone, for when the couch can't be reached or is gone. Just updated? Then what was kept to show at the start */
function savedMine(hh) {
  const m = mineCopy(), d = {};
  if (!m.all) { const s = ls.get("totc.snap"), f = ls.get("totc.f.snap"); let x = s; if (typeof x === "string") try { x = JSON.parse(x); } catch (e) { x = null; }
    const add = (c, l) => { for (const [id, v] of l || []) { const y = partOf(c, String(id), v, hh.seat); if (y) d[c + "/" + id] = y; } };
    if (x && x.hid === hh.hid && x.d) for (const c of ["ratings", "skips", "paused"]) add(c, x.d[c]);
    if (f && f.hid === hh.hid && f.c) for (const c of ["ratings", "skips", "ticks", "watch"]) add("film_" + c, f.c[c]); }
  return {rows: {...d, ...m.d}, all: m.all};
}
function forgetCouch(hh, alone) {
  const o = swapP(hh.seat); let name = null; try { name = localStorage.getItem(o === "a" ? "totc.nameA" : "totc.nameB"); } catch (e) {}
  clearTimeout(memT); memT = null; MEM = null;
  for (const k of ["totc.hh", "totc.snap", "totc.f.snap", "totc.mine", "totc.pseen", "totc.wiping", "totc.two", "totc.keepCode"]) ls.set(k, null);
  ls.set("totc.sep", false); ls.set("totc.seenAt", 0); if (!alone) ls.set("totc.left", {hid: hh.hid, at: Date.now(), name, seat: hh.seat}); DB = null;
}
/* a new couch: scores that were filled in here for a former partner stay out of it, and so does their name */
function withoutFormer(all, o) {
  const l = ls.get("totc.left"); if (!l) return all; const out = {}, me = swapP(o);
  for (const [k, d] of Object.entries(all)) { const [c, id] = split(k);
    if (d && !((d.at || 0) > l.at)) {
      if (/^(film_)?(ratings|skips|swipe)$/.test(c) && id.startsWith(o + "_")) continue;
      if (c === "film_ticks" && d[o]) { if (!d[me]) continue; const x = {...d}; delete x[o]; out[k] = x; continue; } }
    out[k] = d; }
  return out;
}
function forgetFormer(o) { const l = ls.get("totc.left"); if (!l) return; const k = o === "a" ? "totc.nameA" : "totc.nameB";
  try { if (l.name && localStorage.getItem(k) === l.name) localStorage.removeItem(k); } catch (e) {} ls.set("totc.left", null); }
/* tell the server that this phone left; without a connection again at the next start */
async function goodbye() {
  const g = ls.get("totc.bye"), hh = ls.get("totc.hh"); if (!g) return;
  if (hh && hh.hid === g.hid) { ls.set("totc.bye", null); return; }
  const u = await signedIn(), b = `households/${g.hid}`;
  await Promise.all([...["seen_", "can_", "films_"].map(x => deleteDoc(fdoc(fb.fs, `${b}/meta/${x}${g.seat}`)).catch(() => {})), deleteDoc(fdoc(fb.fs, `${b}/joins/${u.uid}`))]);
  ls.set("totc.bye", null);
}
/* leave: first everything that is yours safely on this phone, then (only if asked) your scores off the couch, and only then goodbye.
   wipe = also remove your own scores from the couch; never without a connection or when it isn't certain whose they are. Returns the number of scores that came along */
let closing = false; // busy leaving or deleting: what changes on the couch now is our own doing
async function leaveHousehold(wipe) { try { return await leaveNow(wipe); } finally { closing = false; } }
async function leaveNow(wipe) {
  const hh = ls.get("totc.hh"); if (!hh) return 0;
  await watchQueues(); // a check-off that stays behind on the couch could be sent by the wrong phone, or never
  if (navigator.onLine !== false && (await E.linked()) && TK.some(t => t.status === "wacht" && (t.by || hh.seat) === hh.seat && !mineDone(t) && Date.now() - (t.at || 0) < 6e5)) { runSync(); throw new Error(tx("A check-off is still on its way to Trakt. Try again in a minute.")); }
  let got = null, n = 0; closing = true;
  try { got = await within(freshMine(hh), wipe ? 20000 : 6000); } catch (e) { if (e.stop || wipe) throw e; console.warn(e); }
  if (got) {
    if (wipe && got.doubt) throw new Error(tx("The other phone still has an old version of the app, so it isn't certain which scores are yours. Update it first, or leave without removing your scores."));
    n = toPhone(got.rows, hh.seat, got.sure, got.alone);
    if (wipe) try {
      ls.set("totc.wiping", hh.hid); // broken off halfway? Then the next try must not take the couch for complete
      // scores, hidden titles and choices of your own; of a film you both saw only your half
      const at = `households/${hh.hid}/`, o = swapP(hh.seat), l = Object.keys(got.rows).filter(k => /^(film_)?(ratings|skips)\//.test(k) && split(k)[1].startsWith(hh.seat + "_")).map(k => [k]);
      for (const c of ["swipe", "film_swipe"]) for (const d of (await within(getDocsFromServer(fcol(fb.fs, at + c)))).docs) if (d.id.startsWith(hh.seat + "_")) l.push([c + "/" + d.id]);
      for (const d of (await within(getDocsFromServer(fcol(fb.fs, at + "film_ticks")))).docs) { const x = {...d.data()}; if (!x[hh.seat]) continue; delete x[hh.seat]; l.push(["film_ticks/" + d.id, x[o] ? x : null]); }
      for (let i = 0; i < l.length; i += 400) { const b = writeBatch(fb.fs); l.slice(i, i + 400).forEach(([k, x]) => x ? b.set(fdoc(fb.fs, at + k), x) : b.delete(fdoc(fb.fs, at + k))); await within(b.commit(), 30000); }
    } catch (e) { console.warn(e); throw Object.assign(new Error(tx("All your scores are safe on this phone, but removing them from the couch isn't finished. Try again when you have a good connection.")), {stop: true}); }
  } else {
    const m = savedMine(hh); if (!m.all) throw new Error(tx("No connection. Part of your scores is still only on the couch: try again when you're online."));
    n = toPhone(m.rows, hh.seat, false);
  }
  ls.set("totc.moved", wipe ? null : {hid: hh.hid, at: Date.now(), seat: hh.seat}); ls.set("totc.bye", {hid: hh.hid, seat: hh.seat});
  forgetCouch(hh, got && got.alone);
  try { await within(goodbye(), got ? 5000 : 1000); } catch (e) { console.warn(e); }
  return n;
}
/* remove the whole couch from the server, for both phones: all data, the invite code, the couch and its members */
async function dissolveHousehold() { closing = true; try { return await dissolveNow(); } finally { closing = false; } }
async function dissolveNow() {
  const hh = ls.get("totc.hh"); if (!hh) return;
  const u = await within(signedIn()); const got = await within(freshMine(hh, true)); // your own scores stay with you
  if (!nScores(got.rows) && got.theirs && got.sure && DOUBT !== hh.hid) { DOUBT = hh.hid; throw Object.assign(new Error(tx("All scores on this couch are {name}'s. Is that you? Then first tap your name at This phone belongs to. Otherwise tap Delete couch again.", {name: nameOf(swapP(hh.seat))})), {stop: true}); }
  const n = toPhone({...(got.sure ? {} : savedMine(hh).rows), ...got.rows}, hh.seat, got.sure, got.all);
  await wipeHouse(u, hh.hid, hh.code);
  forgetCouch(hh, got.alone); return n;
}
let DOUBT = null;
async function wipeHouse(u, hid, code) {
  const base = "households/" + hid, codeRef = fdoc(fb.fs, "codes/" + code);
  if ((await within(getDoc(codeRef))).exists()) await within(deleteDoc(codeRef)); // already gone after a try that broke off. First, so nothing is half deleted if the server doesn't allow it; nobody can join after this
  for (const c of ["ratings", "ticks", "watch", "skips", "paused", "swipe", "film_ratings", "film_ticks", "film_watch", "film_skips", "film_swipe", "meta"]) {
    const docs = (await within(getDocs(fcol(fb.fs, base + "/" + c)))).docs;
    for (let i = 0; i < docs.length; i += 400) { const b = writeBatch(fb.fs); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await within(b.commit()); }
  }
  const joins = (await within(getDocs(fcol(fb.fs, base + "/joins")))).docs;
  const b = writeBatch(fb.fs);   // rules check membership against the state before this batch, so this phone's own join can go in the same batch
  joins.filter(d => d.id !== u.uid).forEach(d => b.delete(d.ref));
  b.delete(fdoc(fb.fs, base)); b.delete(fdoc(fb.fs, `${base}/joins/${u.uid}`));
  await within(b.commit());
}
/* ---------- reserve code: a copy of your scores for who has no couch (1.5) ----------
   Only when you ask for it. On the server it is a couch with one phone, marked with meta/reserve; the code is shown as ME-ABCD-2345.
   Reserve codes and couch codes come from one list (codes/): the server never lets a code be used twice, and the ME makes them look different.
   totc.rsv {hid, code, at, off}: off = the code is used on another phone now. totc.rsvSent = what the server has, as {path: fingerprint}.
   totc.rsvGone = copies that still have to be deleted (no connection at the time) */
const fmtMe = c => "ME-" + fmtCode(c);
function readCode(raw) {
  const c = cleanCode(raw); if (c.length === 10 && c.startsWith("ME")) return {me: true, code: c.slice(2)};
  if (c.length === 8) return {me: false, code: c};
  throw new Error(tx("That code isn't complete. A reserve code looks like ME-ABCD-2345, a couch code like ABCD-2345."));
}
const print = d => { const s = JSON.stringify(d); let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length.toString(36); };
const rsvOk = () => !!firebaseConfig() && !DEMO() && !ls.get("totc.hh");
function rsvRows() { const o = {}; for (const [k, d] of Object.entries(localFor("a"))) { const [c, id] = split(k); if (!MINE.includes(c)) continue; const x = partOf(c, id, d, "a"); if (x) o[k] = x; } return o; }
const prints = rows => Object.fromEntries(Object.entries(rows).map(([k, d]) => [k, print(d)]));
let making = null;
async function rsvMake() {
  if (!rsvOk() || ls.get("totc.rsv")) return;
  const u = await within(signedIn()), code = await freeCode(), hid = fdoc(fcol(fb.fs, "households")).id, base = "households/" + hid, rows = rsvRows();
  making = hid; rsvLater(hid, code); // noted before the first write: closed halfway, the next start cleans up
  try {
    await within(setDoc(fdoc(fb.fs, base), {code, created: Date.now()}));
    await within(setDoc(fdoc(fb.fs, `${base}/joins/${u.uid}`), {code, seat: "a", at: Date.now()}));
    await within(setDoc(fdoc(fb.fs, base + "/meta/reserve"), {at: Date.now()}));
    await copyToCouch(hid, Object.entries(rows));
    await within(setDoc(fdoc(fb.fs, "codes/" + code), {hid}));
    ls.set("totc.rsvSent", prints(rows)); ls.set("totc.rsv", {hid, code, at: Date.now()}); rsvKeep(hid);
  } finally { making = null; }
}
const rsvKeep = hid => { const l = (ls.get("totc.rsvGone") || []).filter(x => x.hid !== hid); ls.set("totc.rsvGone", l.length ? l : null); }; // don't delete this one
let rsvT = null, rsvBusy = null, rsvMore = false;
const rsvSoon = () => { if (rsvT || !ls.get("totc.rsv")) return; rsvT = setTimeout(() => { rsvT = null; rsvSync(); }, 4000); };
const rsvSync = () => { if (rsvBusy) { rsvMore = true; return rsvBusy; } // something changed while busy: once more afterwards
  return rsvBusy = rsvPush().finally(() => { rsvBusy = null; if (rsvMore) { rsvMore = false; rsvSoon(); } }); };
/* one phone per code: the others lose their seat, now or at the next update */
async function rsvAlone(hid) {
  const u = await within(signedIn()), j = await within(getDocs(fcol(fb.fs, `households/${hid}/joins`)), 8000); await within(Promise.all(j.docs.filter(d => d.id !== u.uid).map(d => deleteDoc(d.ref))));
  const r = ls.get("totc.rsv"); if (r && r.hid === hid && r.kick) { const x = {...r}; delete x.kick; ls.set("totc.rsv", x); }
}
async function rsvPush() {
  const r = ls.get("totc.rsv"); if (!r || r.off || !rsvOk() || navigator.onLine === false) return;
  if (r.kick) await rsvAlone(r.hid).catch(e => console.warn("reserve", e));
  const rows = rsvRows(), now = prints(rows), sent = ls.get("totc.rsvSent") || {}, put = Object.keys(now).filter(k => now[k] !== sent[k]), del = Object.keys(now).length ? Object.keys(sent).filter(k => !(k in now)) : []; // nothing here at all: something is wrong on this phone, keep the copy
  if (!put.length && !del.length) return;
  try {
    await within(signedIn()); await copyToCouch(r.hid, put.map(k => [k, rows[k]]));
    for (let i = 0; i < del.length; i += 400) { const b = writeBatch(fb.fs); del.slice(i, i + 400).forEach(k => b.delete(fdoc(fb.fs, `households/${r.hid}/${k}`))); await within(b.commit(), 30000); }
    const c = ls.get("totc.rsv"); if (!c || c.hid !== r.hid) return; // turned off meanwhile
    ls.set("totc.rsvSent", now); ls.set("totc.rsv", {...c, at: Date.now()}); const w = document.getElementById("rsWhen"); if (w) w.textContent = rsvWhat();
  } catch (e) {
    if (e && e.code === "permission-denied") { const c = ls.get("totc.rsv"); if (c && c.hid === r.hid) { ls.set("totc.rsv", {...c, off: true}); renderAppSettings(); toastApp(tx("Your reserve code is now used on another phone. Scores from this phone are no longer added to it.")); } }
    else console.warn("reserve", e);
  }
}
/* get everything back with the code. From then on the copy belongs to this phone; the old one stops adding to it */
async function rsvBack(code, mix) {
  if (!rsvOk()) throw new Error(tx("You're on a couch: your couch code is your reserve code."));
  const none = () => new Error(tx("Nothing found with that code. Check it and try again."));
  const u = await within(signedIn()), c = await within(getDoc(fdoc(fb.fs, "codes/" + code))); if (!c.exists()) throw none();
  const hid = c.data().hid, base = "households/" + hid, join = fdoc(fb.fs, `${base}/joins/${u.uid}`), sit = () => within(setDoc(join, {code, seat: "a", at: Date.now()}));
  await sit().catch(async e => { if (!e || e.code !== "permission-denied") throw e; await within(deleteDoc(join)); await sit(); });
  if (!(await within(getDocFromServer(fdoc(fb.fs, base + "/meta/reserve")))).exists()) { await within(deleteDoc(join)).catch(() => {}); throw none(); } // a couch: that code has no ME
  const l = await within(Promise.all(MINE.map(x => getDocsFromServer(fcol(fb.fs, `${base}/${x}`)))), 30000), rows = {};
  MINE.forEach((x, i) => { for (const d of l[i].docs) { const y = partOf(x, d.id, d.data(), "a"); if (y) rows[x + "/" + d.id] = y; } });
  if (!mix && (ls.get("totc.rsv") || {}).hid !== hid) { const n = Object.entries(rsvRows()).filter(([k, d]) => isScore(k, d) && !(k in rows)).length; // maybe someone else's phone: don't mix without asking
    if (n) { await within(deleteDoc(join)).catch(() => {}); throw Object.assign(new Error(tx(n === 1 ? "There is already 1 other score on this phone. Is it yours too?" : "There are already {n} other scores on this phone. Are they yours too?", {n})), {code: "mix"}); } }
  if (!goSolo()) throw new Error(tx("Saving failed. Please try again."));
  const n = toPhone(rows, "a", false); DB = null; // checked by reading it back
  const old = ls.get("totc.rsv"); if (old && old.hid !== hid && !old.off) rsvLater(old.hid, old.code);
  ls.set("totc.rsvSent", prints(rows)); ls.set("totc.rsv", {hid, code, at: Date.now(), kick: 1}); rsvKeep(hid);
  try { await rsvAlone(hid); } catch (e) { console.warn("reserve", e); }
  return n;
}
function rsvLater(hid, code) { ls.set("totc.rsvGone", [...(ls.get("totc.rsvGone") || []).filter(x => x.hid !== hid), {hid, code}]); }
/* turning it off: off this phone at once, off the server now or at the next start with a connection */
function rsvStop() { const r = ls.get("totc.rsv"); if (!r) return; if (!r.off) rsvLater(r.hid, r.code); ls.set("totc.rsv", null); ls.set("totc.rsvSent", null); }
async function rsvClean() {
  for (const g of ls.get("totc.rsvGone") || []) {
    if (g.hid === making || g.hid === (ls.get("totc.rsv") || {}).hid || !(ls.get("totc.rsvGone") || []).some(x => x.hid === g.hid)) continue;
    try { const u = await within(signedIn()); await wipeHouse(u, g.hid, g.code); } catch (e) { if (!e || e.code !== "permission-denied") { console.warn("reserve", e); continue; } } // not ours (any more), or never made
    rsvKeep(g.hid);
  }
}
/* one box for both codes: a reserve code brings your scores back, a couch code puts you back on the couch */
async function useCode(raw, o = {}) { // want: the seat, back: it was yours already, mix: the scores on this phone are yours too
  const {me, code} = readCode(raw); if (me) return {me: true, n: await rsvBack(code, o.mix)};
  try { await joinHousehold(code, o.want, o.back); return {me: false}; } catch (e) { if (e.code !== "reserve") throw e; return {me: true, n: await rsvBack(code, o.mix)}; }
}
/* alone: offer the icon with one dot, and the name Me on the Couch under it; back to two: the other way round. Always a question, because on some phones
   the icon then moves. Only for who has the classic icon: an icon you picked yourself stays. Asked once each way */
async function askIcon() {
  if (!NATIVE || DEMO() || ls.get("totc.tour") || document.querySelector("#iconBar,#modeBar,#rsvBar,#newBar,#updBar,#welcome,#tour")) return; // one bar at a time: then at the next start
  let icon; try { icon = (await SaIcon.get()).icon; } catch (e) { return; }
  const me = I18N.solo, no = ls.get("totc.iconNo") || []; if (icon !== (me ? "standaard" : "me") || no.includes(me ? "me" : "two")) return;
  const bar = document.createElement("div"); bar.id = "iconBar"; bar.className = "updbar";
  bar.innerHTML = `<img src="icons/${me ? "me" : "standaard"}.png" alt="" width="52" height="52"><div><strong>${esc(tx("Change the app icon too?"))}</strong><p class="small" style="margin:.3rem 0 .6rem">${esc(me ? tx("With one dot, and the name Me on the Couch on your home screen.") : tx("With two dots again, and the name Two on the Couch on your home screen."))} ${esc(tx("On some phones the icon then moves: look for it among all apps."))}</p>
    <div class="row2"><button class="btn primary" type="button" id="ibYes">${esc(tx("Change icon"))}</button><button class="btn" type="button" id="ibNo">${esc(tx("Not now"))}</button></div></div>`;
  document.querySelector(".wrap").prepend(bar);
  bar.querySelector("#ibNo").onclick = () => { iconAsked(); bar.remove(); };
  bar.querySelector("#ibYes").onclick = async e => { e.target.disabled = true; try { await SaIcon.set({icon: me ? "me" : "standaard"}); bar.remove(); renderAppSettings(); } catch (x) { e.target.disabled = false; toastApp(tx("That didn't work: {why}", {why: x.message})); } };
}
const iconAsked = () => { const w = I18N.solo ? "me" : "two", no = ls.get("totc.iconNo") || []; if (!no.includes(w)) ls.set("totc.iconNo", [...no, w]); };
const backSaid = n => n === 1 ? tx("Your 1 score is back.") : tx("Your {n} scores are back.", {n});
const codeBox = () => `<label>${esc(tx("Reserve code or couch code"))}<input type="text" id="cbCode" placeholder="ME-ABCD-2345" autocomplete="off" autocapitalize="characters" maxlength="14"></label>
  <div class="row2"><button class="btn primary" type="button" id="cbGo">${esc(tx("Get my scores back"))}</button></div><p class="small muted" id="cbMsg" role="status"></p>`;
/* while scores are moving, the screens behind can't be used: what you'd fill in would end up on the wrong side */
const hold = v => { const w = document.querySelector(".wrap"); if (w && !document.getElementById("welcome")) w.inert = v; };
function mixAsk(m, e, go) {
  m.innerHTML = `${esc(e.message)}<span class="row2" style="margin-top:.5rem"><button class="btn" type="button" data-mix="1">${esc(tx("Yes, put them together"))}</button></span><span>${esc(tx("Not yours? Then use another phone."))}</span>`;
  m.querySelector("[data-mix]").onclick = go;
}
function seatAsk(m, e, join) {
  m.innerHTML = `${esc(e.message)}<span class="row2" style="margin-top:.5rem"><button class="btn" type="button" data-seat="a">${esc(tx("I started this couch"))}</button><button class="btn" type="button" data-seat="b">${esc(e.fresh ? tx("I'm joining my partner") : tx("I joined this couch"))}</button></span>`;
  for (const b of m.querySelectorAll("[data-seat]")) b.onclick = () => join(e.couchCode, b.dataset.seat);
}
function bindCode(root, done) {
  const i = root.querySelector("#cbCode"), b = root.querySelector("#cbGo"), m = root.querySelector("#cbMsg"); if (!b) return;
  const go = async (raw, o) => { if (b.disabled) return; b.disabled = i.disabled = true; hold(true); m.textContent = tx("Looking for your scores…");
    try { done(await useCode(raw, {back: true, ...o})); } catch (e) { hold(false); b.disabled = i.disabled = false; if (e.code === "full") seatAsk(m, e, (c, want) => go(c, {want})); else if (e.code === "mix") mixAsk(m, e, () => go(raw, {mix: true})); else m.textContent = fbMsg(e); } };
  b.onclick = () => go(i.value); i.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(i.value); } };
}
const rsvWhen = t => t ? new Date(t).toLocaleString(I18N.lang === "nl" ? "nl-NL" : "en-GB", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"}) : "";
const rsvWhat = () => tx("The copy keeps itself up to date. Last time: {when}.", {when: rsvWhen((ls.get("totc.rsv") || {}).at)});
function rsvHtml() {
  const r = ls.get("totc.rsv");
  if (r && r.off) return `<p class="small">${esc(tx("This code is now used on another phone. Scores from this phone are no longer added to it."))}</p><p><b class="trcode sm">${esc(fmtMe(r.code))}</b></p>
    <div class="row2"><button class="btn" type="button" id="rsHere">${esc(tx("Use it on this phone again"))}</button><button class="btn ghost" type="button" id="rsDrop">${esc(tx("Forget this code"))}</button></div><p class="small muted" id="rsMsg" role="status"></p>`;
  if (r) return `<p>${esc(tx("Your reserve code:"))} <b class="trcode sm">${esc(fmtMe(r.code))}</b></p>
    <p class="small keepcode">${esc(tx("Keep this code outside the app, for example by sending it to yourself. Lose both the phone and the code, and nobody can get your scores back, not even we."))}</p>
    <div class="row2"><button class="btn" type="button" id="rsShare">${esc(tx("Share code"))}</button><button class="btn" type="button" id="rsCopy">${esc(tx("Copy code"))}</button></div>
    <p class="small muted"><span id="rsWhen">${esc(rsvWhat())}</span> ${esc(tx("Anyone with the code can see and change your scores."))}</p>
    <div class="danger"><p class="small muted">${esc(tx("Turning it off deletes the copy from the server. Your scores stay on this phone."))}</p><div class="row2"><button class="btn ghost" type="button" id="rsOff">${esc(tx("Turn off"))}</button></div></div><p class="small muted" id="rsMsg" role="status"></p>`;
  return `<p class="small muted">${esc(tx("Your scores are only on this phone. With a reserve code you get them back on a new phone. Anonymous: no account, no email."))}</p>
    <p class="small muted">${esc(tx("A copy of your scores, hidden titles, films you've seen, paused shows and film watchlist then goes to the server. Your name doesn't."))}</p>
    <div class="row2"><button class="btn primary" type="button" id="rsMake">${esc(tx("Make a reserve code"))}</button></div><p class="small muted" id="rsMsg" role="status"></p>
    <details class="adv"><summary>${esc(tx("I have a reserve code"))}</summary>${codeBox()}</details>`;
}
function bindRsv(root) {
  const on = (id, f) => { const b = root.querySelector("#" + id); if (b) b.onclick = () => f(b); }, msg = t => { const m = root.querySelector("#rsMsg"); if (m) m.textContent = t; };
  const redo = () => showFold("reserve");
  on("rsMake", async b => { b.disabled = true; msg(tx("Making your reserve code…")); try { await rsvMake(); redo(); } catch (e) { msg(fbMsg(e)); b.disabled = false; rsvClean(); } });
  const copy = async () => { try { await navigator.clipboard.writeText(fmtMe(ls.get("totc.rsv").code)); toastApp(tx("Code copied")); } catch (e) { toastApp(tx("Copying didn't work. Write the code down.")); } };
  on("rsCopy", copy);
  on("rsShare", async () => { const text = tx("My reserve code for Me on the Couch: {code}", {code: fmtMe(ls.get("totc.rsv").code)});
    if (NATIVE ? Capacitor.isPluginAvailable("Share") : navigator.share) { try { NATIVE ? await Share.share({text}) : await navigator.share({text}); } catch (e) {} } else copy(); });
  on("rsOff", b => { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = tx("Tap again: delete the copy"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = tx("Turn off"); } }, 5000); return; }
    rsvStop(); toastApp(tx("Reserve code turned off. Your scores are still on this phone.")); redo(); rsvClean(); });
  on("rsDrop", () => { rsvStop(); redo(); });
  on("rsHere", async b => { b.disabled = true; msg(tx("Looking for your scores…")); try { const n = await rsvBack(ls.get("totc.rsv").code); backTo({me: true, n}); } catch (e) { msg(fbMsg(e)); b.disabled = false; } });
  bindCode(root, backTo);
}
function backTo(r) { try { if (r.me) sessionStorage.setItem("totc.backWith", String(r.n)); } catch (e) {} location.reload(); }
/* once, after ten scores: they are worth keeping now */
function rsvHint() {
  if (!I18N.solo || !rsvOk() || ls.get("totc.rsv") || ls.get("totc.rsvTold") || document.querySelector("#modeBar,#rsvBar,#iconBar,#newBar,#updBar,#installBar,#welcome,#tour") || nScores(rsvRows()) < 10) return;
  const bar = document.createElement("div"); bar.id = "rsvBar"; bar.className = "updbar";
  bar.innerHTML = `<div><strong>${esc(tx("Keep your scores safe?"))}</strong><p class="small" style="margin:.3rem 0 .6rem">${esc(tx("They're only on this phone. With a reserve code you get them back on a new one."))}</p>
    <div class="row2"><button class="btn primary" type="button" id="rbYes">${esc(tx("Make a reserve code"))}</button><button class="btn" type="button" id="rbNo">${esc(tx("Not now"))}</button></div></div>`;
  document.querySelector(".wrap").prepend(bar); const shut = () => { ls.set("totc.rsvTold", true); bar.remove(); };
  bar.querySelector("#rbYes").onclick = () => { shut(); showFold("reserve"); }; bar.querySelector("#rbNo").onclick = shut;
}
function setSeat(seat) { try { localStorage.setItem("totc.me", seat); } catch (e) {} }
let DB = null;
async function getDb() {
  if (DB) return DB;
  const hh = ls.get("totc.hh");
  if (hh && firebaseConfig()) {
    try { await signedIn();
      // the couch may have been deleted by the partner: then go back to this phone's own storage
      try { const h = await getDoc(fdoc(fb.fs, "households/" + hh.hid)); if (!h.exists() && !h.metadata.fromCache) throw {code: "permission-denied"}; }
      catch (e) { if (e && e.code === "permission-denied") {
        let n = 0; try { n = toPhone(savedMine(hh).rows, hh.seat, false); } catch (x) { console.warn(x); } forgetCouch(hh); // your own scores were kept here
        setTimeout(() => toastApp(n ? tx("Your couch was deleted. Your own scores are still on this phone.") : tx("Your couch was deleted, with the scores in it. What you score from now on stays on this phone.")), 1500); DB = localDb(); return DB; } }
      DB = fireDb(hh.hid); return DB; } catch (e) { console.warn("Firebase", e); }
  }
  DB = localDb(); return DB;
}
/* anonymous usage count: once a day +1 on stats/<date>. Nothing about who you are is stored; can be turned off. */
async function countMe() {
  if (!firebaseConfig() || ls.get("totc.count") === false) return;
  const today = new Date().toISOString().slice(0, 10);
  if (ls.get("totc.countDay") === today) return;
  try {
    await signedIn();
    await setDoc(fdoc(fb.fs, "stats/" + today), {n: increment(1)}, {merge: true});
    ls.set("totc.countDay", today);
  } catch (e) { console.warn("count", e); }
}
/* when creating or joining a household: bring along what was saved on this phone before */
/* scores are whole numbers from -1 (didn't watch) to 4; an old import may hold halves */
const wholeScore = v => { const n = v === null || v === "" ? NaN : +v; return n >= -1 && n <= 4 ? Math.round(n) + 0 : null; };
async function copyToCouch(hid, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const b = writeBatch(fb.fs);
    for (const [p, d] of rows.slice(i, i + 400)) {
      let x = d;
      if (/^(film_)?ratings\//.test(p)) { const s = wholeScore(d && d.s), id = +(d && d.id); if (s === null || !Number.isInteger(id)) continue; x = {...d, id, s}; } // one odd score would make Firebase refuse them all
      b.set(fdoc(fb.fs, `households/${hid}/${p}`), x);
    }
    await within(b.commit(), 30000);
  }
}

/* ---------- engine actions ---------- */
function liveRatings(docs) { const r = {a: {}, b: {}}; for (const x of docs) if (x && (x.p === "a" || x.p === "b") && x.s >= 0) r[x.p][x.id] = x.s; return r; }
let busy = false;
async function runRefresh(full) {
  if (DEMO()) { toastApp(tx("This is the demo. Tap Use my own shows to link Trakt.")); return; }
  if (busy) return; busy = true;
  const db = await getDb();
  try {
    if (!(await E.linked())) throw Object.assign(new Error(tx("Link Trakt first (gear → Link Trakt).")), {code: "no_token"});
    await watchQueues(); await settleAccount();
    const D = await currentData();
    const ratings = liveRatings(await db.getAll("ratings"));
    const fullNow = full || !ls.get("totc.fullAt") || Date.now() - ls.get("totc.fullAt") > 7 * 864e5;
    const s = await E.refresh(D, {ratings, full: fullNow, progress: m => setProgress(m)});
    saveData(D); ls.set("totc.refAt", Date.now()); if (fullNow) ls.set("totc.fullAt", Date.now());
    await publishSeen();
    ls.set("totc.notAt", 0); // check again and plan notifications after a refresh
    await watchQueues(); for (const w of WL) if (w.status === "klaar") db.doc("watch/" + w.id).delete().catch(() => {});
    ls.set("totc.refMsg", (s.newWatched.length ? tx("Newly watched: {list}.", {list: s.newWatched.slice(0, 5).join(", ")}) + " " : "") + (s.newCands ? tx("{n} new recommendations.", {n: s.newCands}) : ""));
    await feedRunner(D); ls.set("totc.relogin", null);
    for (let i = 0; syncing && i < 60; i++) await new Promise(r => setTimeout(r, 500)); // a check-off is on its way to Trakt: let it finish first
    setProgress(""); location.reload();
  } catch (e) {
    Dmem = null; // don't use half-updated data
    setProgress("");
    if (e.code === "relogin") markRelogin(); else toastApp(e.code === "no_token" ? e.message : !e.status && /fetch|network|load failed|timed? ?out|reach/i.test(String(e.message)) ? tx("Can't reach Trakt. Check your connection and try again.") : tx("Refresh failed: {why}", {why: e.message}));
  } finally { busy = false; }
}
/* ---------- separate Trakt accounts on one couch ----------
   meta/couch   {sep, flip}                   sep: true = each partner has their own Trakt account
   meta/seen_a, meta/seen_b {slug, at, w}     per partner: watched shows and how far ("S:E:date"), only show numbers
   With sep on, a check-off stays open until both accounts have it (ticks/x.to = {traktUser: time}). */
let couchReady = null;
const sepOn = () => !!ls.get("totc.sep") && !!ls.get("totc.hh");
const partnerSeat = () => { const hh = ls.get("totc.hh"); return hh && hh.seat === "b" ? "a" : "b"; };
/* ---------- whose phone is this? ----------
   The one who starts a couch gets seat a, the one who joins seat b, whatever names you fill in later. Wrong way round? Then meta/couch.flip switches both phones:
   each phone keeps the flip it last followed (totc.hh.flip) and changes seat when the couch says otherwise, also when it was off at that moment.
   meta/can_a, meta/can_b: that phone knows how to switch (1.4.1 and later). Two phones on one seat could both send the same check-off to Trakt. */
const CAN = {a: false, b: false};
let flipT = null;
function followFlip(flip) {
  const hh = ls.get("totc.hh"); clearTimeout(flipT); if (!hh || closing || !!hh.flip === flip) return;
  if (document.querySelector(".sheet:not([hidden]),.qr:not([hidden])")) { flipT = setTimeout(() => followFlip(flip), 1000); return; } // someone is giving a score: after that
  const seat = swapP(hh.seat);
  if (!ls.set("totc.hh", {...hh, seat, flip})) return;
  ls.set("totc.own", seat); // every score stays with the same name, also in the copy on this phone: the letters don't change, only who this phone belongs to
  setSeat(seat); ls.set("totc.pseen", null); ls.set("totc.seenAt", 0); ls.set("totc.f.snap", null);
  try { sessionStorage.setItem("totc.flipped", "1"); } catch (e) {}
  location.reload();
}
async function switchPhones() {
  const hh = ls.get("totc.hh"), db = await within(getDb()); if (!hh || db.kind !== "shared") throw new Error(tx("No connection. Check your internet and try again."));
  const u = await within(signedIn()), others = (await within(getDocs(fcol(fb.fs, `households/${hh.hid}/joins`)))).docs.filter(d => d.id !== u.uid);
  if (others.length && !CAN[swapP(hh.seat)]) throw new Error(tx("First update the app on the other phone and open it once. Then you can switch here."));
  await watchQueues();
  if ((await E.linked()) && TK.some(t => t.status === "wacht" && !mineDone(t) && Date.now() - (t.at || 0) < 6e5)) { runSync(); throw new Error(tx("A check-off is still on its way to Trakt. Try again in a minute.")); }
  await within(db.doc("meta/couch").merge({flip: !hh.flip})); // both phones hear this, this one too
}
function watchCouch() {
  if (couchReady) return couchReady;
  couchReady = getDb().then(db => {
    if (db.kind !== "shared") { ls.set("totc.sep", false); return; }
    const seat = (ls.get("totc.hh") || {}).seat; let told = false;
    for (const p of ["a", "b"]) db.doc("meta/can_" + p).onSnapshot(s => { CAN[p] = !!s.exists; if (p !== seat && s.exists) ls.set("totc.two", (ls.get("totc.hh") || {}).hid); if (p !== seat || told) return; told = true; /* only once: a deleted couch must stay empty */ if (!s.exists) { db.doc("meta/can_" + p).set({flip: 1, at: Date.now()}).catch(() => {}); } }, () => {});
    let known; const first = new Promise(r => { known = r; }); // know whose phone this is before anything goes to Trakt
    db.doc("meta/couch").onSnapshot(s => { if (s.exists) followFlip(!!(s.data() || {}).flip); /* gone: the couch is being deleted, that is no switch */ known(); const v = !!(s.exists && s.data() && s.data().sep); if (v !== !!ls.get("totc.sep")) { ls.set("totc.sep", v); v ? publishSeen() : unpublishSeen(); if (window.SAFilms) window.SAFilms.wake(); } refreshSepUI(); }, () => {});
    db.doc("meta/seen_" + partnerSeat()).onSnapshot(s => { ls.set("totc.pseen", s.exists ? s.data() : null); refreshSepUI(); }, () => {});
    setTimeout(fillMine, 8000);
    return Promise.race([first, new Promise(r => setTimeout(r, 3000))]);
  });
  return couchReady;
}
async function mySlug() {
  let me = ls.get("totc.slug"); if (me) return me;
  me = await E.whoami(); if (me) ls.set("totc.slug", me); return me;
}
/* share which shows this phone's account has watched (show numbers and progress only) */
async function publishSeen() {
  try {
    if (!sepOn()) return; const hh = ls.get("totc.hh"); const slug = await mySlug(); if (!slug) return;
    const D = await currentData(); const w = {};
    for (const x of D.w || []) { const e = (D.ep || {})[String(x[0])]; w[String(x[0])] = e ? `${e[1]}:${e[2]}:${e[4] || ""}` : "0:0:"; }
    const db = await getDb(); await db.doc("meta/seen_" + hh.seat).set({slug, at: Date.now(), w});
    ls.set("totc.seenAt", Date.now());
  } catch (e) { console.warn("seen", e); }
}
/* separate accounts switched off (or leaving the couch): remove this phone's list from the couch */
async function unpublishSeen() {
  try { const hh = ls.get("totc.hh"); if (!hh) return; const db = await getDb(); if (db.kind === "shared") await db.doc("meta/seen_" + hh.seat).delete(); ls.set("totc.seenAt", 0); }
  catch (e) { console.warn("seen", e); }
}
function epsLeftLocal(e, far) {
  const sc = (e && e.sc) || {}, la = (e && e.la) || [0, 0], [S, E2] = far;
  if (!(la[0] > S || (la[0] === S && la[1] > E2))) return 0;
  if (la[0] === S) return la[1] - E2;
  let n = Math.max(0, (sc[S] || E2) - E2); for (let k = S + 1; k < la[0]; k++) n += sc[k] || 0; return n + la[1];
}
/* what the app sees: with separate accounts, leave out what either of you watched and use whoever got furthest */
function couchView(D) {
  const ps = ls.get("totc.pseen");
  if (!sepOn() || !ps || !ps.w || ps.slug === ls.get("totc.slug")) return D;
  const pw = ps.w; const V = {...D, ep: {...(D.ep || {})}};
  V.c = (D.c || []).filter(c => !(String(c[0]) in pw));
  for (const x of D.w || []) {
    const k = String(x[0]), p = pw[k]; if (!p) continue;
    const [ps1, pe1, pd0] = String(p).split(":"), pd = /^\d{4}-\d\d-\d\d$/.test(pd0) ? pd0 : ""; const S = +ps1, E2 = +pe1; const cur = V.ep[k];
    if (!S) continue;
    if (!cur) { V.ep[k] = [1, S, E2, epsLeftLocal((D.m || {})[k], [S, E2]), pd || ""]; continue; }
    if (S > cur[1] || (S === cur[1] && E2 > cur[2])) V.ep[k] = [cur[0], S, E2, epsLeftLocal((D.m || {})[k], [S, E2]), (pd || "") > (cur[4] || "") ? pd : cur[4]];
  }
  return V;
}

/* follow the queues with listeners: Firestore then only reads what changes */
let TK = [], WL = [], qReady = null;
const settled = t => Date.now() - (t.at || 0) > 6000; // a check-off can still be undone for 6 s: send it after that
/* two phones on one Trakt account: the phone that made the check-off sends it; the other one only steps in after 90 s (that phone may be offline) */
/* ... and only after seeing it wait for 20 s here: when both phones start at the same moment, the first one gets to send it */
const seenWait = new Map();
const myTurn = t => { const hh = ls.get("totc.hh"); if (!hh || (t.ph || t.by) === hh.seat) return true;
  if (!seenWait.has(t.id)) seenWait.set(t.id, Date.now());
  return Date.now() - (t.at || 0) > 90000 && Date.now() - seenWait.get(t.id) > 20000; };
/* Linked again after unlinking. Another account? Then what was still waiting belongs to the old account: never send it to the new one. */
async function settleAccount() {
  const prev = ls.get("totc.prev"); if (!prev) return;
  const me = await E.whoami(); if (!me) throw new Error(tx("Can't reach Trakt"));
  ls.set("totc.slug", me);
  if (prev.slug && prev.slug !== me) {
    const db = await getDb(), hh = ls.get("totc.hh");
    const mine = x => (x.at || 0) <= prev.at && !(x.to && Object.keys(x.to).length) && (!hh || (x.ph || x.by) === hh.seat);
    const t = TK.filter(x => x.status === "wacht" && mine(x)), w = WL.filter(x => (x.status === "wacht" || x.status === "verwijder") && mine(x));
    for (const x of t) db.doc("ticks/" + x.id).delete().catch(() => {});
    for (const x of w) db.doc("watch/" + x.id).delete().catch(() => {});
    TK = TK.filter(x => !t.includes(x)); WL = WL.filter(x => !w.includes(x));
    for (const k of ["totc.D", "totc.refAt", "totc.fullAt"]) ls.set(k, null); Dmem = null; // the old account's shows
    setTimeout(() => runRefresh(true), 1000);
    if (t.length) toastApp(tx("Another Trakt account: {n} check-offs still waiting for the previous one were not sent.", {n: t.length}));
  }
  ls.set("totc.prev", null);
}
function watchQueues() {
  if (qReady) return qReady;
  qReady = getDb().then(db => Promise.all([
    new Promise(res => db.collection("ticks").onSnapshot(q => { TK = q.docs.map(d => ({id: d.id, ...d.data()})); res(); }, () => res())),
    new Promise(res => db.collection("watch").onSnapshot(q => { WL = q.docs.map(d => ({id: d.id, ...d.data()})); res(); }, () => res())),
  ]));
  return qReady;
}
const mineDone = x => { const me = ls.get("totc.slug"); return !!(me && x.to && x.to[me]); };
const pendingQ = () => TK.some(t => t.status === "wacht" && !mineDone(t)) || WL.some(w => (w.status === "wacht" || w.status === "verwijder") && !mineDone(w));
let syncing = false;
async function runSync() {
  if (DEMO()) return; // sample data: check-offs stay on this phone
  if (syncing) return; syncing = true;
  try {
    await watchQueues(); await watchCouch();
    if (await E.linked()) await settleAccount();
    const db = await getDb();
    if (sepOn()) { await syncSeparate(db); return; }
    // already sent while "each your own account" was on: on one shared account that's enough, so just close them
    const sentBefore = x => x.to && Object.keys(x.to).length;
    for (const t of TK) if (t.status === "wacht" && sentBefore(t)) db.doc("ticks/" + t.id).merge({status: "klaar", syncedAt: Date.now()});
    for (const w of WL) if ((w.status === "wacht" || w.status === "verwijder") && sentBefore(w)) (w.status === "verwijder" ? db.doc("watch/" + w.id).delete() : db.doc("watch/" + w.id).merge({status: "klaar", syncedAt: Date.now()}));
    const [ticks, tdup] = dedupe(TK.filter(t => t.status === "wacht" && t.sid && !sentBefore(t) && settled(t) && myTurn(t)), t => `${t.sid}:${t.s}:${t.e}`);
    const watch = WL.filter(w => (w.status === "wacht" || w.status === "verwijder") && !sentBefore(w))
      .map(w => ({...w, op: w.status === "wacht" ? "add" : "remove"}));
    for (const t of tdup) db.doc("ticks/" + t.id).merge({status: "klaar", syncedAt: Date.now(), dup: true});   // the same episode checked off twice: send once
    if (!ticks.length && !watch.length) return;
    if (!(await E.linked())) return;
    const out = await E.push(ticks, watch); if (out.later) setTimeout(runSync, out.later + 1000);
    if (out.offline && !ls.get("totc.offlineSaid")) { ls.set("totc.offlineSaid", 1); toastApp(tx("No connection with Trakt. Your check-offs are saved and go to Trakt later.")); }
    if (!out.offline) ls.set("totc.offlineSaid", null);
    if (out.done.length || out.wdone.length) ls.set("totc.relogin", null);
    for (const id of out.done) { const t = ticks.find(x => x.id === id); db.doc("ticks/" + id).set({...strip(t), status: "klaar", syncedAt: Date.now()}); }
    for (const [id, why] of Object.entries(out.failed)) { const t = ticks.find(x => x.id === id); db.doc("ticks/" + id).set({...strip(t), status: "fout", reason: why}); }
    for (const id of out.wdone) { const w = watch.find(x => x.id === id); w.op === "add" ? db.doc("watch/" + id).set({...strip(w), status: "klaar", syncedAt: Date.now()}) : db.doc("watch/" + id).delete(); }
    for (const [id, why] of Object.entries(out.wfailed)) { const w = watch.find(x => x.id === id); db.doc("watch/" + id).set({...strip(w), op: w.op, status: "fout", reason: why}); }
    sayRefused(out, ticks, watch);
    // a newly started show (not in the watched list yet)? refresh so it shows up in Keep watching
    if (out.done.length) { const D = await currentData(); const w = new Set(D.w.map(x => x[0]));
      if (ticks.some(t => out.done.includes(t.id) && !w.has(t.sid))) setTimeout(() => runRefresh(false), 1500); }
  } catch (e) {
    if (e.code === "relogin") markRelogin();
    else if (e.code === "no_token") toastApp(tx("Checking off is waiting: link Trakt again (gear)."));
    else console.warn(e);
  } finally { syncing = false; }
}
/* Trakt refused something: it shows as not watched again, so say why instead of letting it vanish */
function sayRefused(out, ticks, watch) {
  const title = sid => { const D = Dmem || {}; const x = (D.w || []).concat(D.c || []).find(r => r[0] === sid); return x ? x[2] : tx("A show"); };
  const f = Object.entries(out.failed), w = Object.entries(out.wfailed);
  if (f.length === 1) { const t = ticks.find(x => x.id === f[0][0]);
    toastApp(tx("Trakt didn't accept {show} {ep} ({why}). It's not checked off.", {show: title(t.sid), ep: "S" + String(t.s).padStart(2, "0") + "E" + String(t.e).padStart(2, "0"), why: f[0][1]})); }
  else if (f.length) toastApp(tx("Trakt didn't accept {n} check-offs ({why}). They're not checked off.", {n: f.length, why: f[0][1]}));
  else if (w.length) toastApp(tx("Trakt didn't change the watchlist for {show} ({why}).", {show: title(watch.find(x => x.id === w[0][0]).sid), why: w[0][1]}));
}
const strip = o => { const x = {...o}; delete x.id; delete x.op; return x; };
/* the same episode checked off on both phones at once: keep the oldest, the rest are duplicates */
function dedupe(list, key) {
  const seen = new Map(), dup = [];
  for (const x of list.slice().sort((a, b) => (a.at || 0) - (b.at || 0))) { const k = key(x); if (seen.has(k)) dup.push(x); else seen.set(k, x); }
  return [[...seen.values()], dup];
}
/* separate accounts: send to this phone's account, mark it, and close the item once both accounts have it */
async function syncSeparate(db) {
  if (!(await E.linked())) return;
  const me = await mySlug(); if (!me) return;
  const ps = ls.get("totc.pseen");
  const same = !!(ps && ps.slug === me);              // both phones on one account after all: one send is enough
  const other = ps && ps.slug && !same ? ps.slug : null; // partner's account; unknown until their phone has refreshed once
  const both = x => !!(x.to && x.to[me] && (same || (other && x.to[other])));
  const old = x => Date.now() - (x.at || 0) > 14 * 864e5;
  const isOpen = x => x.status === "wacht" || x.status === "verwijder";
  const finish = (coll, x) => coll === "watch" && x.status === "verwijder" ? db.doc("watch/" + x.id).delete() : db.doc(coll + "/" + x.id).merge({status: "klaar", syncedAt: Date.now()});
  const [ticks, tdup] = dedupe(TK.filter(t => t.status === "wacht" && t.sid && !(t.to && t.to[me]) && settled(t) && (!same || myTurn(t))), t => `${t.sid}:${t.s}:${t.e}`);
  // a duplicate of an episode that this account already has or is getting now: mark it as sent here too
  const has = new Set(TK.filter(t => t.to && t.to[me]).map(t => `${t.sid}:${t.s}:${t.e}`));
  for (const t of tdup.concat(ticks.filter(t => has.has(`${t.sid}:${t.s}:${t.e}`)))) db.doc("ticks/" + t.id).merge({to: {[me]: Date.now()}});
  ticks.splice(0, ticks.length, ...ticks.filter(t => !has.has(`${t.sid}:${t.s}:${t.e}`)));
  const watch = WL.filter(w => isOpen(w) && !(w.to && w.to[me])).map(w => ({...w, op: w.status === "wacht" ? "add" : "remove"}));
  if (ticks.length || watch.length) {
    const out = await E.push(ticks, watch); if (out.later) setTimeout(runSync, out.later + 1000);
    if (out.offline && !ls.get("totc.offlineSaid")) { ls.set("totc.offlineSaid", 1); toastApp(tx("No connection with Trakt. Your check-offs are saved and go to Trakt later.")); }
    if (!out.offline) ls.set("totc.offlineSaid", null);
    if (out.done.length || out.wdone.length) ls.set("totc.relogin", null);
    const mark = async (coll, x) => { const to = {...(x.to || {}), [me]: Date.now()}; await db.doc(coll + "/" + x.id).merge({to: {[me]: to[me]}});
      if (both({...x, to})) await finish(coll, x); };
    for (const id of out.done) await mark("ticks", ticks.find(x => x.id === id));
    for (const id of out.wdone) await mark("watch", watch.find(x => x.id === id));
    for (const [id, why] of Object.entries(out.failed)) db.doc("ticks/" + id).merge({status: "fout", reason: why});
    for (const [id, why] of Object.entries(out.wfailed)) db.doc("watch/" + id).merge({op: watch.find(x => x.id === id).op, status: "fout", reason: why});
    sayRefused(out, ticks, watch);
  }
  // close what the partner finished in the meantime, or what has waited for two weeks
  for (const t of TK) if (t.status === "wacht" && t.to && t.to[me] && (both(t) || old(t))) finish("ticks", t);
  for (const w of WL) if (isOpen(w) && w.to && w.to[me] && (both(w) || old(w))) finish("watch", w);
}
/* once a day: clean up old data so starting and reading stay fast */
async function cleanup() {
  if (Date.now() - (ls.get("totc.cleanAt") || 0) < 864e5) return;
  ls.set("totc.cleanAt", Date.now());
  try {
    await watchQueues(); const db = await getDb();
    const tOld = Date.now() - 21 * 864e5, vOld = Date.now() - 30 * 864e5;
    for (const t of TK) if ((t.status === "klaar" && t.at < tOld) || (t.status !== "klaar" && (t.at || 0) < vOld)) db.doc("ticks/" + t.id).delete().catch(() => {});   // sent: after 3 weeks; never sent (no Trakt, error): after 30 days
    for (const w of WL) if (w.status === "klaar" || (w.status !== "klaar" && (w.at || 0) < vOld)) db.doc("watch/" + w.id).delete().catch(() => {});
    for (const c of ["swipe", "film_swipe"]) for (const d of await db.getAll(c)) if ((d.at || 0) < vOld) db.doc(c + "/" + d.key).delete().catch(() => {});
    for (const d of await db.getAll("film_watch")) if (d.off && (d.at || 0) < vOld) db.doc("film_watch/" + d.key).delete().catch(() => {});
  } catch (e) { console.warn("cleanup", e); }
}

/* ---------- new episodes: on the phone (when opened) and through the background task ---------- */
async function runNotify(force) {
  const last = ls.get("totc.notAt") || 0;
  if (!force && Date.now() - last < 6 * 3600e3) return;
  const db = await getDb(); const D = await currentData();
  let old = {}; try { old = await new Promise(res => { const off = db.doc("meta/fresh").onSnapshot(s => { off && off(); res(s.exists ? s.data() : {}); }, () => res({})); }); } catch (e) {}
  const bg = await runnerFresh(); if (bg && bg.told) old.told = [...new Set((old.told || []).concat(bg.told))];
  const planned = ls.get("totc.planned") || [];
  // what was already scheduled (and whose time has passed) counts as notified
  const r = await E.notifyCheck(D, {...old, told: [...new Set((old.told || []).concat(planned))]});
  ls.set("totc.notAt", Date.now());
  await db.doc("meta/fresh").set(r.fresh).catch(() => {});
  if (r.push && ls.get("totc.notify") !== false) notify(r.push);
  const list = await scheduleUpcoming(D);
  await feedRunner(D, [...new Set(r.fresh.told.concat(ls.get("totc.planned") || []))]);
  return list;
}
/* schedule notifications ahead (Android alarm): works with the app closed.
   One notification per day at 17:30, ids 7000000+day number, so rescheduling replaces the old one. */
const PLAN_BASE = 7000000;
const APP_NAME = (I18N.solo ? "Me" : "Two") + " on the Couch";
/* one line per kind: new episodes of shows you follow, premieres of shows on your watchlist */
function planText(items) {
  const list = (xs, f) => xs.slice(0, 6).map(f).join(" · ") + (xs.length > 6 ? ` (+${xs.length - 6})` : "");
  const eps = items.filter(i => !i.prem), prem = items.filter(i => i.prem);
  const parts = [];
  if (eps.length) parts.push(tx("New to watch:") + " " + list(eps, i => i.t + " " + i.code));
  if (prem.length) parts.push(tx("Premiere on your watchlist:") + " " + list(prem, i => i.S > 1 ? tx("{show} season {n}", {show: i.t, n: i.S}) : i.t));
  return parts.join("\n");
}
async function scheduleUpcoming(D) {
  if (!NATIVE || ls.get("totc.notify") === false) return [];
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") return [];
    const plan = await E.planUpcoming(D);
    const pend = await LocalNotifications.getPending();
    const ours = (pend.notifications || []).filter(n => n.id >= PLAN_BASE && n.id < PLAN_BASE + 1e6).map(n => ({id: n.id}));
    if (ours.length) await LocalNotifications.cancel({notifications: ours});
    const list = [];
    for (const d of plan) {
      const at = new Date(d.date + "T17:30:00"); // local time
      if (at.getTime() < Date.now() + 60e3) continue;
      const body = planText(d.items);
      list.push({id: PLAN_BASE + Math.floor(Date.parse(d.date + "T00:00:00Z") / 864e5) % 1e6, title: APP_NAME, body, largeBody: body,
        schedule: {at, allowWhileIdle: true}, isExactNotification: false, extra: {keys: d.items.map(i => i.key)}});
    }
    if (list.length) await LocalNotifications.schedule({notifications: list});
    ls.set("totc.planned", plan.flatMap(d => d.items.map(i => i.key)));
    return list;
  } catch (e) { console.warn("schedule", e); return []; }
}
async function notify(body) {
  if (!NATIVE) return;
  try {
    const p = await LocalNotifications.checkPermissions();
    if (p.display !== "granted") return;
    await LocalNotifications.schedule({notifications: [{id: Math.floor(Date.now() / 1000) % 2147483647, title: APP_NAME, body, largeBody: body, isExactNotification: false}]});
  } catch (e) { console.warn(e); }
}
/* data for the background task: which shows we follow */
async function feedRunner(D, told) {
  if (!NATIVE) return;
  const m = D.m || {}, ep = D.ep || {};
  const follow = D.w.filter(w => { const e = m[w[0]] || {}, x = ep[w[0]]; return e.tm && x && !["Ended", "Canceled"].includes(e.st) && !["e", "c"].includes(w[9]) && x[3] <= 3 && x[4] && (Date.now() - new Date(x[4])) / 864e5 <= 400; })
    .map(w => [w[0], w[2], m[w[0]].tm, ep[w[0]][1], ep[w[0]][2], w[5] || ""]);
  try { await BackgroundRunner.dispatchEvent({label: RUNNER, event: "setData", details: {follow, told: told || null, on: ls.get("totc.notify") !== false,
    key: CFG.tmdbKey || "", title: APP_NAME, prefix: tx("New to watch:")}}); } catch (e) { console.warn("runner", e); }
}
async function runnerFresh() {
  if (!NATIVE) return null;
  try { const r = await BackgroundRunner.dispatchEvent({label: RUNNER, event: "getData", details: {}}); return r && r.told ? r : null; } catch (e) { return null; }
}

/* ---------- Discover: add a show right away ---------- */
window.SAHooks = {
  seat: () => (ls.get("totc.hh") || {}).seat || null, // which phone of the couch this is
  async addShow(id) {
    const D = await currentData();
    const r = await E.addShow(D, id);
    if (r) saveData(D);
    return r;
  },
};

/* ---------- app updates: the latest GitHub release ---------- */
let updInfo = null;
const verNum = v => String(v || "0").replace(/^v/, "").split(".").map(n => +n || 0);
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkUpdate(force) {
  if (!NATIVE || !CFG.githubRepo || PLAY) return;
  if (!force && Date.now() - (ls.get("totc.updAt") || 0) < 6 * 3600e3) return;
  ls.set("totc.updAt", Date.now());
  try {
    const info = await App.getInfo();
    const r = await http("GET", `https://api.github.com/repos/${CFG.githubRepo}/releases/latest`, {"Accept": "application/vnd.github+json"});
    if (r.status !== 200 || !r.data || !r.data.tag_name) return;
    const apk = (r.data.assets || []).find(a => /\.apk$/i.test(a.name));
    if (newer(r.data.tag_name, info.version)) { updInfo = {version: r.data.tag_name.replace(/^v/, ""), url: apk ? apk.browser_download_url : r.data.html_url, page: r.data.html_url}; showUpdBar(); }
  } catch (e) { console.warn("update", e); }
}
/* Web version: a one-time tip to put the app on the home screen (iPhone), or to get the real app (Android). */
function installHint() {
  if (!WEBAPP || ls.get("totc.hintDone")) return;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (standalone) return;
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  if (!ios && !android) return;
  const bar = document.createElement("div"); bar.id = "installBar"; bar.className = "updbar";
  bar.innerHTML = ios
    ? `<div><strong>${esc(tx("Put it on your home screen"))}</strong><span class="small muted">${esc(tx("In Safari, tap Share and then Add to Home Screen. It then opens like a normal app."))}</span></div>`
    : `<div><strong>${esc(tx("On Android?"))}</strong><span class="small muted">${esc(tx("The app works better than this web version: it can send notifications."))}</span></div>` +
      `<a class="btn primary" href="https://play.google.com/store/apps/details?id=io.github.twoonthecouch" target="_blank" rel="noopener">${esc(tx("Get the app"))}</a>`;
  const x = document.createElement("button"); x.className = "btn ghost"; x.type = "button"; x.textContent = tx("Close");
  x.addEventListener("click", () => { ls.set("totc.hintDone", true); bar.remove(); });
  bar.appendChild(x);
  document.querySelector(".wrap").prepend(bar);
}
function showUpdBar() {
  let bar = document.getElementById("updBar");
  if (!bar) { bar = document.createElement("div"); bar.id = "updBar"; bar.className = "updbar"; document.querySelector(".wrap").prepend(bar); }
  bar.innerHTML = `<div><strong>${esc(tx("New version {v}", {v: updInfo.version}))}</strong><span class="small muted">${esc(tx("Download it and open the file to install over this version. Your data stays."))}</span></div>` +
    `<a class="btn primary" href="${esc(updInfo.url)}" target="_blank" rel="noopener">${esc(tx("Download"))}</a>`;
}

/* ---------- settings and welcome ---------- */
function $(s) { return document.querySelector(s); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])); }
const STAGES = [["Fetching watched shows", 6], ["Looking for new recommendations", 14], ["Fetching new shows", 20, 25], ["Updating watch history", 48], ["Building watch stats", 50], ["Updating shows", 52, 46]];
function setProgress(m) {
  if (!window.SABusy) return;
  if (!m) { window.SABusy(false); return; }
  // estimate progress from the engine's step (compare against the translated stage names)
  const f = (m.match(/(\d+)\/(\d+)/) || []).slice(1).map(Number);
  const part = f.length === 2 && f[1] ? f[0] / f[1] : 0;
  let pct; for (const [k, base, span] of STAGES) if (m.startsWith(tx(k + "…").replace(/….*$/, "").slice(0, 12))) { pct = base + (span || 0) * part; break; }
  window.SABusy(true, m.replace(/…\s*\d+\/\d+$/, "…").replace(/…$/, ""), pct);
}
function toastApp(m, extra) {
  const el = $("#toast"); if (!el) return;
  if (!el.hidden && el.querySelector("[data-undo],[data-undos]")) { setTimeout(() => toastApp(m, extra), 500); return; } // don't take Undo away
  el.innerHTML = "<span>" + esc(m) + "</span>" + (extra || ""); el.hidden = false;
  clearTimeout(window.SAToastT); window.SAToastT = setTimeout(() => { el.hidden = true; }, 6000); // one timer, shared with app.js
}
/* Trakt refused the link: remember it, show Link again in the settings, and offer it right away */
function markRelogin() { ls.set("totc.relogin", 1); renderAppSettings();
  toastApp(tx("Checking off is waiting: link Trakt again (gear)."), `<button class="linkbtn" type="button" data-linktrakt="1">${esc(tx("Link again"))}</button>`); }
const KOFI = () => PLAY ? "" : CFG.kofi || "";
const fmtWhen = ms => new Date(ms).toLocaleString(I18N.lang === "nl" ? "nl-NL" : "en-GB", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"});
const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(cur) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;

/* Trakt linking UI (used in settings and in the welcome flow) */
const netMsg = e => /resolve host|No address associated|Failed to connect|Failed to fetch|timed? ?out|Network|ENOTFOUND|SocketException|Load failed/i.test(String(e && e.message || e))
  ? tx("Can't reach Trakt. Check your connection and try again.") : (e && e.message) || String(e);
async function linkTrakt(box, done, btn) {
  if (btn) btn.hidden = true;
  try {
    const dc = await E.deviceCode();
    box.innerHTML = `<p>${esc(tx("Go to"))} <a href="${esc(dc.verification_url)}" target="_blank" rel="noopener"><strong>${esc(dc.verification_url.replace("https://", ""))}</strong></a> ${esc(tx("and enter this code:"))}</p><p class="trcode">${esc(dc.user_code)}</p><p class="small muted">${esc(tx("Waiting for approval…"))}</p>`;
    try { await navigator.clipboard.writeText(dc.user_code); box.insertAdjacentHTML("beforeend", `<p class="small muted">${esc(tx("Code copied"))}</p>`); } catch (e) {}
    await E.pollDevice(dc); if (!ls.get("totc.prev") && ls.get("totc.slug")) ls.set("totc.prev", {slug: ls.get("totc.slug"), at: Date.now()}); ls.set("totc.slug", null); ls.set("totc.relogin", null); mySlug().catch(() => {});
    box.innerHTML = `<p class="small">${esc(tx("Linked!"))}</p>`;
    runSync(); done && done();
  } catch (e) {
    box.innerHTML = `<p class="small">${esc(tx("Linking failed: {why}", {why: netMsg(e)}))}</p>`;
    if (btn && btn.isConnected) { btn.hidden = false; btn.textContent = tx("Try again"); }   // allow another try
    else { const r = document.createElement("button"); r.type = "button"; r.className = "btn primary"; r.textContent = tx("Try again");
      r.onclick = () => linkTrakt(box, done, null); box.appendChild(r); }
  }
}
/* ---------- Netflix viewing history → Trakt ---------- */
let NFPLAN = null;
async function netflixImport(input) {
  const out = document.getElementById("nfOut"); const file = input.files && input.files[0]; input.value = "";
  if (!file || !out) return;
  const say = h => { out.innerHTML = h; };
  if (!(await E.linked())) { say(`<p class="small">${esc(tx("Link Trakt first (at the top of the settings)."))}</p>`); return; }
  try {
    say(`<p class="small">${esc(tx("Reading {file}…", {file: file.name}))}</p>`);
    const txt = await file.text();
    NFPLAN = await E.netflixPlan(txt, m => say(`<p class="small">${esc(m)}</p>`));
    const P = NFPLAN; const top = P.shows.filter(x => x.eps.length).slice(0, 8);
    const lines = [];
    const cnt = (n, one, many) => tx(n === 1 ? one : many, {n});
    if (P.already) lines.push(cnt(P.already, "1 episode was already in Trakt.", "{n} episodes were already in Trakt."));
    if (P.films) lines.push(cnt(P.films, "1 film skipped.", "{n} films skipped."));
    const gs = P.shows.filter(x => x.guessed);
    if (gs.length) lines.push(tx("Matched by order because the episode titles differ, so check these in Trakt: {list}", {list: gs.slice(0, 6).map(x => `${x.title} (${x.guessed})`).join(", ") + (gs.length > 6 ? " …" : "")}));
    if (P.notFound.length) lines.push(tx("Not found on Trakt: {list}", {list: P.notFound.slice(0, 8).join(", ") + (P.notFound.length > 8 ? " …" : "")}));
    if (P.more) lines.push(tx("Only the first 400 shows are imported."));
    if (!P.episodes) { say(`<p class="small"><strong>${esc(tx("Nothing new to add."))}</strong></p>${lines.map(l => `<p class="small muted">${esc(l)}</p>`).join("")}`); return; }
    const nShows = P.shows.filter(x => x.eps.length).length;
    say(`<p class="small"><strong>${esc(tx("Found {eps} from {shows}.", {eps: cnt(P.episodes, "1 new episode", "{n} new episodes"), shows: cnt(nShows, "1 show", "{n} shows")}))}</strong></p>
      <ul class="small nflist">${top.map(x => `<li>${esc(x.title)}${x.year ? " (" + x.year + ")" : ""} · ${esc(tx(x.eps.length === 1 ? "1 episode" : "{n} episodes", {n: x.eps.length}))}</li>`).join("")}</ul>
      ${lines.map(l => `<p class="small muted">${esc(l)}</p>`).join("")}
      <div class="row2"><button class="btn primary" type="button" id="nfGo">${esc(tx("Add to Trakt"))}</button><button class="btn ghost" type="button" id="nfCancel">${esc(tx("Cancel"))}</button></div>`);
    document.getElementById("nfCancel").onclick = () => { NFPLAN = null; say(""); };
    document.getElementById("nfGo").onclick = async () => {
      try {
        const r = await E.netflixApply(NFPLAN, m => say(`<p class="small">${esc(m)}</p>`)); NFPLAN = null;
        say(`<p class="small"><strong>${esc(tx("Done: {eps} added to Trakt.", {eps: tx(r.added === 1 ? "1 episode" : "{n} episodes", {n: r.added})}))}</strong> ${esc(tx("Refreshing now…"))}</p>`);
        runRefresh(true);
      } catch (e) { say(`<p class="small">${esc(tx("That didn't work: {why}", {why: netMsg(e)}))}</p>`); }
    };
  } catch (e) { say(`<p class="small">${esc(tx("That didn't work: {why}", {why: netMsg(e)}))}</p>`); }
}
function refreshSepUI() {
  for (const c of document.querySelectorAll("#hhSep")) c.checked = !!ls.get("totc.sep");
  for (const i of document.querySelectorAll("#hhSepInfo")) i.textContent = sepInfo();
}
function sepInfo() {
  if (!ls.get("totc.sep")) return tx("Off: you both use the same Trakt account.");
  const ps = ls.get("totc.pseen");
  if (!ps) return tx("On. Check-offs go to both accounts. Waiting for your partner to open the app once.");
  if (ps.slug === ls.get("totc.slug")) return tx("On, but both phones are linked to the same Trakt account. That works too.");
  return tx("On. Check-offs go to both accounts, and recommendations skip what either of you has seen.");
}
const nameOf = p => { try { return localStorage.getItem(p === "a" ? "totc.nameA" : "totc.nameB") || tx(p === "a" ? "Partner 1" : "Partner 2"); } catch (e) { return ""; } };
function leaveInfo() { const m = mineCopy(), n = m && m.all ? nScores(m.d) : 0;
  return n ? tx(n === 1 ? "1 score of {name} comes along on this phone." : "{n} scores of {name} come along on this phone.", {n, name: nameOf((ls.get("totc.hh") || {}).seat)}) : tx("Your own scores come along on this phone."); }
function couchHtml(hh) {
  if (!firebaseConfig()) return `<p class="small muted">${esc(tx("Sharing isn't set up in this build, so scores stay on this phone."))}</p>`;
  if (hh) return `<p class="small muted">${esc(tx("Scores, check-offs and the watchlist are shared with your partner's phone."))}</p>
      <p>${esc(tx("Your couch code:"))} <b class="trcode sm">${esc(fmtCode(hh.code))}</b></p>
      ${ls.get("totc.keepCode") === hh.code ? `<p class="small keepcode" id="hhKeep">${esc(tx("Keep this code outside the app too, for example by sending it to yourself. With a new phone you can't get back to your scores without it."))}</p>` : `<p class="small muted">${esc(tx("Your couch code is also your reserve code: with it you get your scores back on a new phone. Keep it somewhere safe."))}</p>`}
      <div class="row2"><button class="btn" type="button" id="hhShare">${esc(tx("Share code"))}</button><button class="btn" type="button" id="hhCopy">${esc(tx("Copy code"))}</button></div>
      <div class="whose"><span class="small" id="hhWhoL">${esc(tx("This phone belongs to"))}</span><div class="seg" id="hhWho" role="group" aria-labelledby="hhWhoL">${["a", "b"].map(p => `<button type="button" data-who="${p}" aria-pressed="${p === hh.seat}">${esc(nameOf(p))}</button>`).join("")}</div>
      <p class="small muted" id="hhWhoInfo" role="status">${esc(tx("Not right? Tap the other name: the other phone switches along by itself."))}</p></div>
      <label class="toggle"><input type="checkbox" id="hhSep"${ls.get("totc.sep") ? " checked" : ""}> ${esc(tx("We each have our own Trakt account"))}</label>
      <p class="small muted" id="hhSepInfo">${esc(sepInfo())}</p>
      <p class="small muted" id="hhSepMore"${ls.get("totc.sep") ? "" : " hidden"}>${esc(tx("With your own accounts, episodes you check off in the app from now on go to both accounts. What you watched before stays in your own Trakt account and isn't copied; the app shows per show who got furthest."))}</p>
      <div class="danger"><p class="small muted">${esc(tx("Leaving: your own scores come along on this phone, and the couch stays for your partner. Deleting removes everything of your couch from the server (scores, check-offs, swipes, the code), for both of you. Your own scores stay on this phone."))}</p>
      <div class="leavebox" id="hhLeaveBox" hidden><p class="small">${esc(leaveInfo())}</p>
        <label class="toggle"><input type="checkbox" id="hhWipe"> ${esc(tx("Also remove my scores from this couch"))}</label>
        <p class="small muted" id="hhWipeInfo" hidden>${esc(tx("Your partner then no longer sees them, and this phone has the only copy. Lose the phone and they're gone."))}</p>
        <p class="small muted">${esc(tx("Want to be able to come back? Then keep your couch code: {code}.", {code: fmtCode(hh.code)}))}</p>
        <p class="small muted" id="hhOneTrakt" hidden>${esc(tx("Do you share one Trakt account? Then what either of you watches keeps coming in here. Link your own account after leaving."))}</p></div>
      <div class="row2"><button class="btn ghost" type="button" id="hhLeave">${esc(tx("Leave couch"))}</button><button class="btn ghost" type="button" id="hhDelete">${esc(tx("Delete couch"))}</button></div></div>`;
  return `<p class="small muted">${esc(tx("Share scores and check-offs with your partner. Anonymous: no account, no email, just a code."))}</p>
      <div class="row2"><button class="btn${invited() ? "" : " primary"}" type="button" id="hhNew">${esc(tx("Start a couch"))}</button></div>
      <label>${esc(tx("Or join with your partner's code"))}<input type="text" id="hhCode" value="${esc(fmtCode(invited()))}" placeholder="ABCD-2345" autocomplete="off" autocapitalize="characters" maxlength="14"></label>
      ${invited() ? `<p class="small keepcode" id="hhInv">${esc(tx("The code from the invitation is filled in. Is it from your partner? Then tap Join."))}</p>` : ""}
      <div class="row2"><button class="btn${invited() ? " primary" : ""}" type="button" id="hhJoin">${esc(tx("Join"))}</button></div>
      <p class="small muted">${esc(tx("Your own scores on this phone come along. Scores you filled in for your partner don't."))}</p>`;
}
/* Firebase errors read like "Firebase: Error (auth/network-request-failed)": say what to do instead */
const fbMsg = e => { const m = String(e && e.message || e);
  if (/network|unavailable|offline|Failed to fetch|timed? ?out|deadline/i.test(m)) return tx("No connection. Check your internet and try again.");
  return /^Firebase:/i.test(m) ? tx("That didn't work. Try again in a moment.") : m; };
function bindCouch(root, after) {
  const on = (id, f) => { const b = root.querySelector("#" + id); if (b) b.onclick = f; };
  const msg = t => { const m = root.querySelector("#hhMsg"); if (m) m.textContent = t; };
  const lock = v => { for (const b of root.querySelectorAll("#hhNew,#hhJoin,#hhLeave,#hhDelete,[data-seat]")) b.disabled = v; hold(v); }; // a second tap would start a second couch
  on("hhNew", async () => { lock(true); msg(tx("Setting up your couch…")); try { await createHousehold(); after(); } catch (e) { msg(fbMsg(e)); } finally { lock(false); } });
  const join = async (code, want, mix) => { lock(true); msg(tx("Joining…")); try { const r = await useCode(code, {want, mix}); if (r.me) backTo(r); else after(); } catch (e) {
    const m = root.querySelector("#hhMsg"); if (!m) return;
    if (e.code === "mix") { mixAsk(m, e, () => join(code, want, true)); return; }
    if (e.code !== "full") { msg(fbMsg(e)); return; }
    seatAsk(m, e, join); } finally { lock(false); } };
  on("hhJoin", () => join(root.querySelector("#hhCode").value));
  const after0 = (k, n) => { try { const me = sessionStorage.getItem("totc.thenSolo"); sessionStorage.removeItem("totc.thenSolo"); if (me) goSolo(); else ls.set("totc.askMode", true); sessionStorage.setItem(k, String(n)); } catch (e) {} location.reload(); }; // off the couch: on your own, or ask
  const lb = root.querySelector("#hhLeave"), box = root.querySelector("#hhLeaveBox"), wipe = root.querySelector("#hhWipe"); let leaveT = null;
  const calm = () => { clearTimeout(leaveT); leaveT = setTimeout(() => { if (!lb.isConnected || lb.disabled) return; delete lb.dataset.sure; lb.textContent = tx("Leave couch"); box.hidden = true; try { if (sessionStorage.getItem("totc.thenSolo")) { sessionStorage.removeItem("totc.thenSolo"); const m = root.querySelector("#hhMsg"); if (m && m.textContent === tx("To watch on your own you leave the couch. Your own scores come along.")) msg(""); } } catch (e) {} wipe.checked = false; wipe.onchange(); clearTimeout(leaveT); }, 30000); };
  if (wipe) wipe.onchange = () => { root.querySelector("#hhWipeInfo").hidden = !wipe.checked; if (lb.dataset.sure) calm(); };
  on("hhLeave", async () => {
    if (!lb.dataset.sure) { lb.dataset.sure = "1"; lb.textContent = tx("Tap again to leave"); box.querySelector("p").textContent = leaveInfo(); box.hidden = false; calm();
      if (!ls.get("totc.sep")) E.linked().then(v => { root.querySelector("#hhOneTrakt").hidden = !v; }); return; }
    clearTimeout(leaveT); lock(true); wipe.disabled = true; msg(tx("Saving your scores on this phone…"));
    try { const n = await leaveHousehold(wipe.checked); after0("totc.leftWith", n); }
    catch (e) { msg(fbMsg(e)); lock(false); wipe.disabled = false; calm(); } });
  on("hhDelete", async () => { const b = root.querySelector("#hhDelete");
    if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = tx("Tap again: delete for both of you"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = tx("Delete couch"); } }, 5000); return; }
    lock(true); msg(tx("Deleting…")); try { after0("totc.goneWith", await dissolveHousehold()); } catch (e) { msg(fbMsg(e)); lock(false); delete b.dataset.sure; b.textContent = tx("Delete couch"); } });
  let sure = false;
  for (const b of root.querySelectorAll("#hhWho [data-who]")) b.onclick = async () => {
    const hh = ls.get("totc.hh"), info = root.querySelector("#hhWhoInfo"); if (!hh) return;
    const reset = () => { sure = false; info.textContent = tx("Not right? Tap the other name: the other phone switches along by itself."); };
    if (b.dataset.who === hh.seat) return reset();
    if (!sure) { sure = true; info.textContent = tx("Tap {name} again to switch. This phone becomes {name}'s, the other one {other}'s. Every score stays with the same name.", {name: nameOf(b.dataset.who), other: nameOf(hh.seat)}); return; }
    sure = false; for (const x of root.querySelectorAll("#hhWho button")) x.disabled = true; info.textContent = tx("Switching…");
    try { await switchPhones(); } catch (e) { info.textContent = fbMsg(e); } finally { for (const x of root.querySelectorAll("#hhWho button")) x.disabled = false; }
  };
  const sep = root.querySelector("#hhSep");
  if (sep) sep.onchange = async () => {
    const v = sep.checked; ls.set("totc.sep", v); if (window.SAFilms) window.SAFilms.wake();
    const info = root.querySelector("#hhSepInfo"); if (info) info.textContent = sepInfo();
    const more = root.querySelector("#hhSepMore"); if (more) more.hidden = !v;
    try { const db = await getDb(); await db.doc("meta/couch").merge({sep: v}); if (v) { await publishSeen(); runSync(); } else await unpublishSeen(); }
    catch (e) { msg(tx("That didn't work: {why}", {why: e.message})); }
  };
  const kept = () => { ls.set("totc.keepCode", null); const k = root.querySelector("#hhKeep"); if (k) k.remove(); };
  const copy = async t => { try { await navigator.clipboard.writeText(t); toastApp(tx("Code copied")); kept(); } catch (e) { toastApp(tx("Copying didn't work. Write the code down.")); } };
  on("hhCopy", () => copy(fmtCode(ls.get("totc.hh").code)));
  on("hhShare", async () => { const code = ls.get("totc.hh").code, url = inviteUrl(code);
    const text = url ? tx("Join me on Two on the Couch: {url}", {url}) + "\n" + tx("Or enter this code in the app: {code}", {code: fmtCode(code)})
      : tx("Join me on Two on the Couch with code {code}", {code: fmtCode(code)}) + "\n" + tx("Android: {url}", {url: "https://play.google.com/store/apps/details?id=io.github.twoonthecouch"});
    // the Android app has no navigator.share. Closing the share menu is an error too: then do nothing
    if (NATIVE ? Capacitor.isPluginAvailable("Share") : navigator.share) { try { NATIVE ? await Share.share({text}) : await navigator.share({text}); kept(); } catch (e) {} }
    else copy(text); });
}
/* help & FAQ, built from web/help/<lang>.md (window.TOTC_HELP); the page title is left out in the settings */
const helpHtml = () => { const H = window.TOTC_HELP || {}; return (H[I18N.lang] || H.en || "").replace(/^<h2[^>]*>.*?<\/h2>\s*/, ""); };
async function openHelp(at) { FOLD_OPEN.add("help"); await renderAppSettings();
  const h = document.querySelector('[data-fold="help"]'); if (!h) return; h.open = true;
  const t = at && h.querySelectorAll(".helpdoc h3")[at === "errors" ? 2 : 0]; (t || h).scrollIntoView({behavior: "smooth", block: "start"}); }
/* a tapped invite link (Android app link, or the web page behind it): show the code in the right place */
async function openInvite(url) {
  const code = inviteFrom(url); if (!code || !firebaseConfig()) return;
  const hh = ls.get("totc.hh");
  if (hh) { toastApp(hh.code === code ? tx("You're already on this couch.") : tx("You're already on another couch. Leave it first under Settings → Your couch, then tap the link again.")); return; }
  ls.set("totc.invite", {code, at: Date.now()});
  if (document.getElementById("welcome")) { document.getElementById("welcome").dispatchEvent(new Event("invite")); return; } // filled in at the couch step
  if (!ls.get("totc.welcomed")) return;
  if (DEMO()) { toastApp(tx("The invitation is ready. Tap Use my own shows at the top to join.")); return; }
  if (tourStep) tourStep.end();
  if (window.SAFilms) window.SAFilms.closeAll();
  for (const [box, btn] of [["actSheet", "actClose"], ["finSheet", "finClose"], ["epSheet", "epClose"], ["sw", "swClose"], ["qr", "qClose"]]) { const el = document.getElementById(box), b = document.getElementById(btn); if (el && !el.hidden && b) b.click(); }
  await showCouch("hhJoin");
}
async function showFold(id) { // settings, open at one of the blocks
  FOLD_OPEN.add(id); await renderAppSettings();
  if ($("#settings").hidden) $("#gear").click();
  const f = document.querySelector(`[data-fold="${id}"]`); if (f) { f.open = true; setTimeout(() => f.scrollIntoView({block: "start"}), 300); }
}
async function showCouch(btn) { // settings, open at the couch
  FOLD_OPEN.add("couch"); await renderAppSettings();
  if ($("#settings").hidden) $("#gear").click();
  const f = document.querySelector('[data-fold="couch"]'); if (!f) return; f.open = true;
  setTimeout(() => { f.scrollIntoView({block: "start"}); const b = document.getElementById(btn); if (b) b.focus({preventScroll: true}); }, 300);
}
async function watchInvites() {
  if (NATIVE) {
    App.addListener("appUrlOpen", d => openInvite(d.url));
    // the link that started the app stays there after a reload of the page: handle it once
    try { const l = await App.getLaunchUrl(); if (l && l.url && sessionStorage.getItem("totc.launch") !== l.url) { sessionStorage.setItem("totc.launch", l.url); await openInvite(l.url); } } catch (e) {}
    return;
  }
  const fromHash = () => { if (!/^#join=/.test(location.hash)) return; const u = location.href; history.replaceState(null, "", location.pathname + location.search); openInvite(u); };
  window.addEventListener("hashchange", fromHash); fromHash();
}
const FOLD_OPEN = new Set(); // which folded settings blocks are open, kept across re-renders
const fold = (id, title, sub, body) => `<details class="appset fold" data-fold="${id}"${FOLD_OPEN.has(id) ? " open" : ""}><summary><span class="fsum"><h3>${esc(title)}</h3>${sub ? `<span class="small muted">${esc(sub)}</span>` : ""}</span></summary>${body}</details>`;
/* The version at the bottom of the settings; seven taps on it (as on Android itself) roll the credits */
// a line that starts with ~ is a small joke under it; names of testers only when they said yes (this source is public)
const TESTERS = ["TazDevilTR", "Dexteria", "SPCreations", "Debaucus", "delinux", "Maani09"];
const THANKS = ["Opa Scooter", "Opa & oma Max", "Oma Timo", "Skeggi", "De Baars"];
const CREDITS = {
  nl: [["Een productie van", ["Twee mensen op één bank"]], ["Bedacht en gemaakt door", ["Robin"]], ["Baas over alles", ["Robin", "~Zei 143 keer “nee, anders”. Had meestal gelijk."]], ["Eindeloos testen op de bank", ["Ook Robin", "~Noemde het werk."]], ["Vaste plek op de bank", ["Stefanie"]],
    ["Code getypt door", ["Claude", "~Een AI. Deed gewoon wat Robin zei. Heeft zelf geen tv. En ook geen bank."]], ["Met dank aan", THANKS], ["Getest door", [...TESTERS, "Alle leden van Hive-261220-001", "En iedereen die meekeek"]],
    ["In de hoofdrollen", ["De blauwe stip, als zichzelf", "De roze stip, als zichzelf"]], ["Regie", ["De afstandsbediening", "~Wie hem heeft, beslist."]],
    ["Stunts", ["Nog één aflevering, op een maandag"]], ["Kostuums", ["Joggingbroek en dekentje"]], ["Catering", ["Popcorn", "~En wat er verder nog in de kast lag."]],
    ["Speciale effecten", ["De match", "~Volledig echt. Jullie waren het gewoon eens."]], ["Slaapscènes", ["Degene die na tien minuten wegviel", "~En volhoudt alles gezien te hebben."]],
    ["Continuïteit", ["Waar waren we ook alweer?"]], ["Juridische zaken", ["Die spoiler was per ongeluk", "~Daar blijven we bij."]], ["Seriegegevens", ["Trakt", "TMDB"]],
    ["", ["~Tijdens het maken van deze app is er geen enkele aflevering stiekem vooruitgekeken.", "~Nou ja. Eentje."]]],
  en: [["A production by", ["Two people on one couch"]], ["Created by", ["Robin"]], ["Boss of everything", ["Robin", "~Said “no, not like that” 143 times. Was usually right."]], ["Endless testing on the couch", ["Also Robin", "~Called it work."]], ["Regular spot on the couch", ["Stefanie"]],
    ["Code typed by", ["Claude", "~An AI. Just did what Robin said. Doesn't own a TV. Or a couch."]], ["With thanks to", THANKS], ["Tested by", [...TESTERS, "All members of Hive-261220-001", "And everyone who watched along"]],
    ["Starring", ["The blue dot, as itself", "The pink dot, as itself"]], ["Directed by", ["The remote control", "~Whoever holds it, decides."]],
    ["Stunts", ["One more episode, on a Monday"]], ["Wardrobe", ["Sweatpants and a blanket"]], ["Catering", ["Popcorn", "~And whatever else was in the cupboard."]],
    ["Special effects", ["The match", "~Completely real. You two simply agreed."]], ["Sleeping scenes", ["The one who was gone in ten minutes", "~And claims to have seen it all."]],
    ["Continuity", ["Wait, where were we?"]], ["Legal affairs", ["That spoiler was an accident", "~And we're sticking to it."]], ["Show data", ["Trakt", "TMDB"]],
    ["", ["~No episodes were secretly watched ahead during the making of this app.", "~Okay. One."]]],
};
let verTaps = 0, verT = 0;
function verTap() {
  clearTimeout(verT); verT = setTimeout(() => { verTaps = 0; }, 2000);
  const left = 7 - ++verTaps;
  if (left > 0) { window.SABuzz(); if (left <= 3) toastApp(left === 1 ? tx("One more…") : tx("{n} more taps…", {n: left})); return; }
  verTaps = 0; const t = $("#toast"); if (t) t.hidden = true; window.SABuzz(true); showCredits();
}
function showCredits() {
  if (document.getElementById("credits")) return;
  const back = document.activeElement, el = document.createElement("div");
  el.id = "credits"; el.className = "credits"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", tx("Credits"));
  el.innerHTML = `<button class="btn ghost" type="button" id="crClose">${esc(tx("Close"))}</button><div class="roll" tabindex="0"><div class="rollin">
    <svg class="crtv" viewBox="20 24 60 56" aria-hidden="true" fill="none" stroke="#F5A65B" stroke-width="4.6"><rect x="25" y="29" width="50" height="35" rx="5"/><path d="M50 64v11M40.5 75.5h19"/><circle cx="42.6" cy="46.5" r="5.6" fill="#4CC9C4" stroke="none"/><circle cx="57.4" cy="46.5" r="5.6" fill="#F06EA0" stroke="none"/></svg>
    <h2>Two on the Couch</h2>${(CREDITS[I18N.lang] || CREDITS.en).map(([k, n]) => `<section>${k ? `<h3>${esc(k)}</h3>` : ""}${n.map(x => x[0] === "~" ? `<p class="aside">${esc(x.slice(1))}</p>` : `<p>${esc(x)}</p>`).join("")}</section>`).join("")}
    <p class="crend">${esc(tx("Enjoy the show, you two."))}</p><p class="aside crpost">${esc(tx("Still here? People who stay until after the credits are our favourite people."))}${NATIVE ? `<br><br>${esc(tx("Here, your reward. Tap it, or pass the code on:"))}<button class="btn" type="button" id="crCode">${esc(tx("STAYSEATED"))}</button><span id="crGot" role="status"></span>` : ""}</p></div></div>`;
  const roll = el.querySelector(".roll"), over = document.body.style.overflow; let on = !matchMedia("(prefers-reduced-motion:reduce)").matches, y = 0, last = 0;
  const close = () => { on = false; el.remove(); for (const x of rest) x.inert = false; document.body.style.overflow = over; document.removeEventListener("keydown", key, true); 
    const v = document.getElementById("verBtn"); (v || back)?.focus?.({preventScroll: true});
    if (got.length) renderAppSettings().then(() => { document.getElementById("verBtn")?.focus({preventScroll: true}); toastApp(tx("Badge unlocked: {b}", {b: got.join(", ")}) + ". " + tx("See Settings → Look on this phone.")); }); };
  const got = NATIVE && giveBadge("speurneus") ? [tx("Sharp eyes")] : [];
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } else if (e.key === "Tab") { e.preventDefault(); const f = [el.querySelector("#crClose"), roll, el.querySelector("#crCode")].filter(Boolean); f[(f.indexOf(document.activeElement) + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); } };
  { const c = el.querySelector("#crCode"); if (c) c.onclick = () => { const isNew = giveBadge("blijfzitter"); if (isNew) { got.push(tx("Stayed seated")); window.SABuzz(true); }
    el.querySelector("#crGot").textContent = isNew ? tx("Badge unlocked: {b}", {b: tx("Stayed seated")}) : tx("You already have this badge."); }; }
  el.querySelector("#crClose").onclick = close; document.addEventListener("keydown", key, true);
  let hold = 0; const began = performance.now();   // touching or scrolling holds it for a moment, then it rolls on; one tap too many on the version doesn't count
  for (const ev of ["pointerdown", "touchmove", "wheel", "keydown"]) roll.addEventListener(ev, () => { if (performance.now() - began > 1200) hold = performance.now() + 3000; }, {passive: true});
  const rest = [...document.body.children].filter(x => !x.inert); document.body.append(el); for (const x of rest) x.inert = true;
  document.body.style.overflow = "hidden"; roll.focus({preventScroll: true});
  if (!on) el.classList.add("still");
  const step = t => { if (!on || !el.isConnected) return;
    if (Math.abs(roll.scrollTop - y) > 3) { y = roll.scrollTop; hold = Math.max(hold, performance.now() + 3000); } // moved by a finger, a key or a screen reader
    else if (last && performance.now() > hold) { y += Math.min(50, t - last) * .055; roll.scrollTop = y; }
    last = t; if (y < roll.scrollHeight - roll.clientHeight - 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
async function renderAppSettings() {
  const host = $("#appSettings"); if (!host) return;
  try { sessionStorage.removeItem("totc.thenSolo"); } catch (e) {}
  const linkedNow = await E.linked();
  const relink = linkedNow && !!ls.get("totc.relogin"); // the token is there, but Trakt refused it
  if (relink) FOLD_OPEN.add("trakt");
  if (linkedNow && !ls.get("totc.slug")) mySlug().catch(() => {}); // name shows next time settings open
  const hh = ls.get("totc.hh");
  let notifOk = false; if (NATIVE) { try { notifOk = (await LocalNotifications.checkPermissions()).display === "granted"; } catch (e) {} }
  let icon = null; if (NATIVE) { try { icon = (await SaIcon.get()).icon; } catch (e) {} }
  // keep the names block (from the page) before rebuilding the rest
  const names = $("#namesSet"); if (names) $("#settings").appendChild(names);
  const refAt = ls.get("totc.refAt");
  host.innerHTML = `
    ${fold("trakt", "Trakt", relink ? tx("Link expired") : linkedNow ? (ls.get("totc.slug") ? tx("Linked as {name}", { name: ls.get("totc.slug") }) : tx("Linked")) : tx("Not linked yet"), `
      <p class="small muted">${esc(relink ? tx("Trakt no longer accepts this link. Link again: your check-offs are waiting and go to Trakt afterwards.") : linkedNow ? (ls.get("totc.slug") ? tx("Linked as {name}. Check-offs and the watchlist go straight to Trakt.", { name: ls.get("totc.slug") }) : tx("Linked. Check-offs and the watchlist go straight to Trakt.")) : tx("Not linked yet. Needed for refreshing, checking off and the watchlist."))}</p>
      ${!linkedNow || relink ? `<p class="small"><button class="linkbtn" type="button" id="trHelp">${esc(tx("How does this work?"))}</button></p>` : ""}
      <div id="traktCode"></div>
      <div class="row2">${relink ? `<button class="btn primary" type="button" id="trLink">${esc(tx("Link again"))}</button>` : linkedNow ? `<button class="btn" type="button" id="trUnlink">${esc(tx("Unlink"))}</button>` : `<button class="btn primary" type="button" id="trLink">${esc(tx("Link Trakt"))}</button>`}</div>
    `)}
    ${fold("mode", tx("Together or on your own"), I18N.solo ? tx("On my own") : tx("Together"), `${modeHtml(I18N.solo)}<p class="small muted" id="modeMsg" role="status"></p>`)}
    ${fold("couch", tx("Your couch"), hh ? tx("Code {code}", {code: fmtCode(hh.code)}) : tx("Not set up: scores stay on this phone"), `${couchHtml(hh)}<p class="small muted" id="hhMsg"></p>`)}
    ${rsvOk() && (I18N.solo || ls.get("totc.rsv")) ? fold("reserve", tx("Reserve code"), !ls.get("totc.rsv") ? tx("Off: your scores are only on this phone") : ls.get("totc.rsv").off ? tx("Used on another phone") : fmtMe(ls.get("totc.rsv").code), rsvHtml()) : ""}
    <div id="slotNames"></div>
    ${NATIVE ? fold("notif", tx("Notifications"), notifOk ? tx("On, at 17:30") : tx("Off"), `
      <p class="small muted">${esc(notifOk ? tx("On: at 17:30 on days when a show you follow gets a new episode or a show on your watchlist premieres. Works with the app closed.") : tx("Off. Turn on to get a notification for new episodes and premieres."))}</p>
      <div class="row2">${notifOk ? `<button class="btn" type="button" id="ntTest">${esc(tx("Check now"))}</button>` : `<button class="btn primary" type="button" id="ntOn">${esc(tx("Turn on notifications"))}</button>`}</div>`) : ""}
    ${fold("lang", tx("Language and region"), `${(I18N.langs.find(([k]) => k === I18N.lang) || [, ""])[1]} · ${I18N.regionName(I18N.country)}`, `
      <label>${esc(tx("Language"))}${sel("setLang", I18N.langs, I18N.lang)}</label>
      <label>${esc(tx("Country for streaming services"))}${sel("setCountry", I18N.countries.map(c => [c, I18N.regionName(c)]).sort((a, b) => (a[0] === "ALL" ? -1 : b[0] === "ALL" ? 1 : a[1].localeCompare(b[1]))), I18N.country)}</label>
    `)}
    ${fold("look", tx("Look on this phone"), `${tx({auto: "Auto", dark: "Dark", light: "Light"}[ls.get("totc.theme") || "auto"])} · ${tx({1: "Normal", 1.12: "Larger", 1.25: "Largest"}[ls.get("totc.zoom") || 1] || "Normal")}`, `
      <div class="seg" id="lookTheme" role="group" aria-label="${esc(tx("Theme"))}">${[["auto", tx("Auto")], ["dark", tx("Dark")], ["light", tx("Light")]].map(([k, l]) => `<button type="button" data-look-theme="${k}" aria-pressed="${(ls.get("totc.theme") || "auto") === k}">${esc(l)}</button>`).join("")}</div>
      <div class="seg" id="lookZoom" role="group" aria-label="${esc(tx("Text size"))}">${[[1, tx("Normal")], [1.12, tx("Larger")], [1.25, tx("Largest")]].map(([k, l]) => `<button type="button" data-look-zoom="${k}" aria-pressed="${(ls.get("totc.zoom") || 1) === k}">${esc(l)}</button>`).join("")}</div>
      ${icon ? `<p class="small muted" style="margin-top:4px">${esc(tx("App icon on your home screen"))}</p>
      <div class="icpick" role="group" aria-label="${esc(tx("App icon"))}">${myIcons(icon).map(([k, l]) => { const [st, dt] = iconParts(icon); const key = DOT_STYLES.includes(k) ? k + dt : k;
        return `<button type="button" data-icon="${key}" aria-pressed="${st === k}"><img src="icons/${key}.png" alt="" width="52" height="52"><span>${esc(tx(l))}</span></button>`; }).join("")}</div>
      ${DOT_STYLES.includes(iconParts(icon)[0]) ? `<div class="icpick dots" role="group" aria-label="${esc(tx("Dot colours"))}">${DOTS.map(([d, l]) => { const key = iconParts(icon)[0] + d;
        return `<button type="button" data-icon="${key}" aria-pressed="${icon === key}"><img src="icons/${key}.png" alt="" width="52" height="52"><span>${esc(tx(l))}</span></button>`; }).join("")}</div>` : ""}
      ${myBadges().length ? `<div class="mybadges" tabindex="-1"><p><b>★ ${esc(tx("Your badges"))}</b><span class="small muted">${myBadges().map(b => esc(badgeName(b))).join(" · ")}</span></p>
        <div class="icpick" role="group" aria-label="${esc(tx("Secret icons"))}">${myBadges().flatMap(b => b.icons).map(([k, l]) => `<button type="button" data-icon="${k}" aria-pressed="${icon === k}"><img src="icons/${k}.png" alt="" width="52" height="52"><span>${esc(tx(l))}</span></button>`).join("")}</div></div>` : ""}
      ${BADGES.some(b => b.hash && !myBadges().includes(b)) ? `<details class="adv" id="bgBox"><summary>${esc(tx("Redeem a badge"))}</summary>
        <label>${esc(tx("Badge code"))}<input type="text" id="bgCode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" aria-describedby="bgMsg"></label>
        <div class="row2"><button class="btn" type="button" id="bgGo">${esc(tx("Redeem"))}</button></div>
        <p class="small muted" id="bgMsg" role="status"></p></details>` : ""}` : ""}
    `)}
    ${fold("recs", tx("Recommendations"), I18N.minYear() ? tx("Only shows from {y} on", {y: I18N.minYear()}) : tx("Show everything"), `
      <label>${esc(tx("Skip recommendations that started before"))}${sel("setYear", [[0, tx("Show everything")], [2000, "2000"], [2010, "2010"], [2015, "2015"], [2020, "2020"]], I18N.minYear())}</label>`)}
    ${linkedNow && window.SAFilms ? fold("films", tx("Films"), tx("Seen films and Trakt"), `<div id="filmSet"></div>`) : ""}
    ${fold("data", tx("Data"), refAt ? tx("Refreshed {when}", {when: fmtWhen(refAt)}) : tx("Not refreshed yet"), `
      <p class="small muted">${esc(refAt ? tx("Last refreshed: {when}.", {when: fmtWhen(refAt)}) : tx("Not refreshed yet."))} ${esc(ls.get("totc.refMsg") || "")}</p>
      <div class="row2"><button class="btn" type="button" id="fullRef">${esc(tx("Refresh now"))}</button>${NATIVE && CFG.githubRepo && !PLAY ? `<button class="btn" type="button" id="updChk">${esc(tx("Check for updates"))}</button>` : ""}</div>
      <details class="adv" id="nfBox"${(ls.get("totc.D") || {}).w && (ls.get("totc.D").w.length > 0) ? "" : " open"}><summary>${esc(tx("Import your Netflix history"))}</summary>
        <p class="small muted">${esc(tx("New to Trakt? Fill it with what you've watched on Netflix:"))}</p>
        <ol class="small muted nfsteps"><li>${esc(tx("On netflix.com, open Account → your profile → Viewing activity."))}</li><li>${esc(tx("Scroll down and tap Download all."))}</li><li>${esc(tx("Choose that file here."))}</li></ol>
        <label class="btn" for="nfFile">${esc(tx("Choose file"))}</label><input type="file" id="nfFile" accept=".csv,text/csv,text/comma-separated-values,text/plain" hidden>
        <div id="nfOut" class="nfout" aria-live="polite"></div>
        <p class="small muted">${esc(tx("Episodes go into your Trakt history with the date you watched them. Episodes already in Trakt are skipped; films aren't imported."))}</p></details>
      <details class="adv"><summary>${esc(tx("Import scores"))}</summary>
        <p class="small muted">${esc(tx("Paste scores exported from another app, as JSON: {\"a\":{\"trakt id\":score},\"b\":{…}} with scores 0 to 4."))}</p>
        <textarea id="impTxt" rows="4" placeholder='{"a":{"1390":4},"b":{"1390":3}}'></textarea>
        <div class="row2"><button class="btn" type="button" id="impGo">${esc(tx("Import"))}</button></div></details>
      <label class="toggle"><input type="checkbox" id="setCount"${ls.get("totc.count") === false ? "" : " checked"}> ${esc(tx("Count me anonymously (one +1 per day, nothing else)"))}</label>
      <p class="small muted" id="appVer"></p>
    `)}
    ${fold("help", tx("Help & FAQ"), tx("Getting started, messages and questions"), `<button class="btn" type="button" id="tourBtn">${esc(tx("Show the tour again"))}</button><div class="helpdoc">${helpHtml()}</div>`)}
    ${fold("about", tx("About"), tx("Feedback, privacy and source code"), `
      <p class="small muted">${esc(tx("Two on the Couch is free and open source, with no ads. Show data from Trakt; streaming services, runtimes and artwork from TMDB. Two on the Couch uses Trakt but is not endorsed or certified by Trakt. This product uses the TMDB API but is not endorsed or certified by TMDB."))}</p>
      <img src="icons/tmdb.svg" alt="TMDB" width="108" height="14" style="display:block;margin:8px 0 12px">
      <div class="row2">${KOFI() ? `<a class="btn primary" href="${esc(KOFI())}" target="_blank" rel="noopener">♥ ${esc(tx("Buy us a coffee"))}</a>` : ""}${CFG.githubRepo ? `<a class="btn" href="https://github.com/${esc(CFG.githubRepo)}" target="_blank" rel="noopener">${esc(tx("Source code"))}</a><a class="btn ghost" href="https://github.com/${esc(CFG.githubRepo)}/blob/main/PRIVACY.md" target="_blank" rel="noopener">${esc(tx("Privacy"))}</a>` : ""}</div>
      <p class="small muted">${esc(tx("Found a bug or have an idea? We read everything."))}</p>
      <div class="row2"><a class="btn" href="mailto:${CONTACT}?subject=${encodeURIComponent("Two on the Couch feedback")}">${esc(tx("Send feedback"))}</a></div>`)}
    <button class="verline" type="button" id="verBtn">Two on the Couch · ${esc(tx("version {v}", {v: await appVersion() || Object.keys(WHATS_NEW)[0]}))}</button>`;
  $("#verBtn").onclick = verTap;
  { const fs = $("#filmSet"); if (fs) window.SAFilms.settings(fs); }
  const tb = $("#tourBtn"); if (tb) tb.onclick = startTour;
  const slot = $("#slotNames"); if (slot && names) slot.replaceWith(names);
  { const ns = $("#namesSum"); if (ns) ns.textContent = `${localStorage.getItem("totc.nameA") || tx("Partner 1")}${I18N.solo ? "" : ` & ${localStorage.getItem("totc.nameB") || tx("Partner 2")}`}`; }
  for (const d of $("#settings").querySelectorAll("details.appset.fold[data-fold]")) d.ontoggle = () => { if (d.open) FOLD_OPEN.add(d.dataset.fold); else FOLD_OPEN.delete(d.dataset.fold); };
  if (DEMO()) { // sample data: no Trakt, couch or imports; one way out instead
    host.querySelectorAll('[data-fold="trakt"], [data-fold="mode"], [data-fold="couch"], [data-fold="films"]').forEach(el => el.remove());
    host.querySelectorAll("#nfBox, #impTxt, #fullRef").forEach(el => (el.closest("details.adv") || el).remove());
    const card = document.createElement("div"); card.className = "appset";
    card.innerHTML = `<h3>${esc(tx("Demo"))}</h3><p class="small muted">${esc(tx("You're trying the app with a made-up couple. Ready for your own shows? Start over and link Trakt."))}</p>
      <div class="row2"><button class="btn primary" type="button" id="demoExit">${esc(tx("Use my own shows"))}</button></div>`;
    host.prepend(card); card.querySelector("#demoExit").onclick = exitDemo;
  }
  const on = (id, f) => { const b = document.getElementById(id); if (b) b.onclick = f; };
  for (const b of host.querySelectorAll("[data-mode]")) b.onclick = () => {
    const me = b.dataset.mode === "me", m = host.querySelector("#modeMsg"); if (me === I18N.solo) return;
    if (!me) { endSolo(); location.reload(); return; }
    if (!ls.get("totc.hh")) { if (goSolo()) location.reload(); else m.textContent = tx("Saving failed. Please try again."); return; }
    // on a couch: leaving comes first, with everything it asks
    showCouch("hhLeave").then(() => { try { sessionStorage.setItem("totc.thenSolo", "1"); } catch (e) {} /* after drawing: every new drawing forgets it */ const l = document.getElementById("hhLeave"); if (l && !l.dataset.sure) l.click(); const x = document.getElementById("hhMsg"); if (x) x.textContent = tx("To watch on your own you leave the couch. Your own scores come along."); }); };
  on("trLink", () => { const lb = host.querySelector("#trLink"); linkTrakt(host.querySelector("#traktCode"), () => { renderAppSettings(); if (!ls.get("totc.refAt")) runRefresh(false); }, lb); });
  on("trHelp", () => openHelp(ls.get("totc.relogin") ? "errors" : "start"));
  for (const l of host.querySelectorAll('.helpdoc a[href^="#"]')) l.onclick = ev => { ev.preventDefault();
    const t = host.querySelector(".helpdoc " + CSS.escape(l.getAttribute("href")).replace(/^\\#/, "#")); if (t) t.scrollIntoView({behavior: "smooth", block: "start"}); };
  on("trUnlink", async () => {
    let slug = ls.get("totc.slug"); if (!slug) slug = await E.whoami().catch(() => null);
    unpublishSeen();
    await E.unlink(); ls.set("totc.prev", {slug, at: Date.now()}); ls.set("totc.slug", null); ls.set("totc.relogin", null);
    for (const k of ["totc.D", "totc.refAt", "totc.fullAt"]) ls.set(k, null); // these shows belong to the old account; scores stay
    Dmem = null; try { const D = await currentData(); await scheduleUpcoming(D); await feedRunner(D); } catch (e) { console.warn("unlink", e); }
    renderAppSettings(); });
  { const rs = host.querySelector('[data-fold="reserve"]'); if (rs) bindRsv(rs); }
  bindCouch(host, () => { try { if (ls.get("totc.keepCode")) sessionStorage.setItem("totc.showCouch", "1"); } catch (e) {} location.reload(); });
  on("ntOn", async () => { try { await LocalNotifications.requestPermissions(); ls.set("totc.notify", true); const D = await currentData(); await feedRunner(D); } catch (e) {} renderAppSettings(); });
  on("ntTest", async () => { toastApp(tx("Checking for new episodes…")); const l = await runNotify(true) || [];
    toastApp(l.length ? tx("{n} notifications scheduled; next: {when} 17:30.", {n: l.length, when: new Date(l[0].schedule.at).toLocaleDateString(I18N.lang === "nl" ? "nl-NL" : "en-GB", {weekday: "long", day: "numeric", month: "long"})}) : tx("Done. No new episodes found in the coming weeks.")); });
  on("fullRef", () => runRefresh(true));
  const ch = (id, f) => { const e = document.getElementById(id); if (e) e.onchange = () => f(e.value); };
  ch("setLang", v => { ls.set("totc.lang", v); ls.set("totc.fullAt", 0); ls.set("totc.refreshNow", true); location.reload(); });   // fetch descriptions in the new language
  ch("setCountry", v => { ls.set("totc.country", v); ls.set("totc.fullAt", 0); ls.set("totc.refreshNow", true); location.reload(); });
  ch("setYear", v => { ls.set("totc.minYear", +v); location.reload(); });
  { const c = document.getElementById("setCount"); if (c) c.onchange = () => ls.set("totc.count", c.checked); }
  for (const bt of host.querySelectorAll("[data-look-theme]")) bt.onclick = () => { window.SALook.set("theme", bt.dataset.lookTheme); renderAppSettings(); };
  const bgGo = host.querySelector("#bgGo"), bgCode = host.querySelector("#bgCode");
  if (bgGo) { bgGo.onclick = async () => {
      const c = bgCode.value.toUpperCase().replace(/[^A-Z0-9]/g, ""), msg = host.querySelector("#bgMsg");
      if (!c) { msg.textContent = tx("Fill in your code first."); return; }
      const h = await badgeHash(c), b = BADGES.find(x => x.hash && x.hash.includes(h));
      if (!b) { msg.textContent = tx("This code isn't right. Check the letters and numbers."); return; }
      if (!giveBadge(b.id)) { msg.textContent = tx("You already have this badge."); return; }
      window.SABuzz(true);
      await renderAppSettings(); document.querySelector(".mybadges")?.focus(); toastApp(tx("Badge unlocked: {b}", {b: tx(b.name)}));
    };
    bgCode.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); bgGo.click(); } }; }
  for (const bt of host.querySelectorAll("[data-icon]")) bt.onclick = async () => {
    try { await SaIcon.set({icon: bt.dataset.icon}); iconAsked(); { const b = document.getElementById("iconBar"); if (b) b.remove(); } renderAppSettings();
      toastApp(tx("Icon changed. It can take a moment for your home screen to show it. Icon gone from your home screen? Drag it back from the app list.")); }
    catch (e) { toastApp(tx("Couldn't change the icon: {why}", {why: e.message})); } };
  for (const bt of host.querySelectorAll("[data-look-zoom]")) bt.onclick = () => { window.SALook.set("zoom", +bt.dataset.lookZoom); renderAppSettings(); };
  on("updChk", async () => { const v = document.getElementById("appVer"); v.textContent = tx("Checking…"); await checkUpdate(true); v.textContent = updInfo ? tx("There's an update, see the top of the screen.") : tx("You have the latest version."); });
  { const f = document.getElementById("nfFile"); if (f) f.onchange = () => netflixImport(f); }
  on("impGo", async () => {
    try { const d = JSON.parse($("#impTxt").value); const db = await getDb(); let n = 0;
      for (const p of ["a", "b"]) for (const [id, sc] of Object.entries(d[p] || {})) { const v = wholeScore(sc); if (v === null || !(Number.isInteger(+id) && +id > 0)) continue;
        db.collection("ratings").doc(p + "_" + (+id)).set({p, id: +id, s: v, at: Date.now()}); n++; }
      toastApp(tx("{n} scores imported.", {n})); $("#impTxt").value = "";
    } catch (e) { toastApp(tx("That isn't valid JSON.")); } });
}

/* ---------- demo: look around with a made-up couple, without Trakt ---------- */
const DEMO = () => !!ls.get("totc.demo");
const CONTACT = "twoonthecouch.app@gmail.com";
/* "What's new": shown once after an update (not on a fresh install); only versions listed here get a note */
const WHATS_NEW = {"1.5.0": ["Watching on your own? Switch to Me on the Couch under Settings → Together or on your own", "One of you alone tonight? Tap your name on Tonight, and picking is just for you", "Picking goes in short rounds of 10, for shows too", "Checking off now says who it counts for", "New phone? Your couch code brings your scores back. Watching alone? Then make a reserve code", "Leaving a couch? Your own scores now come along"], "1.4.2": ["Films! Tap Films at the top to pick a film together, just like shows", "Rate films and get tips that suit you both, with your own streaming services", "Films you've watched and your film watchlist go to Trakt", "On a couch? Update the app on both phones to share films", "On a couch you now see whose phone this is, and you can switch it with one tap (Settings → Your couch)", "Long titles now fit on narrow phones"], "1.4.1": ["On a couch you now see whose phone this is, and you can switch it with one tap (Settings → Your couch)", "Film tips now look at what you thought of the other parts of a series"], "1.4.0": ["Films! Tap Films at the top to pick a film together, just like shows", "Rate films and get tips that suit you both, with your own streaming services", "Films you've watched and your film watchlist go to Trakt", "On a couch? Update the app on both phones to share films"], "1.3.6": ["Six new app icons, under Settings → Look on this phone", "Badges to collect, with a Valentine's badge from 7 to 14 February", "Long watchlists now load completely", "Invite your partner with a link: the couch code is already filled in", "A reminder to keep your couch code, with a Copy code button", "Scores show the first letter of your names, so you can see whose they are"], "1.3.5": ["Invite your partner with a link: the couch code is already filled in", "A reminder to keep your couch code, with a Copy code button", "Scores show the first letter of your names, so you can see whose they are", "Linking Trakt uses Trakt's new sign-in address"], "1.3.4": ["A short tour shows you around; find it again under Help & FAQ", "Tap a poster for episodes and choices, instead of going to Trakt", "Scores after a finished season now show what you tapped", "The welcome screens have a Back button", "Checking off is more reliable, also with two phones or no internet", "A short buzz when you check off, match or give a score", "Choices on a card now look like buttons; Watched is now Check off", "Joining a couch takes your own scores along"], "1.3.3": ["Tidier settings, with help and FAQ", "A show you start shows up in Keep watching right away", "Remove a match with the cross; a yes counts for a week", "Trakt link expired? One tap to link again", "Invite your partner with a link to Google Play"], "1.3.2": ["Clearer start without Trakt, with a button to try the demo", "A Yes! or No stamp when you pick together", "A notification when a show on your watchlist premieres", "Under Us: which of your shows are on which service", "Delete your couch or send feedback from the settings"]};
async function appVersion() { try { return NATIVE ? (await App.getInfo()).version : null; } catch (e) { return null; } }
async function whatsNew() {
  const v = await appVersion(); if (!v) return;
  const seen = ls.get("totc.seenVer"); ls.set("totc.seenVer", v);
  const notes = WHATS_NEW[v]; if (!notes || seen === v || DEMO() || document.getElementById("newBar")) return;
  const bar = document.createElement("div"); bar.id = "newBar"; bar.className = "updbar";
  bar.innerHTML = `<div><strong>${esc(tx("New in version {v}", {v}))}</strong><ul class="small" style="margin:.3rem 0 0;padding-left:1.1rem">${notes.map(n => `<li>${esc(tx(n))}</li>`).join("")}</ul></div>`;
  const b = document.createElement("button"); b.className = "btn"; b.type = "button"; b.textContent = tx("Okay"); b.onclick = () => bar.remove();
  bar.appendChild(b); document.querySelector(".wrap").prepend(bar);
}
/* just left a couch: on your own, or a new couch? Stays until you answer */
function askMode() {
  if (ls.get("totc.hh") || I18N.solo || document.getElementById("modeBar")) return ls.set("totc.askMode", null);
  const bar = document.createElement("div"); bar.id = "modeBar"; bar.className = "updbar";
  bar.innerHTML = `<div><strong>${esc(tx("How do you want to go on?"))}</strong><p class="small" style="margin:.3rem 0 .6rem">${esc(tx("Your own scores are on this phone. You can always change this in Settings."))}</p>
    <div class="row2"><button class="btn primary" type="button" id="mbMe">${esc(tx("On my own"))}</button><button class="btn" type="button" id="mbTwo">${esc(tx("Together"))}</button></div></div>`;
  document.querySelector(".wrap").prepend(bar); setTimeout(() => window.scrollTo({top: 0}), 50); // the page may open where the settings were scrolled to
  bar.querySelector("#mbMe").onclick = () => { ls.set("totc.askMode", null); goSolo(); location.reload(); };
  bar.querySelector("#mbTwo").onclick = () => { ls.set("totc.askMode", null); bar.remove(); showCouch("hhNew"); };
}
/* the demo data was made on a fixed day; move every date along to today so it never looks stale
   (dates as "2026-12-05..." strings, times in ms, and month keys like "2026-11" in the watch-time stats) */
function shiftDemo(d) {
  const day = t => Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  const gen = new Date((d.D && d.D.gen || "") + "T12:00:00Z"), now = new Date();
  if (isNaN(gen)) return d;
  const days = Math.round((day(now) - day(gen)) / 864e5); if (days <= 0) return d;
  const ms = days * 864e5, months = (now.getUTCFullYear() - gen.getUTCFullYear()) * 12 + now.getUTCMonth() - gen.getUTCMonth();
  const date = v => { const only = v.length === 10, t = Date.parse(only ? v + "T00:00:00Z" : v); if (isNaN(t)) return v; const iso = new Date(t + ms).toISOString(); return only ? iso.slice(0, 10) : iso; };
  const month = k => { const [y, m] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7); };
  const walk = v => {
    if (typeof v === "string") return /^20\d\d-\d\d-\d\d/.test(v) ? date(v) : v;
    if (typeof v === "number") return v > 1.5e12 && v < 2.2e12 ? v + ms : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[/^20\d\d-\d\d$/.test(k) ? month(k) : k] = walk(x); return o; }
    return v;
  };
  const out = walk(d);
  // shifted to today, the snapshot time can land later today: check-offs before it would not count yet
  if (out && out.D && out.D.epAtMs > Date.now()) out.D.epAtMs = Date.now() - 60000;
  return out;
}
async function startDemo() {
  // the demo replaces what is stored on this phone: never for someone who already linked Trakt or shares a couch
  if (ls.get("totc.hh") || await E.linked()) { toastApp(tx("The demo is only for trying the app before you link Trakt.")); return; }
  const d = shiftDemo(await (await realFetch("demo/demo.json")).json());
  // scores already on this phone (films work without Trakt) come back after the demo
  const have = ls.get("totc.db") || {};
  if (!DEMO() && Object.keys(have).length) { const raw = {}; for (const k of BEFORE) { const v = localStorage.getItem(k); if (v !== null) raw[k] = v; }
    if (!ls.set("totc.before", raw)) { toastApp(tx("Saving failed. Please try again.")); return; } }
  Object.keys(localStorage).filter(k => k.startsWith("totc.f.")).forEach(k => localStorage.removeItem(k));
  ls.set("totc.D", d.D); ls.set("totc.db", d.db); ls.set("totc.demo", true); ls.set("totc.welcomed", true); ls.set("totc.refAt", Date.now()); if (!ls.get("totc.tourSeen")) ls.set("totc.tour", true);
  try { localStorage.setItem("totc.nameA", d.names[0]); localStorage.setItem("totc.nameB", d.names[1]); } catch (e) {}
  location.reload();
}
const BEFORE = ["totc.db", "totc.nameA", "totc.nameB", "totc.me", "totc.own", "totc.moved", "totc.left", "totc.bye", "totc.welcomed", "totc.f.set", "totc.f.last", "totc.f.q", "totc.kind"];
function exitDemo() { // back to how it was, or a clean start; language, country and look stay
  const before = ls.get("totc.before");
  const keep = new Set(["totc.lang", "totc.country", "totc.theme", "totc.zoom", "totc.count", "totc.countDay", "totc.tourSeen", "totc.invite", "totc.badges", "totc.badgeYear", "totc.keepIcon", "totc.solo", "totc.rsv", "totc.rsvSent", "totc.rsvGone", "totc.rsvTold", "totc.iconNo"]);
  try { Object.keys(localStorage).filter(k => k.startsWith("totc.") && !keep.has(k)).forEach(k => localStorage.removeItem(k)); for (const k in before || {}) localStorage.setItem(k, before[k]); } catch (e) {}
  location.reload();
}
function demoBar() {
  if (!DEMO() || document.getElementById("demoBar")) return;
  const bar = document.createElement("div"); bar.id = "demoBar"; bar.className = "updbar";
  bar.innerHTML = `<div><strong>${esc(tx("Demo"))}</strong><span class="small muted">${esc(tx("You're trying the app with a made-up couple. Nothing is saved to Trakt."))}</span></div>`;
  const b = document.createElement("button"); b.className = "btn primary"; b.type = "button"; b.textContent = tx("Use my own shows"); b.onclick = exitDemo;
  bar.appendChild(b); document.querySelector(".wrap").prepend(bar);
}

/* the usual streaming services per country, for the welcome screen (names as TMDB uses them) */
function svcChoices(cc) {
  const base = ["Netflix", "Prime Video", "Disney+", "HBO Max", "Apple TV+"];
  const more = {NL: ["Videoland", "NPO Start", "SkyShowtime", "Viaplay"], BE: ["Streamz", "VRT MAX", "SkyShowtime", "Viaplay"],
    US: ["Hulu", "Peacock", "Paramount+"], GB: ["NOW", "BBC iPlayer", "ITVX", "Paramount+"], IE: ["NOW", "Paramount+"],
    CA: ["Crave", "Paramount+"], AU: ["Stan", "Binge", "Paramount+"], DE: ["RTL+", "Joyn", "Paramount+"], AT: ["RTL+", "Joyn"], CH: ["Paramount+"],
    FR: ["Canal+", "Paramount+"], ES: ["Movistar Plus+", "SkyShowtime"], IT: ["NOW", "Paramount+"], SE: ["Viaplay", "SkyShowtime"], NO: ["Viaplay", "SkyShowtime"],
    DK: ["Viaplay", "SkyShowtime"], FI: ["Viaplay", "SkyShowtime"], PL: ["SkyShowtime", "Canal+"], ALL: ["Paramount+", "Hulu", "Peacock", "SkyShowtime"]};
  return base.concat(more[cc] || ["Paramount+"]);
}

/* first start: language, Trakt, couch, names */
function welcome() {
  const w = document.createElement("div"); w.className = "welcome"; w.id = "welcome"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true");
  document.body.appendChild(w); document.body.style.overflow = "hidden"; $(".wrap").inert = true;
  new MutationObserver(() => { const h = w.querySelector("h1, h2"); if (h && !w.contains(document.activeElement)) { h.tabIndex = -1; h.focus({preventScroll: true}); } }).observe(w, {childList: true}); // each step: a screen reader starts at its title
  // steps: 0 start, 1 together or alone, 2 Trakt, 3 couch, 4 services, 5 names
  const skip = n => (n === 1 && (invited() || !!ls.get("totc.hh"))) || (n === 3 && I18N.solo), next = n => { do n++; while (skip(n)); return n; }, prev = n => { do n--; while (skip(n)); return n; };
  let step = 0, keep = null; // keep: saves what was filled in on this step before going back
  const goBack = async () => { if (!step) return false; const k = keep, s = step; keep = null; if (k) try { await k(); } catch (e) {} if (step === s) { step = prev(s); render(); } return true; };
  if (NATIVE) App.addListener("backButton", () => { if (step) goBack(); else App.minimizeApp(); });
  w.addEventListener("click", e => { if (e.target.closest("#wBack")) goBack(); });
  w.addEventListener("invite", () => { if (step === 0 || step === 3) render(); else if (step === 1) { step = 2; I18N.setSolo(false); ls.set("totc.solo", null); render(); } });
  const close = async () => { ls.set("totc.welcomed", true); if (!ls.get("totc.tourSeen")) ls.set("totc.tour", true); const v = await appVersion(); if (v) ls.set("totc.seenVer", v); w.remove(); document.body.style.overflow = "";
    // reload so the chosen language and country are in effect, then refresh once if this is the first time
    if ((await E.linked()) && !ls.get("totc.refAt")) ls.set("totc.refreshNow", true);
    location.reload(); };
  const render = async () => {
    const at = step; keep = null; // the step can change while something is being looked up
    const back = `<button class="btn ghost wback" type="button" id="wBack">${esc(tx("Back"))}</button>`;
    const dots = `<div class="wdots" aria-hidden="true">${[0, 1, 2, 3, 4, 5].filter(i => !skip(i)).map(i => `<i class="${i === step ? "on" : ""}"></i>`).join("")}</div>`;
    if (step === 0) {
      w.innerHTML = `<div class="wcard"><img class="wlogo" src="icons/standaard.png" alt="" width="88" height="88"><h1>${esc(tx("Two on the"))} <span>Couch</span></h1>
        <h2>${esc(tx("Pick what to watch, together"))}</h2><ul class="wlist">${["Pick a series together", "See which episode you're on", "Get tips that suit you both"].map(t => `<li>${esc(tx(t))}</li>`).join("")}</ul>
        ${invited() ? `<p class="small keepcode">${esc(tx("Your invitation is ready. Tap Get started: the code is filled in at Your couch."))}</p>` : ""}
        <p class="small muted">${esc(tx("The app uses Trakt, a free service that keeps track of what you watch. You can try the demo without it."))}</p>
        <label>${esc(tx("Language"))}${sel("wLang", I18N.langs, I18N.lang)}</label>
        <label>${esc(tx("Country for streaming services"))}${sel("wCountry", I18N.countries.map(c => [c, I18N.regionName(c)]).sort((a, b) => (a[0] === "ALL" ? -1 : b[0] === "ALL" ? 1 : a[1].localeCompare(b[1]))), I18N.country)}</label>
        <button class="btn primary wnext" type="button" id="wNext">${esc(tx("Get started"))}</button>
        <button class="btn ghost wdemo" type="button" id="wDemo">${esc(tx("Try the demo first, no Trakt needed"))}</button>${dots}</div>`;
      $("#wLang").onchange = e => { ls.set("totc.lang", e.target.value); location.reload(); };
      $("#wCountry").onchange = e => ls.set("totc.country", e.target.value);
      $("#wNext").onclick = () => { ls.set("totc.country", $("#wCountry").value); step = next(0); render(); };
      $("#wDemo").onclick = () => { ls.set("totc.country", $("#wCountry").value); startDemo().catch(e => toastApp(tx("That didn't work: {why}", {why: e.message}))); };
    } else if (step === 1) {
      const cur = ls.get("totc.solo");
      w.innerHTML = `<div class="wcard"><h2>${esc(tx("How do you watch?"))}</h2><p class="wlead">${esc(tx("You can change this later in Settings."))}</p>${modeHtml(cur)}
        <details class="adv whave"><summary>${esc(tx("I have a reserve code"))}</summary><p class="small muted">${esc(tx("New phone? Fill in your reserve code, or just your couch code."))}</p>${codeBox()}</details>${back}${dots}</div>`;
      bindCode(w, r => { if (r.me) toastApp(backSaid(r.n)); I18N.setSolo(!!r.me); if (step === 1) { step = next(1); render(); } });
      for (const b of w.querySelectorAll("[data-mode]")) b.onclick = () => { const me = b.dataset.mode === "me"; if (me) goSolo(); else ls.set("totc.solo", null); I18N.setSolo(me); step = next(1); render(); };
    } else if (step === 2) {
      const linked = await E.linked(); if (step !== at) return;
      w.innerHTML = `<div class="wcard"><h2>${esc(tx("Link Trakt"))}</h2>
        <p class="wlead">${esc(tx("Two on the Couch reads what you've watched from Trakt, and sends the episodes you check off back. Share one account, or each link your own and switch that on under Your couch."))}</p>
        <div id="wTrakt">${linked ? `<p>${esc(tx("Linked!"))}</p>` : `<button class="btn primary" type="button" id="wLink">${esc(tx("Link Trakt"))}</button>`}</div>
        <p class="small muted">${esc(tx("No Trakt account yet? It's free at trakt.tv, and you can fill it with your Netflix history later under Settings → Data."))}</p>
        <button class="btn${linked ? " primary" : ""} wnext" type="button" id="wNext">${esc(linked ? tx("Next") : tx("Skip for now"))}</button>${back}${dots}</div>`;
      const lb = w.querySelector("#wLink"); if (lb) lb.onclick = () => linkTrakt(w.querySelector("#wTrakt"), () => { if (step === 2) render(); }, lb);
      $("#wNext").onclick = () => { step = next(2); render(); };
    } else if (step === 3) {
      const hh = ls.get("totc.hh");
      w.innerHTML = `<div class="wcard"><h2>${esc(tx("Your couch"))}</h2><div id="wCouch">${couchHtml(hh)}<p class="small muted" id="hhMsg"></p></div>
        <button class="btn${hh ? " primary" : ""} wnext" type="button" id="wNext">${esc(hh ? tx("Next") : tx("Just me for now"))}</button>${back}${dots}</div>`;
      bindCouch(w, () => { if (step === 3) render(); });
      $("#wNext").onclick = () => { step = 4; render(); };
    } else if (step === 4) {
      const db = await getDb(); let cur = [];
      try { cur = await new Promise(res => { const off = db.doc("meta/services").onSnapshot(sn => { off && off(); res(sn.exists && Array.isArray(sn.data().list) ? sn.data().list : []); }); }); } catch (e) {}
      if (step !== at) return;
      const list = svcChoices(ls.get("totc.country") || I18N.country); const picked = new Set(cur);
      w.innerHTML = `<div class="wcard"><h2>${esc(tx("Your streaming services"))}</h2>
        <p class="wlead">${esc(tx("Which ones do you have? Tips you can watch right away get marked. You can change this later under Filters."))}</p>
        <div class="chipsel wsvc" id="wSvc">${list.map(n => `<button type="button" data-svc="${esc(n)}" aria-pressed="${picked.has(n)}">${esc(n)}</button>`).join("")}</div>
        <button class="btn primary wnext" type="button" id="wNext">${esc(tx("Next"))}</button>${back}${dots}</div>`;
      const save = async () => { try { await Promise.race([db.doc("meta/services").set({list: [...picked], at: Date.now()}), new Promise(r => setTimeout(r, 1500))]); } catch (e) {} }; // without internet Firebase keeps it and sends it later
      w.querySelector("#wSvc").onclick = e => { const b = e.target.closest("button[data-svc]"); if (!b) return; const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); on ? picked.add(b.dataset.svc) : picked.delete(b.dataset.svc); keep = save; };
      $("#wNext").onclick = async () => { await save(); if (step === at) { step = 5; render(); } };
    } else {
      const seat = (ls.get("totc.hh") || {}).seat || "a";
      const you = seat === "a" ? "inA" : "inB", them = seat === "a" ? "inB" : "inA";
      const nm = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
      w.innerHTML = `<div class="wcard"><h2>${esc(tx("Who's on the couch?"))}</h2>
        <p class="wlead">${esc(tx("Names stay on this phone. They're only used to show who rated what."))}</p>
        <label>${esc(tx("Your name"))}<input type="text" id="wYou" maxlength="20" value="${esc(nm(seat === "a" ? "totc.nameA" : "totc.nameB"))}"></label>
        <label${I18N.solo ? " hidden" : ""}>${esc(tx("Your partner's name"))}<input type="text" id="wThem" maxlength="20" value="${esc(nm(seat === "a" ? "totc.nameB" : "totc.nameA"))}"></label>
        <button class="btn primary wnext" type="button" id="wNext">${esc(tx("Next"))}</button>${back}${dots}</div>`;
      keep = () => {
        const y = $("#wYou").value.trim(), t = $("#wThem").value.trim();
        try { if (y) localStorage.setItem(seat === "a" ? "totc.nameA" : "totc.nameB", y); if (t) localStorage.setItem(seat === "a" ? "totc.nameB" : "totc.nameA", t); } catch (e) {}
      };
      const save = keep; $("#wNext").onclick = () => { save(); close(); };
    }
  };
  render();
}

/* ---------- dialogs: move the focus in, keep what is behind out of reach, and put the focus back afterwards ---------- */
const DIALOGS = ["epSheet", "actSheet", "finSheet", "sw", "qr"];
function watchDialogs() {
  const wrap = $(".wrap"), els = DIALOGS.map(id => document.getElementById(id)).filter(Boolean); let back = null, was = false;
  document.addEventListener("focusin", e => { if (wrap.contains(e.target)) back = e.target; });
  const update = () => {
    const open = els.filter(el => !el.hidden).pop();
    wrap.inert = !!(open || $("#tour") || $("#welcome"));
    if (open && !open.contains(document.activeElement)) open.focus({preventScroll: true});
    if (!open && was && back && back.isConnected && (!document.activeElement || document.activeElement === document.body || els.some(el => el.hidden && el.contains(document.activeElement)))) back.focus({preventScroll: true});
    was = !!open;
  };
  const mo = new MutationObserver(update);
  for (const el of els) { el.tabIndex = -1; mo.observe(el, {attributes: true, attributeFilter: ["hidden"]}); }
}

/* ---------- short tour of the Tonight screen: 4 steps, once after the first start, again from Help ---------- */
const TOUR = [
  {title: "Pick together", body: () => tx("You each say yes or no. Two yeses is a match."), at: ["#swBtn"]},
  {title: "Seen it? Tap the tick", at: ["#contList [data-tick]", "#contWrap"],
    body: async () => tx("The app remembers where you are.") + (!DEMO() && (await E.linked()) ? " " + tx("It's saved in Trakt too.") : "")},
  {title: "Ratings and new shows", body: () => tx("Rate shows under Us to get better tips. Find new shows under For you and Discover."), at: ["#t-rate, #t-recs, #t-find"]},
  {title: "Need help?", body: () => tx("Help & FAQ is in Settings. You can restart this tour there."), at: ["#gear"]}];
let tourStep = null; // set while the tour is open: go(-1) is the Android back button, end() is Skip
// the box around all elements of the first selector that shows something
function tourRect(selectors) {
  for (const sel of selectors) {
    let r = [...document.querySelectorAll(sel)].map(el => el.getBoundingClientRect()).filter(x => x.width && x.height);
    const whole = r.filter(x => x.left >= 0 && x.right <= innerWidth); if (whole.length) r = whole; // a row that scrolls sideways: only what is fully in view
    if (r.length) { const left = Math.min(...r.map(x => x.left)), top = Math.min(...r.map(x => x.top));
      return {left, top, width: Math.max(...r.map(x => x.right)) - left, height: Math.max(...r.map(x => x.bottom)) - top}; }
  }
  return null;
}
function startTour() {
  if (tourStep || $("#welcome")) return;
  if ($("#settings") && !$("#settings").hidden) $("#setClose").click();
  if (window.SAKind) window.SAKind.set("series"); // the tour points at the shows
  $("#t-tonight").click();
  const box = document.createElement("div"); box.id = "tour"; box.className = "tour";
  box.innerHTML = `<div class="tspot"></div><div class="tcard" role="dialog" aria-modal="true" aria-labelledby="tourTitle" aria-describedby="tourBody"></div>`;
  document.body.appendChild(box);
  const spot = box.firstChild, card = box.lastChild, wrap = $(".wrap");
  wrap.inert = true; document.body.style.overflow = "hidden";
  let i = 0, last = "";
  const place = () => {
    const r = tourRect(TOUR[i].at), h = card.offsetHeight, vh = innerHeight, key = JSON.stringify([r, h, vh]);
    if (key === last) return; last = key;
    box.classList.toggle("nospot", !r);
    if (r) Object.assign(spot.style, {left: r.left - 4 + "px", top: r.top - 4 + "px", width: r.width + 8 + "px", height: r.height + 8 + "px"});
    let top = (vh - h) / 2; // below the highlighted part, else above it
    if (r) { if (r.top + r.height + 16 + h <= vh - 8) top = r.top + r.height + 16; else if (r.top - 16 - h >= 8) top = r.top - 16 - h;
      else top = r.top + r.height / 2 < vh / 2 ? vh - h - 8 : 8; } // no room on either side: as far away as possible
    card.style.top = Math.max(8, top) + "px";
  };
  const show = async () => {
    const n = i, s = TOUR[n], body = await s.body(); if (n !== i) return;
    const el = document.querySelector(s.at[0]) || document.querySelector(s.at[s.at.length - 1]);
    window.scrollTo(0, 0); // every step starts from the top, so the gear is in view again after step 2
    if (el && i < 2) window.scrollBy(0, Math.max(0, el.getBoundingClientRect().bottom - innerHeight * 0.45)); // keep it clear of the tab bar, with room for the card
    card.innerHTML = `<p class="small muted">${esc(tx("Step {n} of {total}", {n: i + 1, total: TOUR.length}))}</p>
      <h2 id="tourTitle" tabindex="-1">${esc(tx(s.title))}</h2><p id="tourBody">${esc(body)}</p>
      <div class="trow">${i < TOUR.length - 1 ? `<button class="btn ghost" type="button" id="tourSkip">${esc(tx("Skip"))}</button>` : ""}
      <button class="btn primary" type="button" id="tourNext">${esc(i < TOUR.length - 1 ? tx("Next") : tx("Done"))}</button></div>`;
    const skip = card.querySelector("#tourSkip"); if (skip) skip.onclick = end;
    card.querySelector("#tourNext").onclick = () => go(1);
    last = ""; place(); card.querySelector("#tourTitle").focus({preventScroll: true});
  };
  const end = () => {
    clearInterval(timer); removeEventListener("resize", place); removeEventListener("keydown", key);
    box.remove(); wrap.inert = false; document.body.style.overflow = ""; tourStep = null; window.scrollTo(0, 0);
    ls.set("totc.tour", false); ls.set("totc.tourSeen", true);
  };
  const go = d => { if (i + d >= TOUR.length) return end(); if (i + d < 0) return end(); i += d; show(); };
  const key = e => { if (e.key === "Escape") end(); };
  const timer = setInterval(place, 400); // the screen can still move: posters and fresh data come in
  addEventListener("resize", place); addEventListener("keydown", key);
  tourStep = {go, end};
  show();
}
// after the welcome or in the demo: start once there is something to point at (an empty app has its own "Link Trakt" card)
function tourWhenReady() {
  if (!ls.get("totc.tour")) return;
  const open = id => { const el = document.getElementById(id); return el && !el.hidden; };
  if (!["welcome", "busyBar", "settings", "actSheet", "finSheet", "epSheet", "sw", "qr"].some(open) && !(window.SAFilms && window.SAFilms.busy()) && tourRect(["#swBtn"])) return startTour();
  setTimeout(tourWhenReady, 1000);
}

/* ---------- start ---------- */
async function boot() {
  const set = $("#settings");
  if (set && !$("#appSettings")) { const div = document.createElement("div"); div.id = "appSettings"; const h = set.querySelector(".sethead") || set.querySelector("h2"); h ? h.after(div) : set.prepend(div); }
  document.body.style.visibility = ""; watchDialogs();
  renderAppSettings();
  if (!ls.get("totc.welcomed")) { welcome(); watchInvites(); return; }
  if (await E.linked()) {
    runSync();
    const ref = ls.get("totc.refAt") || 0;
    if (Date.now() - ref > 20 * 3600e3) runRefresh(false); else runNotify(false);
  }
  // catch up when coming back to the app; refreshing only makes sense with Trakt linked and outside the demo (otherwise it just shows "Link Trakt first")
  const catchUp = async () => { if (pendingQ()) runSync(); if (DEMO() || !(await E.linked())) return;
    if (Date.now() - (ls.get("totc.refAt") || 0) > 20 * 3600e3) runRefresh(false); else if (NATIVE) runNotify(false); };
  if (ls.get("totc.tour")) setTimeout(tourWhenReady, 1500);
  if (NATIVE) App.addListener("resume", catchUp);
  if (!NATIVE) document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") catchUp(); }); // web version: like resume in the app
  demoBar();
  setTimeout(whatsNew, 1200);
  if (!DEMO()) setTimeout(installHint, 2500);
  if (ls.get("totc.refreshNow")) { ls.set("totc.refreshNow", false); if (!DEMO() && (await E.linked())) setTimeout(() => runRefresh(true), 600); }
  // Android back button: close what is open (sheet, overlay, settings), then go back to Tonight, then leave the app
  if (NATIVE) App.addListener("backButton", () => {
    if (window.SAFilms && window.SAFilms.back()) return;
    const open = id => { const el = document.getElementById(id); return el && !el.hidden; };
    for (const [box, btn] of [["actSheet", "actClose"], ["finSheet", "finClose"], ["epSheet", "epClose"], ["sw", "swClose"], ["qr", "qClose"]])
      if (open(box)) { const b = document.getElementById(btn); if (b) b.click(); return; }
    if (open("credits")) { document.getElementById("crClose").click(); return; }
    if (document.getElementById("welcome")) return;
    if (tourStep) { tourStep.go(-1); return; }
    if (open("settings")) { document.getElementById("setClose").click(); return; }
    const sel = document.querySelector('[role="tab"][aria-selected="true"]');
    if (sel && sel.id !== "t-tonight") { document.getElementById("t-tonight").click(); return; }
    App.minimizeApp();
  });
  watchInvites();
  try { if (sessionStorage.getItem("totc.flipped")) { sessionStorage.removeItem("totc.flipped"); const hh = ls.get("totc.hh"); if (hh) toastApp(tx("This phone now belongs to {name}", {name: nameOf(hh.seat)})); } } catch (e) {}
  try { const l = sessionStorage.getItem("totc.leftWith"); if (l) { sessionStorage.removeItem("totc.leftWith"); toastApp(+l === 1 ? tx("You left the couch. Your 1 score is on this phone.") : +l > 1 ? tx("You left the couch. Your {n} scores are on this phone.", {n: +l}) : tx("You left the couch.")); } } catch (e) {}
  try { const n = sessionStorage.getItem("totc.goneWith"); if (n) { sessionStorage.removeItem("totc.goneWith"); toastApp(+n ? tx("The couch is deleted. Your scores are still on this phone: {n}.", {n}) : tx("The couch is deleted.")); } } catch (e) {}
  try { const n = sessionStorage.getItem("totc.backWith"); if (n) { sessionStorage.removeItem("totc.backWith"); toastApp(backSaid(+n)); } } catch (e) {}
  if (ls.get("totc.askMode")) askMode();
  setTimeout(askIcon, 2500); setTimeout(rsvHint, 3500); setTimeout(() => rsvClean().then(rsvSync), 5000);
  if (NATIVE) App.addListener("resume", rsvSync);
  try { if (sessionStorage.getItem("totc.showCouch")) { sessionStorage.removeItem("totc.showCouch"); showCouch("hhShare"); } } catch (e) {} // just started a couch: show the code
  watchCouch().then(() => watchQueues()).then(() => {
    if (sepOn() && (ls.get("totc.seenAt") || 0) < (ls.get("totc.refAt") || 1)) publishSeen();
    if (pendingQ() || sepOn()) runSync(); });
  setInterval(() => { if (pendingQ()) runSync(); }, 60000);
  setTimeout(cleanup, 15000);
  setTimeout(countMe, 6000);
  if (ls.get("totc.bye")) setTimeout(() => goodbye().catch(e => console.warn("bye", e)), 5000);
  setTimeout(() => checkUpdate(false), 4000);
  setTimeout(seasonBadge, 5000);
  if (NATIVE) App.addListener("resume", () => { checkUpdate(false); setTimeout(seasonBadge, 2000); setTimeout(countMe, 6000); });  // count a return to the app too (still once a day)
  if (!NATIVE) document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(countMe, 6000); });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(boot, 300)); else setTimeout(boot, 300);
/* Google's in-app review card, after a good moment (a match). In the closed test it becomes private
   feedback in Play Console; after launch a normal review. The API never says whether someone rated,
   so we ask at most 3 times ever, at least 60 days apart, and never in the first 2 days or in the demo. */
if (!ls.get("totc.firstAt")) ls.set("totc.firstAt", Date.now());
async function askReview() {
  if (!NATIVE || !PLAY || DEMO()) return;
  const now = Date.now(), r = ls.get("totc.rv") || {n: 0, at: 0};
  if (now - (ls.get("totc.firstAt") || now) < 2 * 864e5) return;
  if (r.n >= 3 || (r.n && now - r.at < 60 * 864e5)) return;
  ls.set("totc.rv", {n: r.n + 1, at: now});
  try { await InAppReview.requestReview(); } catch (e) {}
}
/* who is watching tonight: both ("s"), or just one of you. Choosing alone stays on this phone, for this evening and this couch only
   (own yeses never reach your partner or become a match). Tomorrow it is the two of you again. s = shows, f = films, {id: [yes or no, when]} */
const EVE = "totc.eve";
const eveNow = () => { const d = new Date(Date.now() - 5 * 36e5), day = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(), ctx = DEMO() ? "demo" : (ls.get("totc.hh") || {}).hid || "phone", o = ls.get(EVE);
  return o && o.day === day && o.ctx === ctx ? o : {day, ctx, who: "s"}; };
const eve = {
  who: () => window.I18N.solo ? "a" : eveNow().who,
  setWho: p => { const o = eveNow(); o.who = p; ls.set(EVE, o); },
  votes: (kind, p) => ((eveNow()[kind] || {})[p]) || {},
  vote: (kind, p, id, v) => { const o = eveNow(), k = o[kind] = o[kind] || {}, m = k[p] = k[p] || {}; if (v === null) delete m[id]; else m[id] = [v, Date.now()]; ls.set(EVE, o); },
  clear: (kind, p) => { const o = eveNow(); if (o[kind]) delete o[kind][p]; ls.set(EVE, o); }};
window.SAApp = {eve, db: getDb, runRefresh, runSync, runNotify, checkUpdate, ls, askReview,
  http, token: () => E.token(), whoami: () => E.whoami(), linkTrakt: () => showFold("trakt"),
  linked: () => E.linked(), markRelogin: () => markRelogin(), demo: DEMO, inCouch: () => !!ls.get("totc.hh"), startDemo: () => startDemo().catch(e => toastApp(tx("That didn't work: {why}", {why: e.message}))),
  authHeaders: async () => { const t = await E.token(); return {"trakt-api-version": "2", "trakt-api-key": CFG.traktClientId || "", "Authorization": "Bearer " + t.access_token}; }};

/* ---------- previously on: description of the last episode watched ---------- */
window.SARecap = async (tm, S, Ep) => { try { return await E.recap(tm, S, Ep); } catch (e) { console.log("[recap]", e && e.message); return null; } };
/* ---------- look: theme and text size (per phone) ---------- */
function applyLook() {
  const th = ls.get("totc.theme") || "auto", zs = ls.get("totc.zoom") || 1;
  if (th === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", th);
  document.documentElement.style.fontSize = zs === 1 ? "" : Math.round(zs * 1000) / 10 + "%";
  if (zs > 1) document.documentElement.setAttribute("data-zoom", ""); else document.documentElement.removeAttribute("data-zoom");
  const dark = th === "dark" || (th === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  // clock and battery: the app's own theme decides, not the phone's (a light app on a dark phone had white on white)
  if (NATIVE && Capacitor.isPluginAvailable("SystemBars")) SystemBars.setStyle({style: dark ? "DARK" : "LIGHT"}).catch(() => {});
  const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute("content", dark ? "#0E1016" : "#F2F3F7");
}
applyLook();
/* the page starts hidden (build_app.py) and shows once web/app.js has drawn the first screen (or after 0.8 s, whatever happens). First time: only when boot() opens the welcome screen */
I18N.translateStatic(); if (ls.get("totc.welcomed")) setTimeout(() => { document.body.style.visibility = ""; }, 800);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => setTimeout(applyLook, 50)); // the phone switches; after Android did its own part
window.SALook = {get: () => ({theme: ls.get("totc.theme") || "auto", zoom: ls.get("totc.zoom") || 1}),
  set(k, v) { ls.set(k === "theme" ? "totc.theme" : "totc.zoom", v); applyLook(); }};
