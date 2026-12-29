// Cloudflare Worker for the web version (iPhone & browsers).
// Serves the built app from www/ and passes the app's TMDB requests on with the TMDB key added here,
// so the key never appears in the public web page. Set TMDB_KEY as a secret on the Worker.
// Lets Android open invite links (/join#CODE) straight in the app. Fingerprints of the signing certificates (public):
// Google Play's (current, post-quantum and previous key; see Play Console, App signing), and the upload key for APKs we build ourselves (the .test app is for trying a version before release).
const ASSETLINKS = [["io.github.twoonthecouch", ["3E:5F:84:75:2F:E1:B8:71:1B:44:58:3F:4F:E3:3F:A0:83:27:E2:43:A5:E1:54:CC:55:59:FB:1D:25:29:C4:2E", "28:04:9B:18:A7:B6:6C:76:8C:B6:38:BD:0F:7D:6E:42:24:27:43:A8:21:48:EE:A1:E1:94:9F:AC:A0:F8:ED:EC", "BB:BA:85:CA:8A:7E:D9:FB:A7:20:33:B2:FA:40:19:85:48:0B:78:9D:F2:15:20:AE:58:EE:E2:95:C6:C4:83:E2", "D1:4A:5C:2D:7E:2F:D5:8C:07:48:29:72:CE:4E:06:63:CB:1A:07:54:8C:FB:CD:98:36:8C:6B:31:C2:C9:7E:6C"]], ["io.github.twoonthecouch.test", ["D1:4A:5C:2D:7E:2F:D5:8C:07:48:29:72:CE:4E:06:63:CB:1A:07:54:8C:FB:CD:98:36:8C:6B:31:C2:C9:7E:6C"]]].map(([package_name, prints]) => ({
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name, sha256_cert_fingerprints: prints },
}));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/tmdb/")) return tmdb(request, url, env);
    if (url.pathname === "/.well-known/assetlinks.json") return Response.json(ASSETLINKS, { headers: { "Cache-Control": "public, max-age=3600" } });
    return env.ASSETS.fetch(request);
  },
};

async function tmdb(request, url, env) {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const path = url.pathname.slice("/api/tmdb/".length);
  // Only what the app needs: show, season and episode details, and films (details, lists, search, services).
  if (!/^(tv\/\d+(\/season\/\d+(\/episode\/\d+)?)?|movie\/(\d+|now_playing|upcoming)|discover\/movie|search\/movie|watch\/providers\/movie)$/.test(path)) return new Response("Not found", { status: 404 });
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
