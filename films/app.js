/* Films in Two on the Couch: the screens. Same look, class names and words as the shows (web/app.js, web/theme.css); all data comes from core.js.
   Every id starts with "f-" so shows and films can live on one page. window.SAFilms at the bottom is what the rest of the app uses. */
import * as K from "./core.js";
const {ST, saveST, P2, ALL, SOLO, other, film, rate, seen, nm, CINEMA} = K;
const A = window.SAApp, tx = window.tx, I18N = window.I18N;
const ROOT = document.getElementById("films"), DLGS = document.getElementById("filmDlg");
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const buzz = strong => { if (window.SABuzz) window.SABuzz(strong); };
const LBL = [tx("Didn't like"), tx("Meh"), tx("Okay"), tx("Good"), tx("Loved it")];
const fmt1 = I18N.num1;
const who1 = p => window.SAWho ? window.SAWho(p) : ""; // first letter of the name, so a score isn't told by colour alone
const nFilms = n => tx(n === 1 ? "1 film" : "{n} films", {n});
const UI = {tab: "tonight", fOpen: false, page: 0, sel: null, filter: "todo", q: "", rateN: 30, recN: 12, fm: "pop", find: {ids: [], page: 0, more: false, note: ""}, wlN: 30, open: new Set()};
const ON = "aria-pressed";
const lone = () => SOLO || ST.tWho === "s" ? "" : ST.tWho; // one of you is watching alone tonight (SAApp.eve)

/* ---------- toast, dialogs ---------- */
function toast(html, act) { const el = $("#toast"); el.innerHTML = "<span>" + html + "</span>" + (act ? '<button class="linkbtn" type="button" id="f-toastAct">' + esc(act.l) + "</button>" : ""); el.hidden = false; clearTimeout(window.SAToastT); window.SAToastT = setTimeout(() => { el.hidden = true; }, 6000);
  if (act) $("#f-toastAct").onclick = () => { el.hidden = true; act.f(); }; }
const DLG = ["f-actSheet", "f-finSheet", "f-sw", "f-qr"]; // top one first
const stack = [];
function openDlg(id, focus) {
  const el = $("#" + id); if (el.hidden) { stack.push({id, back: document.activeElement}); el.hidden = false; }
  document.body.style.overflow = "hidden"; $(".wrap").inert = true;
  for (const d of DLG) $("#" + d).inert = d !== id;
  const f = focus && el.querySelector(focus) || el.querySelector("button:not([disabled])"); if (f) f.focus({preventScroll: true});
}
function closeDlg(id) {
  const el = $("#" + id); if (el.hidden) return;
  el.hidden = true; const i = stack.findIndex(s => s.id === id), s = stack.splice(i, 1)[0], top = stack[stack.length - 1];
  for (const d of DLG) $("#" + d).inert = top ? d !== top.id : false;
  if (!top) { document.body.style.overflow = ""; $(".wrap").inert = false; }
  if (id === "f-sw" || id === "f-qr" || id === "f-finSheet") draw();
  if (s && s.back && s.back.isConnected) s.back.focus({preventScroll: true}); else if (!top) { const t = $("#t-" + UI.tab); if (t) t.focus({preventScroll: true}); }
}
const openDialog = () => stack.length ? stack[stack.length - 1].id : null;

/* ---------- pieces ---------- */
const FILMIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="width:14px;height:14px"><path d="M4.5 2.8v10.4L13 8z"/></svg>';
const BM = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true" style="width:14px;height:14px"><path d="M4 2.5h8v11l-4-2.6-4 2.6z"/></svg>';
const BMF = BM.replace('fill="none"', 'fill="currentColor"');
const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:14px;height:14px"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="width:16px;height:16px"><circle cx="3" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="13" cy="8" r="1.6"/></svg>';
const okPath = p => /^\/[\w./-]+$/.test(p || "");
const poster = (f, w, h, big) => f && okPath(f.pp) ? '<img class="poster" src="https://image.tmdb.org/t/p/w' + (big ? 342 : 185) + f.pp + '" alt="" width="' + w + '" height="' + h + '"' + (big ? "" : ' style="width:' + w + "px;height:" + h + 'px" loading="lazy"') + ' decoding="async" draggable="false">'
  : '<span class="noposter poster" style="width:' + w + "px;height:" + h + 'px">' + FILMIC + "</span>";
const pbtn = (id, html, cls) => '<button class="' + (cls || "plink") + '" type="button" data-film="' + id + '" aria-label="' + esc(tx("More about {film}", {film: (film(id) || {}).t || ""})) + '">' + html + "</button>";
const dur = m => m >= 60 ? tx("{h} h {m} min", {h: Math.floor(m / 60), m: m % 60}) : m + " min";
const hm = d => d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
const day = iso => { const [y, m, d] = iso.split("-").map(Number); return I18N.date(d, I18N.months[m - 1], y !== new Date().getFullYear() ? y : 0); };
const meta = f => [f.y || "", f.min ? dur(f.min) : "", f.min && (f.pv || []).length ? tx("done at {t}", {t: hm(K.endsAt(f.min))}) : ""].filter(Boolean).join(" · ");
function where(f) {
  const {mine} = K, l = (f.pv || []).slice().sort((x, y) => mine(y) - mine(x)).slice(0, 3).map(n => '<span class="pv' + (mine(n) ? " mine" : "") + '">' + esc(n) + "</span>");
  if (f.rd > K.today()) l.unshift('<span class="pv cin">' + esc(tx("From {date}", {date: day(f.rd)})) + "</span>");
  else if (K.playing(f.id)) l.unshift('<span class="pv cin">' + tx("In the cinema") + "</span>");
  if (!l.length && K.full(f.id)) l.push('<span class="pv none">' + esc(tx("Not in {country}", {country: K.CC()})) + "</span>");
  return l.join("");
}
const seenTag = id => { const a = seen("a", id), b = !SOLO && seen("b", id); return a && b ? tx("You've both seen this") : a || b ? tx("{name} has seen this", {name: nm(a ? "a" : "b")}) : ""; };
const seenPill = id => seenTag(id) ? '<span class="pv sn">' + esc(seenTag(id)) + "</span>" : "";
function score(r, p, f) {
  const one = q => { const v = r && r[q.toUpperCase()].pr; return v == null ? "" : '<span class="p' + q + '">' + (SOLO ? "" : esc(nm(q))) + ' <b class="num">' + fmt1(v) + "</b></span>"; };
  const ex = p === "s" ? one("a") + one("b") : one(p);
  return '<div class="score">' + (ex ? '<button type="button" class="sinfo" data-sinfo="1" aria-label="' + tx("What do these scores mean?") + '">' + tx("Expected") + ' <span aria-hidden="true">ⓘ</span></button>' + ex : "") + (f.r ? '<span class="num">TMDB ★ ' + fmt1(f.r) + "</span>" : "") + "</div>";
}
function reason(r, p) {
  const f = r.f, o = r[p === "s" ? "S" : p.toUpperCase()];
  if (o.pr !== null) {
    const src = (o.srcs || []).map(id => film(+id)).filter(Boolean).slice(0, 2).map(x => x.t);
    if (src.length) return tx("Similar to {list}", {list: src.join(" " + tx("and") + " ")});
    if (o.topG && K.GN[o.topG]) return tx(p === "s" ? "Fits your taste for {genre}" : "Fits the taste for {genre}", {genre: tx(K.GN[o.topG]).toLowerCase()});
  }
  if (K.onWl(f.id)) return tx("On your watchlist");
  return tx("Well liked by many people");
}
const wlBtn = (id, cls) => { const on = K.onWl(id); return '<button class="' + cls + (on ? " on" : "") + '" type="button" data-wl="' + id + '" ' + ON + '="' + on + '">' + (on ? BMF + tx("On watchlist") : BM + tx("Watchlist")) + "</button>"; };
const watchedBtn = (id, who, cls) => '<button class="' + cls + '" type="button" data-done="' + id + '" data-who="' + who + '">' + CHECK + tx("Check off") + "</button>";
const moreBtn = (id, cls) => '<button class="' + cls + ' morebtn" type="button" data-film="' + id + '" aria-label="' + esc(tx("More about {film}", {film: (film(id) || {}).t || ""})) + '">' + DOTS + "</button>";
const link = (url, cls, html, label) => '<a class="' + cls + '" href="' + esc(url) + '" target="_blank" rel="noopener"' + (label ? ' aria-label="' + esc(label) + '"' : "") + ">" + html + "</a>";
const trailer = (f, cls) => link(/^[\w-]{6,20}$/.test(f.yt || "") ? "https://www.youtube.com/watch?v=" + f.yt : "https://www.youtube.com/results?search_query=" + encodeURIComponent(f.t + " " + (f.y || "") + " trailer"), cls, PLAY + tx("Trailer"), tx("Trailer for {show} on YouTube", {show: f.t}));
const times = (f, cls) => CINEMA && K.playing(f.id) ? link("https://www.google.com/search?q=" + encodeURIComponent(f.t + " " + (ST.cinema || tx("cinema")) + " " + tx("times")), cls, tx("See times"), tx("Look up cinema times for {film}", {film: f.t})) : "";
const card = (id, r, who, i) => { const f = film(id); if (!f) return '<article class="rcard" aria-busy="true"><span class="noposter" style="width:76px;height:114px">' + FILMIC + '</span><div class="info"><span class="small muted">' + tx("Loading…") + "</span></div></article>";
  const h = "<h3>" + esc(f.t) + "</h3>", n = i !== undefined;
  return '<article class="rcard">' + pbtn(id, poster(f, 76, 114)) + '<div class="info"><div class="rhd">' + (n ? '<span class="rank num">#' + (i + 1) + "</span>" : h) + '<span class="rtop">' + moreBtn(id, "link") + "</span></div>" + (n ? h : "") + '<div class="meta num">' + meta(f) + '</div><div class="pvs">' + where(f) + seenPill(id) + "</div>" +
    (r ? '<p class="why">' + esc(reason(r, who)) + "</p>" : "") + '<p class="desc clamp2">' + esc(f.o) + "</p>" + (r || f.r ? score(r, who || ALL, f) : "") + '<div class="actions">' + (f.rd > K.today() ? "" : watchedBtn(id, who || ALL, "link wlb")) + wlBtn(id, "link wlb") + trailer(f, "link") + times(f, "link") + "</div></div></article>"; };

