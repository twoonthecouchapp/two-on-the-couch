"""Walk through the whole app at phone size (run before every release).
Usage: QA_DATA=<shows.json export> [QA_POSTERS=<folder with <id>.webp>] python3 tools/qa.py <www> <out> [themes] [text sizes] [languages]
Exits with code 1 if anything is wider than the screen, clipped, not clickable, throws a script error,
fails to refresh, or doesn't send check-offs to Trakt. Trakt and TMDB are mocked; nothing leaves the machine.
QA_DATA is a shows.json from a real refresh (keep it out of git: it is someone's watch history)."""
import sys, os, threading, http.server, functools, json, datetime, re
from playwright.sync_api import sync_playwright
ROOT, OUT = sys.argv[1], sys.argv[2]
THEMES = (sys.argv[3] if len(sys.argv) > 3 else "light,dark").split(",")
ZOOMS = [float(z) for z in (sys.argv[4] if len(sys.argv) > 4 else "1").split(",")]
LANGS = (sys.argv[5] if len(sys.argv) > 5 else "en").split(",")
D = json.load(open(os.environ["QA_DATA"])); today = datetime.date.today()
POSTERS = os.environ.get("QA_POSTERS")
# test data: watch time, return dates, a season finale
import random; random.seed(3)
ws = [w[0] for w in D['w'][:40]]
D['mon'] = {}
for i in range(14):
    k = (today.replace(day=1) - datetime.timedelta(days=30 * i)).strftime('%Y-%m')
    D['mon'][k] = {str(random.choice(ws)): random.randint(1, 12) for _ in range(random.randint(2, 7))}
run = [w for w in D['w'] if w[9] not in ('e', 'c')]
for j, w in enumerate(run[8:16]):
    e = D['m'].setdefault(str(w[0]), {}); e['st'] = 'Returning Series'
    if j < 6: e['nx'] = (today + datetime.timedelta(days=[0, 1, 4, 12, 40, 95][j])).isoformat(); e['nxe'] = [3, 1] if j in (2, 4) else [2, j + 3]
    else: e['nx'] = None
    x = D['ep'].get(str(w[0]))
    if x: x[3] = 0; x[4] = (today - datetime.timedelta(days=20)).isoformat()
FIN = None
for w in D['w']:
    x = D['ep'].get(str(w[0])); e = D['m'].get(str(w[0]), {})
    if x and x[1] > 0 and x[3] >= 1 and w[9] not in ('e', 'c'):
        e.setdefault('sc', {})[str(x[1])] = x[2] + 1; FIN = w[0]; break
for k in list((D.get('snap') or {}).get('a', {}))[:3]: D['snap']['a'].pop(k, None)
BODY = json.dumps(D)
C = D['c']
def tshow(c):
    return {"title": c[2], "year": c[3], "ids": {"trakt": c[0], "slug": c[1], "tmdb": None}, "overview": c[11], "genres": (c[4] or "").split("|"),
            "network": c[5], "country": c[6], "rating": c[7], "votes": c[8], "status": "returning series", "aired_episodes": c[10]}
def seasons():
    out = []
    for s in range(1, 5):
        eps = []
        for e in range(1, 11):
            fut = s == 4 and e > 8
            d = (today + datetime.timedelta(days=7 * (e - 8))) if fut else (today - datetime.timedelta(days=400 - s * 60 - e))
            eps.append({"number": e, "title": ["Safe Harbor", "Switchback", "Original Parts", "Purification", "Need to Know", "Blind Spot", "That's the Job", "Hide and Seek", "Een hele lange titel van een aflevering die niet past", "Finale"][e - 1], "first_aired": d.isoformat() + "T02:00:00.000Z"})
        out.append({"number": s, "episodes": eps})
    return [{"number": 0, "episodes": [{"number": 1, "title": "Special"}]}] + out
def trakt(route):
    u = route.request.url
    if "/seasons" in u: body = seasons()
    elif "/search/" in u: body = [{"type": "show", "score": 10, "show": tshow(c)} for c in C[:6]]
    elif "/watchlist" in u: body = [{"show": tshow(c)} for c in C[6:11]]
    elif "/trending" in u: body = [{"watchers": 9, "show": tshow(c)} for c in C[11:23]]
    elif "/popular" in u: body = [tshow(c) for c in C[11:23]]
    elif "/sync/" in u: body = {"added": {"episodes": 1, "shows": 1}, "not_found": {"shows": [], "episodes": []}}
    else: body = []
    route.fulfill(status=200, body=json.dumps(body), headers={"content-type": "application/json", "access-control-allow-origin": "*", "x-pagination-page-count": "1"})
