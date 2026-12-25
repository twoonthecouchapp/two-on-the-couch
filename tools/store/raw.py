import sys,functools,http.server,threading,urllib.request,json,hashlib,os
from playwright.sync_api import sync_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory='/tmp/shotwww'));PORT=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
os.makedirs('/tmp/store/cache',exist_ok=True); fails=set()
def ext(route):
    r=route.request;u=r.url
    if r.method=='OPTIONS': return route.fulfill(status=204,headers={"access-control-allow-origin":"*","access-control-allow-headers":"*"})
    if r.method!='GET' or not any(h in u for h in('image.tmdb.org','api.themoviedb.org','api.trakt.tv','media.trakt.tv')): return route.abort()
    u=u.replace('/t/p/w185/','/t/p/w780/')
    f='/tmp/store/cache/'+hashlib.sha1(u.encode()).hexdigest()
    try:
        if not os.path.exists(f):
            h={k:v for k,v in r.headers.items() if k.startswith('trakt') or k in('content-type','authorization')};h['User-Agent']='TwoOnTheCouch/1.3'
            with urllib.request.urlopen(urllib.request.Request(u,headers=h),timeout=25) as x: open(f,'wb').write(x.read());open(f+'.t','w').write(x.headers.get('content-type',''))
        route.fulfill(status=200,body=open(f,'rb').read(),headers={"content-type":open(f+'.t').read(),"access-control-allow-origin":"*"})
    except Exception as e:
        fails.add(u.split('?')[0]+' '+str(e)); route.abort()
def session(pw,lang,theme='light',w=360,h=760,scale=3):
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    c=b.new_context(viewport={"width":w,"height":h},device_scale_factor=scale,is_mobile=True,has_touch=True,color_scheme=theme,locale='en-US' if lang=='en' else 'nl-NL',timezone_id='Europe/Amsterdam')
    p=c.new_page();p.route(lambda u:not u.startswith(f"http://127.0.0.1:{PORT}"),ext)
    import re
    key=json.load(open('/home/claude/two-on-the-couch-private/config.json'))['tmdbKey']
    def tm(route):
        path=route.request.url.split('/api/tmdb')[1]
        try:
            with urllib.request.urlopen('https://api.themoviedb.org/3'+path+('&' if '?' in path else '?')+'api_key='+key,timeout=25) as x: route.fulfill(status=200,body=x.read(),headers={'content-type':'application/json'})
        except Exception as e: fails.add('tmdb '+path.split('?')[0]+' '+type(e).__name__);route.abort()
    p.route('**/api/tmdb/**',tm)
    # real air dates from TMDB (the demo moves its own dates along with today: counted back here, so the real ones come out)
    import datetime
    d=json.load(open('/tmp/shotwww/demo/demo.json'));n=0;D=d['D'];today=datetime.date.today();back=(today-datetime.date.fromisoformat(D['gen'])).days
    for x in D['w']+D['c']:
        m=D['m'].get(str(x[0])) or {}
        if not m.get('nx') and x not in D['w']: continue
        t=None
        try:
            with urllib.request.urlopen(f"https://api.themoviedb.org/3/tv/{m['tm']}?api_key="+key,timeout=25) as r: t=json.load(r)
        except Exception: pass
        nx=(t or {}).get('next_episode_to_air') or {};a=nx.get('air_date') or ''
        if a>=today.isoformat(): m['nx']=(datetime.date.fromisoformat(a)-datetime.timedelta(days=back)).isoformat();m['nxe']=[nx['season_number'],nx['episode_number']]
        else: m['nx']=None;m['nxe']=None
        if x[2]=='Silo': x[14]=1
    d['db'].pop('meta/fresh',None)
    if lang=='nl':
        for x in D['c'][:4]:
            t=(D['m'].get(str(x[0])) or {}).get('tm')
            if t:
                with urllib.request.urlopen(f'https://api.themoviedb.org/3/tv/{t}?language=nl-NL&api_key='+key,timeout=25) as r: o=json.load(r).get('overview')
                if o: x[11]=o;n+=1
    body=json.dumps(d);p.route('**/demo/demo.json',lambda r:r.fulfill(status=200,body=body,headers={'content-type':'application/json'}))
    c.add_init_script(f"localStorage.setItem('totc.lang','\"{lang}\"');localStorage.setItem('totc.theme','\"{theme}\"');localStorage.setItem('totc.tourSeen','true')")
    p.goto(f"http://127.0.0.1:{PORT}/index.html");p.wait_for_timeout(1500);p.click("#wDemo");p.wait_for_timeout(4500)
    p.add_style_tag(content="#demoBar,.updbar{display:none!important}*{scrollbar-width:none!important}")
    return b,p
