from raw import *
from PIL import Image
langs=sys.argv[1:] or ['en','nl']
def top(p,sel,off=12):
    p.evaluate("([s,o])=>{const e=typeof s==='string'&&document.querySelector(s);const y=e.getBoundingClientRect().top+scrollY-o;scrollTo(0,y)}",[sel,off]);p.wait_for_timeout(2500)
def allimgs(p):
    p.evaluate("document.querySelectorAll('img').forEach(i=>i.loading='eager')");p.wait_for_timeout(1500)
with sync_playwright() as pw:
    for l in langs:
        s=lambda n:p.screenshot(path=f'/tmp/store/raw/{l}_{n}.png')
        b,p=session(pw,l,h=620);allimgs(p)
        top(p,'#contList',62);s('keep')
        p.locator("#contList button.pwrap").nth(1).click();p.wait_for_timeout(3000)
        p.evaluate("document.querySelector('#epRecap details')&&(document.querySelector('#epRecap details').open=true)");p.wait_for_timeout(800);s('prev');p.click('#epClose')
        top(p,'#soonList',70);s('soon');p.evaluate("scrollTo(0,0)")
        p.click('#swBtn');p.wait_for_timeout(2000);s('swipe')
        p.click('[data-swv="1"]');p.wait_for_timeout(120);s('yes');p.wait_for_timeout(700)
        p.click('#swMe [data-swp="b"]');p.wait_for_timeout(800);p.click('[data-swv="1"]');p.wait_for_timeout(700);s('match');p.wait_for_timeout(1500);s('match2');p.click('#swClose');p.wait_for_timeout(800);allimgs(p);s('match3')
        p.click('#t-recs');p.wait_for_timeout(2500);allimgs(p);s('recs')
        p.click('#t-rate');p.wait_for_timeout(1500);allimgs(p);s('rate')
        p.evaluate("document.querySelectorAll('#rate details.fold').forEach(d=>d.open=true)");p.wait_for_timeout(500)
        for i,t in enumerate(p.evaluate("[...document.querySelectorAll('#rate details.fold')].map(d=>d.innerText.split('\\n')[0]+'|'+d.id)")): print(i,t)
        for i in range(p.locator('#rate details.fold').count()):
            p.evaluate("i=>{const e=document.querySelectorAll('#rate details.fold')[i];scrollTo(0,e.getBoundingClientRect().top+scrollY-14)}",i);p.wait_for_timeout(500);s(f'fold{i}')
        b.close()
        b,p=session(pw,l,'dark',h=620);allimgs(p);top(p,'#heroWrap',60);s('hero');b.close()
    print(fails)