TM = json.dumps({"name": "Hide and Seek", "overview": "Colter volgt een spoor naar een verlaten mijn, terwijl Dory hem vanuit de stad helpt. Ondertussen blijkt dat de opdrachtgever meer weet dan hij zegt.", "air_date": "2025-01-01",
                 "results": [], "poster_path": None})
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
problems = []
def check(pg, where):
    # anything running off the screen or clipped
    r = pg.evaluate("""() => { const W = document.documentElement.clientWidth, out = [];
      for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (el.closest('[hidden]')) continue; const b = el.getBoundingClientRect(); if (!b.width || !b.height) continue;
        if (el.closest('.rail,.swmatch,.epseasons,.seg,.chips,.tabs,.mchart')) continue;
        if (b.right > W + 1 && !['IMG'].includes(el.tagName)) out.push('wider than screen: ' + el.tagName + '#' + el.id + '.' + el.className + ' ' + Math.round(b.right));
        if (!(el.clientHeight <= 1 && cs.clipPath === 'inset(50%)') /* there for screen readers only */ && (el.scrollHeight > el.clientHeight + 2) && cs.overflowY !== 'auto' && cs.overflowY !== 'scroll' && el.clientHeight > 0 && !/clamp|one|tt|desc/.test(el.className) && cs.overflowY === 'hidden') out.push('clipped (height): ' + el.tagName + '#' + el.id + '.' + el.className + ' ' + el.clientHeight + '/' + el.scrollHeight);
      } return out.slice(0, 12); }""")
    for x in r: problems.append(f"[{where}] {x}")