/* ---------- names, tabs ---------- */
/* the counters at the top belong to the page: scored films while films are open */
function head() { for (const p of P2) $("#stat" + p.toUpperCase()).textContent = ready || preview ? K.nRated(p) : "–"; }
function names() {
  head();
  for (const box of [ROOT, DLGS]) for (const p of P2) for (const el of box.querySelectorAll('.seg [data-p="' + p + '"],.seg [data-swp="' + p + '"],.seg [data-qp="' + p + '"]')) el.textContent = nm(p);
}
const visible = () => !ROOT.hidden;
function setTab(t) {
  const was = visible(); ROOT.hidden = !t; if (!t) return;
  UI.tab = t; for (const s of ["tonight", "rate", "recs", "find"]) $("#f-" + s).hidden = s !== t;
  if (!up) start(); else if (ready && !was) reload();
  draw(); if (t === "find" && !UI.find.page && !UI.find.q) loadFind(true);
}
const goTab = t => { document.getElementById("t-" + t).click(); };
const press = (sel, key, val) => { for (const b of $$(sel + " button")) if (b.dataset[key] !== undefined) b.setAttribute(ON, b.dataset[key] === String(val)); };
/* draw again without losing where someone is typing or which button has the focus */
let drawT = null;
const drawSoon = () => { if (!drawT) drawT = setTimeout(() => { drawT = null; draw(); }, 60); };
const keyOf = el => { if (!el || el === document.body) return null; if (el.id) return "#" + CSS.escape(el.id); const d = Object.entries(el.dataset || {}); const box = el.closest("[id]"); return d.length && box ? "#" + CSS.escape(box.id) + " " + d.map(([k, v]) => "[data-" + k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + '="' + CSS.escape(v) + '"]').join("") : null; };
function draw() {
  if (!visible() || !(ready || preview)) return;
  if (!$("#f-finSheet").hidden) return head(); // giving a score: the film you just checked off stays in view, the next tip comes after closing
  const k = keyOf(document.activeElement);
  names(); ({tonight, rate: us, recs, find})[UI.tab]();
  if (k && document.activeElement === document.body) { const el = document.querySelector(k); if (el) el.focus({preventScroll: true}); }
}

