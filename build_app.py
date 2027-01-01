#!/usr/bin/env python3
"""Builds the app's www folder.
Sources: web/ (screen: body.html, theme.css, i18n.js, app.js, model3.js), films/ (the same for films), src/ (engine.js, shim.js, runner.js),
i18n/<lang>.json (translations), config.json (your keys; see config.example.json), seed/shows.json (empty start).
Usage: python3 build_app.py   (release: python3 release.py <version> "<notes>")"""
import os, shutil, subprocess, json, glob

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB, SRC, SEED, FILMS, WWW = (os.path.join(ROOT, d) for d in ("web", "src", "seed", "films", "www"))
rd = lambda *p: open(os.path.join(*p), encoding="utf-8").read()

FACES = "".join(f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:normal;font-display:swap;src:url(fonts/{f}-{w}.woff2) format("woff2")}}\n'
                for fam, f, ws in (("Bricolage Grotesque", "bricolage", (500, 700, 800)), ("Figtree", "figtree", (400, 500, 600, 700))) for w in ws)
css = FACES + rd(WEB, "theme.css") + rd(FILMS, "films.css")
cfgp = os.environ.get("TOTC_CONFIG_FILE") or os.path.join(ROOT, "config.json")
cfg = json.load(open(cfgp if os.path.exists(cfgp) else os.path.join(ROOT, "config.example.json")))
if os.environ.get("TOTC_CONFIG_JSON"): cfg = json.loads(os.environ["TOTC_CONFIG_JSON"])  # e.g. set on the web host
WEBAPP = os.environ.get("TOTC_STORE") == "web"
if WEBAPP:  # web version (iPhone & browsers): the TMDB key stays on the server, behind worker/index.js
    cfg["store"] = "web"; cfg["tmdbProxy"] = "/api/tmdb"; cfg.pop("tmdbKey", None)
if os.environ.get("TOTC_STORE") == "play": cfg["store"] = "play"  # Google Play build
if os.environ.get("TOTC_EMULATOR"): cfg.setdefault("firebase", {})["emulator"] = True  # tests only
_solo = json.load(open(os.path.join(ROOT, "i18n", "solo.json")))  # texts for someone who watches alone: {English text: [English, Dutch]}, null = the usual one
SOLO = {"en": {k: v[0] for k, v in _solo.items() if v[0]}, "nl": {k: v[1] for k, v in _solo.items() if v[1]}}
dicts = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(os.path.join(ROOT, "i18n", "??.json"))}
for _l, _d in dicts.items():  # the name stays the same in every language: fixed text on the page is translated by its English words
    if _d.get("Couch") or "Two on the Couch" not in _d.get("Two on the Couch", "Two on the Couch"): raise SystemExit(f"i18n/{_l}.json translates the name of the app")