with sync_playwright() as p:
    b = p.chromium.launch()
    dev = p.devices['Pixel 7']
    for lang in LANGS:
      for theme in THEMES:
        for z in ZOOMS:
            tag = f"{lang}_{theme}{'' if z == 1 else '_z' + str(z)}"
            ctx = b.new_context(**{**dev, 'device_scale_factor': 1}, color_scheme='dark' if theme == 'dark' else 'light')
            pg = ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and not re.search('ERR_FAILED|Failed to load', m.text) and errs.append('console: ' + m.text))
            pg.route(lambda u: not u.startswith(f"http://127.0.0.1:{PORT}"), lambda r: r.abort())
            pg.route("https://api.trakt.tv/**", trakt)
            pg.route("https://api.themoviedb.org/**", lambda r: r.fulfill(status=200, body=TM, headers={"content-type": "application/json", "access-control-allow-origin": "*"}))
            pg.route("**/shows.json*", lambda r: r.fulfill(status=200, body=BODY, headers={"content-type": "application/json"}))
            if POSTERS: pg.route("**/p/*.webp", lambda r: r.fulfill(path=os.path.join(POSTERS, r.request.url.rsplit("/", 1)[1])) if os.path.exists(os.path.join(POSTERS, r.request.url.rsplit("/", 1)[1])) else r.abort())
            pg.add_init_script("try{localStorage.setItem('totc.token',JSON.stringify({access_token:'x',refresh_token:'y',created_at:Math.floor(Date.now()/1000),expires_in:604800}));localStorage.setItem('totc.refAt',JSON.stringify(Date.now()));localStorage.setItem('totc.notAt',JSON.stringify(Date.now()));localStorage.setItem('totc.welcomed','true');localStorage.setItem('totc.lang',JSON.stringify('%s'));localStorage.setItem('totc.theme',JSON.stringify('%s'));localStorage.setItem('totc.zoom',JSON.stringify(%s));localStorage.setItem('totc.cleanAt',JSON.stringify(Date.now()));localStorage.setItem('totc.countDay',JSON.stringify(new Date().toISOString().slice(0,10)))}catch(e){}" % (lang, theme, z))
            pg.goto(f'http://127.0.0.1:{PORT}/index.html'); pg.wait_for_timeout(2500)
            def tap(sel, wait=300):
                el = pg.query_selector(sel)
                if not el or not el.is_visible(): problems.append(f"[{tag}] not visible/clickable: {sel}"); return False
                el.click(); pg.wait_for_timeout(wait); return True
            def shot(name, full=True):
                check(pg, f"{tag}/{name}"); pg.screenshot(path=f"{OUT}/{tag}_{name}.png", full_page=full)
            shot("01_vanavond")
            pg.click('#fBtn'); pg.wait_for_timeout(300); shot("02_filters"); pg.click('#fBtn'); pg.wait_for_timeout(200)
            # episode sheet from Keep watching
            pg.click('#contList .pmore >> nth=0'); pg.wait_for_timeout(1500); shot("03_eps_verder", False)
            pg.evaluate("document.querySelector('#epRecap details')&&(document.querySelector('#epRecap details').open=true)"); pg.wait_for_timeout(200); shot("03b_eps_recap_open", False)
            pg.evaluate("document.querySelector('#epList').scrollTop=9999"); shot("03c_eps_scrolled", False)
            pg.click('#epClose'); pg.wait_for_timeout(200)
            pg.evaluate("(()=>{const b=document.querySelector('#contList [data-tick]');})()")
            # season finale: checking off the last episode
            if tap(f'#contList [data-tick^="{FIN}:"]', 1500): shot("03d_finale", False); tap('#finClose', 300)
            # pick together
            pg.click('#swBtn'); pg.wait_for_timeout(400); shot("04_samen", False)
            for i in range(31):
                if pg.query_selector('[data-swv="1"]') is None: break
                pg.click('[data-swv="%d"]' % (1 if i < 2 else 0)); pg.wait_for_timeout(230)
            shot("04b_samen_klaar", False)
            pg.click('#swMe [data-swp="b"]'); pg.wait_for_timeout(300); pg.click('[data-swv="1"]'); pg.wait_for_timeout(400)
            pg.click('#swClose'); pg.wait_for_timeout(300); shot("04c_match")
            # us (rating + taste)
            pg.click('#t-rate'); pg.wait_for_timeout(400); shot("05_wij")
            pg.evaluate("document.querySelectorAll('#rate details.fold').forEach(d=>d.open=true)"); pg.wait_for_timeout(300); shot("05c_wij_alles_open")
            (tap('#quickBtn', 400) and (shot('05b_snel', False), tap('#qClose', 200)))
            # recommendations
            pg.click('#t-recs'); pg.wait_for_timeout(400); shot("06_aanbevelingen")
            if tap('#recList [data-more] >> nth=0', 400): shot("06a_meer", False); tap('#actClose', 200)
            pg.click('#recList [data-eps] >> nth=0'); pg.wait_for_timeout(1200); shot("06b_eps_nieuw", False)
            pg.click('#epList [data-epmark="1:3"]'); pg.wait_for_timeout(600); shot("06c_na_afvinken", False)
            # discover
            pg.click('#t-find'); pg.wait_for_timeout(1200); shot("07_ontdek")
            pg.click('[data-fm="wl"]'); pg.wait_for_timeout(1000); shot("07b_watchlist")
            pg.fill('#findQ', 'tracker'); pg.press('#findQ', 'Enter'); pg.wait_for_timeout(1200); shot("07c_zoeken")
            # settings
            pg.click('#gear'); pg.wait_for_timeout(600); shot("09_instellingen")
            pg.click('#gear'); pg.wait_for_timeout(200)
            pg.click('#t-tonight'); pg.wait_for_timeout(300)
            # check-offs must reach Trakt within seconds (status klaar)
            pg.wait_for_timeout(4000)
            waiting = pg.evaluate("Object.entries(JSON.parse(localStorage.getItem('totc.db')||'{}')).filter(([k,v])=>k.startsWith('ticks/')&&v.status==='wacht').length")
            total = pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('totc.db')||'{}')).filter(k=>k.startsWith('ticks/')).length")
            if total == 0: problems.append(f"[{tag}] no check-offs saved")
            elif waiting: problems.append(f"[{tag}] {waiting} of {total} check-offs not sent to Trakt")
            # refresh (with mocked Trakt/TMDB) must not show an error
            if theme == THEMES[0] and z == ZOOMS[0]:
                pg.evaluate("window.__qa=1;window.SAApp.runRefresh(false)")
                for _ in range(120):
                    pg.wait_for_timeout(500)
                    try:
                        if pg.evaluate("window.__qa") is None: break  # page reloaded = refresh succeeded
                        t = pg.evaluate("(document.getElementById('toast')||{}).innerText||''")
                    except Exception: continue
                    if "failed" in t.lower() or "mislukt" in t.lower(): problems.append(f"[{tag}] refresh: {t}"); break
                else: problems.append(f"[{tag}] refresh did not finish")
            for e in errs: problems.append(f"[{tag}] script error: {e}")
            print(tag, "errors:", errs[:6])
            ctx.close()
    b.close()
srv.shutdown()
print("\n".join(sorted(set(problems))) or "no problems found")
sys.exit(1 if problems else 0)