/* ---------- tonight ---------- */
/* what keeps films from reaching the other phone */
function note() {
  const t = K.blocked ? tx("Films can't be shared on your couch yet. Try again later.") : K.partnerBehind() ? tx("{name} hasn't opened films yet. Update the app on that phone too and tap Films: then you pick together.", {name: nm(other(K.me()))}) : "";
  $("#f-note").innerHTML = t ? '<div class="empty-card small" role="status">' + esc(t) + "</div>" : "";
}
const TIMES = () => [["all", tx("Any length")], ["120", tx("Up to 2 hours")], ["23", tx("Done before 23:00")]];
const WHERES = () => [["home", tx("At home")], ["cinema", tx("Cinema")], ["all", tx("Either")]];
const MOODS = () => [["all", tx("Anything")], ["rom", tx("Romantic")], ["feel", tx("Feel-good")], ["fam", tx("Family")], ["tense", tx("Gripping")], ["old", tx("Classics")]];
const SINCE = () => [[0, tx("Any year")], [2000, tx("From {y}", {y: 2000})], [2015, tx("From {y}", {y: 2015})]];
const chips = (attr, l, cur) => l.map(([v, t]) => '<button type="button" data-' + attr + '="' + esc(v) + '" ' + ON + '="' + (Array.isArray(cur) ? cur.includes(v) : cur === v) + '">' + esc(t) + "</button>").join("");
const svcChips = all => { const k0 = (K.SERV && K.SERV.cc === K.CC() ? K.SERV.l : []).map(s => s.n), l = [...k0, ...K.services.filter(n => !k0.some(x => K.same1(x, n)))], sh = all ? l : l.filter((n, i) => i < 8 || K.mine(n)); return (sh.length ? chips("svc", sh.map(n => [n, n]), sh.filter(K.mine)) : '<span class="small muted">' + tx("Loading…") + "</span>") + (l.length > 8 && (all || sh.length < l.length) ? '<button type="button" class="svcmore" data-svcmore="1">' + (all ? tx("Show fewer") : tx("+{n} more", {n: l.length - sh.length})) + "</button>" : ""); };
function filters() {
  press("#f-tWho", "p", ST.tWho);
  const n = (ST.time !== "all") + (ST.mood !== "all") + (CINEMA && ST.where !== "all") + (ST.withSeen ? 1 : 0);
  $("#f-fCount").textContent = tx("Filters") + (n ? " · " + n : ""); $("#f-fBtn").classList.toggle("has", n > 0); $("#f-fBtn").setAttribute("aria-label", n ? tx("Filters, {n} active", {n}) : tx("Filters")); $("#f-fBtn").setAttribute("aria-expanded", UI.fOpen);
  const L = (l, v) => l.find(x => x[0] === v)[1];
  $("#f-fSum").textContent = [ST.mood !== "all" ? L(MOODS(), ST.mood) : "", L(TIMES(), ST.time), CINEMA ? ST.where === "all" ? tx("at home or in the cinema") : L(WHERES(), ST.where).toLowerCase() : "", ST.since ? tx("from {y}", {y: ST.since}) : tx("any year"), K.services.length ? tx("your services") : tx("all services")].filter(Boolean).join(" · ");
  $("#f-filters").hidden = !UI.fOpen; if (!UI.fOpen) return;
  const row = (l, a, h) => '<div class="frow"><span class="lab">' + l + '</span><div class="chipsel" id="f-' + a + '" role="group" aria-label="' + esc(l) + '">' + h + "</div></div>";
  $("#f-filters").innerHTML = row(tx("In the mood for"), "mood", chips("mood", MOODS(), ST.mood)) + row(tx("Length"), "time", chips("time", TIMES(), ST.time)) + (CINEMA ? row(tx("Where"), "where", chips("where", WHERES(), ST.where)) : "") + row(tx("How old"), "since", chips("since", SINCE(), ST.since)) + row(tx("Which services do you have?"), "svc", svcChips(UI.svcAll)) +
    '<label class="toggle"><input type="checkbox" id="f-fSeen"' + (ST.withSeen ? " checked" : "") + "> " + tx("Also films you've seen") + "</label>";
}
function starter() {
  const el = $("#f-startCard"), a = K.nRated("a"), b = K.nRated("b"), low = P2.filter(p => K.nRated(p) < K.FULL);
  el.hidden = !low.length; if (!low.length) return;
  const p = low.includes(HHseat()) ? HHseat() : low[0];
  el.innerHTML = '<div class="sc-txt"><h3>' + (a + b ? tx("Tell us a bit more about your taste") : tx("First, what do you like?")) + '</h3><p class="small">' + esc(tx("Rate films you've seen, each for yourself. From {n} per person the tips really fit.", {n: K.FULL})) + '</p><p class="small muted num">' + P2.map(q => (SOLO ? "" : esc(nm(q)) + " ") + Math.min(K.nRated(q), 99) + "/" + K.FULL).join(" · ") + '</p></div><div class="actions"><button class="btn primary" type="button" data-quick="' + p + '">' + esc(tx("Rate films for {name}", {name: nm(p)})) + "</button></div>";
}
const HHseat = () => K.me();
function drawMatches() {
  const l = lone(), m = K.matches(l), t = l ? I18N.one : tx; $("#f-swBtn b").textContent = t("Pick together");
  $("#f-swBtn").classList.toggle("has", m.length > 0);
  $("#f-swSub").textContent = m.length ? t(m.length === 1 ? "1 match below" : "{n} matches below", {n: m.length}) : l ? tx("Tonight just for {name}", {name: nm(l)}) : tx("Both say yes and it's a match");
  $("#f-swMatches").innerHTML = m.length ? '<p class="swmatch-lab">' + t("You both said yes to:") + '</p><div class="swmatch">' + matchList(m, true) + "</div>" : "";
}
const matchList = (m, x) => m.map(id => film(id)).filter(Boolean).slice(0, 12).map(f => '<span class="swm"><button type="button" data-pick="' + f.id + '">' + poster(f, 32, 48) + "<span>" + esc(f.t) + "</span></button>" + (x ? '<button type="button" class="swx" data-unmatch="' + f.id + '" aria-label="' + esc((lone() ? I18N.one : tx)("Remove match: {show}", {show: f.t})) + '">×</button>' : "") + "</span>").join("");
const offline = () => '<div class="empty-card">' + (busy === null ? tx("No films here yet. Check your connection and try again.") + '<div class="actions" style="margin-top:.6rem"><button class="btn primary" type="button" data-refresh="1">' + tx("Try again") + "</button></div>" : tx("Finding films for you…")) + "</div>";
function tonight() {
  ST.tWho = A.eve.who(); note(); filters(); starter(); drawMatches();
  const who = ST.tWho, rows = K.pool.ids.length ? K.ranked(who) : [], n = rows.length;
  let set = n ? [0, 1, 2].map(i => rows[(UI.page * 3 + i) % n]).filter((r, i, a) => a.indexOf(r) === i) : [];
  if (UI.sel) { const f = film(UI.sel); if (f) set = [K.rowOf(UI.sel) || {f}, ...set.filter(r => r.f.id !== UI.sel)].slice(0, 3); }
  if (!set.length) $("#f-heroWrap").innerHTML = K.pool.ids.length ? '<div class="empty-card">' + (K.looking(who) ? tx("Finding films for you…") : tx("Nothing found with these choices. Change something under Filters.")) + "</div>" : offline();
  else {
    const r = set[0], f = r.f, chosen = UI.sel === f.id;
    $("#f-heroWrap").innerHTML = '<article class="hero"><div class="top">' + pbtn(f.id, poster(f, 132, 198)) + '<div class="info"><span class="kicker">' + esc(chosen ? tx("Your film for tonight") : who === "s" ? tx("For the two of you") : tx("For {name}", {name: nm(who)})) + "</span><h3>" + esc(f.t) + '</h3><div class="meta num">' + meta(f) + '</div><div class="pvs">' + where(f) + seenPill(f.id) + "</div>" + (r.S ? '<p class="why">' + esc(reason(r, who)) + "</p>" : "") + "</div></div>" +
      '<p class="desc clamp3">' + esc(f.o) + "</p>" + score(r.S ? r : null, who, f) + '<div class="actions">' + (times(f, "btn primary") || trailer(f, "btn primary")) + watchedBtn(f.id, who, "btn") + wlBtn(f.id, "btn wlb") + moreBtn(f.id, "btn iconly") + "</div></article>";
  }
  $("#f-altHead").hidden = set.length < 2 && n < 2;
  $("#f-alts").innerHTML = set.slice(1).map(r => '<button class="alt" type="button" data-pick="' + r.f.id + '" aria-label="' + esc(tx("Make {show} the pick", {show: r.f.t})) + '">' + poster(r.f, 64, 96) + '<span class="info"><h3>' + esc(r.f.t) + '</h3><span class="meta num">' + meta(r.f) + '</span><span class="pvs">' + where(r.f) + '</span><span class="why clamp2">' + esc(reason(r, who)) + "</span></span></button>").join("");
  if (n && n < 10 && K.ended(who)) $("#f-alts").insertAdjacentHTML("beforeend", '<p class="small muted" id="f-few">' + tx("Not much left with these choices. Change something under Filters for more.") + "</p>");
  refill(who);
  // watchlist, cinema, coming up
  const rail = (id, h, sub, ids) => ids.length ? '<div class="sechead"><h2>' + h + '</h2><span class="small muted">' + sub + '</span></div><div class="rail" id="' + id + '">' + ids.map(i => film(i)).filter(Boolean).map(f => '<div class="pcard">' + pbtn(f.id, poster(f, 112, 168), "pwrap") + '<h3 class="clamp2">' + esc(f.t) + '</h3><span class="meta one">' + (K.playing(f.id) ? tx("In the cinema") : (f.pv || [])[0] ? esc(f.pv.find(K.mine) || f.pv[0]) : f.min ? dur(f.min) : "") + "</span></div>").join("") + "</div>" : "";
  const wl = K.wlIds().filter(id => !K.hidden(id) && !(seen("a", id) && seen("b", id))), t = K.today(), later = wl.map(id => film(id)).filter(f => f && f.rd > t).sort((x, y) => x.rd < y.rd ? -1 : 1), now = wl.filter(id => { const f = film(id); return !f || f.rd <= t; });
  const pos = new Map(K.pool.ids.length ? K.rec().rows.map(r => [r.f.id, r.S.tot]) : []), cin = K.pool.playing.filter(id => !K.hidden(id) && !(seen("a", id) && seen("b", id))).sort((x, y) => (pos.get(y) ?? -9) - (pos.get(x) ?? -9)).slice(0, 15);
  $("#f-rails").innerHTML = keepScroll(rail("f-wlRail", tx("On your watchlist"), nFilms(now.length), now.slice(0, 20)) + rail("f-cinRail", tx("In the cinema now"), "", !CINEMA || ST.where === "home" ? [] : cin) +
    (later.length ? '<div class="sechead"><h2>' + tx("Coming up") + '</h2><span class="small muted">' + tx("from your watchlist") + '</span></div><div class="soonlist">' + later.slice(0, 8).map(f => { const [, m, d] = f.rd.split("-").map(Number); return '<button class="srow" type="button" data-film="' + f.id + '"><span class="sdate"><b class="num">' + d + "</b>" + I18N.months[m - 1] + "</span>" + poster(f, 40, 60) + '<span class="sinfo"><b>' + esc(f.t) + "</b><span>" + tx("Premiere") + "</span></span></button>"; }).join("") + "</div>" : ""));
}
/* fills up the list in the background once it runs low */
const refill = who => ready && K.more(who).catch(e => console.warn(e));
function keepScroll(html) { const at = Object.fromEntries($$("#f-rails .rail").map(r => [r.id, r.scrollLeft])); requestAnimationFrame(() => { for (const r of $$("#f-rails .rail")) if (at[r.id]) r.scrollLeft = at[r.id]; }); return html; }