import sys; sys.path.insert(0, WEB); import helpmd
HELP = helpmd.build(os.path.join(WEB, "help"))  # help & FAQ per language, from web/help/<lang>.md
boot = "window.TOTC_CONFIG=" + json.dumps(cfg) + ";window.TOTC_DICTS=" + json.dumps(dicts, ensure_ascii=False) + ";window.TOTC_SOLO=" + json.dumps(SOLO, ensure_ascii=False) + ";window.TOTC_HELP=" + json.dumps(HELP, ensure_ascii=False) + ";\n" + rd(WEB, "i18n.js")
body = rd(WEB, "body.html")
fpanels, fdialogs = rd(FILMS, "body.html").split("<!--DIALOGS-->")
body = body.replace("<!--FILMS-->", fpanels).replace("<!--FILMDLG-->", fdialogs)
model = rd(WEB, "model3.js").replace("var MD=null;", "let MD=null;")
# films use the very same model, wrapped so it gets its data as arguments
filmmodel = "window.TOTCModel=function(W,C,META,RW,S,statusOf,onWl,I18N){\n" + rd(WEB, "model3.js") + "\nreturn {recommend,diversify,tuned:()=>MD&&MD.tuned};};\n"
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
<body class="app" style="visibility:hidden">
{body.strip()}
<script>{boot}</script>
<script src="engine.js"></script>
<script src="app.js"></script>
<script src="films.js"></script>
<script>
{app}</script>
</body>
</html>
"""
if os.path.exists(WWW): shutil.rmtree(WWW)
os.makedirs(os.path.join(WWW, "runners"))
open(os.path.join(WWW, "index.html"), "w", encoding="utf-8").write(html)
# the same help as a page of its own (linked from the store listing and the web)
HELP_CSS = ("body{margin:0;background:#0E1016;color:#EDEAE4;font:16px/1.55 Figtree,system-ui,sans-serif}main{max-width:680px;margin:0 auto;padding:24px 20px 64px}"
            "h2,h3,h4{font-family:'Bricolage Grotesque',system-ui,sans-serif;line-height:1.2}h2{font-size:1.9rem;margin:.4em 0 .6em}h3{font-size:1.35rem;margin:1.8em 0 .5em}h4{font-size:1.05rem;margin:1.4em 0 .4em;color:#D9A441}"
            "a{color:#E8A33D}.faq{border:1px solid #2A2E38;border-radius:12px;padding:10px 14px;margin:8px 0;background:#161922}.faq summary{cursor:pointer;font-weight:600}.faq p{margin:.6em 0 .2em}"
            ".lang{float:right;font-size:.9rem}.lang a{margin-left:10px}li{margin:.3em 0}"
            "@media (prefers-color-scheme:light){body{background:#FAF7F2;color:#1B1D22}.faq{background:#fff;border-color:#E6E0D6}h4{color:#A8651C}a{color:#A8651C}}")
help_html = ('<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
             '<meta name="color-scheme" content="dark light"><title>Two on the Couch · Help</title><style>' + FACES + HELP_CSS + '</style></head><body><main>'
             '<nav class="lang"><a href="?lang=nl">Nederlands</a><a href="?lang=en">English</a></nav>'
             + "".join(f'<section data-lang="{k}" hidden>{v}</section>' for k, v in HELP.items()) +
             '</main><script>(function(){var q=new URLSearchParams(location.search).get("lang");var l=q||((navigator.language||"en").slice(0,2)==="nl"?"nl":"en");'
             'var s=document.querySelector(\'[data-lang="\'+l+\'"]\')||document.querySelector(\'[data-lang="en"]\');s.hidden=false;document.documentElement.lang=s.dataset.lang;})();</script></body></html>')
shutil.copy(os.path.join(SRC, "engine.js"), WWW)
shutil.copy(os.path.join(SRC, "runner.js"), os.path.join(WWW, "runners", "check.js"))
shutil.copy(os.path.join(SEED, "shows.json"), WWW)
shutil.copytree(os.path.join(SEED, "p"), os.path.join(WWW, "p")) if os.path.isdir(os.path.join(SEED, "p")) else os.makedirs(os.path.join(WWW, "p"))
shutil.copytree(os.path.join(WEB, "icons"), os.path.join(WWW, "icons"))
shutil.copytree(os.path.join(WEB, "demo"), os.path.join(WWW, "demo"))  # sample couple for "look around first"
shutil.copytree(os.path.join(WEB, "fonts"), os.path.join(WWW, "fonts"), ignore=shutil.ignore_patterns("*.txt"))
open(os.path.join(WWW, "help.html"), "w", encoding="utf-8").write(help_html)
if WEBAPP:
    shutil.copytree(os.path.join(WEB, "pwa"), os.path.join(WWW, "pwa"))
    shutil.copy(os.path.join(WEB, "join.html"), WWW)  # behind an invite link: /join#CODE
    json.dump({"name": "Two on the Couch", "short_name": "Couch", "start_url": ".", "scope": ".", "display": "standalone",
               "background_color": "#0E1016", "theme_color": "#0E1016",
               "icons": [{"src": "pwa/icon-192.png", "sizes": "192x192", "type": "image/png"},
                         {"src": "pwa/icon-512.png", "sizes": "512x512", "type": "image/png"},
                         {"src": "pwa/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]},
              open(os.path.join(WWW, "manifest.webmanifest"), "w"))
    open(os.path.join(WWW, "_headers"), "w").write("/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n/index.html\n  Cache-Control: no-cache\n")
subprocess.run(["npx", "esbuild", "src/shim.js", "--bundle", "--minify", "--format=iife", "--target=es2020",
                "--outfile=" + os.path.join(WWW, "app.js")], cwd=ROOT, check=True, capture_output=True)
subprocess.run(["npx", "esbuild", "films/app.js", "--bundle", "--minify", "--format=iife", "--target=es2020",
                "--outfile=" + os.path.join(WWW, "films.js")], cwd=ROOT, check=True, capture_output=True)
fj = os.path.join(WWW, "films.js"); code = open(fj, encoding="utf-8").read(); open(fj, "w", encoding="utf-8").write(filmmodel + code)
print("www klaar")
