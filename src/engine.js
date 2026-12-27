/* Two on the Couch engine: everything that talks to Trakt and TMDB, running on the phone itself.
   - link Trakt (device code), refresh the token
   - send checked-off episodes and watchlist changes to Trakt
   - refresh: watched shows, episode history, TMDB data, new candidates (related/trending/popular/watchlist)
   - daily check for new episodes, planning notifications ahead
   Runs in the app (window.SAEngine) or in Node (module.exports) with a pluggable http and storage layer.
   Keys come from window.TOTC_CONFIG (see config.example.json). */
(function (root) {
  "use strict";
  const CFG = (root && root.TOTC_CONFIG) || {};
  const CLIENT_ID = CFG.traktClientId || "";
  const TMDB_KEY = CFG.tmdbKey || "";
  const USER = "me"; // the linked Trakt account
  const UA = "Mozilla/5.0 (Linux; Android 14) TwoOnTheCouch/1.0";
  const tx = (s, v) => (root && root.tx) ? root.tx(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v) ? v[k] : m);
  const LOC = () => (root && root.I18N) ? root.I18N : {country: "US", tmdbLang: "en-US", lang: "en"};
  const minYear = () => (root && root.I18N && root.I18N.minYear) ? root.I18N.minYear() : 0;
  const PROV_MAP = {"Netflix Standard with Ads": "Netflix", "Netflix basic with Ads": "Netflix", "Amazon Prime Video": "Prime Video",
    "Amazon Prime Video with Ads": "Prime Video", "Disney Plus": "Disney+", "Apple TV Plus": "Apple TV+", "Apple TV": "Apple TV+",
    "HBO Max": "HBO Max", "Max": "HBO Max", "NPO Start": "NPO Start", "NPO Plus": "NPO Start", "Videoland": "Videoland",
    "SkyShowtime": "SkyShowtime", "Viaplay": "Viaplay", "Paramount Plus": "Paramount+", "Pathé Thuis": "Pathé Thuis"};
  // plan variants ("Paramount Plus Premium", "Peacock Premium Plus", "Amazon Prime Video Free with Ads") to the service itself
  const provBase = n => /^Paramount\s*(\+|Plus)/i.test(n) ? "Paramount+" : /^Peacock/i.test(n) ? "Peacock" : /^Amazon Prime Video/i.test(n) ? "Prime Video"
    : /^Netflix/i.test(n) ? "Netflix" : /^Disney/i.test(n) ? "Disney+" : n;
  const STREAM = ["Netflix", "Prime Video", "Amazon", "Disney+", "Apple TV", "Hulu", "Paramount+", "Peacock", "Max", "HBO Max",
    "Videoland", "SkyShowtime", "Viaplay", "NPO Start"];
  const KW_STOP = new Set(["based on novel or book", "miniseries", "duringcreditsstinger", "woman director", "tv series"]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const day = d => d.toISOString().slice(0, 10);
  const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); // the day on this phone, not in UTC
  const localDay = (add = 0) => { const n = new Date(); return ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() + add)); }; // today (+ days)
  const dayOf = at => { const d = new Date(at || NaN); return isNaN(d) ? "" : ymd(d); };

  function make(io) {
    /* io.http(method, url, headers, bodyObjOrString) -> {status, data, headers}
       io.get(key) / io.set(key, value) : storage of JSON values
       io.log(msg) : progress */
    const log = io.log || (() => {});

    /* ---------- http-helpers ---------- */
    async function trakt(path, opt = {}) {
      const headers = {"trakt-api-version": "2", "trakt-api-key": CLIENT_ID, "Content-Type": "application/json", "User-Agent": UA};
      if (opt.auth || path.startsWith("/users/me/")) { const t = await token(); headers.Authorization = "Bearer " + t.access_token; }
      for (let i = 0; i < 5; i++) {
        const r = await io.http(opt.method || "GET", "https://api.trakt.tv" + path, headers, opt.body);
        if (r.status === 429) { await sleep(((+(r.headers && (r.headers["retry-after"] || r.headers["Retry-After"]))) || 2) * 1000 + 500); continue; }
        if (r.status === 404) return {data: null, headers: r.headers || {}};
        if (r.status >= 500) { if (opt.once) break; await sleep(1500); continue; } // once: Trakt may have stored it already, so don't blindly send again
        if (r.status === 401 && headers.Authorization) { const e = new Error(tx("Please link Trakt again")); e.code = "relogin"; e.status = 401; throw e; }
        if (r.status >= 400) { const e = new Error(tx("Trakt error {code}", {code: r.status})); e.status = r.status; throw e; }
        return {data: r.data, headers: r.headers || {}};
      }
      throw new Error(tx("Can't reach Trakt"));
    }
    const hdr = (h, k) => h ? (h[k] || h[k.toLowerCase()] || h[k.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase())]) : null;
    async function traktPages(path, limit) {
      let page = 1, out = [];
      for (;;) {
        const sep = path.includes("?") ? "&" : "?";
        const {data, headers} = await trakt(`${path}${sep}page=${page}&limit=${limit}`);
        out = out.concat(data || []);
        const pc = +(hdr(headers, "X-Pagination-Page-Count") || 1);
        if (page >= pc || !(data || []).length) break;
        page++;
      }
      return out;
    }
    async function tmdb(path) {
      const url = CFG.tmdbProxy ? CFG.tmdbProxy + path  // web version: the server adds the key
        : `https://api.themoviedb.org/3${path}${path.includes("?") ? "&" : "?"}api_key=${TMDB_KEY}`;
      for (let i = 0; i < 3; i++) {
        try {
          const r = await io.http("GET", url, {"User-Agent": UA}, null);
          if (r.status === 404) return null;
          if (r.status === 429) { await sleep(2000); continue; }
          if (r.status >= 400) { await sleep(1000); continue; }
          return r.data;
        } catch (e) { await sleep(1500); }
      }
      return null;
    }

    /* ---------- Trakt-koppeling ---------- */
    async function deviceCode() {
      const r = await io.http("POST", "https://auth.trakt.tv/oauth/device/code", {"Content-Type": "application/json", "User-Agent": UA}, {client_id: CLIENT_ID});
      if (r.status >= 400) throw new Error(tx("Trakt error {code}", {code: r.status}));
      return r.data; // {device_code, user_code, verification_url, expires_in, interval}
    }
    async function pollDevice(dc, onTick) {
      const until = Date.now() + (dc.expires_in || 600) * 1000;
      while (Date.now() < until) {
        await sleep((dc.interval || 5) * 1000);
        let r;
        try {
          r = await io.http("POST", "https://auth.trakt.tv/oauth/device/token", {"Content-Type": "application/json", "User-Agent": UA},
            {code: dc.device_code, client_id: CLIENT_ID});
        } catch (e) { continue; } // offline or blocked while the app sits in the background: keep waiting
        if (!r) continue;
        if (r.status === 200 && r.data && r.data.access_token) { const t = {...r.data, obtained_at: Math.floor(Date.now() / 1000)}; await io.set("totc.token", t); return t; }
        if (r.status === 400 || r.status === 429) { onTick && onTick(); continue; } // not approved yet / polling too fast
        if (r.status === 404 || r.status === 409 || r.status === 410 || r.status === 418) throw new Error({404: tx("Invalid code"), 409: tx("Code already used"), 410: tx("Code expired"), 418: tx("Denied")}[r.status]);
      }
      throw new Error(tx("Code expired"));
    }
    let refreshing = null; // one refresh at a time: Trakt accepts a refresh token only once
    async function token() {
      let t = await io.get("totc.token");
      if (!t) { const e = new Error(tx("Not linked to Trakt")); e.code = "no_token"; throw e; }
      const created0 = t.created_at || t.obtained_at || 0;
      const left = created0 + (t.expires_in || 0) - Date.now() / 1000;
      if (left > 6 * 3600) return t;
      if (!refreshing) refreshing = refreshToken(t).finally(() => { refreshing = null; });
      try { return await refreshing; }
      catch (e) { if (e.code !== "relogin" && left > 60) return t; throw e; } // Trakt unreachable or busy: the old token still works for now
    }
    async function refreshToken(t) {
      const r = await io.http("POST", "https://auth.trakt.tv/oauth/token", {"Content-Type": "application/json", "User-Agent": UA},
        {grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: CLIENT_ID, redirect_uri: "urn:ietf:wg:oauth:2.0:oob"});
      // 400/401: Trakt refuses this link. Anything else (busy, down, a hotel wifi page) passes: no code or status, so check-offs keep waiting
      if (r.status !== 400 && r.status !== 401 && !(r.data && r.data.access_token)) throw new Error(tx("Can't reach Trakt"));
      if (r.status >= 400) { const e = new Error(tx("Please link Trakt again")); e.code = "relogin"; throw e; }
      t = {...r.data, refresh_token: r.data.refresh_token || t.refresh_token, obtained_at: Math.floor(Date.now() / 1000)};
      await io.set("totc.token", t);
      return t;
    }
    async function linked() { return !!(await io.get("totc.token")); }
    async function whoami() { const {data} = await trakt("/users/settings", {auth: true}); return (data && data.user && data.user.ids && data.user.ids.slug) || null; }
    async function unlink() { // forget the token and this account's cached history, so a next account starts clean
      await io.set("totc.token", null); await io.set("totc.hist", null); await io.set("totc.histAt", null); await io.set("totc.mon", null); }

    /* ---------- check-offs + watchlist to Trakt ---------- */
    /* check-offs handed to Trakt, kept on this phone: when the app closes or reloads before the answer, Trakt may have them already.
       {id: moment of sending}; 0 = sending has ended. Older ones are looked up anyway (see push), so a day is long enough. */
    const HOT = 20000; // sent less than 20 s ago and no answer: Trakt may still be working on it, so looking it up says nothing yet
    async function markTried(ids, at) {
      const old = (await io.get("totc.tried")) || {}, now = Date.now(), m = {};
      for (const [k, v] of Object.entries(old)) if (now - (v.t || 0) < 864e5) m[k] = v;
      for (const id of ids) m[id] = {t: now, at};
      await io.set("totc.tried", m);
    }
    /* which of these check-offs are already in the Trakt history (same episode, same moment)? */
    async function alreadySent(ticks) {
      const at = ticks.map(t => t.at), iso = ms => encodeURIComponent(new Date(ms).toISOString());
      const H = await traktPages(`/users/${USER}/history/episodes?nocache=${Date.now()}&start_at=${iso(Math.min(...at) - 2000)}&end_at=${iso(Math.max(...at) + 2000)}`, 250);
      const seen = {};
      for (const x of H) if (x.episode && x.show) { const k = `${x.show.ids.trakt}:${x.episode.season}:${x.episode.number}`; (seen[k] = seen[k] || []).push(Date.parse(x.watched_at)); }
      return new Set(ticks.filter(t => (seen[`${t.sid}:${t.s}:${t.e}`] || []).some(ms => Math.abs(ms - t.at) <= 2000)).map(t => t.id));
    }
    async function push(ticks, watch) {
      const out = {done: [], failed: {}, wdone: [], wfailed: {}};
      for (const op of ["add", "remove"]) {
        const sel = (watch || []).filter(w => w.op === op);
        if (!sel.length) continue;
        try {
          const {data} = await trakt(op === "add" ? "/sync/watchlist" : "/sync/watchlist/remove", {method: "POST", auth: true,
            body: {shows: sel.map(w => ({ids: {trakt: +w.sid}}))}});
          const bad = new Set(((data && data.not_found && data.not_found.shows) || []).map(s => s.ids && s.ids.trakt));
          for (const w of sel) bad.has(+w.sid) ? out.wfailed[w.id] = tx("show not found on Trakt") : out.wdone.push(w.id);
        } catch (e) { if (e.code === "relogin" || e.code === "no_token") throw e; if (!e.status) { out.offline = true; continue; } for (const w of sel) out.wfailed[w.id] = e.status === 420 ? tx("your Trakt watchlist is full") : e.message; }
      }
      // sent before without an answer, or waiting for a while (maybe the partner's phone sent it): look first, so nothing ends up in Trakt twice
      const tried = ((ticks || []).length && (await io.get("totc.tried"))) || {};
      const hot = (ticks || []).filter(t => tried[t.id] && tried[t.id].at && Math.abs(Date.now() - tried[t.id].at) < HOT);
      if (hot.length) { out.later = HOT; ticks = ticks.filter(t => !hot.includes(t)); }
      const doubt = (ticks || []).filter(t => tried[t.id] || Date.now() - t.at > 30000);
      if (doubt.length) {
        try { const there = await alreadySent(doubt); out.done.push(...there); ticks = ticks.filter(t => !there.has(t.id)); }
        catch (e) { if (e.code === "relogin" || e.code === "no_token") throw e; if (!e.status) { out.offline = true; ticks = ticks.filter(t => !doubt.includes(t)); } }
      }
      if (ticks && ticks.length) {
        const shows = {};
        for (const t of ticks) {
          const s = (shows[t.sid] = shows[t.sid] || {});
          (s[t.s] = s[t.s] || []).push({number: +t.e, watched_at: new Date(t.at).toISOString()});
        }
        const body = {shows: Object.entries(shows).map(([sid, ss]) => ({ids: {trakt: +sid}, seasons: Object.entries(ss).map(([n, eps]) => ({number: +n, episodes: eps}))}))};
        const ids = ticks.map(t => t.id);
        await markTried(ids, Date.now());
        try {
          const {data} = await trakt("/sync/history", {method: "POST", auth: true, body, once: true});
          const bad = new Set(((data && data.not_found && data.not_found.shows) || []).filter(s => !(s.seasons || []).length).map(s => s.ids && s.ids.trakt));
          // fewer episodes added than sent: look which ones are really there, so a missing one isn't called sent
          const added = data && data.added && data.added.episodes; let there = null;
          if (typeof added === "number" && added < ticks.filter(t => !bad.has(+t.sid)).length) { try { there = await alreadySent(ticks); } catch (e) { console.warn("check", e); } }
          for (const t of ticks) {
            if (bad.has(+t.sid)) out.failed[t.id] = tx("show not found on Trakt");
            else if (there && !there.has(t.id)) out.failed[t.id] = tx("episode not found on Trakt");
            else out.done.push(t.id);
          }
        } catch (e) { if (e.code === "relogin" || e.code === "no_token") throw e;
          if (!e.status) out.offline = true; // no connection or Trakt down: keep them waiting, the next sync tries again
          else for (const t of ticks) out.failed[t.id] = e.message; }
        finally { await markTried(ids, 0); }
      }
      return out;
    }

    /* ---------- verversen ---------- */
    const stat = s => (s || "e")[0];
    function wrow(x) {
      const s = x.show;
      return [s.ids.trakt, s.ids.slug, s.title, s.year, (s.genres || []).join("|"), s.network || "", s.country || "",
        Math.round((s.rating || 0) * 10) / 10, s.votes || 0, stat(s.status), s.aired_episodes || 0, x.plays || 0, dayOf(x.last_watched_at)];
    }
    function candFrom(y, links) {
      return {id: y.ids.trakt, slug: y.ids.slug, title: y.title, year: y.year, tm: y.ids.tmdb || null, genres: (y.genres || []).join("|"),
        network: y.network || "", country: y.country || "", rating: Math.round((y.rating || 0) * 10) / 10, votes: y.votes || 0,
        status: stat(y.status), eps: y.aired_episodes || 0, overview: (y.overview || "").slice(0, 300), links};
    }
    function normProv(lst) {
      const out = [];
      for (const p of lst || []) {
        let n = p.provider_name || "";
        if (/channel|mx player|with ads$|free with ads/i.test(n) && !PROV_MAP[n]) continue;
        n = PROV_MAP[n] || provBase(n);
        if (!out.includes(n)) out.push(n);
      }
      return out;
    }
    function pickTrailer(vs) {
      let best = null, bs = -1;
      for (const v of vs || []) {
        if (v.site !== "YouTube" || !v.key) continue;
        let sc = {Trailer: 4, Teaser: 2}[v.type] || 0;
        if (!sc) continue;
        sc += v.official ? 2 : 0; sc += v.iso_639_1 === "en" ? 1 : 0;
        if (sc > bs) { best = v.key; bs = sc; }
      }
      return best;
    }
    const flat = c => (c && ((c.flatrate || []).concat(c.free || [], c.ads || []))) || [];
    /* one TMDB call per show: services, runtime, keywords, creators, seasons, trailer, localized text, poster */
    async function enrichOne(e) {
      const L = LOC();
      const t = await tmdb(`/tv/${e.tm}?language=${L.tmdbLang}&append_to_response=watch/providers,keywords,videos&include_video_language=en,${L.lang},null`);
      if (!t) return null;
      const all = (t["watch/providers"] || {}).results || {};
      if (L.country === "ALL") {          // no specific country: services from the big markets, most widely available first
        const cnt = {};
        for (const cc of L.anyCountries || ["US", "GB", "NL"]) for (const p of normProv(flat(all[cc]))) (cnt[p] = cnt[p] || []).push(cc);
        for (const k of Object.keys(cnt)) if (!STREAM.some(x => k.startsWith(x)) && cnt[k].length < 3) delete cnt[k];   // drop small regional services
        e.pv = Object.keys(cnt).sort((a, b) => cnt[b].length - cnt[a].length); e.pvw = cnt; e.pvc = "ALL"; e.pvx = {};
      } else {
      const here = all[L.country] || {};
      e.pv = normProv(flat(here)); e.pvc = L.country; delete e.pvw;
      e.pvx = {}; for (const cc of ["US", "GB"].filter(c => c !== L.country)) { const pv = normProv(flat(all[cc])); if (pv.length) e.pvx[cc] = pv; }
      }
      const anyHere = L.country === "ALL" ? (L.anyCountries || ["US"]).map(cc => all[cc] || {}) : [all[L.country] || {}];
      e.buy = anyHere.some(h => h.buy || h.rent) ? 1 : 0;
      const rts = (t.episode_run_time || []).filter(Boolean);
      e.rt = e.trt || rts[0] || ((t.last_episode_to_air || {}).runtime) || null;
      e.kw = (((t.keywords || {}).results) || []).map(k => k.name).filter(k => !KW_STOP.has(k)).slice(0, 15);
      e.cr = (t.created_by || []).map(c => c.name).slice(0, 3);
      e.ns = t.number_of_seasons;
      e.nx = (t.next_episode_to_air || {}).air_date || null;
      { const n = t.next_episode_to_air || {}; e.nxe = e.nx ? [n.season_number || 0, n.episode_number || 0] : null; }
      e.sc = {}; for (const s of t.seasons || []) if (s.season_number) e.sc[String(s.season_number)] = s.episode_count || 0;
      const la = t.last_episode_to_air || {};
      e.la = [la.season_number || 0, la.episode_number || 0];
      e.st = t.status;
      const yt = pickTrailer(((t.videos || {}).results)); if (yt) e.yt = yt;
      if (t.poster_path) e.pp = t.poster_path;
      return t;
    }

    async function refresh(D, opt = {}) {
      /* D = current shows.json structure (changed in place and returned)
         opt.ratings = {a:{id:score}, b:{...}}  (live scores, for favourites)
         opt.full = true  -> enrich every show again (services etc.); otherwise only new + running ones */
      const progress = opt.progress || (() => {});
      const m = D.m = D.m || {};
      const summary = {newWatched: [], newCands: 0};
      // 1. gekeken series
      progress(tx("Fetching watched shows…"));
      const rows = (await traktPages(`/users/${USER}/watched/shows?extended=full&nocache=${Date.now()}`, 100)).map(wrow);
      const old = new Set(D.w.map(x => x[0]));
      const wids = new Set(rows.map(x => x[0]));
      const newW = rows.filter(x => !old.has(x[0]));
      summary.newWatched = newW.map(x => x[2]);
      D.w = rows;
      const cidx = new Map(D.c.filter(c => !wids.has(c[0])).map(c => [c[0], c]));
      // 2. candidates: related to newly watched + to favourites, watchlist, trending, popular
      progress(tx("Looking for new recommendations…"));
      const rel = {}; const pend = new Map();
      const addPend = (y, link) => {
        const id = y.ids.trakt; if (wids.has(id)) return;
        if (cidx.has(id)) { if (link) { const c = cidx.get(id); if (!c[12].split(",").includes(link)) c[12] = (c[12] + "," + link).replace(/^,/, ""); } return; }
        const p = pend.get(id) || candFrom(y, []); if (link) p.links.push(link); pend.set(id, p);
      };
      const relFor = newW.slice().sort((a, b) => (b[12] || "").localeCompare(a[12] || "")).slice(0, 40); // most recent first, max 40
      for (const x of relFor) {
        const {data} = await trakt(`/shows/${x[0]}/related?extended=full&limit=15`);
        rel[x[0]] = []; (data || []).forEach((y, i) => { rel[x[0]].push([y.ids.trakt, i]); addPend(y, `${x[0]}:${i}`); });
      }
      const R = opt.ratings || {};
      const fav = rows.filter(x => Math.max((R.a || {})[x[0]] ?? -1, (R.b || {})[x[0]] ?? -1) >= 3).map(x => x[0]);
      const rx = new Set(D.rx || []);
      for (const sid of fav) {
        if (rx.has(sid)) continue;
        const {data} = await trakt(`/shows/${sid}/related?extended=full&limit=30`);
        rx.add(sid); rel[sid] = rel[sid] || [];
        (data || []).forEach((y, i) => { rel[sid].push([y.ids.trakt, i]); addPend(y, `${sid}:${i}`); });
      }
      D.rx = [...rx].sort((a, b) => a - b);
      const wl = await traktPages(`/users/${USER}/watchlist/shows?extended=full&nocache=${Date.now()}`, 250); // Trakt gives at most 250 at a time
      const wlIds = new Set(wl.map(x => x.show.ids.trakt));
      let must = [];
      for (const x of wl) { const y = x.show; if (!wids.has(y.ids.trakt) && !cidx.has(y.ids.trakt) && !pend.has(y.ids.trakt)) must.push(candFrom(y, [])); }
      // a very long watchlist (Trakt VIP) comes in over a few refreshes, up to 1000 shows: each one is looked up at TMDB and kept on the phone
      must = must.slice(0, Math.min(250, Math.max(0, 1000 - [...cidx.keys()].filter(id => wlIds.has(id)).length)));
      for (const path of ["/shows/trending?extended=full&limit=60", "/shows/popular?extended=full&limit=60"]) {
        const {data} = await trakt(path);
        for (let y of data || []) { y = y.show || y; if ((y.votes || 0) >= 1500 && !pend.has(y.ids.trakt)) addPend(y, null); }
      }
      const ok = [...pend.values()].filter(p => (p.year || 0) >= minYear() && p.overview && (p.links.length ? p.votes >= 400 : p.votes >= 1500));
      const linked = ok.filter(p => p.links.length).sort((a, b) => b.links.length - a.links.length || b.votes - a.votes);
      const loose = ok.filter(p => !p.links.length).sort((a, b) => b.votes - a.votes);
      const MAX = 60, nl = Math.max(0, MAX - Math.min(loose.length, MAX / 4));
      let take = linked.slice(0, nl); take = take.concat(loose.slice(0, MAX - take.length)); take = must.concat(take);
      // 3. enrich new candidates (TMDB, in the app's language)
      let i = 0;
      for (const p of take) {
        progress(tx("Fetching new shows… {i}/{n}", {i: ++i, n: take.length}));
        const e = m[String(p.id)] = m[String(p.id)] || {};
        e.tm = p.tm; e.trt = null;
        let txt = p.overview;
        if (p.tm) { const t = await enrichOne(e); if (t && t.overview) txt = t.overview; }
        txt = shorten(txt);
        cidx.set(p.id, [p.id, p.slug, p.title, p.year, p.genres, p.network, p.country, p.rating, p.votes, p.status, p.eps, txt, p.links.join(","), 0, 0]);
        summary.newCands++;
      }
      // watchlist-vlag en verwijzingen tussen gekeken series
      for (const c of cidx.values()) c[14] = wlIds.has(c[0]) ? 1 : 0;
      D.c = [...cidx.values()];
      const rw = D.rw = D.rw || {};
      for (const k in rel) { const links = rel[k].filter(([y]) => wids.has(y) && y !== +k).map(([y, i]) => `${y}:${i}`); if (links.length) rw[k] = links.join(","); }
      // 4. episode history: always everything. Asking only for what's new misses episodes added with an earlier date
      //    (Netflix import, check-offs sent later) and episodes removed on Trakt.
      progress(tx("Updating watch history…"));
      const oldHist = (await io.get("totc.hist")) || {}, hist = {};
      const histMs = Date.now(); // check-offs sent after this moment are not in H yet
      const H = await traktPages(`/users/${USER}/history/episodes?nocache=${histMs}`, 250);
      if (!H.length && rows.length && Object.keys(oldHist).length) throw new Error(tx("Can't reach Trakt")); // watched shows but no history at all: don't wipe the progress
      for (const x of H) {
        const sid = x.show.ids.trakt, e = x.episode; if (!e || !e.season) continue;
        const a = hist[sid] = hist[sid] || {eps: [], far: [0, 0], at: ""};
        const key = e.season + ":" + e.number;
        if (!a.eps.includes(key)) a.eps.push(key);
        if (e.season > a.far[0] || (e.season === a.far[0] && e.number > a.far[1])) a.far = [e.season, e.number];
        if ((x.watched_at || "") > a.at) a.at = x.watched_at;
      }
      const touched = new Set(Object.keys(hist).map(Number).filter(sid => { const a = hist[sid], b = oldHist[sid]; return !b || b.at !== a.at || b.eps.length !== a.eps.length; }));
      await io.set("totc.hist", hist); await io.set("totc.histAt", null); await io.set("totc.mon", null); // the last two: left over from older versions
      // watch time per month: {"YYYY-MM": {sid: episodes}}
      const mon = {m: {}}, seenIds = new Set(); // ids: a play can show up on two pages when something is added in between
      for (const x of H) {
        if (!x.episode || !x.episode.season || !x.watched_at || seenIds.has(x.id)) continue;
        seenIds.add(x.id);
        const k = x.watched_at.slice(0, 7), sid = String(x.show.ids.trakt);
        const b = mon.m[k] = mon.m[k] || {}; b[sid] = (b[sid] || 0) + 1;
      }
      D.mon = mon.m;
      // 5. TMDB for watched shows: seasons/last episode (running or newly watched), everything on a full refresh
      // watchlist shows that are still running: refreshed too, so premiere dates and services stay current (max 80)
      const wlRun = D.c.filter(c => c[14] === 1 && !take.some(p => p.id === c[0]) && !["Ended", "Canceled"].includes((m[String(c[0])] || {}).st)).map(c => c[0]).slice(0, 80);
      const wlSet = new Set(wlRun);
      const ids = rows.map(x => x[0]).concat(opt.full ? D.c.map(c => c[0]) : wlRun);
      const needTm = [];
      for (const id of ids) { const e = m[String(id)] = m[String(id)] || {}; if (!("tm" in e)) needTm.push(id); }
      for (const id of needTm) {
        const {data} = await trakt(`/shows/${id}?extended=full`);
        const e = m[String(id)]; e.tm = data && data.ids ? data.ids.tmdb : null; e.trt = data ? data.runtime : null;
      }
      const todo = ids.filter(id => {
        const e = m[String(id)]; if (!e.tm) return false;
        if (opt.full) return true;
        const isW = wids.has(id); if (!isW) return wlSet.has(id);
        return !e.sc || e.st !== "Ended" || touched.has(id);
      });
      i = 0;
      const crow = new Map((D.c || []).map(c => [c[0], c]));
      for (const id of todo) { progress(tx("Updating shows… {i}/{n}", {i: ++i, n: todo.length}));
        const t = await enrichOne(m[String(id)]);
        if (t && t.overview && crow.has(id)) crow.get(id)[11] = shorten(t.overview); }   // descriptions follow the app language
      // 6. kijkstand
      const ep = {};
      for (const x of rows) {
        const sid = x[0], a = hist[sid]; if (!a) continue;
        const e = m[String(sid)] || {};
        ep[String(sid)] = [a.eps.length, a.far[0], a.far[1], epsLeft(e, a.far), dayOf(a.at)];
      }
      D.ep = ep; D.epAt = day(new Date()); D.epAtMs = histMs;
      D.gen = day(new Date()); if (opt.full) D.mAt = day(new Date());
      return summary;
    }
    function epsLeft(e, far) {
      const sc = e.sc || {}, la = e.la || [0, 0], [S, E] = far;
      if (!(la[0] > S || (la[0] === S && la[1] > E))) return 0;
      if (la[0] === S) return la[1] - E;
      let n = Math.max(0, (sc[S] || E) - E); for (let k = S + 1; k < la[0]; k++) n += sc[k] || 0; return n + la[1];
    }
    function shorten(t) {
      t = (t || "").replace(/\s+/g, " ").trim(); if (t.length <= 220) return t;
      const cut = t.slice(0, 220); const p = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
      return p > 80 ? cut.slice(0, p + 1) : cut.replace(/\s+\S*$/, "") + "…";
    }

    /* ---------- plan ahead: upcoming episodes of followed shows ----------
       Returns per day which episodes become available, so the app can schedule a notification ahead
       (Android alarm; works with the app closed). Streaming service: on the day itself,
       otherwise (US network): the day after. */
    async function planUpcoming(D, days = 35) {
      const m = D.m || {}, ep = D.ep || {};
      const now = new Date(), td = localDay(), end = localDay(days);
      const plan = {};
      for (const w of D.w) {
        const sid = w[0], e = m[String(sid)] || {}, x = ep[String(sid)];
        if (!e.tm || !x) continue;
        if (e.st === "Ended" || e.st === "Canceled" || w[9] === "e" || w[9] === "c") continue;
        if (!x[4] || (now - new Date(x[4])) / 864e5 > 400) continue;
        if (x[3] > 3) continue;
        const t = await tmdb(`/tv/${e.tm}`); if (!t) continue;
        const nx = t.next_episode_to_air; if (!nx || !nx.air_date || nx.air_date > end) continue;
        const net = w[5] || ""; const stream = STREAM.some(s => net.includes(s));
        const seasons = [nx.season_number];
        const eps = [];
        for (const S of seasons) {
          const sd = await tmdb(`/tv/${e.tm}/season/${S}`);
          for (const q of (sd && sd.episodes) || []) if (q.air_date) eps.push({S, E: q.episode_number, d: q.air_date});
          if (!sd) eps.push({S: nx.season_number, E: nx.episode_number, d: nx.air_date});
        }
        for (const q of eps) {
          if (q.S < x[1] || (q.S === x[1] && q.E <= x[2])) continue;
          const fire = stream ? q.d : day(new Date(new Date(q.d + "T12:00:00Z").getTime() + 864e5));
          if (fire < td || fire > end) continue;
          (plan[fire] = plan[fire] || []).push({sid, t: w[2], S: q.S, E: q.E, key: `${sid}:${q.S}:${q.E}`,
            code: "S" + String(q.S).padStart(2, "0") + "E" + String(q.E).padStart(2, "0")});
        }
      }
      // premieres of shows on the watchlist (a new show, or a new season): from the TMDB data the last refresh stored
      const wset = new Set(D.w.map(w => w[0]));
      for (const c of D.c || []) {
        const sid = c[0]; if (c[14] !== 1 || wset.has(sid)) continue;
        const e = m[String(sid)] || {};
        if (!e.nx || !e.nxe || e.nxe[1] !== 1 || e.st === "Ended" || e.st === "Canceled") continue;
        const net = c[5] || ""; const stream = STREAM.some(s => net.includes(s));
        const fire = stream ? e.nx : day(new Date(new Date(e.nx + "T12:00:00Z").getTime() + 864e5));
        if (fire < td || fire > end) continue;
        const S = e.nxe[0] || 1;
        (plan[fire] = plan[fire] || []).push({sid, t: c[2], S, E: 1, key: `${sid}:${S}:1`, prem: 1,
          code: "S" + String(S).padStart(2, "0") + "E01"});
      }
      return Object.keys(plan).sort().map(d => ({date: d, items: plan[d]}));
    }

    /* ---------- add one show right away (from Discover) ---------- */
    async function addShow(D, id) {
      if (D.w.some(x => x[0] === id)) return null;
      const old = D.c.find(c => c[0] === id); if (old) { old[14] = 1; return {row: old, meta: (D.m || {})[String(id)] || {}}; }
      const {data: y} = await trakt(`/shows/${id}?extended=full`);
      if (!y) return null;
      const p = candFrom(y, []);
      const m = D.m = D.m || {}; const e = m[String(id)] = m[String(id)] || {};
      e.tm = p.tm; e.trt = y.runtime || null;
      let txt = p.overview;
      if (p.tm) { const t = await enrichOne(e); if (t && t.overview) txt = t.overview; }
      const row = [p.id, p.slug, p.title, p.year, p.genres, p.network, p.country, p.rating, p.votes, p.status, p.eps, shorten(txt), "", 0, 1];
      D.c.push(row);
      return {row, meta: e};
    }

    /* ---------- daily check for new episodes ---------- */
    async function notifyCheck(D, old) {
      const m = D.m || {}, ep = D.ep || {};
      const today = new Date(), td = localDay(), yd = localDay(-1);
      const seen = new Set((old && old.told) || []);
      const items = {}, fresh = [];
      for (const w of D.w) {
        const sid = w[0], e = m[String(sid)] || {}, x = ep[String(sid)];
        if (!e.tm || !x) continue;
        if (e.st === "Ended" || e.st === "Canceled" || w[9] === "e" || w[9] === "c") continue;
        if (!x[4] || (today - new Date(x[4])) / 864e5 > 400) continue;
        if (x[3] > 3) continue;
        const t = await tmdb(`/tv/${e.tm}`); if (!t) continue;
        const la = t.last_episode_to_air || {}, nx = t.next_episode_to_air || {};
        const net = w[5] || ""; const stream = STREAM.some(s => net.includes(s));
        const outNow = d => d <= yd || (d === td && stream);
        let rec = {la: [la.season_number || 0, la.episode_number || 0], d: la.air_date || null, nx: nx.air_date || null};
        if (nx.air_date && outNow(nx.air_date) && nx.episode_number) rec = {la: [nx.season_number || 0, nx.episode_number], d: nx.air_date, nx: null};
        items[String(sid)] = rec;
        if (!rec.d || !(rec.d >= yd && outNow(rec.d))) continue;
        if (rec.la[0] < x[1] || (rec.la[0] === x[1] && rec.la[1] <= x[2])) continue;
        const key = `${sid}:${rec.la[0]}:${rec.la[1]}`; if (seen.has(key)) continue; seen.add(key);
        fresh.push({sid, t: w[2], code: "S" + String(rec.la[0]).padStart(2, "0") + "E" + String(rec.la[1]).padStart(2, "0"), date: rec.d});
      }
      const out = {at: Date.now(), items, told: [...seen].sort().slice(-200)};
      const pushText = fresh.length ? tx("New to watch:") + " " + fresh.slice(0, 6).map(n => n.t + " " + n.code).join(" · ") + (fresh.length > 6 ? ` (+${fresh.length - 6})` : "") : "";
      return {fresh: out, new: fresh, push: pushText};
    }

    /* 'previously on': title and description of one episode (in the app's language, else English) */
    async function recap(tm, S, E) {
      if (!tm) return null;
      const L = LOC();
      let t = await tmdb(`/tv/${tm}/season/${S}/episode/${E}?language=${L.tmdbLang}`);
      if (t && !t.overview && L.lang !== "en") { const en = await tmdb(`/tv/${tm}/season/${S}/episode/${E}?language=en-US`); if (en) { t.overview = en.overview; if (!t.name || /^(Aflevering|Episode) \d+$/.test(t.name)) t.name = en.name; } }
      return t ? {title: t.name || "", text: t.overview || "", date: t.air_date || ""} : null;
    }
    /* ---------- Netflix viewing history → Trakt ----------
       Netflix: Account → profile → Viewing activity → Download all → NetflixViewingHistory.csv (Title,Date).
       Titles look like "Show: Season 1: Episode title" (or "Seizoen 1", "Part 2", "Limited Series", "Show 4").
       Films have no season part and are skipped. We match shows on Trakt and episodes by title (Trakt + TMDB in
       your language), else by order within the season; episodes already in your Trakt history are left out. */
    function csvRows(txt) {
      const rows = []; let row = [], f = "", q = false;
      for (let i = 0; i < txt.length; i++) {
        const c = txt[i];
        if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
        if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
        else if (c === "\n" || c === "\r") { if (c === "\r" && txt[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(x => x.trim())) rows.push(row); row = []; }
        else f += c;
      }
      row.push(f); if (row.some(x => x.trim())) rows.push(row);
      return rows;
    }
    const nrm = t => String(t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
    const SEASON_RE = /^(season|seizoen|staffel|temporada|saison|stagione|sezon|series|part|deel|teil|parte|partie|volume|vol\.?|book|boek|chapter|hoofdstuk|collection)\s*(\d+)$/i;
    const LIMITED_RE = /^(limited series|limited serie|miniseries|mini series|miniserie|mini-serie|mini-series|serie limitee|miniserie limitada)$/i;
    function parseTitle(title) {
      const parts = String(title).split(": ");
      for (let k = 1; k < parts.length - 1; k++) {
        const show = parts.slice(0, k).join(": "), p = parts[k].trim(); let m;
        if ((m = SEASON_RE.exec(p))) return {show, season: +m[2], ep: parts.slice(k + 1).join(": ")};
        if (LIMITED_RE.test(nrm(p).replace(/ /g, " "))) return {show, season: 1, ep: parts.slice(k + 1).join(": ")};
        if ((m = /^(.*\D)\s*(\d{1,2})$/.exec(p)) && nrm(m[1]) === nrm(show)) return {show, season: +m[2], ep: parts.slice(k + 1).join(": ")};
      }
      return null;
    }
    function dateParser(rows) {
      const sp = rows.map(r => String(r[1] || "").trim().split(/[\/\-.]/).map(Number)).filter(a => a.length === 3);
      if (sp.some(a => a[0] > 1000)) return a => [a[0], a[1], a[2]];               // Y-M-D
      const dmy = sp.some(a => a[0] > 12) ? true : sp.some(a => a[1] > 12) ? false : (LOC().lang !== "en" || LOC().country !== "US");
      return a => { const y = a[2] < 100 ? 2000 + a[2] : a[2]; return dmy ? [y, a[1], a[0]] : [y, a[0], a[1]]; };
    }
    async function matchShow(hit, g) {
      const {data: seasons} = await trakt(`/shows/${hit.ids.trakt}/seasons?extended=episodes`);
      const bySeason = {};
      for (const se of seasons || []) if (se.number > 0) bySeason[se.number] = (se.episodes || []).map(e => ({n: e.number, t: [nrm(e.title)]}));
      const local = {}; const wanted = [...new Set(g.rows.map(r => r.season))];
      if (hit.ids.tmdb && LOC().tmdbLang && !/^en/.test(LOC().tmdbLang)) for (const sn of wanted) {
        const d = await tmdb(`/tv/${hit.ids.tmdb}/season/${sn}?language=${LOC().tmdbLang}`);
        for (const e of (d && d.episodes) || []) local[sn + ":" + e.episode_number] = nrm(e.name);
      }
      const eps = new Map(); let guessed = 0, hits = 0;
      for (const sn of wanted) {
        const list = bySeason[sn]; if (!list) continue;
        for (const e of list) if (local[sn + ":" + e.n]) e.t.push(local[sn + ":" + e.n]);
        const rs = g.rows.filter(r => r.season === sn).sort((a, b) => a.at.localeCompare(b.at));
        const titles = [...new Map(rs.map(r => [nrm(r.ep), r])).values()];
        const rest = [];
        for (const r of titles) {
          const t = nrm(r.ep); let e = list.find(x => x.t.includes(t));
          if (e) hits++;
          const m = !e && /(?:episode|aflevering|folge|episodio|capitulo|chapter|hoofdstuk)\s*(\d+)$/i.exec(r.ep);
          if (m) e = list.find(x => x.n === +m[1]);
          if (e) { if (!eps.has(sn + ":" + e.n)) eps.set(sn + ":" + e.n, {s: sn, e: e.n, at: r.at}); } else rest.push(r);
        }
        const free = list.filter(x => !eps.has(sn + ":" + x.n));
        rest.forEach((r, i) => { const e = free[i]; if (e) { eps.set(sn + ":" + e.n, {s: sn, e: e.n, at: r.at, guess: true}); guessed++; } });
      }
      return {eps, guessed, hits};
    }
    async function netflixPlan(txt, progress = () => {}) {
      const rows = csvRows(String(txt).replace(/^﻿/, ""));
      if (!rows.length) throw new Error(tx("This file is empty."));
      const head = rows[0].map(x => x.trim().toLowerCase());
      const hasHead = /^(title|titel|titre|titolo|título|tytuł)$/.test(head[0]);
      const body = hasHead ? rows.slice(1) : rows;
      // Netflix: two columns, a title and a date. Anything else (another CSV, a header we don't know) is refused.
      const dated = body.filter(r => r.length >= 2 && /^\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}$/.test(String(r[1]).trim())).length;
      if (!body.length || (!hasHead && rows[0].length >= 2 && !/\d/.test(rows[0][1])) || dated < body.length * 0.8)
        throw new Error(tx("This doesn't look like a Netflix viewing history file."));
      const ymd = dateParser(body);
      const groups = new Map(); let films = 0;
      for (const r of body) {
        const p = parseTitle(r[0]); if (!p) { films++; continue; }
        const d = ymd(String(r[1] || "").trim().split(/[\/\-.]/).map(Number));
        const at = new Date(Date.UTC(d[0], d[1] - 1, d[2], 20, 0, 0));
        if (isNaN(at)) continue;
        const key = nrm(p.show); const g = groups.get(key) || {name: p.show, rows: []}; g.rows.push({season: p.season, ep: p.ep, at: at.toISOString()}); groups.set(key, g);
      }
      const have = new Set();
      for (const x of await traktPages(`/users/${USER}/history/episodes?nocache=${Date.now()}`, 250)) if (x.episode && x.show) have.add(`${x.show.ids.trakt}:${x.episode.season}:${x.episode.number}`); // no answer: stop here, or everything would go in twice
      const shows = [], notFound = []; let n = 0, already = 0, fails = 0;
      for (const g of [...groups.values()].slice(0, 400)) {
        progress(tx("Matching {show} ({i} of {n})", {show: g.name, i: ++n, n: Math.min(groups.size, 400)}));
        let cands = [];
        try {
          const {data} = await trakt(`/search/show?query=${encodeURIComponent(g.name)}&fields=title,translations,aliases&limit=8`);
          const res = (data || []).map(x => x.show).filter(Boolean);
          cands = res.filter(x => nrm(x.title) === nrm(g.name)).slice(0, 3);
          if (!cands.length) for (const x of res.slice(0, 5)) {   // a translated or alternative title, e.g. "La casa de papel"
            const {data: al} = await trakt(`/shows/${x.ids.trakt}/aliases`).catch(() => ({data: null}));
            if ((al || []).some(z => nrm(z.title) === nrm(g.name))) { cands.push(x); break; }
          }
        } catch (e) { if (++fails >= 3 && !shows.length) throw new Error(tx("Can't reach Trakt")); }
        if (!cands.length) { notFound.push(g.name); continue; }
        let best = null;
        for (const hit of cands) {
          const r = await matchShow(hit, g);
          if (!best || r.hits > best.hits || (r.hits === best.hits && r.eps.size > best.eps.size)) best = {...r, hit};
        }
        const hit = best.hit, eps = best.eps, guessed = best.guessed;
        const all = [...eps.values()]; const fresh = all.filter(x => !have.has(`${hit.ids.trakt}:${x.s}:${x.e}`));
        already += all.length - fresh.length;
        if (all.length) shows.push({name: g.name, title: hit.title, year: hit.year, trakt: hit.ids.trakt, eps: fresh, guessed: fresh.filter(x => x.guess).length});
      }
      return {shows: shows.sort((a, b) => b.eps.length - a.eps.length), notFound, films, already,
        episodes: shows.reduce((n, s) => n + s.eps.length, 0), rows: body.length, more: Math.max(0, groups.size - 400)};
    }
    async function netflixApply(plan, progress = () => {}) {
      const items = []; for (const s of plan.shows) for (const e of s.eps) items.push([s.trakt, e]);
      let added = 0;
      for (let i = 0; i < items.length; i += 300) {
        progress(tx("Adding to Trakt… {i} of {n}", {i: Math.min(i + 300, items.length), n: items.length}));
        const by = new Map();
        for (const [id, e] of items.slice(i, i + 300)) { const sh = by.get(id) || {ids: {trakt: id}, seasons: {}}; (sh.seasons[e.s] = sh.seasons[e.s] || []).push({number: e.e, watched_at: e.at}); by.set(id, sh); }
        const shows = [...by.values()].map(x => ({ids: x.ids, seasons: Object.entries(x.seasons).map(([n, eps]) => ({number: +n, episodes: eps}))}));
        const {data} = await trakt("/sync/history", {method: "POST", auth: true, body: {shows}, once: true});
        added += (data && data.added && data.added.episodes) || 0;
        await sleep(1100);
      }
      return {added};
    }
    return {deviceCode, pollDevice, token, linked, unlink, whoami, netflixPlan, netflixApply, push, refresh, addShow, planUpcoming, notifyCheck, epsLeft, shorten, recap};
  }

  const api = {make, CLIENT_ID};
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SAEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