/* ---------- us ---------- */
const spill = (p, v) => '<span class="spill ' + (v === undefined ? "" : v === -1 ? "ns " : "set ") + p + '">' + who1(p) + (v === undefined ? "–" : v === -1 ? tx("n/w") : v) + "</span>";
function picker(p, id, t) {
  const v = rate(p, id);
  return '<div class="rater ' + p + '"><div class="lbl"><i class="dot ' + p + '"></i><span>' + esc(nm(p)) + '</span></div><div class="pick" role="group" aria-label="' + esc(tx("Score by {name} for {show}", {name: nm(p), show: t})) + '">' +
    LBL.map((l, i) => '<button type="button" data-rp="' + p + '" data-id="' + id + '" data-v="' + i + '" ' + ON + '="' + (v === i) + '" aria-label="' + i + " " + l + '">' + i + "<small>" + l + "</small></button>").join("") + '<button type="button" class="ns" data-rp="' + p + '" data-id="' + id + '" data-v="-1" ' + ON + '="' + (v === -1) + '">' + tx("Didn't watch") + "</button></div></div>";
}
function us() {
  const all = K.seenIds(), todo = P2.map(p => K.unscored(p).length);
  $("#f-qctaSub").textContent = SOLO && todo[0] ? tx("Seen, but no score yet: {n}", {n: todo[0]}) : !SOLO && todo[0] + todo[1] ? tx("Seen, but no score yet: {a} {na} · {b} {nb}", {a: nm("a"), na: todo[0], b: nm("b"), nb: todo[1]}) : tx("One film per screen, big buttons. The more scores, the better the tips.");
  press("#f-rFilter", "f", UI.filter);
  const q = UI.q.trim().toLowerCase(), d = id => Math.abs(rate("a", id) - rate("b", id));
  let l = all.filter(id => !q || (((K.peek(id) || {}).t || "").toLowerCase().includes(q)));
  if (UI.filter === "todo") l = l.filter(id => P2.some(p => rate(p, id) === undefined));
  if (UI.filter === "diff") l = l.filter(id => rate("a", id) >= 0 && rate("b", id) >= 0 && d(id) >= 2).sort((x, y) => d(y) - d(x));
  $("#f-rateCount").textContent = l.length ? tx(UI.filter === "todo" ? "{n} not yet rated by both of you · tap a film to rate" : UI.filter === "diff" ? "{n} where you differ by 2 points or more" : "{n} · tap a film to rate", {n: nFilms(l.length)}) : "";
  $("#f-rateList").innerHTML = l.slice(0, UI.rateN).map(id => { const f = film(id), op = UI.open.has(id), t = f ? f.t : tx("Loading…");
    return '<div class="rrow"><button class="rr" type="button" data-open="' + id + '" aria-expanded="' + op + '">' + poster(f, 40, 60) + '<span class="info"><h3>' + esc(t) + '</h3><span class="meta num">' + (f ? f.y || "" : "") + '</span></span><span class="pills" aria-label="' + tx("Scores") + '">' + P2.map(p => spill(p, rate(p, id))).join("") + "</span></button>" + (op ? '<div class="rexp">' + P2.map(p => picker(p, id, t)).join("") + "</div>" : "") + "</div>"; }).join("") ||
    '<div class="empty-card">' + (!all.length ? "<strong>" + tx("No films yet.") + "</strong> " + tx("Start with Quick rating, or link Trakt in the settings.") : q ? tx("No film found.") : UI.filter === "diff" ? tx("No films with a big difference yet.") : "<strong>" + tx("All rated.") + "</strong> " + tx("Check Tonight for what to watch next.")) + "</div>";
  $("#f-rateMore").hidden = l.length <= UI.rateN;
  stats(); taste(all);
}
/* watch time, as for shows: hours per month from films with a known date */
function stats() {
  const M = K.watchTime(), P = $("#f-statPanel"), n0 = Object.keys(M).length; P.hidden = !n0; if (!n0) return;
  const now = new Date(), Y = now.getFullYear(), HU = tx("h"), h = m => Math.round(m / 60), len = id => (film(id) || {}).min || 110;
  const months = Array.from({length: 12}, (_, i) => { const d = new Date(Y, now.getMonth() - 11 + i, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
  const sum = l => l.reduce((a, x) => a + len(x.id), 0), of = y => Object.entries(M).filter(([k]) => k.startsWith(y + "-")).flatMap(([, l]) => l);
  const yr = of(Y), prev = of(Y - 1), yM = sum(yr), wk = Math.max(1, (now - new Date(Y, 0, 1)) / 6048e5), kpi = (b, t) => '<div class="kpi"><b class="num">' + b + "</b><span>" + t + "</span></div>";
  $("#f-statKpis").innerHTML = kpi(h(yM) + " " + HU, tx("watched in {y}", {y: Y})) + kpi(yr.length, tx(yr.length === 1 ? "film in {y}" : "films in {y}", {y: Y})) + kpi(fmt1(yM / 60 / wk) + " " + HU, tx("per week on average")) + (prev.length ? kpi(h(sum(prev)) + " " + HU, tx("all of {y}", {y: Y - 1})) : "");
  const vals = months.map(k => ({k, l: M[k] || [], m: sum(M[k] || [])})), mx = Math.max(1, ...vals.map(v => v.m)), top = vals.reduce((a, b) => b.m > a.m ? b : a), lab = k => I18N.months[+k.slice(5) - 1] + " " + k.slice(0, 4);
  if (!months.includes(UI.mon)) UI.mon = months[11];
  $("#f-mChart").innerHTML = vals.map(v => '<button type="button" data-mon="' + v.k + '" ' + ON + '="' + (v.k === UI.mon) + '"' + (v === top && v.m ? ' class="top"' : "") + ' aria-label="' + esc(tx("{month}: {h} hours, {films}", {month: lab(v.k), h: h(v.m), films: nFilms(v.l.length)})) + '"><em>' + h(v.m) + '</em><i style="height:' + (v.m / mx * 100).toFixed(1) + '%"></i></button>').join("");
  $("#f-mLabels").innerHTML = months.map(k => "<span>" + I18N.months[+k.slice(5) - 1].slice(0, 3) + "</span>").join("");
  const s = vals.find(v => v.k === UI.mon), names = s.l.slice().sort((x, y) => y.w - x.w).map(x => (film(x.id) || {}).t).filter(Boolean);
  $("#f-mNote").innerHTML = "<b>" + lab(UI.mon) + "</b>: " + esc(tx("{h} hours, {films}", {h: h(s.m), films: nFilms(s.l.length)}) + (names.length ? " · " + names.slice(0, 5).join(", ") + (names.length > 5 ? " +" + (names.length - 5) : "") : ""));
  const g = {}; for (const x of yr) for (const k of (film(x.id) || {}).g || []) g[k] = (g[k] || 0) + len(x.id);
  $("#f-genTime").innerHTML = Object.entries(g).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, m]) => "<li><span>" + tx(K.GN[k] || k) + '</span><span class="num">' + Math.round(m / yM * 100) + "%</span></li>").join("") || '<li class="empty">' + tx("Nothing watched this year yet.") + "</li>";
}
function taste(all) {
  const both = all.filter(id => rate("a", id) >= 0 && rate("b", id) >= 0), avg = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null, av = p => avg(all.map(id => rate(p, id)).filter(v => v >= 0)), A = av("a"), B = av("b"), f1 = v => v === null ? "–" : fmt1(v);
  const agree = both.filter(id => Math.abs(rate("a", id) - rate("b", id)) <= 1).length;
  $("#f-kpis").innerHTML = '<div class="kpi"><b class="num">' + both.length + "</b><span>" + tx("rated by both") + '</span></div><div class="kpi"><b class="num">' + (both.length ? Math.round(agree / both.length * 100) + "%" : "–") + "</b><span>" + tx("agree (max. 1 point apart)") + '</span></div><div class="kpi"><b class="num pair"><span class="pa">' + who1("a") + f1(A) + '</span> · <span class="pb">' + who1("b") + f1(B) + "</span></b><span>" + tx("average score") + "</span></div>";
  $("#f-kpiNote").textContent = both.length < 5 ? tx("Rate a few films together to see something meaningful here.") : "";
  const li = id => { const f = film(id); return "<li><span>" + esc(f ? f.t : tx("Loading…")) + '</span><span class="pair num"><span class="pa">' + who1("a") + rate("a", id) + '</span> · <span class="pb">' + who1("b") + rate("b", id) + "</span></span></li>"; }, sum = id => rate("a", id) + rate("b", id), diff = id => Math.abs(rate("a", id) - rate("b", id));
  $("#f-bothFan").innerHTML = SOLO ? all.filter(id => rate("a", id) >= 3).sort((x, y) => rate("a", y) - rate("a", x)).slice(0, 8).map(id => "<li><span>" + esc((film(id) || {}).t || tx("Loading…")) + '</span><span class="num"><b>' + rate("a", id) + "</b></span></li>").join("") || '<li class="empty">' + tx("No films you both gave a 3 or 4 yet.") + "</li>" : both.filter(id => rate("a", id) >= 3 && rate("b", id) >= 3).sort((x, y) => sum(y) - sum(x)).slice(0, 8).map(li).join("") || '<li class="empty">' + tx("No films you both gave a 3 or 4 yet.") + "</li>";
  $("#f-disagree").innerHTML = both.filter(id => diff(id) >= 2).sort((x, y) => diff(y) - diff(x)).slice(0, 8).map(li).join("") || '<li class="empty">' + tx("No films with 2 or more points difference yet.") + "</li>";
  const g = {}; for (const id of all) { if (!K.full(id)) continue; for (const x of film(id).g) for (const p of P2) if (rate(p, id) >= 0) ((g[x] = g[x] || {a: [], b: []})[p]).push(rate(p, id)); }
  const bar = (p, v) => '<div class="gbar ' + p + '"><span>' + who1(p) + '</span><div class="track"><i style="width:' + (v === null ? 0 : v / 4 * 100) + '%"></i></div><em class="num">' + f1(v) + "</em></div>";
  const rows = Object.entries(g).filter(([, v]) => v.a.length + v.b.length >= 3).map(([k, v]) => ({k, a: avg(v.a), b: avg(v.b)})).sort((x, y) => (y.a + y.b) - (x.a + x.b)).slice(0, 12);
  $("#f-genres").innerHTML = rows.length ? '<div class="axis"><span></span><div><span>0</span><span>2</span><span>4</span></div></div>' + rows.map(r => '<div class="grow"><span class="gname">' + tx(K.GN[r.k]) + '</span><div class="gbars">' + P2.map(p => bar(p, r[p])).join("") + "</div></div>").join("") : '<p class="empty">' + tx("Once you rate a few films, you'll see who likes what per genre here.") + "</p>";
  const tn = K.pool.ids.length ? K.rec().tuned : null;
  $("#f-acc").innerHTML = P2.map(p => { const t = tn && tn[p]; if (!t || t.hit == null || t.n < 20) return '<div class="accrow">' + (SOLO ? "" : "<b>" + esc(nm(p)) + "</b>") + '<span class="empty">' + tx("Not enough scores to measure yet.") + "</span></div>";
    return '<div class="accrow"><span class="acchead">' + (SOLO ? "" : "<b>" + esc(nm(p)) + "</b>") + '<b class="num">' + tx("{n}/15 right", {n: t.hit}) + '</b></span><span class="dots15 ' + p + '" aria-hidden="true">' + Array.from({length: 15}, (_, i) => '<i class="' + (i < t.hit ? "on" : "") + '"></i>').join("") + '</span><span class="small muted">' + tx("Guessing would give about {n}.", {n: Math.round(t.base * 15)}) + "</span></div>"; }).join("") + '<p class="small muted">' + tx("Of the 15 films the app rates highest for someone, how many actually got a 3 or 4.") + "</p>";
  const hid = [...new Set([...K.db.skips.values()].sort((x, y) => y.at - x.at).map(x => x.id))]; $("#f-hidPanel").hidden = !hid.length;
  $("#f-hidList").innerHTML = hid.slice(0, 100).map(id => { const f = film(id), who = P2.filter(p => K.db.skips.has(p + "_" + id)).map(nm).join(" " + tx("and") + " "); return "<li><span>" + esc(f ? f.t : tx("Loading…")) + ' <span class="muted">· ' + esc(who) + '</span></span><button class="linkbtn" type="button" data-unhide="' + id + '" aria-label="' + esc(tx("Put {film} back", {film: f ? f.t : ""})) + '">' + tx("Put back") + "</button></li>"; }).join("");
}

