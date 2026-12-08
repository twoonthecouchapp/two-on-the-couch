// Cloudflare Worker for the web version (iPhone & browsers).
// Serves the built app from www/ and passes the app's TMDB requests on with the TMDB key added here,
// so the key never appears in the public web page. Set TMDB_KEY as a secret on the Worker.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/tmdb/")) return tmdb(request, url, env);
    return env.ASSETS.fetch(request);
  },
};

async function tmdb(request, url, env) {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const path = url.pathname.slice("/api/tmdb/".length);
  // Only what the app needs: show, season and episode details.
  if (!/^tv\/\d+(\/season\/\d+(\/episode\/\d+)?)?$/.test(path)) return new Response("Not found", { status: 404 });
  // Only for our own page (other sites calling this would use up our TMDB quota).
  const from = request.headers.get("Origin") || request.headers.get("Referer");
  if (from) { try { if (new URL(from).host !== url.host) return new Response("Forbidden", { status: 403 }); } catch { return new Response("Forbidden", { status: 403 }); } }
  if (!env.TMDB_KEY) return new Response("TMDB_KEY is not set", { status: 500 });
  const q = new URLSearchParams(url.search);
  q.delete("api_key");
  q.set("api_key", env.TMDB_KEY);
  const r = await fetch(`https://api.themoviedb.org/3/${path}?${q}`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  return new Response(r.body, {
    status: r.status,
    headers: { "Content-Type": r.headers.get("Content-Type") || "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
