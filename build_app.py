#!/usr/bin/env python3
"""Builds the app's www folder.
Sources: web/ (screen: body.html, theme.css, i18n.js, app.js, model3.js), src/ (engine.js, shim.js, runner.js),
i18n/<lang>.json (translations), config.json (your keys; see config.example.json), seed/shows.json (empty start).
Usage: python3 build_app.py   (release: python3 release.py <version> "<notes>")"""
import os, shutil, subprocess, json, glob

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB, SRC, SEED, WWW = (os.path.join(ROOT, d) for d in ("web", "src", "seed", "www"))
rd = lambda *p: open(os.path.join(*p), encoding="utf-8").read()

FACES = "".join(f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:normal;font-display:swap;src:url(fonts/{f}-{w}.woff2) format("woff2")}}\n'
                for fam, f, ws in (("Bricolage Grotesque", "bricolage", (500, 700, 800)), ("Figtree", "figtree", (400, 500, 600, 700))) for w in ws)
css = FACES + rd(WEB, "theme.css")
cfgp = os.environ.get("TOTC_CONFIG_FILE") or os.path.join(ROOT, "config.json")
cfg = json.load(open(cfgp if os.path.exists(cfgp) else os.path.join(ROOT, "config.example.json")))
if os.environ.get("TOTC_CONFIG_JSON"): cfg = json.loads(os.environ["TOTC_CONFIG_JSON"])  # e.g. set on the web host
WEBAPP = os.environ.get("TOTC_STORE") == "web"
if WEBAPP:  # web version (iPhone & browsers): the TMDB key stays on the server, behind worker/index.js
    cfg["store"] = "web"; cfg["tmdbProxy"] = "/api/tmdb"; cfg.pop("tmdbKey", None)
if os.environ.get("TOTC_STORE") == "play": cfg["store"] = "play"  # Google Play build
if os.environ.get("TOTC_EMULATOR"): cfg.setdefault("firebase", {})["emulator"] = True  # tests only
dicts = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(os.path.join(ROOT, "i18n", "??.json"))}
boot = "window.TOTC_CONFIG=" + json.dumps(cfg) + ";window.TOTC_DICTS=" + json.dumps(dicts, ensure_ascii=False) + ";\n" + rd(WEB, "i18n.js")
body = rd(WEB, "body.html")
model = rd(WEB, "model3.js").replace("var MD=null;", "let MD=null;")
app = rd(WEB, "app.js").replace("/*MODEL*/", model)

PWA = ('<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="pwa/icon-180.png">\n'
       '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n'
       '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n<meta name="apple-mobile-web-app-title" content="Couch">\n'
       '<link rel="icon" type="image/png" href="pwa/icon-192.png">\n') if WEBAPP else ""
html = f"""<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#0E1016">
{PWA}<title>Two on the Couch</title>
<style>{css}</style>
</head>
<body>
{body.strip()}
<script>{boot}</script>
<script src="engine.js"></script>
<script src="app.js"></script>
<script>
{app}</script>
</body>
</html>
"""
if os.path.exists(WWW): shutil.rmtree(WWW)
os.makedirs(os.path.join(WWW, "runners"))
open(os.path.join(WWW, "index.html"), "w", encoding="utf-8").write(html)
shutil.copy(os.path.join(SRC, "engine.js"), WWW)
shutil.copy(os.path.join(SRC, "runner.js"), os.path.join(WWW, "runners", "check.js"))
shutil.copy(os.path.join(SEED, "shows.json"), WWW)
shutil.copytree(os.path.join(SEED, "p"), os.path.join(WWW, "p")) if os.path.isdir(os.path.join(SEED, "p")) else os.makedirs(os.path.join(WWW, "p"))
shutil.copytree(os.path.join(WEB, "icons"), os.path.join(WWW, "icons"))
shutil.copytree(os.path.join(WEB, "demo"), os.path.join(WWW, "demo"))  # sample couple for "look around first"
shutil.copytree(os.path.join(WEB, "fonts"), os.path.join(WWW, "fonts"), ignore=shutil.ignore_patterns("*.txt"))
if WEBAPP:
    shutil.copytree(os.path.join(WEB, "pwa"), os.path.join(WWW, "pwa"))
    json.dump({"name": "Two on the Couch", "short_name": "Couch", "start_url": ".", "scope": ".", "display": "standalone",
               "background_color": "#0E1016", "theme_color": "#0E1016",
               "icons": [{"src": "pwa/icon-192.png", "sizes": "192x192", "type": "image/png"},
                         {"src": "pwa/icon-512.png", "sizes": "512x512", "type": "image/png"},
                         {"src": "pwa/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]},
              open(os.path.join(WWW, "manifest.webmanifest"), "w"))
    open(os.path.join(WWW, "_headers"), "w").write("/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n/index.html\n  Cache-Control: no-cache\n")
subprocess.run(["npx", "esbuild", "src/shim.js", "--bundle", "--minify", "--format=iife", "--target=es2020",
                "--outfile=" + os.path.join(WWW, "app.js")], cwd=ROOT, check=True, capture_output=True)
print("www klaar")