/* ---------- for you ---------- */
function recs() {
  const who = ST.rWho; press("#f-rWho", "p", who);
  $("#f-recMine").checked = ST.onlyMine; $("#f-recMineL").textContent = K.services.length ? tx("Only on our services") : tx("Only what you can stream");
  if (!K.pool.ids.length) { $("#f-recList").innerHTML = offline(); $("#f-recNote").textContent = ""; $("#f-recMore").hidden = true; return; }
  const rows = K.ranked(who, r => r.f.rd <= K.today() && r.f.min >= 40 && !(who === "s" ? seen("a", r.f.id) || seen("b", r.f.id) : seen(who, r.f.id)) && (!ST.onlyMine || K.homeOk(r.f)));
  $("#f-recNote").textContent = nFilms(rows.length);
  $("#f-recList").innerHTML = rows.slice(0, UI.recN).map((r, i) => card(r.f.id, r, who, i)).join("") || '<div class="empty-card">' + tx("No recommendations with these settings.") + "</div>";
  $("#f-recMore").hidden = rows.length <= UI.recN;
  refill(who);
}

/* ---------- discover ---------- */
let findNo = 0;
async function loadFind(fresh) {
  const F = UI.find, no = ++findNo; if (fresh) Object.assign(F, {ids: [], page: 0, more: false, err: false}); F.busy = true; find();
  try {
    if (F.q) { const ids = await K.search(F.q); if (no !== findNo) return; Object.assign(F, {ids, page: 1, more: false}); }
    else if (UI.fm !== "wl") { let r, page = F.page; do r = await K.list(UI.fm, ++page); while (!r.ids.length && r.more && page < F.page + 4); if (no !== findNo) return; F.ids = [...new Set([...F.ids, ...r.ids])]; F.page = page; F.more = r.more; }
  } catch (e) { console.warn(e); if (no !== findNo) return; F.err = true; }
  F.busy = false; if (UI.tab === "find") find();
}
function find() {
  const F = UI.find, wl = !F.q && UI.fm === "wl", ids = (wl ? K.wlIds() : F.ids).filter(id => F.q || wl || !K.hidden(id));
  press("#f-findMode", "fm", F.q ? "" : UI.fm);
  $("#f-findNote").innerHTML = F.busy ? tx("Loading…") : F.q && !F.err ? esc(tx(ids.length === 1 ? "1 result for “{q}”" : "{n} results for “{q}”", {n: ids.length, q: F.q})) + ' · <button class="linkbtn" type="button" data-fclear="1">' + tx("Clear search") + "</button>" : wl ? nFilms(ids.length) : "";
  const list = UI.fm === "soon" && !F.q ? ids.slice().sort((x, y) => ((film(x) || {}).rd < (film(y) || {}).rd ? -1 : 1)) : ids;
  $("#f-findList").innerHTML = list.slice(0, wl ? UI.wlN : 400).map(id => card(id)).join("") || (F.busy ? "" : '<div class="empty-card">' + (F.err ? tx("Can't load films right now. Check your connection and try again.") + '<div class="actions" style="margin-top:.6rem"><button class="btn" type="button" data-fretry="1">' + tx("Try again") + "</button></div>" : wl ? tx("Your watchlist is empty. Tap Watchlist on any film.") : tx("No film found.")) + "</div>");
  $("#f-findMore").hidden = wl ? ids.length <= UI.wlN : F.q || !F.more || F.busy;
}

/* ---------- one film ---------- */
let actId = null;
function openFilm(id) { actId = id; drawFilm(); openDlg("f-actSheet", "[data-close]"); const b = $("#f-actBody"); b.scrollTop = 0; if (K.isStale(id)) K.fetchFilm(id).then(() => { if (actId === id && !$("#f-actSheet").hidden) drawFilm(); }).catch(() => {}); }
function drawFilm() {
  const id = actId, f = film(id); if (!f) { $("#f-actTitle").textContent = tx("Loading…"); $("#f-actBody").innerHTML = ""; return; }
  const r = K.pool.ids.length ? K.rowOf(id) : null, fut = f.rd > K.today(), it = (a, l, x) => '<button type="button" class="actitem" data-act="' + a + '" ' + (x || "") + ">" + l + "</button>";
  $("#f-actTitle").textContent = f.t;
  $("#f-actBody").innerHTML = '<div class="ftop">' + poster(f, 104, 156) + '<div class="info"><div class="meta num">' + meta(f) + '</div><div class="meta">' + (f.g || []).slice(0, 3).map(g => tx(K.GN[g])).join(", ") + '</div><div class="pvs">' + where(f) + seenPill(id) + "</div>" + score(r, ALL, f) + (r ? '<p class="why">' + esc(reason(r, ALL)) + "</p>" : "") + "</div></div>" +
    (f.o ? '<p class="desc">' + esc(f.o) + "</p>" : "") + '<div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">' + trailer(f, "btn") + times(f, "btn") + wlBtn(id, "btn wlb") + "</div>" + (CINEMA && K.playing(id) ? '<p class="small muted">' + (ST.cinema ? esc(tx("See times searches at {cinema}.", {cinema: ST.cinema})) + " " : "") + '<button class="linkbtn" type="button" data-cinset="1">' + (ST.cinema ? tx("Change") : tx("Choose your cinema")) + "</button></p>" : "") +
    (P2.some(p => rate(p, id) >= 0 || seen(p, id)) ? P2.map(p => picker(p, id, f.t)).join("") : "") + '<div class="actlist">' + (fut ? "" : it("pick", tx("Make this tonight's film"))) +
    (fut ? "" : (lone() ? it("done1", esc(tx("{name} watched this tonight", {name: nm(lone())}))) : "") + it("done", tx("We watched this together")) + P2.filter(p => !seen(p, id)).map(p => it("seen", esc(tx("{name} has seen this before", {name: nm(p)})), 'data-ap="' + p + '"')).join("")) + (K.hidden(id) ? it("unhide", tx("Show this film again")) : it("hide", tx("Never show this film"))) +
    link("https://www.themoviedb.org/movie/" + id, "actitem", tx("Open on TMDB")) + "</div>";
}
/* watched: seen for whoever watched, to Trakt if linked, then a score. Can be undone for a few seconds */
function done(id, who) {
  const ps = who === "s" ? P2 : [who], at = Date.now(), t0 = K.db.ticks.get(String(id)), r0 = P2.map(p => K.db.ratings.get(p + "_" + id)), wl = K.onWl(id), f = film(id) || {t: ""};
  K.setSeen(ps, id, true, at); K.toHistory(ps, id, at); if (wl) K.setWl(id, false); if (UI.sel === id) UI.sel = null; buzz();
  toast(esc(SOLO ? tx("Watched: {film}", {film: f.t}) : who === "s" ? tx("{film} checked off for you both", {film: f.t}) : tx("{film} checked off for {name}", {film: f.t, name: nm(who)})), {l: tx("Undo"), f: () => {
    K.undoHistory(id, at); if (t0) K.put("ticks", id, {...t0}); else K.del("ticks", id);
    P2.forEach((p, i) => { const cur = K.db.ratings.get(p + "_" + id); if (cur && cur !== r0[i] && !K.isMine(cur)) return; if (r0[i]) K.put("ratings", p + "_" + id, r0[i]); else K.del("ratings", p + "_" + id); }); if (wl) K.setWl(id, true); closeDlg("f-finSheet"); toast(tx("Undone")); }});
  closeDlg("f-actSheet"); fin(id, ps);
}
let finOf = null;
function fin(id, ps) { finOf = {id, ps}; drawFin(); openDlg("f-finSheet", ".pick button"); }
function drawFin() { const {id, ps} = finOf, t = (film(id) || {}).t || "", all = ps.every(p => rate(p, id) >= 0); $("#f-finTitle").textContent = tx("How was {film}?", {film: t}); $("#f-finClose").textContent = all ? tx("Done!") : tx("Later"); const f = film(id); $("#f-finPicks").innerHTML = (f ? '<div class="finfilm">' + poster(f, 56, 84) + '<span class="meta num">' + [f.y || "", f.min ? dur(f.min) : ""].filter(Boolean).join(" · ") + "</span></div>" : "") + ps.map(p => picker(p, id, t)).join("") + '<p class="small muted">' + tx("Your scores make the tips better. You can always change them under Us.") + "</p>"; }

/* ---------- pick together ---------- */
const ROUND = 10, ENOUGH = 3, SW = {yes: 0, lone: "", me: "a", key: "a", // key: whose yes and no; "a*" = alone tonight
  ids: [], i: 0, busy: false, no: 0};
