/* Background task (Capacitor Background Runner): wakes up every couple of hours, and once a day after 17:00 checks
   whether a followed show has a new episode, then shows a notification. No access to the webview: the app
   hands over what it needs (shows, TMDB key, texts) through setData. */
const STREAM = ["Netflix", "Prime Video", "Amazon", "Disney+", "Apple TV", "Hulu", "Paramount+", "Peacock", "Max", "HBO Max", "Videoland", "SkyShowtime", "Viaplay", "NPO Start"];
const kvGet = k => { try { const r = CapacitorKV.get(k); const v = r && (r.value !== undefined ? r.value : r); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
const kvSet = (k, v) => CapacitorKV.set(k, JSON.stringify(v));
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

addEventListener("setData", (resolve, reject, args) => {
  try {
    if (args && args.follow) kvSet("follow", args.follow);
    if (args && args.told) kvSet("told", args.told);
    if (args && typeof args.on === "boolean") kvSet("on", args.on);
    if (args && args.key) kvSet("key", args.key);
    if (args && args.title) kvSet("title", args.title);
    if (args && args.prefix) kvSet("prefix", args.prefix);
    resolve();
  } catch (e) { reject(e); }
});
addEventListener("getData", (resolve, reject) => {
  try { resolve({told: kvGet("told") || [], lastDay: kvGet("lastDay") || null}); } catch (e) { reject(e); }
});
addEventListener("check", async (resolve, reject) => {
  try {
    const now = new Date();
    if (kvGet("on") === false || now.getHours() < 17 || kvGet("lastDay") === ymd(now)) { resolve(); return; }
    const follow = kvGet("follow") || []; const told = new Set(kvGet("told") || []);
    const td = ymd(now), yd = ymd(new Date(now.getTime() - 864e5));
    const fresh = [];
    for (const [sid, title, tm, S, E, net] of follow) {
      let t = null;
      try { const r = await fetch(`https://api.themoviedb.org/3/tv/${tm}?api_key=${kvGet("key") || ""}`); if (r.ok) t = await r.json(); } catch (e) {}
      if (!t) continue;
      const stream = STREAM.some(s => (net || "").includes(s));
      const outNow = d => d <= yd || (d === td && stream);
      const la = t.last_episode_to_air || {}, nx = t.next_episode_to_air || {};
      let rec = {la: [la.season_number || 0, la.episode_number || 0], d: la.air_date || null};
      if (nx.air_date && outNow(nx.air_date) && nx.episode_number) rec = {la: [nx.season_number || 0, nx.episode_number], d: nx.air_date};
      if (!rec.d || !(rec.d >= yd && outNow(rec.d))) continue;
      if (rec.la[0] < S || (rec.la[0] === S && rec.la[1] <= E)) continue;
      const key = `${sid}:${rec.la[0]}:${rec.la[1]}`; if (told.has(key)) continue; told.add(key);
      fresh.push(`${title} S${pad(rec.la[0])}E${pad(rec.la[1])}`);
    }
    kvSet("told", [...told].slice(-200)); kvSet("lastDay", td);
    if (fresh.length) {
      const body = (kvGet("prefix") || "New to watch:") + " " + fresh.slice(0, 6).join(" · ") + (fresh.length > 6 ? ` (+${fresh.length - 6})` : "");
      CapacitorNotifications.schedule([{id: Math.floor(Date.now() / 1000) % 2147483647, title: kvGet("title") || "Two on the Couch", body, largeBody: body}]);
    }
    resolve();
  } catch (e) { reject(e); }
});
