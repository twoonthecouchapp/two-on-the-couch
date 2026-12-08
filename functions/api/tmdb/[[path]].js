// Cloudflare Pages Function for the web version: passes the app's TMDB requests on with the
// TMDB key added here, so the key never appears in the public web page.
// Set TMDB_KEY as an (encrypted) environment variable in the Cloudflare Pages project.
export async function onRequestGet({ request, params, env }) {
  const path = [].concat(params.path || []).join("/");
  // Only what the app needs: show, season and episode details.
  if (!/^tv\/\d+(\/season\/\d+(\/episode\/\d+)?)?$/.test(path)) return new Response("Not found", { status: 404 });
  // Only for our own page (other sites calling this would use up our TMDB quota).
  const host = new URL(request.url).host;
  const from = request.headers.get("Origin") || request.headers.get("Referer");
  if (from && new URL(from).host !== host) return new Response("Forbidden", { status: 403 });
  if (!env.TMDB_KEY) return new Response("TMDB_KEY is not set", { status: 500 });
  const q = new URL(request.url).searchParams;
  q.delete("api_key");
  q.set("api_key", env.TMDB_KEY);
  const r = await fetch(`https://api.themoviedb.org/3/${path}?${q}`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  return new Response(r.body, {
    status: r.status,
    headers: { "Content-Type": r.headers.get("Content-Type") || "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