function swOpen() { SW.lone = lone(); SW.me = SW.lone || K.me(); $("#f-swMe").hidden = !!SW.lone; swNew(); openDlg("f-sw", "[data-swv='1']"); }
function swNew() {
  const no = ++SW.no, who = SW.lone || "s", key = SW.key = SW.me + (SW.lone ? "*" : ""); SW.busy = false; SW.ids = K.deck(key, ROUND); SW.i = 0; SW.yes = 0;
  const miss = () => SW.ids.filter(id => !K.full(id)), few = SW.ids.length < ROUND && !K.ended(who, key); // your partner said yes to a film this phone doesn't know yet, or you've swiped nearly everything
  if (!miss().length && !few) return swDraw();
  press("#f-swMe", "swp", SW.me); $("#f-swProg").textContent = ""; $("#f-swBtns").innerHTML = $("#f-swLinks").innerHTML = ""; $("#f-swMain").innerHTML = '<h2 id="f-swTitle" class="muted" role="status">' + tx("Finding films…") + "</h2>";
  const here = () => no === SW.no && !drawn, fill = async () => { for (let i = 0; few && i < 6 && here() && SW.ids.length < ROUND && !K.ended(who, key); i++) { try { await K.more(who, key, K.LOW, true); } catch (e) { console.warn(e); i = 9; } if (here()) SW.ids = K.deck(key, ROUND); } if (here()) await K.load(miss()); }; let drawn = false;
  Promise.race([fill(), new Promise(z => setTimeout(z, few ? 15000 : 8000))]).then(() => { drawn = true; if (no === SW.no && !$("#f-sw").hidden) { swDraw(); refocus("#f-swBtns button.yes"); } });
}
function swDraw() {
  press("#f-swMe", "swp", SW.me);
  while (SW.i < SW.ids.length && (K.hidden(SW.ids[SW.i]) || !K.full(SW.ids[SW.i]))) SW.i++; // hidden on the other phone meanwhile
  const o = other(SW.me), id = SW.ids[SW.i]; $("#f-swProg").textContent = id ? tx("{i} of {n}", {i: SW.i + 1, n: SW.ids.length}) : "";
  if ((SOLO || SW.lone) && (!id || SW.yes >= ENOUGH)) { // alone: a few yeses are enough, then pick one
    const m = K.matches(SW.lone), none = !SW.ids.length; $("#f-swProg").textContent = ""; $("#f-swLinks").innerHTML = "";
    $("#f-swMain").innerHTML = '<div class="swdone"><h2 id="f-swTitle">' + esc(m.length ? tx("Pick one") : none ? K.pool.ids.length ? tx("That's everything for now") : tx("No films yet") : tx("Nothing yet?")) + '</h2><p class="muted">' + esc(m.length ? tx("Tap what you want to watch, or let the app choose.") : none ? tx("Change something under Filters, or try again later.") : tx("Have a look at a few more.")) + "</p>" + (m.length ? '<div class="swmatch" style="justify-content:center;flex-wrap:wrap">' + matchList(m.slice(0, 6)) + "</div>" : "") + "</div>";
    $("#f-swBtns").innerHTML = '<div class="wide">' + (m.length > 1 ? '<button type="button" class="yes" data-swany="1">' + tx("Surprise me") + "</button>" : "") + (none ? '<button type="button" data-close="f-sw">' + tx("Close") + "</button>" : '<button type="button" data-swmore="1">' + tx("Show more") + "</button>") + "</div>"; return;
  }
  if (!id) {
    const m = K.matches(), none = !SW.ids.length;
    $("#f-swMain").innerHTML = '<div class="swdone"><h2 id="f-swTitle">' + esc(none ? (K.pool.ids.length ? tx("That's everything for now") : tx("No films yet")) : tx("Done, {name}!", {name: nm(SW.me)})) + '</h2><p class="muted">' + esc(m.length ? tx("Tap the film you want to watch tonight.") : none ? tx("Change something under Filters, or try again later.") : K.seat() ? tx("No match yet. {name} can pick on their own phone.", {name: nm(o)}) : tx("No match yet. Let {name} pick too.", {name: nm(o)})) + "</p>" + (m.length ? '<div class="swmatch" style="justify-content:center;flex-wrap:wrap">' + matchList(m) + "</div>" : "") + "</div>";
    $("#f-swBtns").innerHTML = '<div class="wide"><button type="button" data-swp="' + o + '" data-swgo="1">' + esc(tx("Now {name}", {name: nm(o)})) + "</button>" + (none ? "" : '<button type="button" data-swmore="1">' + tx("{n} more", {n: ROUND}) + "</button>") + "</div>"; $("#f-swLinks").innerHTML = ""; return;
  }
  const f = film(id), r = K.rowOf(id), nx = film(SW.ids[SW.i + 1]); if (nx && okPath(nx.pp)) new Image().src = "https://image.tmdb.org/t/p/w342" + nx.pp;
  $("#f-swMain").innerHTML = '<div class="swcard" id="f-swCard">' + poster(f, 200, 300, true) + '<h2 id="f-swTitle">' + esc(f.t) + '</h2><div class="meta num">' + meta(f) + '</div><div class="tags">' + where(f) + seenPill(id) + "</div>" + (!SW.lone && K.vote(o, id) === 1 ? '<span class="badge2">' + esc(tx("{name} wants this one", {name: nm(o)})) + "</span>" : "") + (r ? score(r, SW.lone || ALL, f) + '<p class="why">' + esc(reason(r, SW.lone || ALL)) + "</p>" : "") + '<p class="desc clamp3">' + esc(f.o) + "</p>" + trailer(f, "link") + "</div>";
  $("#f-swMain").scrollTop = 0;
  $("#f-swBtns").innerHTML = '<button type="button" data-swv="0">' + tx("No") + '</button><button type="button" class="yes" data-swv="1">' + tx("Yes!") + "</button>";
  $("#f-swLinks").innerHTML = '<button type="button" data-swseen="1">' + tx("Seen it") + '</button><button type="button" data-swhide="1">' + tx("Never show") + "</button>";
}
function swAway(v, label) { // stamp first, then the card flies off
  const c = $("#f-swCard"), no = SW.no; SW.busy = true;
  if (c) { c.insertAdjacentHTML("beforeend", '<span class="swstamp ' + (v ? "yes" : "no") + '" aria-hidden="true">' + esc(label) + "</span>"); setTimeout(() => { c.style.transform = "translateX(" + (v ? 120 : -120) + "%) rotate(" + (v ? 8 : -8) + "deg)"; c.style.opacity = "0"; }, 420); }
  setTimeout(() => { if (no !== SW.no) return; SW.busy = false; SW.i++; if (!$("#f-sw").hidden) { swDraw(); const b = $("#f-swBtns button.yes") || $("#f-swBtns button"); if (b) b.focus({preventScroll: true}); } }, 620);
}
function swVote(v) {
  const id = SW.ids[SW.i]; if (!id || SW.busy) return;
  K.setVote(SW.key, id, v); if (v) SW.yes++; const m = !SW.lone && v === 1 && K.vote(other(SW.me), id) === 1; if (v) buzz(m);
  if (m) { toast(esc(tx("Match! You both want to watch {show}", {show: film(id).t}))); if (A.askReview) setTimeout(() => A.askReview(), 2500); }
  swAway(v, v ? tx("Yes!") : tx("No"));
}
{ let x0 = null, dx = 0; // swipe with a finger
  document.addEventListener("pointerdown", e => { if ($("#f-sw").hidden || SW.busy || !e.target.closest("#f-swCard") || e.target.closest("a,button")) return; x0 = e.clientX; dx = 0; });
  document.addEventListener("pointermove", e => { if (x0 === null) return; dx = e.clientX - x0; const c = $("#f-swCard"); if (c) { c.style.transition = "none"; c.style.transform = "translateX(" + dx + "px) rotate(" + dx / 25 + "deg)"; } });
  const end = ok => { if (x0 === null) return; const c = $("#f-swCard"); x0 = null; if (c) c.style.transition = ""; if (ok && Math.abs(dx) > 90) swVote(dx > 0 ? 1 : 0); else if (c) c.style.transform = ""; };
  document.addEventListener("pointerup", () => end(true)); document.addEventListener("pointercancel", () => end(false)); }

/* ---------- quick rating ---------- */
const QN = 20, QR = {me: "a", ids: [], i: 0, no: 0};
function quick(p) { QR.me = p; openDlg("f-qr"); quickLoad(); }
async function quickLoad() {
  const no = ++QR.no; QR.ids = null; QR.err = false; quickDraw();
  try { const l = await K.toScore(QR.me, QN); if (no !== QR.no) return; QR.ids = l; QR.i = 0; } catch (e) { console.warn(e); if (no !== QR.no) return; QR.ids = []; QR.err = true; }
  quickDraw(); const b = $("#f-qBtns button") || $("#f-qMain button"); if (b && !$("#f-qr").hidden) b.focus({preventScroll: true});
}
function quickDraw() {
  press("#f-qMe", "qp", QR.me); const M = $("#f-qMain"), B = $("#f-qBtns"), n = K.nRated(QR.me), id = QR.ids && QR.ids[QR.i];
  $("#f-qProg").textContent = id ? tx("{i} of {n}", {i: QR.i + 1, n: QR.ids.length}) : "";
  if (!QR.ids) { M.innerHTML = '<h2 id="f-qTitle" class="muted" role="status">' + tx("Finding films…") + "</h2>"; B.innerHTML = ""; return; }
  if (!id) {
    M.innerHTML = '<h2 id="f-qTitle">' + (QR.err ? tx("Can't load films right now") : esc(tx(n === 1 ? "1 film rated" : "{n} films rated", {n}))) + '</h2><p class="muted">' + esc(QR.err ? tx("Check your connection and try again.") : n < K.FULL ? tx("From {n} the tips really fit {name}.", {n: K.FULL, name: nm(QR.me)}) : tx("The more films, the better the tips.")) + "</p>" + (n ? '<button class="btn" type="button" data-qscores="1">' + tx("See my scores") + "</button>" : "");
    B.innerHTML = '<div class="wide"><button type="button" data-qmore="1">' + (QR.err ? tx("Try again") : tx("{n} more", {n: QN})) + '</button><button type="button" data-qp="' + other(QR.me) + '"' + (SOLO ? " hidden" : "") + ">" + esc(tx("Now {name}", {name: nm(other(QR.me))})) + "</button></div>"; return;
  }
  if (!(ST.told || {})[QR.me]) { // once per person: a 0 is not the same as not seen
    M.innerHTML = '<div class="qtell"><h2 id="f-qTitle">' + tx("Before you start") + "</h2><p><b>" + tx("Haven't seen a film? Tap Didn't watch.") + "</b></p><p>" + tx("A 0 means: seen it, didn't like it. Giving a 0 to a film you don't know teaches the app the wrong taste.") + '</p><p class="muted">' + tx("Wrong button? Tap Previous.") + '</p><button class="btn primary" type="button" data-qok="1">' + tx("Got it") + "</button></div>"; B.innerHTML = ""; $("#f-qProg").textContent = ""; return;
  }
  const f = film(id) || {t: tx("Loading…"), id}, v = rate(QR.me, id), nx = film(QR.ids[QR.i + 1]); if (nx && okPath(nx.pp)) new Image().src = "https://image.tmdb.org/t/p/w342" + nx.pp;
  M.innerHTML = poster(f, 180, 270, true) + '<h2 id="f-qTitle">' + esc(f.t) + '</h2><div class="meta num">' + (f.y || "") + "</div>" + ((K.db.ticks.get(String(id)) || {})[QR.me] ? '<span class="badge2">' + tx("Already seen") + "</span>" : ""); M.scrollTop = 0;
  B.innerHTML = LBL.map((l, i) => '<button type="button" data-qv="' + i + '" ' + ON + '="' + (v === i) + '">' + i + "<small>" + l + "</small></button>").join("") + '<div class="wide"><button type="button" data-qback="1"' + (QR.i ? "" : " disabled") + ">" + tx("Previous") + '</button><button type="button" data-qv="-1">' + tx("Didn't watch") + "</button></div>";
}
function quickSet(v) { if (performance.now() - (QR.t || 0) < 300) return; QR.t = performance.now(); /* a double tap is one tap */ const id = QR.ids[QR.i]; if (v < 0) { const t = K.db.ticks.get(String(id)); if (t && t[QR.me]) K.setSeen([QR.me], id, false); } else buzz(); K.setRate(QR.me, id, v); K.cancelHistory(id); autoSend(id); QR.i++; quickDraw(); const b = $("#f-qBtns button"); if (b) b.focus({preventScroll: true}); }
/* seen before or scored: also to Trakt, when that is switched on */
function autoSend(id) { if (!ST.auto) return; for (const s of K.linked()) if (s.own.some(p => seen(p, id)) && !K.T[s.k].watched.includes(id)) K.toHistory(s.own.filter(p => seen(p, id)), id, Date.now(), true); }

/* ---------- the films block in the app's settings (only with Trakt linked) ---------- */
let setEl = null, sure = null, sureT = null, msg = "", working = false;
async function settings(el) {
  setEl = el; const box = el.closest("details");
  if (!up && box && !box.open) { box.addEventListener("toggle", () => settings(el), {once: true}); return; } // nothing is fetched before someone looks
  if (!up) { el.innerHTML = '<p class="small muted">' + tx("Loading…") + "</p>"; await start(); if (setEl !== el) return; }
  drawSettings(); if (K.linked().length && !K.T.me.at) K.sync();
}
function drawSettings() {
  const el = setEl; if (!el || !el.isConnected) return;
  const s = K.linked()[0], had = el.contains(document.activeElement) && document.activeElement.id;
  if (!s) { el.innerHTML = '<p class="small muted">' + tx("Trakt can't be reached right now.") + "</p>"; return; }
  const t = K.T[s.k], n = t.at ? K.toSend(s).length : 0, w = K.waiting();
  el.innerHTML = '<p class="small muted">' + tx("Films you check off here go to Trakt, and films in Trakt show up here.") + '</p><p class="small" role="status">' + esc(msg || (t.at ? tx("{n} seen, {w} on the watchlist", {n: t.watched.length, w: t.wl.length}) + (w ? " · " + tx("{n} waiting", {n: w}) : "") : tx("Loading…"))) + "</p>" +
    '<div class="row2"><button class="btn" type="button" id="f-tSync"' + (working ? " disabled" : "") + ">" + tx("Refresh films") + "</button>" + (n ? '<button class="btn" type="button" id="f-tSend"' + (working ? " disabled" : "") + ">" + esc(working ? tx("Sending…") : sure ? tx("Tap again to send") : tx(n === 1 ? "Send 1 film to Trakt" : "Send {n} films to Trakt", {n})) + "</button>" : "") + "</div>" +
    (n ? '<p class="small muted">' + tx("Everything you scored or marked as seen here. Films without a known date get today's date.") + "</p>" : "") +
    '<label class="toggle"><input type="checkbox" id="f-sAuto"' + (ST.auto ? " checked" : "") + "> " + tx("From now on, send these to Trakt by itself") + "</label>";
  el.querySelector("#f-tSync").onclick = () => work(async () => { const e = await K.sync(); if (e) throw e; }, () => tx("Up to date."));
  const b = el.querySelector("#f-tSend"); if (b) b.onclick = () => {
    if (!sure) { sure = true; clearTimeout(sureT); sureT = setTimeout(() => { sure = null; drawSettings(); }, 5000); return drawSettings(); }
    clearTimeout(sureT); sure = null; work(() => K.sendSeen(s.k), x => tx(x === 1 ? "1 film sent to Trakt." : "{n} films sent to Trakt.", {n: x || 0})); };
  el.querySelector("#f-sAuto").onchange = e => { ST.auto = e.target.checked; saveST(); };
  if (had) { const x = document.getElementById(had); if (x) x.focus({preventScroll: true}); }
}
async function work(f, ok) { if (working) return; working = true; msg = ""; drawSettings(); try { msg = ok(await f()); } catch (e) { console.warn(e); msg = /network|offline|Failed to fetch|timed? ?out|Load failed/i.test(String(e && e.message)) ? tx("No connection. Check your internet and try again.") : e.message; } working = false; drawSettings(); }

/* ---------- events ---------- */
const onClick = e => {
  const b = e.target.closest("button"); if (!b) { if (e.target.classList.contains("sheet")) closeDlg(e.target.id); return; }
  const d = b.dataset, id = +(d.film || d.wl || d.done || d.pick || d.open || d.unmatch || d.unhide || d.id || 0);
  if (d.close) return closeDlg(d.close);
  if (b.id === "f-fBtn") { UI.fOpen = !UI.fOpen; return filters(); }
  if (b.id === "f-swBtn") return swOpen();
  if (b.id === "f-tMore") { UI.sel = null; UI.page++; return tonight(); }
  if (b.id === "f-rateMore") { UI.rateN += 30; return us(); }
  if (b.id === "f-recMore") { UI.recN += 12; return recs(); }
  if (b.id === "f-findMore") { if (UI.fm === "wl" && !UI.find.q) { UI.wlN += 30; return find(); } return loadFind(); }
  if (b.id === "f-quickBtn") return quick(HHseat());
  if (d.quick) return quick(d.quick);
  if (d.refresh) return reload(true);
  if (d.rp) { const v = +d.v, cur = rate(d.rp, id), t = K.db.ticks.get(String(id)); if (v < 0 && t && t[d.rp]) K.setSeen([d.rp], id, false); if (v >= 0) buzz(); if (cur === v && !$("#f-finSheet").hidden) return; K.setRate(d.rp, id, cur === v ? null : v); if (cur === v && v >= 0) K.setSeen([d.rp], id, true); K.cancelHistory(id); autoSend(id);
    if (!$("#f-finSheet").hidden) drawFin(); if (!$("#f-actSheet").hidden) drawFilm(); refocus('[data-rp="' + d.rp + '"][data-id="' + id + '"][data-v="' + v + '"]'); return; }
  if (d.film) return openFilm(id);
  if (d.wl) { const on = !K.onWl(id); K.setWl(id, on); toast(on ? tx("On the watchlist") : tx("Removed from the watchlist")); if (!$("#f-actSheet").hidden) drawFilm(); refocus('[data-wl="' + id + '"]'); return; }
  if (d.done) return done(id, d.who);
  if (d.pick) return pick(id);
  if (d.unmatch) { K.setVote(lone() ? lone() + "*" : HHseat(), id, 0); return; }
  if (d.unhide) { K.unhide(id); return toast(tx("This film can come by again")); }
  if (d.open) { UI.open.has(id) ? UI.open.delete(id) : UI.open.add(id); return us(), refocus('[data-open="' + id + '"]'); }
  if (d.sinfo) return toast(tx("Expected: the score each of you will probably give, from 0 (didn't like) to 4 (loved it). TMDB ★: the average of all TMDB users, out of 10."));
  if (d.act) {
    const i = actId;
    if (d.act === "pick") { closeDlg("f-actSheet"); if (openDialog()) return; return pick(i); }
    if (d.act === "done") return done(i, ALL);
    if (d.act === "done1") return done(i, lone() || ALL);
    if (d.act === "seen") { K.setSeen([d.ap], i, true); autoSend(i); drawFilm(); return refocus('[data-rp="' + d.ap + '"]'); }
    if (d.act === "hide") { K.hide(P2, i); closeDlg("f-actSheet"); return toast(tx("You won't see this film again"), {l: tx("Undo"), f: () => K.unhide(i)}); }
    if (d.act === "unhide") { K.unhide(i); return drawFilm(); }
  }
  if (d.swp) { if (SW.busy) return; SW.me = d.swp; K.setMe(SW.me); swNew(); return refocus("#f-swBtns button"); }
  if (d.swv) return swVote(+d.swv);
  if (d.swany) { const m = K.matches(SW.lone).slice(0, 6); return m.length ? pick(m[Math.floor(Math.random() * m.length)]) : undefined; }
  if (d.swmore) { if ((SOLO || SW.lone) && SW.ids[SW.i]) { SW.yes = 0; swDraw(); } else swNew(); return refocus("#f-swBtns button"); }
  if (d.swseen) { const i = SW.ids[SW.i]; if (!i || SW.busy) return; const me = SW.me, key = SW.key, had = K.db.ticks.get(String(i)); K.setSeen([me], i, true); K.setVote(key, i, 0); autoSend(i); toast(tx("You can score it later under Us"), {l: tx("Undo"), f: () => { if (had) K.put("ticks", i, {...had}); else K.del("ticks", i); K.dropVote(key, i); K.cancelHistory(i); }}); return swAway(0, tx("Seen it")); }
  if (d.swhide) { const i = SW.ids[SW.i]; if (!i || SW.busy) return; const me = SW.me; K.hide([me], i); toast(tx("You won't see this film again"), {l: tx("Undo"), f: () => K.unhide(i)}); return swAway(0, tx("Never")); }
  if (d.qp) { if (d.qp !== QR.me || !QR.ids) { QR.me = d.qp; quickLoad(); } return; }
  if (d.qv) return quickSet(+d.qv);
  if (d.qback) { if (QR.i) QR.i--; return quickDraw(), refocus("#f-qBtns button"); }
  if (d.qscores) { closeDlg("f-qr"); UI.filter = "all"; UI.q = ""; UI.rateN = 30; $("#f-q").value = ""; goTab("rate"); us(); $("#f-rFilter").scrollIntoView({block: "start"}); scrollBy(0, -90); return; }
  if (d.qmore) return quickLoad();
  if (d.qok) { ST.told = {...ST.told, [QR.me]: true}; saveST(); quickDraw(); return refocus("#f-qBtns button"); }
  if (d.fm) { UI.fm = d.fm; UI.find.q = ""; $("#f-findQ").value = ""; return loadFind(true); }
  if (d.fclear) { UI.find.q = ""; $("#f-findQ").value = ""; loadFind(true); return $("#f-findQ").focus(); }
  if (d.fretry) return loadFind(true);
  if (d.f) { UI.filter = d.f; UI.rateN = 30; return us(); }
  if (d.p) { if (b.closest("#f-tWho")) { A.eve.setWho(d.p); ST.tWho = d.p; UI.page = 0; UI.sel = null; } else { ST.rWho = d.p; UI.recN = 12; } saveST(); return draw(); }
  if (d.svcmore) { UI.svcAll = !UI.svcAll; return filters(); }
  if (d.mood) { ST.mood = d.mood; UI.page = 0; UI.sel = null; saveST(); K.more(ST.tWho, null, K.LOW, true).catch(er => { console.warn(er); toast(tx("Can't load films right now. Check your connection and try again.")); }); draw(); return refocus('[data-mood="' + d.mood + '"]'); }
  if (d.mon) { UI.mon = d.mon; stats(); return refocus('[data-mon="' + d.mon + '"]'); }
  if (d.time || d.where || d.since) { if (d.time) ST.time = d.time; if (d.where) ST.where = d.where; if (d.since) ST.since = +d.since; UI.page = 0; UI.sel = null; saveST(); draw(); if (d.since) reload(); return; }
  if (d.svc) { K.toggleService(d.svc); UI.sel = null; draw(); clearTimeout(svcT); svcT = setTimeout(() => reload(), 2500); return; }
};
let svcT = null;
const refocus = s => { const el = (openDialog() ? $("#" + openDialog()) : ROOT).querySelector(s) || $(s); if (el) el.focus({preventScroll: true}); };
function pick(id) { UI.sel = id; for (const x of [...stack].reverse()) closeDlg(x.id); if (UI.tab !== "tonight") goTab("tonight"); else tonight(); $("#f-heroWrap").scrollIntoView({block: "center"}); const h = $("#f-heroWrap .btn"); if (h) h.focus({preventScroll: true}); if (K.isStale(id)) K.fetchFilm(id).then(drawSoon).catch(() => {}); }
const onSubmit = e => { e.preventDefault();
  if (e.target.id === "f-findForm") { const q = $("#f-findQ").value.trim(); if (!q) return $("#f-findQ").focus(); $("#f-findQ").blur(); UI.find.q = q; loadFind(true); } };
const onInput = e => { if (e.target.id === "f-q") { UI.q = e.target.value; UI.rateN = 30; us(); } };
const onChange = e => { const t = e.target;
  if (t.id === "f-fSeen") { ST.withSeen = t.checked; saveST(); UI.page = 0; tonight(); refocus("#f-fSeen"); }
  if (t.id === "f-recMine") { ST.onlyMine = t.checked; saveST(); recs(); } };
// the shows listen on the whole page and use the same data- names: what happens inside films stays here
for (const box of [ROOT, DLGS]) for (const [ev, f] of [["click", onClick], ["submit", onSubmit], ["input", onInput], ["change", onChange]]) box.addEventListener(ev, e => { e.stopPropagation(); f(e); });
const back = () => { const d = openDialog(); if (!d) return false; closeDlg(d); return true; };
document.addEventListener("keydown", e => { const d = openDialog(); if (!d) return; if (e.key === "Escape") return void back();
  if (e.target.matches && e.target.matches("input,select,textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (d === "f-sw") { if (e.key === "ArrowRight") swVote(1); if (e.key === "ArrowLeft") swVote(0); }
  if (d === "f-qr" && /^[0-4]$/.test(e.key)) { const b = $('#f-qBtns [data-qv="' + e.key + '"]'); if (b) b.click(); } });

/* ---------- start: only when films are opened for the first time (or something still has to go to Trakt) ---------- */
let busy = null, up = null, ready = false, preview = false; // preview: the last known state, not yet to tap on
function reload(force) { if (force || K.poolOld()) K.refresh().then(() => { draw(); if (K.poolOld()) reload(); }).catch(e => { console.warn(e); drawSoon(); if (visible() && (!K.pool.ids.length || force)) toast(tx("Can't load films right now. Check your connection and try again.")); }); }
K.setHooks({
  toast: t => toast(esc(t)),
  progress: p => { busy = p; $("#f-busyBar").hidden = p === null || K.pool.ids.length > 0; $("#f-busyPct").style.width = Math.max(4, Math.round((p || 0) * 100)) + "%"; },
  changed: c => { if (!ready) return; drawSoon(); if (c === "trakt" || c === "ticks" || c === "ratings") drawSettings();
    if (openDialog() === "f-actSheet" && (c === "films" || c === "watch" || c === "rec")) drawFilm();
    if (openDialog() === "f-qr" && c === "films" && QR.ids) quickDraw(); },
});
function start() {
  if (up) return up;
  I18N.translateStatic(ROOT); I18N.translateStatic(DLGS); ROOT.dataset.txdone = DLGS.dataset.txdone = "1"; // from here on there are film titles in it
  $("#f-heroWrap").innerHTML = '<div class="empty-card" role="status">' + tx("Loading…") + "</div>";
  names(); filters(); drawMatches(); // the bar with names and the filters: complete from the start
  if (K.fromSnap()) { preview = true; ROOT.inert = true; draw(); }
  return up = K.init().catch(e => console.warn(e)).then(() => { ready = true; preview = false; ROOT.inert = false; wake(); draw();
    if (visible() && UI.tab === "find" && !UI.find.page) loadFind(true);
    K.fetchServices().then(drawSoon).catch(e => console.warn(e)); });
}
const wake = () => { if (!ready) return; K.sync(); if (ST.tWho !== A.eve.who()) draw(); if (visible()) reload(); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });
addEventListener("online", wake);
setInterval(() => { if (ready && visible() && openDialog() === null && UI.tab === "tonight" && document.activeElement === document.body) drawSoon(); }, 300000); // "done at" keeps up
if (K.queued()) setTimeout(start, 4000);

window.SAFilms = {wake, tab: setTab, draw, head, settings, back, busy: () => visible() || !!openDialog(), closeAll: () => { while (back()); }};
