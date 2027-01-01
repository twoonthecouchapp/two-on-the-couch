(function(){
const GN={drama:tx("Drama"),crime:tx("Crime"),mystery:tx("Mystery"),thriller:tx("Thriller"),action:tx("Action"),adventure:tx("Adventure"),comedy:tx("Comedy"),fantasy:tx("Fantasy"),"science-fiction":tx("Science fiction"),horror:tx("Horror"),documentary:tx("Documentary"),reality:tx("Reality"),romance:tx("Romance"),war:tx("War"),western:tx("Western"),family:tx("Family"),superhero:tx("Superhero"),anime:tx("Anime"),animation:tx("Animation"),history:tx("History"),suspense:tx("Suspense"),holiday:tx("Holiday"),"talk-show":tx("Talk show")};
const LBL=[tx("Didn't like"),tx("Meh"),tx("Okay"),tx("Good"),tx("Loved it")];
const MONTHS=I18N.months;
const MOODS=[
  {k:"alles",l:tx("Anything")},
  {k:"spannend",l:tx("Gripping"),g:["thriller","crime","mystery","action","suspense","horror","war"]},
  {k:"licht",l:tx("Light"),g:["comedy","animation"],not:["horror","thriller"]},
  {k:"feel",l:tx("Feel-good"),g:["romance","family"],kw:["small town","friendship","romance","family relationships","feel good","love"]},
  {k:"epos",l:tx("Epic"),g:["fantasy","science-fiction","history","western","adventure"]},
  {k:"echt",l:tx("True story"),g:["documentary","reality"],kw:["based on true story","true crime","biography","based on real events","historical figure"]}
];
const $=s=>document.querySelector(s);
/* watching alone: only person a, with their own scores and tips. What is stored here of a second person stays, but isn't used or shown */
const SOLO=I18N.solo,PP=SOLO?["a"]:["a","b"],ALL=SOLO?"a":"s",KEYOF=p=>p==="s"?"S":p.toUpperCase();
const TRAKT_HDR={"trakt-api-version":"2","trakt-api-key":(window.TOTC_CONFIG||{}).traktClientId||""};
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const fmt1=n=>I18N.num1(n);
const lsGet=(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){return d}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,v);return true}catch(e){return false}};

let PAUSED=new Set(),MON=null,W=[],C=[],byId=new Map(),gen="",META={},RW={},mAt="",EP={},EPAT=0,TICKS=[],FRESH={at:0,items:{}};
const S={names:{a:lsGet("totc.nameA",tx("Partner 1")),b:lsGet("totc.nameB",tx("Partner 2"))},r:{a:{},b:{}},skip:{a:new Set(),b:new Set(),s:new Set()},services:null,wl:new Map()};
const UI={tab:"tonight",filter:"todo",q:"",rateN:30,who:ALL,recN:12,tWho:window.SAApp.eve.who(),tTime:+lsGet("totc.tTime","0"),tMood:lsGet("totc.tMood","alles"),tAll:false,tPage:0,recMine:true,svcOpen:false};
let KIND="series"; // or "films"
let liveRatings=false; // are the scores in yet? Until then: no "0 rated"
/* Opening the shared couch takes a second or two. Whatever you tap before that waits for it */
const dbReady=window.SAApp.db();
const later=p=>({path:p,id:p.split("/").pop(),set:async d=>(await dbReady).doc(p).set(d),merge:async d=>(await dbReady).doc(p).merge(d),delete:async()=>(await dbReady).doc(p).delete()});
const newId=()=>{const a="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";return[...crypto.getRandomValues(new Uint32Array(20))].map(x=>a[x%62]).join("");};
let db={doc:later,collection:c=>({doc:id=>later(c+"/"+(id||newId()))})};

/* ---------- opslag ---------- */
const chains=new Map();
function queue(path,fn){const prev=chains.get(path)||Promise.resolve();const next=prev.then(fn).catch(err=>{
  showSave(tx("Saving failed. Please try again."));toast(tx("Saving failed. Please try again."));console.warn(err)});chains.set(path,next);return next;}
function showSave(t){$("#saveState").textContent=t;}
let rtT=null;
function scheduleRetune(){clearTimeout(rtT);rtT=setTimeout(()=>{retune();renderRecs();renderTonight();renderTaste();},900);}
function setScore(p,id,v){
  if(window.SABuzz)SABuzz();
  
  const cur=S.r[p][id];
  if(cur===v){delete S.r[p][id];v=null}else S.r[p][id]=v;
  renderHead();renderRate();renderStart();scheduleRetune();
  const ref=db.collection("ratings").doc(p+"_"+id);
  showSave(tx("Saving…"));
  queue(ref.path,()=> (v===null?ref.delete():ref.set({p,id,s:v,at:Date.now()})).then(()=>showSave(tx("Saved"))));
}
function toggleSkip(p,id){
  const on=!S.skip[p].has(id); on?S.skip[p].add(id):S.skip[p].delete(id);
  renderRecs();renderTonight();
  
  const ref=db.collection("skips").doc(p+"_"+id);
  queue(ref.path,()=> on?ref.set({p,id,at:Date.now()}):ref.delete());
  if(SOLO&&!on){const both=db.collection("skips").doc("s_"+id);queue(both.path,()=>both.delete());} // hidden for two before
}
function saveServices(){
  renderTonight();renderRecs();
  const ref=db.doc("meta/services");
  queue(ref.path,()=>ref.set({list:S.services||[],at:Date.now()}));
}
/* what is stored: [take it in, draw it] */
const LIVE={
  "meta/services":[s=>{const d=s.exists?s.data():null;if(d||SNAP)S.services=d&&Array.isArray(d.list)?d.list:null;svcFix();},()=>{renderTonight();renderRecs();renderSvcCard();}],
  ratings:[q=>{const r={a:{},b:{}};for(const d of q.docs){const x=d.data();if(x&&PP.includes(x.p)&&Number.isInteger(x.id)&&Number.isInteger(x.s)&&x.s>=-1&&x.s<=4)r[x.p][x.id]=x.s;} // only real scores: this comes from the other phone
    S.r=r;liveRatings=true;},()=>{renderHead();renderRate();renderStart();scheduleRetune();}],
  ticks:[q=>{TICKS=q.docs.map(d=>({id:d.id,...d.data()})).filter(t=>[t.sid,t.s,t.e,t.at].every(Number.isFinite));},()=>{renderTonight();renderRate();maybeSync(false);}],
  "meta/fresh":[s=>{if(s.exists){const d=s.data();const it={};for(const k in d.items||{}){const x=d.items[k]||{};it[k]={la:(Array.isArray(x.la)?x.la:[0,0]).map(n=>+n||0),nx:/^\d{4}-\d\d-\d\d$/.test(x.nx)?x.nx:null};}FRESH={at:+d.at||0,items:it};}},()=>{renderTonight();renderRate();}],
  watch:[q=>{const m=new Map();for(const d of q.docs){const x=d.data();if(x&&x.sid)m.set(x.sid,{...x,id:d.id});}S.wl=m;},()=>{invalidateRec&&invalidateRec();renderRecs();renderTonight();renderSvcCard();if(UI.tab==="find")renderFind();maybeSync(false);}],
  paused:[q=>{PAUSED=new Set(q.docs.map(d=>+(d.data()||{}).sid).filter(Boolean));},()=>renderTonight()],
  swipe:[q=>{const m=new Map();for(const d of q.docs){const x=d.data();if(x&&x.id&&PP.includes(x.p))m.set(x.p+"_"+x.id,x);}SW.votes=m;},()=>{renderMatches();if(!$("#sw").hidden)swRender(true);}],
  skips:[q=>{const k={a:new Set(),b:new Set(),s:new Set()};for(const d of q.docs){const x=d.data();if(x&&k[x.p])k[SOLO&&x.p==="s"?"a":x.p].add(x.id);}S.skip=k;},()=>{renderRecs();renderTonight();}],
};
/* On a couch the last known state is kept on this phone and shown at once when the app opens; the couch itself follows a moment later.
   Only to look at: what goes to Trakt or the couch never comes from here */
const hidNow=()=>{try{return(JSON.parse(localStorage.getItem("totc.hh"))||{}).hid||null;}catch(e){return null}};
const came=new Set();let SNAP=null,snapT=null;const KEEP={};
function fromSnap(){
  let x=null;try{x=JSON.parse(localStorage.getItem("totc.snap"));}catch(e){}
  if(!x||!x.d||x.hid!==hidNow())return;
  SNAP=x.d;
  for(const p in LIVE){const v=x.d[p];if(!v||came.has(p))continue;
    try{LIVE[p][0](p.includes("/")?{exists:true,data:()=>v}:{docs:v.map(([id,d])=>({id,data:()=>d}))});}catch(e){console.warn("snap",p,e);}}
}
const saveSnap=()=>{clearTimeout(snapT);snapT=null;const hid=hidNow();if(hid&&hid===KEEP.hid)lsSet("totc.snap",JSON.stringify(KEEP));};
addEventListener("pagehide",()=>{if(snapT)saveSnap();});
async function initDb(){
  db=await dbReady;
  if(db.kind==="shared"){KEEP.hid=hidNow();KEEP.d={...SNAP};}else try{localStorage.removeItem("totc.snap");}catch(e){}
  for(const p in LIVE){const doc=p.includes("/"),[take,draw]=LIVE[p];
    (doc?db.doc(p):db.collection(p)).onSnapshot(s=>{came.add(p);take(s);draw();
      if(KEEP.d){if(!doc)KEEP.d[p]=s.docs.map(d=>[d.id,d.data()]);else if(s.exists)KEEP.d[p]=s.data();else delete KEEP.d[p];if(!snapT)snapT=setTimeout(saveSnap,1500);}
    },p==="ratings"?()=>toast(tx("Lost the connection to your shared space. Restart the app.")):()=>{});}
}

/* ---------- funny lines while refreshing ---------- */
const FUN=I18N.fun;
let funLast=-1;
function funLine(){let i;do{i=Math.floor(Math.random()*FUN.length)}while(FUN.length>1&&i===funLast);funLast=i;return FUN[i].replace("{a}",S.names.a).replace("{b}",S.names.b);}
window.SAFun=funLine;
let busyT=null;
function setBusy(on,stage,pct){
  const bar=$("#busyBar");if(!bar)return;
  if(!on){bar.hidden=true;clearInterval(busyT);busyT=null;return;}
  if(bar.hidden){bar.hidden=false;$("#busyFun").textContent=funLine();clearInterval(busyT);busyT=setInterval(()=>{$("#busyFun").textContent=funLine();},2800);}
  if(stage!==undefined)$("#busyStage").textContent=stage;
  const wrap=$("#busyPct").parentNode;
  if(typeof pct==="number"){wrap.classList.remove("indet");$("#busyPct").style.width=Math.max(4,Math.min(100,pct))+"%";}
  else{wrap.classList.add("indet");$("#busyPct").style.width="30%";}
}
window.SABusy=setBusy;
/* ---------- check off to Trakt ---------- */
let syncT=null;
function pendingTicks(){return TICKS.filter(t=>t.status==="wacht"&&!(t.to&&Object.keys(t.to).length)).concat([...S.wl.values()].filter(w=>w.status==="wacht"||w.status==="verwijder"));}
/* send check-offs and watchlist changes to Trakt shortly after a tap (the engine does the work) */
function maybeSync(now){
  if(!pendingTicks().length)return;
  clearTimeout(syncT);syncT=setTimeout(()=>window.SAApp.runSync(),now?6500:8000);/* after the 6 s Undo toast, so Undo always works */
}
/* without Trakt (and alone, outside the demo) a check-off or watchlist change can never be sent: say so instead of pretending */
async function canSend(){const A=window.SAApp;if(!A||!A.linked)return true;
  if(A.demo()||A.inCouch()||await A.linked())return true;
  toast(esc(tx("Link Trakt first to check off episodes and use the watchlist.")),'<button class="linkbtn" type="button" data-linktrakt="1">'+tx("Link Trakt")+'</button>');return false;}
/* which phone made the check-off: that one sends it to Trakt */
function phone(){const s=window.SAHooks&&window.SAHooks.seat&&window.SAHooks.seat();return s?{ph:s}:{};}
async function addTick(sid,s,e){
  if(!(await canSend()))return false;
  const t={sid,s,e,at:Date.now(),status:"wacht",by:QR.me||"a",...phone()};
  const ref=db.collection("ticks").doc();
  TICKS=TICKS.concat([{id:ref.id,...t}]);renderTonight();renderRate();
  toast(esc(tx(SOLO?"{show} {ep} checked off":"{show} {ep} checked off for you both",{show:byId.get(sid)?.t||"",ep:epCode([s,e])})),'<button class="linkbtn" type="button" data-undo="'+ref.id+'">'+tx("Undo")+'</button>');
  await queue(ref.path,()=>ref.set(t));
  maybeSync(true);
  finaleCheck(sid,[[s,e]]);
}
/* ---------- check off episodes from the episode list (any show, also new ones) ---------- */
const EPS={sid:null,seasons:[],S:1,req:0,busy:new Set()};
function showById(id){return byId.get(id)||C.find(x=>x.id===id)||(typeof FIND!=="undefined"&&FIND.get(id))||null;}
function seenUpTo(id){ // furthest episode watched according to Trakt + check-offs
  const e=effEP(id);let far=e?[e[1],e[2]]:[0,0];
  // older check-offs are in Trakt's history by now; not there means removed on Trakt. Only without any history do they still count
  const old=!EP[id]&&byId.has(id);
  for(const t of TICKS)if(t.sid===id&&t.status!=="fout"&&(old||notInEP(t))&&(t.s>far[0]||(t.s===far[0]&&t.e>far[1])))far=[t.s,t.e];
  return far;}
async function openEps(id){
  const c=showById(id);
  EPS.sid=id;EPS.seasons=[];const req=++EPS.req; // answers of an earlier opening no longer count
  $("#epTitle").textContent=c?c.t:tx("Episodes");$("#epTrakt").hidden=!(c&&c.sl);if(c&&c.sl)$("#epTrakt").href=traktUrl(c);
  $("#epSeasons").innerHTML="";$("#epList").innerHTML='<p class="small muted">'+tx("Loading episodes…")+'</p>';
  $("#epSheet").hidden=false;document.body.style.overflow="hidden";
  renderRecap(id);
  try{
    const r=await fetch("https://api.trakt.tv/shows/"+id+"/seasons?extended=episodes,full",{headers:TRAKT_HDR});
    if(!r.ok)throw new Error(tx("Trakt error {code}",{code:r.status}));
    const data=await r.json();if(EPS.sid!==id||EPS.req!==req)return;
    EPS.seasons=(data||[]).filter(s=>s.number>0&&(s.episodes||[]).length).map(s=>({n:s.number,eps:s.episodes.map(e=>({n:e.number,t:e.title||"",a:e.first_aired||null}))}));
    const far=seenUpTo(id);
    // start at the season with the next episode
    const nxt=EPS.seasons.find(s=>s.n>far[0]||(s.n===far[0]&&s.eps.some(e=>e.n>far[1])));
    EPS.S=nxt?nxt.n:(EPS.seasons.length?EPS.seasons[EPS.seasons.length-1].n:1);
    renderEps();
  }catch(e){if(EPS.sid===id&&EPS.req===req)$("#epList").innerHTML='<p class="small muted">'+esc(loadErr(e))+'</p>';}
}
/* not aired yet? No date also means not yet, unless the show has ended, has no dates at all, or a later episode did air */
function notAired(s,e,id=EPS.sid,seasons=EPS.seasons){
  if(e.a)return Date.parse(e.a)>Date.now();
  const c=showById(id);if(c&&(c.st==="e"||c.st==="c"))return false;
  let dates=false;
  for(const q of seasons)for(const x of q.eps){if(!x.a)continue;dates=true;if((q.n>s||(q.n===s&&x.n>e.n))&&Date.parse(x.a)<=Date.now())return false;}
  return dates;
}
function closeEps(){$("#epSheet").hidden=true;document.body.style.overflow="";EPS.sid=null;}
function renderEps(){
  const id=EPS.sid;if(!id)return;const far=seenUpTo(id);
  $("#epSeasons").innerHTML=EPS.seasons.map(s=>'<button type="button" data-eps-s="'+s.n+'" aria-pressed="'+(s.n===EPS.S)+'">'+tx("Season {n}",{n:s.n})+'</button>').join("");
  const s=EPS.seasons.find(x=>x.n===EPS.S);
  $("#epList").innerHTML=s?s.eps.map(e=>{const seen=s.n<far[0]||(s.n===far[0]&&e.n<=far[1]);const fut=notAired(s.n,e);
    return '<button type="button" class="ep'+(seen?" seen":"")+(fut?" future":"")+'" data-epmark="'+s.n+':'+e.n+'"><span class="ck">'+(seen?"\u2713":"")+'</span><span class="no">'+epCode([s.n,e.n])+'</span><span class="tt">'+esc(fut?tx("Not aired yet"):e.t)+'</span></button>';}).join(""):'<p class="small muted">'+tx("No episodes found.")+'</p>';
  const cur=$("#epSeasons [aria-pressed=true]");if(cur)cur.scrollIntoView({inline:"center",block:"nearest"});
}
/* previously on + pause, at the top of the episode sheet */
async function renderRecap(id){
  const box=$("#epRecap");const s=byId.get(id);const far=seenUpTo(id);
  if(!s||!far[0]){box.hidden=true;box.innerHTML="";return;}
  const e=effEP(id);const last=(e&&e[4])||s.lw;const days=daysSince(last);
  const pz=PAUSED.has(id);
  box.hidden=false;
  box.innerHTML='<div class="rtop"><span>'+tx("Last watched:")+' <b>'+epCode(far)+'</b>'+(days<9000?' · '+(days===0?tx("today"):days===1?tx("yesterday"):tx("{n} days ago",{n:days})):"")+'</span><button class="linkbtn" type="button" data-pause="'+id+'">'+(pz?tx("Resume"):tx("Pause"))+'</button></div>'+(window.SAApp&&SAApp.demo&&SAApp.demo()?'<p class="small muted">'+esc(tx("Demo: {a} and {b} have already watched this.",{a:S.names.a,b:S.names.b}))+'</p>':'')+'<div id="recapTxt"></div>';
  const meta=META[id]||{};
  if(!window.SARecap||!meta.tm)return;
  const r=await window.SARecap(meta.tm,far[0],far[1]);if(EPS.sid!==id||!r||!r.text)return;
  const t=$("#recapTxt");if(!t)return;
  t.innerHTML='<details'+(days>=30?" open":"")+'><summary>'+tx("Previously on")+' '+esc(epCode(far))+(r.title?" · "+esc(r.title):"")+'</summary><p>'+esc(r.text)+'</p><p class="small muted">'+tx("About the last episode you watched, so no spoilers for what's next.")+'</p></details>';
}
async function togglePause(id){
  const on=!PAUSED.has(id);const s=byId.get(id);
  on?PAUSED.add(id):PAUSED.delete(id);renderTonight();if(EPS.sid===id)renderRecap(id);
  const ref=db.collection("paused").doc(String(id));
  toast(esc(tx(on?"{show} paused: no longer in Keep watching":"{show} is back in Keep watching",{show:s?s.t:""})));
  await queue(ref.path,()=>on?ref.set({sid:id,at:Date.now()}):ref.delete());
}
/* after the last episode of a season: ask for a score */
function finaleCheck(id,eps,seasons){
  const sc=(META[id]||{}).sc||{};let fin=null;
  for(const [s,e] of eps){let n=sc[s]||sc[String(s)];
    if(!n&&seasons){const x=seasons.find(q=>q.n===s);if(x)n=Math.max(...x.eps.map(q=>q.n));}
    if(n&&e===n)fin=s;}
  if(fin==null)return;
  const s=showById(id);if(!s)return;
  setTimeout(()=>openFinale(id,fin),900);
}
let FIN=null;
function openFinale(id,season){
  // something else is open (Pick together, episodes, ...): wait until it is closed instead of covering it
  if(document.querySelector(".sheet:not([hidden]),.qr:not([hidden]),#welcome,#tour")||settingsOpen()){setTimeout(()=>openFinale(id,season),700);return;}
  const s=showById(id);if(!s)return;FIN={id,season,done:{}};$("#finClose").textContent=tx("Later");
  $("#finTitle").textContent=tx("Season {n} of {show} is done!",{n:season,show:s.t});
  $("#finText").textContent=tx("What do you think of the show now? Your scores improve the recommendations.");
  renderFinPicks();$("#finSheet").hidden=false;document.body.style.overflow="hidden";
}
function renderFinPicks(){
  if(!FIN)return;const id=FIN.id;
  $("#finPicks").innerHTML=PP.map(p=>{const cur=S.r[p][id];let h="";
    for(let v=0;v<5;v++)h+='<button type="button" data-p="'+p+'" data-id="'+id+'" data-v="'+v+'" aria-pressed="'+(cur===v)+'" title="'+LBL[v]+'">'+v+'</button>';
    return '<div class="frow2"><b class="'+p+'">'+esc(S.names[p])+'</b><div class="pick '+p+'" role="group" aria-label="'+esc(tx("Score by {name}",{name:S.names[p]}))+'">'+h+'</div></div>';}).join("")+'<p class="finlegend">0 = '+LBL[0]+' · 2 = '+LBL[2]+' · 4 = '+LBL[4]+'</p>';
}
/* "what do you think now?": the score that was already there counts too, so tapping it again keeps it (elsewhere that clears it) */
function finPick(p,v){
  const f=FIN;if(!f)return;
  if(S.r[p][f.id]!==v)setScore(p,f.id,v);else if(window.SABuzz)SABuzz();
  f.done[p]=true;$("#finClose").textContent=tx("Done");renderFinPicks();
  const b=$('#finPicks [data-p="'+p+'"][data-v="'+v+'"]');if(b)b.focus({preventScroll:true});
  if(PP.every(q=>f.done[q])){clearTimeout(f.t);f.t=setTimeout(()=>{if(FIN===f)closeFinale();},900);}
}
function closeFinale(){$("#finSheet").hidden=true;document.body.style.overflow="";FIN=null;}
async function markUpTo(S,E){
  // the sheet can switch to another show while this one is being looked up: hold on to what was tapped
  const id=EPS.sid,seasons=EPS.seasons;if(!id||EPS.busy.has(id))return;
  const tap=(seasons.find(s=>s.n===S)||{eps:[]}).eps.find(e=>e.n===E);if(tap&&notAired(S,tap)){toast(tx("That episode hasn't aired yet."));return;}
  EPS.busy.add(id);const tt=$('#epList [data-epmark="'+S+':'+E+'"] .tt');if(tt)tt.textContent=tx("Checking off…");
  try{if(!(await canSend())){if(EPS.sid===id)renderEps();return;}await addLiveShow(id);}finally{EPS.busy.delete(id);}
  const far=seenUpTo(id);const c=showById(id);
  const todo=[];
  for(const s of seasons)for(const e of s.eps){
    if(s.n>S||(s.n===S&&e.n>E))continue;
    if(s.n<far[0]||(s.n===far[0]&&e.n<=far[1]))continue;
    if(notAired(s.n,e,id,seasons))continue;
    todo.push([s.n,e.n]);}
  if(!todo.length){if(EPS.sid===id)renderEps();toast(tx("Those were already marked as watched."));return;}
  const at=Date.now();const ids=[];
  for(let i=0;i<todo.length;i++){
    const [s,e]=todo[i];const t={sid:id,s,e,at:at+i,status:"wacht",by:QR.me||"a",...phone()};
    const ref=db.collection("ticks").doc();ids.push(ref.id);TICKS=TICKS.concat([{id:ref.id,...t}]);
    queue(ref.path,()=>ref.set(t));}
  if(window.SABuzz)SABuzz();
  if(EPS.sid===id)closeEps();renderTonight();renderRate();
  toast(esc(tx(todo.length>1?SOLO?"{show} up to {ep} checked off ({n} episodes)":"{show} up to {ep} checked off for you both ({n} episodes)":SOLO?"{show} {ep} checked off":"{show} {ep} checked off for you both",{show:c?c.t:"",ep:epCode([S,E]),n:todo.length})),'<button class="linkbtn" type="button" data-undos="'+ids.join(",")+'">'+tx("Undo")+'</button>');
  maybeSync(true);
  finaleCheck(id,todo,seasons);
}
async function undoTicks(list){for(const id of list)await undoTick(id,true);toast(tx("Undone"));}
async function undoTick(id,quiet){
  const t=TICKS.find(x=>x.id===id);if(!t)return;
  if(t.status!=="wacht"||(t.to&&Object.keys(t.to).length)){const c=showById(t.sid);toast(esc(tx("Already sent to Trakt. Remove it there if it was a mistake.")),c&&c.sl?'<a class="linkbtn" href="https://trakt.tv/shows/'+encodeURIComponent(c.sl)+'" target="_blank" rel="noopener">'+esc(tx("Open on Trakt"))+'</a>':"");return;}
  TICKS=TICKS.filter(x=>x.id!==id);renderTonight();renderRate();if(!quiet)toast(tx("Undone"));
  const ref=db.collection("ticks").doc(id);queue(ref.path,()=>ref.delete());
}
/* ---------- watchlist (shared account: counts for both of you) ---------- */
function onWl(c){const w=S.wl.get(c.id);if(w&&w.status==="fout")return w.op?w.op==="remove":!!c.wl;/* Trakt refused it: nothing changed */if(w)return w.status!=="verwijder"&&w.status!=="weg";return !!c.wl;}
async function toggleWatch(id){
  if(!(await canSend()))return;
  const c=byId.get(id)||C.find(x=>x.id===id)||(typeof FIND!=="undefined"&&FIND.get(id));if(!c)return;
  const on=onWl(c);const w=S.wl.get(id);const ref=db.collection("watch").doc(String(id));
  if(!on){
    const doc={sid:id,op:"add",status:"wacht",at:Date.now(),by:QR.me||"a"};
    S.wl.set(id,{...doc,id:String(id)});addLiveShow(id);
    toast(esc(tx("{show} is on your watchlist",{show:c.t})));
    await queue(ref.path,()=>ref.set(doc));
  }else{
    if(w&&w.status==="wacht"){S.wl.delete(id);toast(tx("Removed from the watchlist"));await queue(ref.path,()=>ref.delete());}
    else{const doc={sid:id,op:"remove",status:"verwijder",at:Date.now(),by:QR.me||"a"};S.wl.set(id,{...doc,id:String(id)});toast(esc(tx("{show} comes off the watchlist",{show:c.t})));await queue(ref.path,()=>ref.set(doc));}
  }
  invalidateRec();renderRecs();renderTonight();if(UI.tab==="find")renderFind();maybeSync(true);
}
function toast(html,extra){const el=$("#toast");el.innerHTML='<span>'+html+'</span>'+(extra||"");el.hidden=false;clearTimeout(window.SAToastT);window.SAToastT=setTimeout(()=>{el.hidden=true;},6000);}

/* ---------- data ---------- */
function candObj(x){return {id:x[0],sl:x[1],t:x[2],y:x[3],g:x[4]?x[4].split("|"):[],n:x[5],c:x[6],r:x[7],v:x[8],st:x[9],ae:x[10],o:x[11],l:x[12]?x[12].split(",").map(s=>s.split(":").map(Number)):[],rec:x[13],wl:x[14]};}
/* take a show from Discover straight into the recommendations (with TMDB data, kept) */
async function addLiveShow(id){
  if(byId.get(id)||C.find(x=>x.id===id))return;
  const f=typeof FIND!=="undefined"&&FIND.get(id);
  let res=null;
  if(window.SAHooks&&window.SAHooks.addShow){try{res=await window.SAHooks.addShow(id);}catch(e){console.warn(e);}}
  if(!res&&f){const txt=(typeof NLTXT!=="undefined"&&NLTXT.get(id))||f.o||"";
    res={row:[f.id,f.sl,f.t,f.y,f.g.join("|"),f.n,"",f.r,f.v,f.st||"r",f.ae,txt,"",0,1],meta:f.pp?{tp:f.pp}:{}};}
  if(!res||C.find(x=>x.id===id))return;
  META[id]=Object.assign(META[id]||{},res.meta);C.push(candObj(res.row));
  MD=null;invalidateRec();renderRecs();renderTonight();if(UI.tab==="find")renderFind();
}
function unpack(d){
  gen=d.gen;META=d.m||{};mAt=d.mAt||"";EP=d.ep||{};EPAT=d.epAtMs||0;MON=d.mon||null;
  RW={};for(const k in (d.rw||{}))RW[k]=d.rw[k].split(",").map(s=>s.split(":").map(Number));
  W=d.w.map(x=>({id:x[0],sl:x[1],t:x[2],y:x[3],g:x[4]?x[4].split("|"):[],n:x[5],c:x[6],r:x[7],v:x[8],st:x[9],ae:x[10],p:x[11],lw:x[12]}));
  C=d.c.map(candObj);
  W.forEach(s=>byId.set(s.id,s));
}
let P={};
function thumb(s,cls){const u=P[s.id];return u?'<img class="'+(cls||"thumb")+'" src="'+u+'" alt="" loading="lazy" decoding="async">':'';}
function dateNL(s){if(!s)return"";const [y,m,d]=s.split("-").map(Number);return I18N.date(d,MONTHS[m-1],y)}
function shortDate(s){if(!s)return"";const [y,m,d]=s.split("-").map(Number);return I18N.date(d,MONTHS[m-1])}
function daysSince(s){if(!s)return 9999;const n=new Date();n.setHours(12,0,0,0);return Math.max(0,Math.round((n-new Date(s+"T12:00:00"))/864e5));}/* whole calendar days on this phone */
function provs(id){return (META[id]&&META[id].pv)||[];}
function runtime(id){return META[id]&&META[id].rt||null;}
/* chosen services may come from the welcome list; match them to the names in the data (Apple TV+ = Apple TV, Paramount Plus = Paramount+) */
const svcKey=n=>String(n).toLowerCase().replace(/\s*(\+|plus)$/,"").replace(/\s+/g," ").trim();
function svcFix(){if(!S.services||!S.services.length)return;const all=allProviders();if(!all.length)return;const m=new Map(all.map(p=>[svcKey(p),p]));const fixed=S.services.map(n=>m.get(svcKey(n))||n);if(fixed.some((n,i)=>n!==S.services[i]))S.services=[...new Set(fixed)];}
function onMine(id){const pv=provs(id);if(!pv.length)return false;if(!S.services||!S.services.length)return true;return pv.some(p=>S.services.includes(p));}

/* watch status based on Trakt: watched episodes versus aired */
/* check-offs since the last refresh count right away */
/* episodes between (S,E) and the last aired one la, with season lengths from TMDB */
function epsBetween(id,S,E,la){if(!la||la[0]<S||(la[0]===S&&la[1]<=E))return 0;if(la[0]===S)return la[1]-E;
  const sc=(META[id]&&META[id].sc)||{};let n=Math.max(0,(sc[S]||E)-E);for(let k=S+1;k<la[0];k++)n+=sc[k]||0;return n+la[1];}
/* not in the last fetched history yet: still waiting, or sent after it was fetched */
function notInEP(t){if(t.status==="fout")return false;const sent=Math.max(t.syncedAt||0,...Object.values(t.to||{}).map(Number));return t.at>EPAT||(sent?sent>EPAT:t.status==="wacht");}
function effEP(id){
  const mine=TICKS.filter(t=>t.sid===id&&notInEP(t));
  let e=EP[id];
  // a show you just started: no history yet, so begin before episode 1 and let the check-offs count
  if(!e){if(!mine.length||byId.has(id))return e;const c=C.find(x=>x.id===id);e=[0,1,0,(c&&c.ae)||0,null];}
  let [u,S,E,left,at]=e;
  for(const t of mine.sort((a,b)=>a.s-b.s||a.e-b.e)){if(t.s>S||(t.s===S&&t.e>E)){S=t.s;E=t.e;left=Math.max(0,left-1);u++;}}
  if(mine.length)at=locIso(new Date(Math.max(...mine.map(t=>t.at))));
  // daily check (meta/fresh): new episodes since the last refresh
  const f=FRESH.at>EPAT&&FRESH.items[id];
  if(f&&f.la)left=Math.max(left,epsBetween(id,S,E,f.la));
  return [u,S,E,left,at];
}
/* progress: exact from the episode history (EP) when there is one, otherwise an estimate */
function nextEp(s,S,E){const sc=(META[s.id]&&META[s.id].sc)||{};return E<(sc[S]||0)?[S,E+1]:[S+1,1];}
function epCode(x){return "S"+String(x[0]).padStart(2,"0")+"E"+String(x[1]).padStart(2,"0");}
function statusOf(s){
  const best=Math.max(S.r.a[s.id]??-1,S.r.b[s.id]??-1);
  const fr=FRESH.at>EPAT&&FRESH.items[s.id];
  const nx=fr?fr.nx:(META[s.id]&&META[s.id].nx);
  const e=effEP(s.id);
  if(e){
    const [u,Sx,Ex,left,at]=e;const ae=Math.max(s.ae||0,u);const days=daysSince(at||s.lw);
    const ended=s.st==="e"||s.st==="c";
    const gap=Math.max(0,(s.ae||0)-u);
    // aired after the furthest one you watched; the rest of the gap are episodes you skipped earlier on
    const sc=(META[s.id]&&META[s.id].sc)||{};let pos=Ex;for(let k=1;k<Sx;k++)pos+=sc[k]||0;
    const ahead=Math.max(0,(s.ae||0)-Math.max(u,pos));
    if(left>0){
      const nse=nextEp(s,Sx,Ex),nxt=epCode(nse);
      if(days<=120)return {k:"nieuw",n:left,l:tx(left===1?"1 episode to go · next {ep}":"{n} episodes to go · next {ep}",{n:left,ep:nxt}),u,ae,cls:"new",next:nxt,nse};
      if(best>=3)return {k:"achter",n:left,l:tx("Behind · {n} to go · next {ep}",{n:left,ep:nxt}),u,ae,cls:"busy",next:nxt,nse};
      return {k:"gestopt",n:left,l:tx("Stopped · {n} to go",{n:left}),u,ae,cls:"stop",next:nxt,nse};
    }
    // Trakt counts more aired episodes than TMDB: the next episode is already out
    if(!ended&&gap>0&&gap<=3&&!ahead){ // only a skipped episode is left: nothing to check off here (the button says "In Trakt")
      return {k:days<=120?"nieuw":best>=3?"achter":"gestopt",n:gap,l:tx(gap===1?"1 episode skipped":"{n} episodes skipped",{n:gap}),u,ae,cls:days<=120?"new":"busy"};}
    if(!ended&&ahead>0&&gap<=3){const nse=nextEp(s,Sx,Ex),nxt=epCode(nse);
      if(days<=120)return {k:"nieuw",n:gap,l:tx(gap===1?"1 episode to go · next {ep}":"{n} episodes to go · next {ep}",{n:gap,ep:nxt}),u,ae,cls:"new",next:nxt,nse};
      return {k:best>=3?"achter":"gestopt",n:gap,l:tx("Behind · {n} to go",{n:gap}),u,ae,cls:"busy",next:nxt,nse};}
    if(ended)return {k:"uitgekeken",l:tx("Finished"),u,ae};
    return {k:"bij",l:nx?tx("New episode {date}",{date:shortDate(nx)}):tx("Caught up · waiting for a new season"),u,ae,nx};
  }
  const ae=s.ae||0,u=Math.min(s.p||0,ae||s.p||0),frac=ae?u/ae:1,days=daysSince(s.lw);
  if(frac>=0.9){
    if(s.st==="e"||s.st==="c")return {k:"uitgekeken",l:tx("Finished"),u,ae};
    if(u<ae)return {k:"nieuw",n:ae-u,l:tx(ae-u===1?"1 new episode":"{n} new episodes",{n:ae-u}),u,ae,cls:"new"};
    return {k:"bij",l:nx?tx("New episode {date}",{date:shortDate(nx)}):tx("Caught up"),u,ae,nx};
  }
  if(days<=45)return {k:"bezig",l:tx("Watching · ep. {u} of {ae}",{u,ae}),u,ae,cls:"busy"};
  if(best>=3)return {k:"achter",l:tx("Behind · {u} of {ae}",{u,ae}),u,ae,cls:"busy"};
  return {k:"gestopt",l:tx("Stopped after {u} of {ae}",{u,ae}),u,ae,cls:"stop"};
}
function moodOk(item,mk){
  const m=MOODS.find(x=>x.k===mk);if(!m||mk==="alles")return true;
  if(m.not&&item.g.some(g=>m.not.includes(g)))return false;
  if(m.g&&item.g.some(g=>m.g.includes(g)))return true;
  const kw=(META[item.id]&&META[item.id].kw)||[];
  return !!(m.kw&&kw.some(k=>m.kw.includes(k)));
}
/* something to watch tonight: at least one episode is out */
function aired(c){const nx=META[c.id]&&META[c.id].nx;return c.ae>0||c.st==="e"||!!(nx&&nx<=locIso(new Date()));}
function timeOk(id,t){if(!t)return true;const rt=runtime(id);if(!rt)return false;return t===30?rt<=36:rt<=65;}

/*MODEL*/

/* ---------- render ---------- */
let HP=new Set();
function posterUrl(id){if(HP.has(id))return "p/"+id+".webp";const m=META[id]||{};return m.pp?"https://image.tmdb.org/t/p/w185"+m.pp:m.tp?"https://"+m.tp:(P[id]||"");}
function poster(s,w,h){const u=posterUrl(s.id);return u?'<img class="poster" src="'+u+'" alt="" width="'+w+'" height="'+h+'" style="width:'+w+'px;height:'+h+'px" loading="lazy" decoding="async">':noPoster(w,h);}
/* no picture: a neutral tile of the same size, so the card doesn't collapse */
function noPoster(w,h){return '<span class="noposter poster" style="width:'+w+'px;height:'+h+'px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg></span>';}
function renderNames(){
  for(const [sel,p] of [["#nameA","a"],["#nameB","b"],["#fwA","a"],["#fwB","b"],["#twA","a"],["#twB","b"],["#qmA","a"],["#qmB","b"]]){const el=$(sel);if(el)el.textContent=S.names[p];}
  const i=initials();$("#iniA").textContent=i.a;$("#iniB").textContent=i.b;
}
function renderHead(){
  if(films()){SAFilms.head();return}
  for(const p of PP){const n=W.filter(s=>s.id in S.r[p]).length;$("#stat"+p.toUpperCase()).textContent=liveRatings?n+"/"+W.length:"–";}
  fitTitle();
}
/* the title shrinks until it fits next to the counters (narrow phones, large text, three-digit counts) */
function fitTitle(){const h=document.querySelector("header.top h1");if(!h)return;h.style.fontSize="";
  let fs=parseFloat(getComputedStyle(h).fontSize),n=0;while(h.scrollWidth>h.clientWidth+1&&fs>14&&n++<30){fs-=0.5;h.style.fontSize=fs+"px";}}
addEventListener("resize",()=>fitTitle());
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>fitTitle());
/* settings are a screen of their own: the gear, Close, any tab or the back button leave it */
function settingsOpen(){return !$("#settings").hidden}
function openSettings(on){const s=$("#settings");s.hidden=!on;document.body.classList.toggle("insettings",on);$("#gear").setAttribute("aria-expanded",on);
  if(on){$("#inA").value=S.names.a;$("#inB").value=S.names.b;}window.scrollTo({top:0});}
function picker(p,s){
  const v=S.r[p][s.id];
  let h='<div class="rater '+p+'"><div class="lbl"><i class="dot '+p+'"></i><span>'+esc(S.names[p])+'</span></div><div class="pick" role="group" aria-label="'+esc(tx("Score by {name} for {show}",{name:S.names[p],show:s.t}))+'">';
  for(let i=0;i<5;i++)h+='<button type="button" data-p="'+p+'" data-id="'+s.id+'" data-v="'+i+'" aria-pressed="'+(v===i)+'" aria-label="'+i+' '+LBL[i]+'">'+i+'<small>'+LBL[i]+'</small></button>';
  h+='<button type="button" class="ns" data-p="'+p+'" data-id="'+s.id+'" data-v="-1" aria-pressed="'+(v===-1)+'">'+tx("Didn't watch")+'</button></div></div>';
  return h;
}
/* whose score is it: the first letter of the name, so it doesn't depend on colour. More letters when both start the same; 1 and 2 without names */
function initials(){const nm=p=>{const n=(S.names[p]||"").trim();return n===tx(p==="a"?"Partner 1":"Partner 2")?"":n},a=Array.from(nm("a")),b=Array.from(nm("b"));
  if(!a.length||!b.length)return {a:a.length?a[0].toUpperCase():"1",b:b.length?b[0].toUpperCase():"2"};
  const cut=(x,n)=>x[0].toUpperCase()+x.slice(1,n).join("").toLowerCase();
  for(let n=1;n<4;n++)if(cut(a,n)!==cut(b,n))return {a:cut(a,n),b:cut(b,n)};
  return {a:a[0].toUpperCase()+"1",b:b[0].toUpperCase()+"2"};}
function who(p){if(SOLO)return "";return '<small class="ini" aria-hidden="true">'+esc(initials()[p])+'</small><span class="onlysr">'+esc(S.names[p])+': </span>';}
function spill(p,v){return '<span class="spill '+(v===undefined?"":v===-1?"ns ":"set ")+p+'">'+who(p)+(v===undefined?"–":v===-1?tx("n/w"):v)+'</span>';}
const OPEN=new Set();
/* no watched shows yet (Trakt not linked or still empty): explain instead of "Loading shows…" forever */
/* linked or not, known after start; an empty Trakt needs other advice than "link Trakt" */
let LINKED=null;
function checkLinked(){const A=window.SAApp;if(LINKED!==null||!A||!A.linked)return;A.linked().then(v=>{LINKED=!!v;if(!W.length){renderEmpty();renderRate();renderRecs();renderTonight();}}).catch(()=>{});}
function emptyTraktCard(){return '<div class="empty-card"><strong>'+tx("Your Trakt is still empty")+'</strong> '+tx("Find a show you've seen under Discover and tap Check off, or import your Netflix history under Settings → Data.")+
  '<div class="actions" style="margin-top:.6rem"><button class="btn primary" type="button" data-tabgo="find">'+tx("Discover shows")+'</button></div></div>';}
function noShowsCard(){const A=window.SAApp;checkLinked();if(LINKED&&!(A&&A.demo&&A.demo()))return emptyTraktCard();const demo=A&&A.startDemo&&!A.demo()&&!A.inCouch()&&LINKED===false;
  return '<div class="empty-card"><strong>'+tx("No shows yet")+'</strong> '+tx("Link Trakt to see what you've watched, or try the demo with a made-up couple.")+
    '<div class="actions" style="margin-top:.6rem"><button class="btn primary" type="button" data-linktrakt="1">'+tx("Link Trakt")+'</button>'+
    (demo?'<button class="btn ghost" type="button" data-startdemo="1">'+tx("Try the demo")+'</button>':'')+'</div></div>';}
function renderRate(){
  if(!W.length){$("#rateList").innerHTML=noShowsCard();$("#rateCount").textContent="";$("#qcta").hidden=true;return;}
  $("#qcta").hidden=false;
  const todoA=W.filter(s=>!(s.id in S.r.a)).length,todoB=SOLO?0:W.filter(s=>!(s.id in S.r.b)).length;
  $("#qctaTitle").textContent=todoA||todoB?tx("Quick rating"):tx("Everything is rated");
  $("#qctaSub").textContent=SOLO&&todoA?tx("{n} to go. One show per screen, big buttons.",{n:todoA}):(todoA||todoB)?tx("{a}: {na} to go · {b}: {nb} to go. One show per screen, big buttons.",{a:S.names.a,na:todoA,b:S.names.b,nb:todoB}):tx("New shows show up here after a refresh.");
  $("#quickBtn").hidden=!(todoA||todoB);
  const q=UI.q.trim().toLowerCase();
  let list=W.filter(s=>!q||s.t.toLowerCase().includes(q));
  if(UI.filter==="todo")list=list.filter(s=>PP.some(p=>!(s.id in S.r[p])));
  if(UI.filter==="diff")list=list.filter(s=>S.r.a[s.id]>=0&&S.r.b[s.id]>=0&&Math.abs(S.r.a[s.id]-S.r.b[s.id])>=2);
  const total=list.length;list=list.slice(0,UI.rateN);
  $("#rateCount").textContent= total? tx(UI.filter==="todo"?"{n} not yet rated by both of you · tap a show to rate":UI.filter==="diff"?"{n} where you differ by 2 points or more":"{n} · tap a show to rate",{n:tx(total===1?"1 show":"{n} shows",{n:total})}):"";
  const el=$("#rateList");
  if(!total){el.innerHTML='<div class="empty-card">'+(UI.filter==="todo"?"<strong>"+tx("All rated.")+"</strong> "+tx("Check Tonight for what to watch next."):UI.filter==="diff"?tx("No shows with a big difference yet."):tx("No show found."))+'</div>';}
  else el.innerHTML=list.map(s=>{const st=statusOf(s);const open=OPEN.has(s.id);
    return '<div class="rrow"><button class="rr" type="button" data-open="'+s.id+'" aria-expanded="'+open+'">'+poster(s,40,60)+'<span class="info"><h3>'+esc(s.t)+'</h3><span class="stt '+(st.cls||"")+'">'+esc(st.l)+'</span></span><span class="pills">'+PP.map(p=>spill(p,S.r[p][s.id])).join("")+'</span></button>'+
      (open?'<div class="rexp"><div class="meta">'+[s.y,esc(s.n),runtime(s.id)?runtime(s.id)+" min":"",s.lw?tx("last watched {date}",{date:dateNL(s.lw)}):""].filter(Boolean).join(" · ")+'</div>'+PP.map(p=>picker(p,s)).join("")+'</div>':'')+'</div>';}).join("");
  $("#rateMore").hidden=total<=UI.rateN;
}
function reason(p,o){
  const nm=S.names;
  const src=(o.srcs||[]).map(id=>byId.get(+id)).filter(Boolean).slice(0,3);
  if(src.length){
    const names=src.map(s=>s.t);
    const list=names.length>1?names.slice(0,-1).join(", ")+" "+tx("and")+" "+names[names.length-1]:names[0];
    if(p==="s"){
      if(src.length===1){const s=src[0],a=S.r.a[s.id],b=S.r.b[s.id];return tx("Similar to {list}",{list:s.t})+(a>=0&&b>=0?" ("+nm.a+" "+a+" · "+nm.b+" "+b+")":"");}
      return tx(src.every(s=>S.r.a[s.id]>=3&&S.r.b[s.id]>=3)?"Similar to {list}, which you both liked":"Similar to {list}",{list});
    }
    if(src.length===1){const v=S.r[p][src[0].id];return tx("Similar to {list}",{list:src[0].t})+(v>=0?SOLO?" ("+tx("your score: {n}",{n:v})+")":" ("+(p==="a"?nm.a:nm.b)+": "+v+")":"");}
    return tx("Similar to {list}, which {name} rated highly",{list,name:p==="a"?nm.a:nm.b});
  }
  if(o.topG)return tx(p==="s"?"Fits your taste for {genre}":"Fits the taste for {genre}",{genre:(GN[o.topG]||o.topG).toLowerCase()});
  return tx("Highly rated on Trakt");
}
function scoreHtml(r,p){
  const nm=S.names;
  const a='<span class="pa">'+(SOLO?"":esc(nm.a))+' <b class="num">'+fmt1(r.A.pr)+'</b></span>',b='<span class="pb">'+esc(nm.b)+' <b class="num">'+fmt1(r.B.pr)+'</b></span>';
  return '<div class="score"><button type="button" class="sinfo" data-sinfo="1" aria-label="'+esc(tx("What do these scores mean?"))+'">'+tx("Expected")+' <span aria-hidden="true">ⓘ</span></button>'+(p==="s"?a+b:p==="a"?a:b)+'<span class="num">Trakt ★ '+fmt1(r.c.r)+'</span></div>';
}
const CC=I18N.abroad();
const ABN={"Paramount Plus Premium":"Paramount+","Paramount Plus Essential":"Paramount+","Paramount Plus":"Paramount+","Peacock Premium":"Peacock","Peacock Premium Plus":"Peacock","Now TV":"NOW","Now TV Cinema":"NOW","BBC iPlayer":"BBC iPlayer","Amazon Prime Video":"Prime Video","Apple TV Plus":"Apple TV+","Max":"HBO Max"};
const ABPRIO=["Netflix","Prime Video","HBO Max","Disney+","Hulu","Apple TV+","Paramount+","Peacock","BBC iPlayer","ITVX","Channel 4","NOW","AMC+","Starz","MGM+"];
function abroad(id){
  const nl=new Set(provs(id));const x=(META[id]&&META[id].pvx)||{};const by={};
  for(const cc of Object.keys(CC))for(const raw of (x[cc]||[])){const p=ABN[raw.trim()]||raw.trim();if(nl.has(p))continue;const l=(by[p]=by[p]||[]);if(!l.includes(CC[cc]))l.push(CC[cc]);}
  const rank=p=>{const i=ABPRIO.indexOf(p);return i<0?99:i;};
  return Object.entries(by).filter(([p])=>rank(p)<99).sort((a,b)=>rank(a[0])-rank(b[0])||b[1].length-a[1].length);
}
function pvHtml(id){
  const pv=provs(id);const mine=S.services&&S.services.length?S.services:null;
  const sorted=mine?pv.slice().sort((x,y)=>(mine.includes(y)?1:0)-(mine.includes(x)?1:0)):pv;
  const pw=I18N.isAny&&META[id]&&META[id].pvw;const nAny=(I18N.anyCountries||[]).length;
  const where=p=>{const l=pw&&pw[p];if(!l||l.length>=nAny)return"";return' <small>· '+l.map(c=>I18N.shortCC(c)).slice(0,3).join(" ")+(l.length>3?" …":"")+'</small>';};
  let h=sorted.slice(0,3).map(p=>'<span class="pv'+(mine&&mine.includes(p)?" mine":"")+'">'+esc(p)+where(p)+'</span>').join("");
  const ab=abroad(id);
  if(!pv.length)h='<span class="pv none">'+esc(I18N.isAny?tx("Not on the big streaming services"):tx("Not in {country}",{country:I18N.country}))+'</span>';
  if(!pv.length)h+=ab.slice(0,2).map(([p,cs])=>'<span class="pv abroad" title="'+esc(tx("{service} in {where}",{service:p,where:cs.join(", ")}))+'">'+esc(p)+' · '+cs.slice(0,3).join(", ")+(cs.length>3?" +"+(cs.length-3):"")+'</span>').join("");
  if(!pv.length&&!ab.length)h='<span class="pv none">'+tx("Not streaming anywhere")+'</span>';
  return h;
}
function firstWhere(id){const pv=provs(id);if(pv.length)return pv[0];const ab=abroad(id)[0];return ab?ab[0]+" · "+ab[1][0]:"";}
function cardMeta(c){const m=META[c.id]||{};return [c.y,runtime(c.id)?"± "+runtime(c.id)+" min":"",m.ns?tx(m.ns===1?"1 season":"{n} seasons",{n:m.ns}):(c.ae?tx("{n} eps",{n:c.ae}):"")].filter(Boolean).join(" · ");}
let REC=null;
function getRec(){if(!REC)REC=recommend();return REC;}
function invalidateRec(){REC=null;}
const PLAY='<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="width:14px;height:14px"><path d="M4.5 2.8v10.4L13 8z"/></svg>';
function trailerUrl(c){const m=META[c.id]||{};return m.yt?"https://www.youtube.com/watch?v="+encodeURIComponent(m.yt):"https://www.youtube.com/results?search_query="+encodeURIComponent(c.t+" "+(c.y||"")+" trailer");}
function trailerLink(c,cls){return '<a class="'+(cls||"link")+'" href="'+trailerUrl(c)+'" target="_blank" rel="noopener" aria-label="'+esc(tx("Trailer for {show} on YouTube",{show:c.t}))+'">'+PLAY+tx("Trailer")+'</a>';}
const BM='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" style="width:14px;height:14px"><path d="M4 2.5h8v11l-4-2.6-4 2.6z"/></svg>';
const BMF='<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="width:14px;height:14px"><path d="M4 2.5h8v11l-4-2.6-4 2.6z"/></svg>';
function watchBtn(c,cls){const on=onWl(c);return '<button class="'+(cls||"linkbtn wl")+(on?" on":"")+'" type="button" data-wl="'+c.id+'" aria-pressed="'+on+'">'+(on?BMF+tx("On watchlist"):BM+tx("Watchlist"))+'</button>';}
const CHECK='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:14px;height:14px"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
function epsBtn(c,cls){return '<button class="'+(cls||"link wlb")+'" type="button" data-eps="'+c.id+'" aria-label="'+esc(tx("Check off episodes of {show}",{show:c.t}))+'">'+CHECK+tx("Check off")+'</button>';}
const traktUrl=c=>"https://app.trakt.tv/shows/"+encodeURIComponent(c.sl);
/* the poster opens the same menu as ⋯; Open on Trakt is one of the choices there */
function menuPoster(c,p,html,hero){return '<button class="plink" type="button" data-more="'+c.id+'" data-mp="'+(p||"")+'"'+(hero?' data-hero="1"':'')+' aria-label="'+esc(tx("More options for {show}",{show:c.t}))+'">'+html+'</button>';}
const MORE='<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="width:16px;height:16px"><circle cx="3" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="13" cy="8" r="1.6"/></svg>';
function moreBtn(c,p,cls,hero){return '<button class="'+(cls||"link")+' morebtn" type="button" data-more="'+c.id+'" data-mp="'+p+'"'+(hero?' data-hero="1"':'')+' aria-label="'+esc(tx("More options for {show}",{show:c.t}))+'">'+MORE+'</button>';}
function renderRecs(){
  if(!W.length){$("#recList").innerHTML=noShowsCard();$("#recMine").closest("label").hidden=true;return;}
  invalidateRec();const R=getRec();const p=UI.who;
  for(const b of document.querySelectorAll("#rWho button"))b.setAttribute("aria-pressed",b.dataset.p===p);
  const key=KEYOF(p);
  const hasSvc=S.services&&S.services.length;
  $("#recMine").closest("label").hidden=true;
  let rows=R.rows.filter(r=>!S.skip[p].has(r.c.id));
  rows=diversify(rows,key);
  $("#recNote").innerHTML=tx(rows.length===1?"1 show":"{n} shows",{n:rows.length})+(S.skip[p].size?' · <button class="linkbtn" type="button" id="unhide">'+tx("Show {n} hidden",{n:S.skip[p].size})+'</button>':'');
  const total=rows.length;rows=rows.slice(0,UI.recN);
  $("#recList").innerHTML=rows.map((r,i)=>{const c=r.c;const o=r[key];
    return '<article class="rcard">'+menuPoster(c,p,poster(c,76,114))+'<div class="info"><div style="display:flex;gap:8px;align-items:center;justify-content:space-between"><span class="rank num">#'+(i+1)+'</span><span class="rtop">'+(onWl(c)?'<span class="badge2">'+tx("On your watchlist")+'</span>':'')+moreBtn(c,p,"link")+'</span></div>'+
      '<h3>'+esc(c.t)+'</h3><div class="meta num">'+cardMeta(c)+'</div><div class="pvs">'+pvHtml(c.id)+'</div>'+
      '<p class="why">'+esc(reason(p,o))+'</p><p class="desc clamp2">'+esc(c.o)+'</p>'+scoreHtml(r,p)+
      '<div class="actions">'+trailerLink(c)+watchBtn(c,"link wlb")+epsBtn(c)+'</div></div></article>';}).join("")||'<div class="empty-card">'+tx("No recommendations with these settings.")+'</div>';
  $("#recMore").hidden=total<=UI.recN;
}

/* ---------- vanavond ---------- */
/* A friendly message for failed loads: no "Failed to fetch" jargon when the phone is just offline. */
function loadErr(e){const m=String(e&&e.message||e);return /resolve host|No address associated|Failed to connect|Failed to fetch|timed? ?out|Network|ENOTFOUND|SocketException|Load failed/i.test(m)?tx("Can't reach Trakt. Check your connection and try again."):tx("Couldn't load right now ({why}). Try again in a moment.",{why:m});}
function allProviders(){const cnt={};for(const id in META)for(const p of (META[id].pv||[]))cnt[p]=(cnt[p]||0)+1;return Object.entries(cnt).filter(x=>x[1]>=2).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);}
function eligibleWatch(s,who){
  const ra=S.r.a[s.id],rb=S.r.b[s.id];
  if(who==="s")return ra!==-1&&rb!==-1&&!(ra<=1&&rb<=1)&&!(ra===0||rb===0);
  const v=S.r[who][s.id];return v!==-1&&!(v<=1);
}
function renderTonight(){
  if(!W.length)return;
  const who=UI.tWho=EVE.who();$("#tWho").setAttribute("aria-label",tx("Who's watching"));
  for(const b of document.querySelectorAll("#tWho button"))b.setAttribute("aria-pressed",b.dataset.p===who);
  for(const b of document.querySelectorAll("#tTime button"))b.setAttribute("aria-pressed",+b.dataset.t===UI.tTime);
  $("#tMood").innerHTML=MOODS.map(m=>'<button type="button" data-mood="'+m.k+'" aria-pressed="'+(m.k===UI.tMood)+'">'+m.l+'</button>').join("");
  const cur=new Set(S.services||[]);
  const svcAll=allProviders(),SVC_TOP=8,svcShow=UI.svcAll?svcAll:svcAll.filter((p,i)=>i<SVC_TOP||cur.has(p)),svcHid=svcAll.length-svcShow.length;
  $("#svcChips").innerHTML=svcShow.map(p=>'<button type="button" data-svc="'+esc(p)+'" aria-pressed="'+cur.has(p)+'">'+esc(p)+'</button>').join("")+
    (svcHid>0||UI.svcAll&&svcAll.length>SVC_TOP?'<button type="button" class="svcmore" id="svcMore" aria-expanded="'+!!UI.svcAll+'">'+(UI.svcAll?tx("Show fewer"):tx("+{n} more",{n:svcHid}))+'</button>':"");
  const hasSvc=S.services&&S.services.length;
  $("#svcHint").textContent=tx("Just a highlight: your services are marked in orange. Recommendations always come from every service.");
  $("#tAll").closest("label").hidden=true;
  const moodL=(MOODS.find(m=>m.k===UI.tMood)||MOODS[0]).l;
  const nF=(UI.tTime?1:0)+(UI.tMood!=="alles"?1:0);
  $("#fCount").textContent=nF?tx("Filters")+" · "+nF:tx("Filters");$("#fBtn").classList.toggle("has",nF>0);$("#fBtn").setAttribute("aria-label",nF?tx("Filters, {n} active",{n:nF}):tx("Filters"));
  $("#fSum").textContent=[UI.tTime===30?tx("Short episodes"):UI.tTime===60?tx("Up to an hour"):tx("Any length"),UI.tMood==="alles"?tx("in the mood for anything"):tx("in the mood for {mood}",{mood:moodL.toLowerCase()}),tx("all services")].join(" · ");
  $("#filters").hidden=!UI.fOpen;$("#fBtn").setAttribute("aria-expanded",!!UI.fOpen);
  // keep watching: everything with episodes to go, like Trakt's "Watching"
  const order={nieuw:0,bezig:1,achter:2,gestopt:3};
  // shows checked off since the last refresh that aren't in the watched list yet (new starts) show up right away
  const wIds=new Set(W.map(s=>s.id)),started=[...new Set(TICKS.filter(t=>notInEP(t)&&!wIds.has(t.sid)).map(t=>t.sid))].map(id=>C.find(x=>x.id===id)).filter(Boolean);
  let cont=W.concat(started).map(s=>({s,st:statusOf(s)})).filter(x=>x.st.k in order);
  const paused=cont.filter(x=>PAUSED.has(x.s.id));cont=cont.filter(x=>!PAUSED.has(x.s.id));
  const lastAt=s=>{const e=effEP(s.id);return (e&&e[4])||s.lw||"";};
  cont.sort((x,y)=>(x.st.k==="nieuw"?0:1)-(y.st.k==="nieuw"?0:1)||(lastAt(y.s)>lastAt(x.s)?1:-1));
  const pend=pendingTicks().length;
  $("#contCount").textContent=(cont.length?tx(cont.length===1?"1 show":"{n} shows",{n:cont.length}):"")+(pend&&!lsGet("totc.demo",false)?" · "+tx(pend===1?"1 episode going to Trakt…":"{n} episodes going to Trakt…",{n:pend}):"");
  const pcard=({s,st})=>{const pct=st.ae?Math.round(st.u/st.ae*100):0;const pv=firstWhere(s.id);
    const old=st.k==="gestopt"||st.k==="achter";
    const show=traktUrl(s);
    const check='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';
    const btn=st.nse
      ?'<button class="tick" type="button" data-tick="'+s.id+':'+st.nse[0]+':'+st.nse[1]+'" aria-label="'+esc(tx("Mark {show} {ep} as watched",{show:s.t,ep:st.next}))+'">'+check+esc(st.next)+'</button>'
      :'<a class="tick ghost" href="'+show+'" target="_blank" rel="noopener" title="'+esc(tx("Skipped episode: check it off in Trakt"))+'">'+tx("In Trakt")+'</a>';
    return '<div class="pcard'+(old?' old':'')+'"><div class="pwrap"><button class="pwrap" type="button" data-eps="'+s.id+'" aria-label="'+esc(tx("More for {show}: previously on, episodes, pause",{show:s.t}))+'">'+poster(s,112,168)+(st.n?'<span class="badge'+(st.k==="nieuw"?"":" dim")+'">+'+st.n+'</span>':'')+(old?'<span class="oldtag">'+tx("Not watched in a while")+'</span>':'')+'<span class="bar"><i style="width:'+pct+'%"></i></span></button>'+('<button class="pmore" type="button" data-eps="'+s.id+'" aria-label="'+esc(tx("More for {show}: previously on, episodes, pause",{show:s.t}))+'">&#8943;</button>')+'</div><h3 class="clamp2">'+esc(s.t)+'</h3><span class="meta one">'+(pv?esc(pv):tx("Not streaming"))+'</span>'+btn+'</div>';};
  $("#contList").innerHTML=cont.map(pcard).join("")||'<div class="empty-card" style="flex:1">'+tx("Nothing to keep watching right now. Check off an episode with Check off on any show, and it appears here.")+'</div>';
  $("#pausedBtn").hidden=!paused.length;$("#pausedBtn").textContent=paused.length?(UI.showPaused?tx("Hide paused"):tx("Paused ({n})",{n:paused.length})):"";
  $("#pausedList").hidden=!(paused.length&&UI.showPaused);$("#pausedList").innerHTML=UI.showPaused?paused.map(pcard).join(""):"";
  renderSoon();

  // keuze
  const R=getRec();const key=who==="s"?"S":who.toUpperCase();
  let rows=R.rows.filter(r=>!S.skip[who].has(r.c.id)&&(aired(r.c)||r.c.id===UI.tSel)&&timeOk(r.c.id,UI.tTime)&&moodOk(r.c,UI.tMood));
  rows=diversify(rows,key);
  const n=rows.length;
  if(!n){$("#heroWrap").innerHTML=(!C.length&&!W.length)?noShowsCard():'<div class="empty-card">'+(C.length?tx("Nothing found with these choices. Change something under Filters."):tx("No recommendations yet. Rate a few shows you've watched under Us, and refresh."))+'</div>';$("#alts").innerHTML="";$("#altHead").hidden=true;return;}
  const start=(UI.tPage*3)%n;
  let set=[0,1,2].map(i=>rows[(start+i)%n]).filter((r,i,a)=>r&&a.indexOf(r)===i);
  if(UI.tSel){const sel=rows.find(r=>r.c.id===UI.tSel);if(sel){set=[sel].concat(set.filter(r=>r!==sel)).slice(0,3);}}
  const h=set[0],c=h.c,o=h[key];
  $("#heroWrap").innerHTML='<article class="hero"><div class="top">'+menuPoster(c,who,poster(c,132,198),true)+'<div class="info"><span class="kicker">'+(who==="s"?tx("For the two of you"):esc(tx("For {name}",{name:S.names[who]})))+'</span><h3>'+esc(c.t)+'</h3><div class="meta num">'+cardMeta(c)+'</div><div class="pvs">'+pvHtml(c.id)+'</div><p class="why">'+esc(reason(who,o))+'</p></div></div>'+
    '<p class="desc clamp3">'+esc(c.o)+'</p>'+scoreHtml(h,who)+
    '<div class="actions">'+trailerLink(c,"btn primary")+watchBtn(c,"btn wlb")+epsBtn(c,"btn")+moreBtn(c,who,"btn iconly",true)+'</div></article>';
  $("#altHead").hidden=set.length<2;
  $("#alts").innerHTML=set.slice(1).map(r=>{const c=r.c;return '<button class="alt" type="button" data-sel="'+c.id+'" aria-label="'+esc(tx("Make {show} the pick",{show:c.t}))+'">'+poster(c,64,96)+'<span class="info"><h3>'+esc(c.t)+'</h3><span class="meta num">'+cardMeta(c)+'</span><span class="pvs">'+pvHtml(c.id)+'</span><span class="why clamp2">'+esc(reason(who,r[key]))+'</span></span></button>';}).join("");
}

/* ---------- smaak ---------- */
function renderTaste(){
  // without shows these would open to nothing
  for(const el of document.querySelectorAll("[data-taste]"))el.hidden=!W.length;
  if(!W.length)return;
  const nm=S.names;const both=W.filter(s=>S.r.a[s.id]>=0&&S.r.b[s.id]>=0);
  const agree=both.filter(s=>Math.abs(S.r.a[s.id]-S.r.b[s.id])<=1).length;
  const avg=p=>{const v=W.map(s=>S.r[p][s.id]).filter(x=>x>=0);return v.length?v.reduce((a,b)=>a+b,0)/v.length:null};
  const aa=avg("a"),ab=avg("b");
  $("#kpis").innerHTML='<div class="kpi"><b class="num">'+both.length+'</b><span>'+tx("rated by both")+'</span></div>'+
    '<div class="kpi"><b class="num">'+(both.length?Math.round(agree/both.length*100)+"%":"–")+'</b><span>'+tx("agree (max. 1 point apart)")+'</span></div>'+
    '<div class="kpi"><b class="num pair"><span class="pa">'+who("a")+(aa===null?"–":fmt1(aa))+'</span> · <span class="pb">'+who("b")+(ab===null?"–":fmt1(ab))+'</span></b><span>'+tx("average score")+'</span></div>';
  $("#kpiNote").textContent=both.length<5?tx("Rate a few shows together to see something meaningful here."):"";
  getRec();
  let acc="";
  for(const p of PP){const t=MD&&MD.tuned[p];
    if(!t||t.hit==null){acc+='<div class="accrow">'+(SOLO?"":'<b>'+esc(nm[p])+'</b>')+'<span class="empty">'+tx("Not enough scores to measure yet.")+'</span></div>';continue;}
    let dots='<span class="dots15 '+p+'" aria-hidden="true">';for(let i=0;i<15;i++)dots+='<i class="'+(i<t.hit?"on":"")+'"></i>';dots+='</span>';
    acc+='<div class="accrow"><span class="acchead">'+(SOLO?"":'<b>'+esc(nm[p])+'</b>')+'<b class="num">'+tx("{n}/15 right",{n:t.hit})+'</b></span>'+dots+'</div>';}
  $("#acc").innerHTML=acc+'<p class="small muted">'+tx("Of the 15 shows the app rates highest, how many actually got a 3 or 4. Guessing would give about {n}.",{n:Math.round(((MD&&MD.tuned.a&&MD.tuned.a.base)||0.4)*15)})+'</p>';
  const oneLi=s=>'<li><span>'+esc(s.t)+'</span><span class="num"><b>'+S.r.a[s.id]+'</b></span></li>';
  const pairLi=s=>'<li><span>'+esc(s.t)+'</span><span class="pair num"><span class="pa">'+who("a")+S.r.a[s.id]+'</span> · <span class="pb">'+who("b")+S.r.b[s.id]+'</span></span></li>';
  const fans=SOLO?W.filter(s=>S.r.a[s.id]>=3).sort((x,y)=>S.r.a[y.id]-S.r.a[x.id]||String(y.lw||"").localeCompare(String(x.lw||""))).slice(0,8):both.filter(s=>S.r.a[s.id]>=3&&S.r.b[s.id]>=3).sort((x,y)=>(S.r.b[y.id]+S.r.a[y.id])-(S.r.b[x.id]+S.r.a[x.id])).slice(0,8);
  $("#bothFan").innerHTML=fans.length?fans.map(SOLO?oneLi:pairLi).join(""):'<li class="empty">'+tx("No shows you both gave a 3 or 4 yet.")+'</li>';
  const dis=both.filter(s=>Math.abs(S.r.a[s.id]-S.r.b[s.id])>=2).sort((x,y)=>Math.abs(S.r.a[y.id]-S.r.b[y.id])-Math.abs(S.r.a[x.id]-S.r.b[x.id])).slice(0,8);
  $("#disagree").innerHTML=dis.length?dis.map(pairLi).join(""):'<li class="empty">'+tx("No shows with 2 or more points difference yet.")+'</li>';
  const g={};
  for(const s of W)for(const gg of s.g){for(const p of PP){const v=S.r[p][s.id];if(v>=0){g[gg]=g[gg]||{a:[],b:[]};g[gg][p].push(v);}}}
  const rows=Object.entries(g).filter(([k,v])=>v.a.length+v.b.length>=3).map(([k,v])=>({k,a:v.a.length?v.a.reduce((x,y)=>x+y,0)/v.a.length:null,b:v.b.length?v.b.reduce((x,y)=>x+y,0)/v.b.length:null,na:v.a.length,nb:v.b.length}))
    .sort((x,y)=>((y.a??0)+(y.b??0))-((x.a??0)+(x.b??0))).slice(0,12);
  const bar=(cls,v)=>'<div class="gbar '+cls+'"><span>'+who(cls)+'</span><div class="track"><i style="width:'+(v===null?0:v/4*100)+'%"></i></div><em class="num">'+(v===null?"–":fmt1(v))+'</em></div>';
  $("#genres").innerHTML=rows.length?('<div class="axis"><span></span><div><span>0</span><span>2</span><span>4</span></div></div>'+rows.map(r=>'<div class="grow"><span class="gname">'+(GN[r.k]||r.k)+'</span><div class="gbars" title="'+(SOLO?r.na:esc(nm.a)+': '+r.na+' · '+esc(nm.b)+': '+r.nb)+'">'+PP.map(p=>bar(p,r[p])).join("")+'</div></div>').join("")):'<p class="empty">'+tx("Once you rate a few shows, you'll see who likes what per genre here.")+'</p>';
}
/* ---------- samen kiezen: allebei ja of nee, matches bovenaan ---------- */
/* one of you is watching alone tonight: picking is just for that person and stays on this phone */
const EVE=window.SAApp.eve,lone=()=>SOLO||UI.tWho==="s"?"":UI.tWho,loneVote=(p,id)=>{const x=EVE.votes("s",p)[id];return x?x[0]:null;};
const SW={lone:"",me:SOLO?"a":lsGet("totc.me","a"),votes:new Map(),deck:[],i:0};
const SW_DAYS=7; // a yes counts for a week; then the show can come by again
function swFresh(x){return x&&Date.now()-(x.at||0)<SW_DAYS*864e5;}
function swVoteOf(p,id){const x=SW.votes.get(p+"_"+id);return swFresh(x)?x.v:null;}
const ROUND=10,ENOUGH=3; // cards per round; alone: after this many yeses it is time to pick one
function swMatches(p=lone()){const out=[];
  if(p){for(const [id,[v,at]] of Object.entries(EVE.votes("s",p))){if(v!==1)continue;const c=byId.get(+id)||C.find(q=>q.id===+id);if(c&&!W.some(w=>w.id===c.id))out.push({c,at});}return out.sort((a,b)=>b.at-a.at).map(x=>x.c);}
  if(SOLO){for(const x of SW.votes.values()){if(x.v!==1||!swFresh(x))continue;const c=byId.get(x.id)||C.find(q=>q.id===x.id);if(c&&!W.some(w=>w.id===x.id))out.push({c,at:x.at});}return out.sort((a,b)=>b.at-a.at).map(x=>x.c);}
  for(const [k,x] of SW.votes){if(x.p!=="a"||x.v!==1||!swFresh(x))continue;if(swVoteOf("b",x.id)===1){const c=byId.get(x.id)||C.find(q=>q.id===x.id);if(c&&!W.some(w=>w.id===x.id))out.push({c,at:Math.max(x.at,SW.votes.get("b_"+x.id).at)});}}
  return out.sort((a,b)=>b.at-a.at).map(x=>x.c);}
function renderMatches(){
  const m=swMatches(),l=lone(),t=l?I18N.one:tx;const n=$("#swBtn");$("#swLab").textContent=t("Pick together");
  if(n){n.classList.toggle("has",m.length>0);$("#swSub").textContent=m.length?t(m.length===1?"1 match below":"{n} matches below",{n:m.length}):l?tx("Tonight just for {name}",{name:S.names[l]}):tx("Both say yes and it's a match");}
  $("#swMatches").innerHTML=m.length?'<p class="swmatch-lab">'+t("You both said yes to:")+'</p><div class="swmatch">'+m.slice(0,8).map(c=>'<span class="swm"><button type="button" data-swsel="'+c.id+'">'+poster(c,32,48)+'<span>'+esc(c.t)+'</span></button><button type="button" class="swx" data-swx="'+c.id+'" aria-label="'+esc(t("Remove match: {show}",{show:c.t}))+'">×</button></span>').join("")+'</div>':"";
}
function swBuild(){
  const R=getRec();let rows=R.rows.filter(r=>!S.skip.s.has(r.c.id)&&!S.skip[SW.me].has(r.c.id));SW.none=!rows.length;
  // the filters of Tonight count here too (length, mood), and only what is out already
  rows=diversify(rows.filter(r=>aired(r.c)&&timeOk(r.c.id,UI.tTime)&&moodOk(r.c,UI.tMood)),KEYOF(SW.lone||ALL));
  // first what the other person already liked, then the rest
  const other=SW.me==="a"?"b":"a";
  const todo=rows.filter(r=>(SW.lone?loneVote:swVoteOf)(SW.me,r.c.id)===null);
  const liked=SW.lone?[]:todo.filter(r=>swVoteOf(other,r.c.id)===1),rest=SW.lone?todo:todo.filter(r=>swVoteOf(other,r.c.id)!==1);
  SW.deck=liked.concat(rest).slice(0,ROUND).map(r=>r.c);SW.i=0;SW.yes=0;SW.more=liked.length+rest.length>ROUND;
}
function swOpen(){SW.lone=lone();SW.me=SW.lone||QR.me;$("#swMe").hidden=!!SW.lone;swBuild();$("#sw").hidden=false;document.body.style.overflow="hidden";swRender();}
function swClose(){$("#sw").hidden=true;document.body.style.overflow="";renderMatches();}
function swRender(soft){
  for(const b of document.querySelectorAll("#swMe button")){b.setAttribute("aria-pressed",b.dataset.swp===SW.me);b.textContent=S.names[b.dataset.swp];}
  if(soft)return;
  const left=SW.deck.length-SW.i;const other=SW.me==="a"?"b":"a";
  $("#swProg").textContent=left>0?tx("{i} of {n}",{i:SW.i+1,n:SW.deck.length}):"";
  // nothing to choose from yet: say what to do, instead of "Done" and a Start over that does nothing
  if(left<=0&&SW.none){$("#swMain").innerHTML='<div class="swdone"><h2 id="swTitle">'+esc((SW.lone?I18N.one:tx)("Pick together"))+'</h2><p class="muted">'+esc(tx("No recommendations yet. Rate a few shows you've watched under Us, and refresh."))+'</p></div>';
    $("#swBtns").innerHTML='<div class="wide"><button type="button" data-swrate="1">'+esc(tx("Us"))+'</button></div>';return;}
  if((SOLO||SW.lone)&&(left<=0||SW.yes>=ENOUGH)){const m=swMatches(),go=left>0||SW.more;$("#swProg").textContent="";
    $("#swMain").innerHTML='<div class="swdone"><h2 id="swTitle">'+esc(m.length?tx("Pick one"):tx("Nothing yet?"))+'</h2><p class="muted">'+esc(m.length?tx("Tap what you want to watch, or let the app choose."):go?tx("Have a look at a few more."):tx("That's everything for now. Change something under Filters, or start over."))+'</p>'+
      (m.length?'<div class="swmatch" style="justify-content:center;flex-wrap:wrap">'+m.slice(0,6).map(c=>'<button type="button" data-swsel="'+c.id+'">'+poster(c,32,48)+'<span>'+esc(c.t)+'</span></button>').join("")+'</div>':'')+'</div>';
    $("#swBtns").innerHTML='<div class="wide">'+(m.length>1?'<button type="button" class="yes" id="swAny">'+tx("Surprise me")+'</button>':'')+(go?'<button type="button" id="swMore">'+tx("Show more")+'</button>':'<button type="button" id="swReset">'+tx("Start over")+'</button>')+'</div>';return;}
  if(left<=0){const m=swMatches();
    $("#swMain").innerHTML='<div class="swdone"><h2 id="swTitle">'+esc(tx("Done, {name}!",{name:S.names[SW.me]}))+'</h2><p class="muted">'+(m.length?tx("Your matches are on Tonight, under Pick together."):esc(tx("No match yet. Let {name} pick too.",{name:S.names[other]})))+'</p>'+
      (m.length?'<div class="swmatch" style="justify-content:center;flex-wrap:wrap">'+m.slice(0,6).map(c=>'<button type="button" data-swsel="'+c.id+'">'+poster(c,32,48)+'<span>'+esc(c.t)+'</span></button>').join("")+'</div>':'')+'</div>';
    $("#swBtns").innerHTML='<div class="wide"><button type="button" data-swp="'+other+'">'+esc(tx("Now {name}",{name:S.names[other]}))+'</button>'+(SW.more?'<button type="button" id="swMore">'+tx("{n} more",{n:ROUND})+'</button>':'<button type="button" id="swReset">'+tx("Start over")+'</button>')+'</div>';return;}
  const c=SW.deck[SW.i];const u=posterUrl(c.id);const otherYes=!SW.lone&&swVoteOf(other,c.id)===1;
  $("#swMain").innerHTML='<div class="swcard" id="swCard">'+(u?'<img class="poster" src="'+u+'" alt="" draggable="false">':noPoster(200,300))+'<h2 id="swTitle">'+esc(c.t)+'</h2><div class="meta num">'+cardMeta(c)+'</div><div class="pvs">'+pvHtml(c.id)+'</div><p class="desc clamp3">'+esc(c.o||"")+'</p>'+
    (otherYes?'<span class="badge2">'+esc(tx("{name} wants this one",{name:S.names[other]}))+'</span>':'')+trailerLink(c)+'</div>';
  $("#swBtns").innerHTML='<button type="button" data-swv="0" aria-label="'+tx("No")+'">'+tx("No")+'</button><button type="button" class="yes" data-swv="1" aria-label="'+tx("Yes")+'">'+tx("Yes!")+'</button>';
}
async function swVote(v){
  const c=SW.deck[SW.i];if(!c||SW.busy)return;SW.busy=true;const p=SW.me,other=p==="a"?"b":"a";if(v)SW.yes++;
  const alone=SW.lone,d={p,id:c.id,v,at:Date.now()};if(alone)EVE.vote("s",p,c.id,v);else SW.votes.set(p+"_"+c.id,d);
  // a clear Yes/No stamp first, then the card flies off, so you can see your answer landed
  const card=$("#swCard");if(card){card.insertAdjacentHTML("beforeend",'<span class="swstamp '+(v?"yes":"no")+'" aria-hidden="true">'+esc(v?tx("Yes!"):tx("No"))+'</span>');
    setTimeout(()=>{card.style.transform="translateX("+(v?120:-120)+"%) rotate("+(v?8:-8)+"deg)";card.style.opacity="0";},550);}
  if(!alone&&v===1&&swVoteOf(other,c.id)===1){if(window.SABuzz)SABuzz(true);toast(esc(tx("Match! You both want to watch {show}",{show:c.t})));
    if(window.SAApp&&SAApp.askReview)setTimeout(()=>SAApp.askReview(),2500);}
  if(!alone){const ref=db.collection("swipe").doc(p+"_"+c.id);queue(ref.path,()=>ref.set(d));}
  setTimeout(()=>{SW.busy=false;SW.i++;swRender();},card?800:180);
}
/* remove a match: your yes becomes a no, so it is gone for both of you */
function swDismiss(id){if(lone()){EVE.vote("s",lone(),id,0);return renderMatches();}const p=QR.me==="b"?"b":"a";const d={p,id,v:0,at:Date.now()};SW.votes.set(p+"_"+id,d);
  const ref=db.collection("swipe").doc(p+"_"+id);queue(ref.path,()=>ref.set(d));renderMatches();}
async function swReset(){if(SW.lone){EVE.clear("s",SW.lone);swBuild();swRender();return;}const p=SW.me;for(const [k,x] of [...SW.votes]){if(x.p!==p)continue;SW.votes.delete(k);const ref=db.collection("swipe").doc(k);queue(ref.path,()=>ref.delete());}swBuild();swRender();}
/* swipe with a finger */
(function(){let x0=null,dx=0;const M=()=>$("#swMain");
  document.addEventListener("pointerdown",e=>{if($("#sw").hidden||!e.target.closest("#swCard"))return;x0=e.clientX;dx=0;});
  document.addEventListener("pointermove",e=>{if(x0===null)return;dx=e.clientX-x0;const c=$("#swCard");if(c){c.style.transition="none";c.style.transform="translateX("+dx+"px) rotate("+dx/25+"deg)";}});
  const end=()=>{if(x0===null)return;const c=$("#swCard");x0=null;if(c)c.style.transition="";
    if(Math.abs(dx)>90)swVote(dx>0?1:0);else if(c)c.style.transform="";};
  document.addEventListener("pointerup",end);document.addEventListener("pointercancel",end);})();
document.addEventListener("keydown",e=>{if($("#sw").hidden)return;if(e.key==="Escape")swClose();else if(e.key==="ArrowRight")swVote(1);else if(e.key==="ArrowLeft")swVote(0);});
/* ---------- ⋯ menu on a card ---------- */
function openMore(id,p,hero){
  const c=showById(id);if(!c)return;
  const items=[];
  if(hero)items.push('<button type="button" class="actitem" data-act="next">'+tx("Another pick")+'</button>');
  items.push('<button type="button" class="actitem" data-eps="'+id+'">'+tx("Episodes and checking off")+'</button>');
  // Discover has no person to hide the show for
  if(p)items.push('<button type="button" class="actitem" data-act="skip" data-id="'+id+'" data-sp="'+p+'">'+(p==="s"?tx("Not interested"):esc(tx("Not interested for {name}",{name:S.names[p]})))+'</button>');
  items.push('<a class="actitem" href="'+traktUrl(c)+'" target="_blank" rel="noopener">'+tx("Open on Trakt")+'</a>');
  $("#actTitle").textContent=c.t;$("#actList").innerHTML=items.join("");
  $("#actSheet").hidden=false;document.body.style.overflow="hidden";
  const f=$("#actList .actitem");if(f)f.focus();
}
function closeMore(){$("#actSheet").hidden=true;document.body.style.overflow="";}
/* ---------- binnenkort: wanneer komen gevolgde series terug ---------- */
function locIso(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function renderSoon(){
  const today=locIso(new Date()),t0=new Date(today+"T00:00:00");
  const best=s=>Math.max(S.r.a[s.id]??-1,S.r.b[s.id]??-1);
  const items=[],wait=[];
  for(const s of W){
    if(s.st==="e"||s.st==="c")continue;const e=META[s.id]||{};if(e.st==="Ended"||e.st==="Canceled")continue;
    const x=effEP(s.id);const last=(x&&x[4])||s.lw;
    if(!(daysSince(last)<=400||best(s)>=3))continue;
    const fr=FRESH.at>EPAT&&FRESH.items[s.id];const nx=fr?fr.nx:e.nx;
    if(nx&&nx>=today){items.push({s,nx,nxe:e.nx===nx?e.nxe:null});continue;}
    if(!nx&&statusOf(s).k==="bij")wait.push(s);
  }
  // premieres of shows on the watchlist (a new show or a new season)
  const wseen=new Set(W.map(s=>s.id));
  for(const c of C){if(wseen.has(c.id)||!onWl(c))continue;const e=META[c.id]||{};if(e.st==="Ended"||e.st==="Canceled")continue;
    if(e.nx&&e.nx>=today&&e.nxe&&e.nxe[1]===1)items.push({s:c,nx:e.nx,nxe:e.nxe,wl:1});}
  items.sort((a,b)=>a.nx<b.nx?-1:a.nx>b.nx?1:0);
  const WD=I18N.days;
  const rows=items.slice(0,12).map(({s,nx,nxe,wl})=>{
    const d=new Date(nx+"T00:00:00"),n=Math.round((d-t0)/864e5);
    const when=n===0?tx("today"):n===1?tx("tomorrow"):n<7?tx("in {n} days",{n}):n<60?tx("in {n} weeks",{n:Math.round(n/7)}):tx("in {n} months",{n:Math.round(n/30)});
    const prem=nxe&&nxe[1]===1;
    const what=prem?(nxe[0]===1?tx("Premiere"):tx("New season {n}",{n:nxe[0]})):nxe?tx("Episode {ep}",{ep:epCode(nxe)}):tx("New episode");
    const pv=firstWhere(s.id);
    return '<button class="srow'+(prem?" prem":"")+'" type="button" data-eps="'+s.id+'"><span class="sdate"><b>'+d.getDate()+'</b>'+WD[d.getDay()]+' '+MONTHS[d.getMonth()]+'</span>'+poster(s,40,60)+
      '<span class="sinfo"><b>'+esc(s.t)+'</b><span><span'+(prem?' class="tag"':'')+'>'+what+'</span> · '+when+(pv?' · '+esc(pv):'')+(wl?' · '+tx("on your watchlist"):'')+'</span></span></button>';});
  let html=rows.join("");
  if(wait.length)html+='<details class="soonwait"><summary>'+tx("Waiting for a new season, no date yet ({n})",{n:wait.length})+'</summary><p>'+wait.map(s=>esc(s.t)).join(" · ")+'</p></details>';
  $("#soonList").innerHTML=html;$("#soonHead").hidden=!html;
  $("#soonCount").textContent=items.length?tx(items.length===1?"1 show with a date":"{n} shows with a date",{n:items.length}):"";
}
/* ---------- watch time (from the watch history per month) ---------- */
let MSEL=null;
function renderStats(){
  const P=$("#statPanel");if(!MON||!Object.keys(MON).length){P.hidden=true;return;}P.hidden=false;
  const rt=id=>(META[id]&&(META[id].rt||META[id].trt))||45;
  const now=new Date(),Y=String(now.getFullYear()),PY=String(now.getFullYear()-1);
  const months=[];for(let i=11;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"));}
  const agg=k=>{const b=MON[k]||{};let m=0,n=0;for(const id in b){m+=b[id]*rt(id);n+=b[id];}return {m,n};};
  let yM=0,yN=0,pM=0,tM=0;const per={},gen={};
  for(const k in MON){const b=MON[k];for(const id in b){const v=b[id]*rt(id);tM+=v;
    if(k.startsWith(Y)){yM+=v;yN+=b[id];per[id]=(per[id]||0)+v;const s=byId.get(+id);for(const g of (s&&s.g)||[])gen[g]=(gen[g]||0)+v;}
    else if(k.startsWith(PY))pM+=v;}}
  const h=m=>Math.round(m/60);
  const wk=Math.max(1,(now-new Date(now.getFullYear(),0,1))/6048e5);
  const HU=tx("h");
  $("#statKpis").innerHTML='<div class="kpi"><b class="num">'+h(yM)+' '+HU+'</b><span>'+tx("watched in {y}",{y:Y})+'</span></div>'+
    '<div class="kpi"><b class="num">'+yN+'</b><span>'+tx("episodes in {y}",{y:Y})+'</span></div>'+
    '<div class="kpi"><b class="num">'+fmt1(yM/60/wk)+' '+HU+'</b><span>'+tx("per week on average")+'</span></div>'+
    (pM?'<div class="kpi"><b class="num">'+h(pM)+' '+HU+'</b><span>'+tx("all of {y}",{y:PY})+'</span></div>':'');
  const vals=months.map(k=>({k,...agg(k)}));const mx=Math.max(1,...vals.map(v=>v.m));const top=vals.reduce((a,b)=>b.m>a.m?b:a,vals[0]);
  if(!MSEL||!months.includes(MSEL))MSEL=months[11];
  const lab=k=>{const [y,m]=k.split("-");return MONTHS[+m-1]+" "+y;};
  $("#mChart").innerHTML=vals.map(v=>'<button type="button" data-mon="'+v.k+'" aria-pressed="'+(v.k===MSEL)+'"'+(v===top&&v.m?' class="top"':'')+' aria-label="'+esc(tx("{month}: {h} hours, {n} episodes",{month:lab(v.k),h:h(v.m),n:v.n}))+'"><em>'+h(v.m)+'</em><i style="height:'+(v.m/mx*100).toFixed(1)+'%"></i></button>').join("");
  $("#mLabels").innerHTML=vals.map(v=>'<span>'+MONTHS[+v.k.slice(5)-1].slice(0,3)+'</span>').join("");
  const sv=vals.find(v=>v.k===MSEL);const b=MON[MSEL]||{};
  const tops=Object.entries(b).map(([id,n])=>({id,n,m:n*rt(id)})).sort((a,c)=>c.m-a.m).slice(0,3).map(x=>{const s=byId.get(+x.id);return s?esc(s.t)+" ("+x.n+")":null;}).filter(Boolean);
  $("#mNote").innerHTML='<b>'+lab(MSEL)+'</b>: '+tx(sv.n===1?"{h} hours, 1 episode":"{h} hours, {n} episodes",{h:h(sv.m),n:sv.n})+(tops.length?' · '+tops.join(", "):'');
  const tl=Object.entries(per).map(([id,m])=>({s:byId.get(+id),m})).filter(x=>x.s).sort((a,c)=>c.m-a.m).slice(0,6);
  $("#topYear").innerHTML=tl.length?tl.map(x=>'<li><span>'+esc(x.s.t)+'</span><span class="num">'+(x.m<60?Math.round(x.m)+' min':h(x.m)+' '+HU)+'</span></li>').join(""):'<li class="empty">'+tx("Nothing watched this year yet.")+'</li>';
  const gl=Object.entries(gen).sort((a,c)=>c[1]-a[1]).slice(0,6);
  $("#genTime").innerHTML=gl.length?gl.map(([g,m])=>'<li><span>'+(GN[g]||g)+'</span><span class="num">'+Math.round(m/yM*100)+'%</span></li>').join(""):'<li class="empty">'+tx("No genres yet.")+'</li>';
}
function renderEmpty(){const e=$("#emptyState");if(!e)return;e.hidden=W.length>0;document.body.classList.toggle("nodata",!W.length);
  checkLinked();
  if(!W.length&&LINKED){e.innerHTML='<h2>'+tx("Your Trakt is still empty")+'</h2><p class="muted">'+tx("Find a show you've seen under Discover and tap Check off, or import your Netflix history under Settings → Data.")+'</p><div class="actions"><button class="btn primary" type="button" data-tabgo="find">'+tx("Discover shows")+'</button><button class="btn" type="button" id="emGear">'+tx("Open settings")+'</button></div>';return;}
  if(!W.length)e.innerHTML='<h2>'+tx("Nothing here yet")+'</h2><p class="muted">'+tx("Two on the Couch builds everything from what you've watched on Trakt. Link Trakt in the settings and refresh, or find a show under Discover and check off an episode.")+'</p><p class="muted">'+tx("New to Trakt? Import your Netflix history under Settings → Data.")+'</p>'+
    '<div class="actions"><button class="btn primary" type="button" id="emGear">'+tx("Open settings")+'</button><button class="btn" type="button" data-tabgo="find">'+tx("Discover shows")+'</button></div>';
  // not linked and alone (outside the demo): checking off can't work yet, so point to linking and the demo instead of Discover
  const A=window.SAApp;if(!W.length&&A&&A.linked&&!A.demo()&&!A.inCouch())A.linked().then(ok=>{if(ok||W.length)return;
    const p0=e.querySelector("p.muted");if(p0)p0.textContent=tx("Two on the Couch builds everything from what you've watched on Trakt. Link Trakt to get started, or try the demo with a made-up couple first.");
    const act=e.querySelector(".actions");if(act)act.innerHTML='<button class="btn primary" type="button" data-linktrakt="1">'+tx("Link Trakt")+'</button><button class="btn" type="button" data-startdemo="1">'+tx("Try the demo")+'</button>';});}
function renderAll(){renderEmpty();renderStart();renderNames();renderHead();renderTonight();renderRate();renderRecs();renderTaste();renderStats();renderMatches();renderSvcCard();}
function renderServices(){renderTonight();renderSvcCard();}
/* ---------- your services: what you watch and save, per service you have ---------- */
function renderSvcCard(){
  const P=$("#svcPanel");if(!P)return;
  const watching=W.filter(s=>["nieuw","achter","bij"].includes(statusOf(s).k));
  const wseen=new Set(W.map(s=>s.id));const saved=C.filter(c=>!wseen.has(c.id)&&onWl(c));
  if(!watching.length&&!saved.length){P.hidden=true;return;}P.hidden=false;
  const mine=S.services&&S.services.length?S.services:null;
  if(!mine){$("#svcCard").innerHTML='<p class="small muted">'+tx("Pick your streaming services under Tonight → Filters, and you'll see here what you watch on each one.")+'</p>';return;}
  const names=xs=>xs.slice(0,4).map(s=>esc(s.t)).join(" · ")+(xs.length>4?" · "+tx("+{n} more",{n:xs.length-4}):"");
  const rows=mine.map(p=>{const w=watching.filter(s=>provs(s.id).includes(p)),l=saved.filter(s=>provs(s.id).includes(p));return {p,w,l};})
    .sort((a,b)=>(b.w.length+b.l.length)-(a.w.length+a.l.length));
  let h='<ul class="mini svcrows">'+rows.map(r=>{const n=[];if(r.w.length)n.push(tx(r.w.length===1?"1 you're watching":"{n} you're watching",{n:r.w.length}));if(r.l.length)n.push(tx(r.l.length===1?"1 on your watchlist":"{n} on your watchlist",{n:r.l.length}));
    return '<li><span><b>'+esc(r.p)+'</b><span class="small muted svcnames">'+(n.length?names(r.w.concat(r.l)):tx("Nothing you watch or saved is on it right now"))+'</span></span><span class="small num">'+(n.join(" · ")||"–")+'</span></li>';}).join("")+'</ul>';
  const elsewhere=watching.concat(saved).filter(s=>{const pv=provs(s.id);return pv.length&&!pv.some(p=>mine.includes(p));});
  if(elsewhere.length)h+='<p class="small"><b>'+tx("Not on your services:")+'</b> '+elsewhere.slice(0,6).map(s=>esc(s.t)+' <span class="muted">('+esc(provs(s.id)[0])+')</span>').join(" · ")+(elsewhere.length>6?" · "+tx("+{n} more",{n:elsewhere.length-6}):"")+'</p>';
  $("#svcCard").innerHTML=h;
}

/* ---------- snel beoordelen ---------- */
const QR={me:SOLO?"a":lsGet("totc.me","a"),queue:[],i:0,done:0,start:false};
/* starter round: about 10 scores per person make the picks personal from day one; most-watched shows first.
   Per person, on this phone: shown until that person has rated enough, finished the round once, or tapped "Not now". */
const START_N=10;
const rated=p=>Object.values(S.r[p]).filter(v=>v>=0).length;
const startTarget=()=>Math.min(START_N,W.length);
const startNeed=p=>{if(lsGet("totc.startDone_"+p,false))return 0;if(!PP.includes(p))return 0;if(rated("a")+rated("b")>=PP.length*START_N)return 0;return Math.max(0,startTarget()-rated(p));};
function qrBuild(){
  let q=W.filter(s=>!(s.id in S.r[QR.me]));
  if(QR.start)q=q.slice().sort((x,y)=>(y.p||0)-(x.p||0)||String(y.lw||"").localeCompare(String(x.lw||"")));
  QR.queue=q.map(s=>s.id);QR.i=0;QR.done=0;}
function renderStart(){
  const el=$("#startCard");if(!el)return;
  const me=QR.me,need=liveRatings&&W.length>=3&&startNeed(me)>0;
  el.hidden=!need;if(!need)return;
  const t=startTarget();
  el.innerHTML='<div class="sc-txt"><strong>'+esc(tx("Rate {n} shows for better picks",{n:t}))+'</strong><span class="small muted">'+esc(tx("{name}: {i} of {n} rated. Takes about a minute.",{name:S.names[me],i:Math.min(t,rated(me)),n:t}))+'</span></div>'+
    '<div class="actions"><button class="btn primary" type="button" id="startGo">'+esc(tx("Start"))+'</button><button class="btn ghost" type="button" id="startLater">'+esc(tx("Not now"))+'</button></div>';
}
function qrRender(){
  for(const b of document.querySelectorAll("#qMe button"))b.setAttribute("aria-pressed",b.dataset.p===QR.me);
  const left=QR.queue.length-QR.i;
  $("#qProg").textContent=left>0?tx("{i} of {n}",{i:QR.i+1,n:QR.queue.length}):"";
  if(QR.start&&(rated(QR.me)>=startTarget()||left<=0)){const me=QR.me,other=me==="a"?"b":"a";lsSet("totc.startDone_"+me,true);const on=startNeed(other)>0&&W.some(s=>!(s.id in S.r[other]));
    $("#qProg").textContent="";
    $("#qMain").innerHTML='<h2 id="qTitle">'+tx("Thanks!")+'</h2><p class="muted">'+esc(on?tx("{name}'s picks are tuned. Now {other}, on this phone or their own.",{name:S.names[me],other:S.names[other]}):tx("Your picks are tuned. Check Tonight."))+'</p>';
    $("#qBtns").innerHTML='<div class="wide"><button type="button" id="qDone">'+tx("Close")+'</button>'+(on?'<button type="button" id="qOtherStart">'+esc(tx("Now {name}",{name:S.names[other]}))+'</button>':'<button type="button" id="qDone2">'+tx("Go to Tonight")+'</button>')+'</div>';
    renderStart();return;}
  if(QR.start)$("#qProg").textContent=tx("{i} of {n}",{i:Math.min(startTarget(),rated(QR.me)+1),n:startTarget()});
  if(left<=0){const other=QR.me==="a"?"b":"a";const otherLeft=SOLO?0:W.filter(s=>!(s.id in S.r[other])).length;
    $("#qMain").innerHTML='<h2 id="qTitle">'+tx("Done!")+'</h2><p class="muted">'+esc(tx(QR.done?"{name} has rated everything ({n} new).":"{name} has rated everything.",{name:S.names[QR.me],n:QR.done}))+'</p><button type="button" class="btn" id="qScores">'+tx("See my scores")+'</button>';
    $("#qBtns").innerHTML='<div class="wide"><button type="button" id="qDone">'+tx("Close")+'</button>'+(otherLeft?'<button type="button" id="qOther">'+esc(tx("Now {name}",{name:S.names[other]}))+' ('+otherLeft+')</button>':'<button type="button" id="qDone2">'+tx("Go to Tonight")+'</button>')+'</div>';return;}
  const s=byId.get(QR.queue[QR.i]);const st=statusOf(s);const u=posterUrl(s.id);
  $("#qMain").innerHTML=(u?'<img class="poster" src="'+u+'" alt="">':noPoster(180,270))+'<h2 id="qTitle">'+esc(s.t)+'</h2><div class="meta">'+[s.y,esc(s.n),esc(st.l)].filter(Boolean).join(" · ")+'</div><div class="muted">'+esc(tx("What did {name} think?",{name:S.names[QR.me]}))+'</div>';
  let h="";for(let v=0;v<5;v++)h+='<button type="button" data-qv="'+v+'">'+v+'<small>'+LBL[v]+'</small></button>';
  h+='<div class="wide"><button type="button" data-qv="-1">'+tx("Didn't watch")+'</button><button type="button" data-qv="skip">'+tx("Later")+'</button></div>';
  $("#qBtns").innerHTML=h;
}
function qrOpen(start){QR.start=!!start;qrBuild();$("#qr").hidden=false;document.body.style.overflow="hidden";qrRender();}
function qrClose(){$("#qr").hidden=true;document.body.style.overflow="";QR.start=false;renderRate();renderStart();}

/* ---------- events ---------- */
document.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  if(b.closest("#finPicks")){finPick(b.dataset.p,+b.dataset.v);return}
  if(b.closest(".pick")){setScore(b.dataset.p,+b.dataset.id,+b.dataset.v);return}
  if(b.dataset.tick){if(window.SABuzz)SABuzz();const [sid,se,ep]=b.dataset.tick.split(":").map(Number);b.disabled=true;addTick(sid,se,ep).then(ok=>{if(ok===false)b.disabled=false;});return}
  if(b.dataset.undo){undoTick(b.dataset.undo);return}
  if(b.dataset.sinfo){toast(esc(tx("Expected: the score each of you will probably give, from 0 (didn't like) to 4 (loved it). Trakt ★: the average of all Trakt users, out of 10.")));clearTimeout(window.SAToastT);window.SAToastT=setTimeout(()=>{$("#toast").hidden=true;},10000);return}
  if(b.dataset.linktrakt&&window.SAApp&&window.SAApp.demo&&window.SAApp.demo()){toast(esc(tx("The demo doesn't use Trakt. Tap Use my own shows at the top to link your own.")));return}
  if(b.dataset.linktrakt){$("#toast").hidden=true;if(!$("#epSheet").hidden)closeEps();openSettings(true);const tf=document.querySelector('[data-fold="trakt"]');if(tf)tf.open=true;return}
  if(b.dataset.startdemo){window.SAApp&&window.SAApp.startDemo&&window.SAApp.startDemo();return}
  if(b.dataset.open){const id=+b.dataset.open;OPEN.has(id)?OPEN.delete(id):OPEN.add(id);renderRate();return}
  if(b.dataset.mon){MSEL=b.dataset.mon;renderStats();return}
  if(b.dataset.more){openMore(+b.dataset.more,b.dataset.mp,!!b.dataset.hero);return}
  if(b.dataset.act==="next"){closeMore();UI.tPage++;UI.tSel=null;renderTonight();return}
  if(b.dataset.act==="skip"){closeMore();toggleSkip(b.dataset.sp,+b.dataset.id);{const c=showById(+b.dataset.id);toast(esc(tx("{show} hidden",{show:c?c.t:""})),'<button class="linkbtn" type="button" data-skip="'+b.dataset.id+'" data-sp="'+b.dataset.sp+'">'+tx("Undo")+'</button>');}return}
  if(b.id==="actClose"){closeMore();return}
  if(b.dataset.pause){togglePause(+b.dataset.pause);return}
  if(b.id==="pausedBtn"){UI.showPaused=!UI.showPaused;renderTonight();return}
  if(b.id==="finClose"){closeFinale();return}
  if(b.id==="swBtn"){swOpen();return}
  if(b.id==="qScores"){qrClose();setTab("rate");UI.q="";$("#q").value="";$('#rFilter [data-f="all"]').click();$("#rFilter").scrollIntoView({block:"start"});scrollBy(0,-90);return}
  if(b.dataset.swx){swDismiss(+b.dataset.swx);return}
  if(b.id==="swClose"||b.dataset.swclose){swClose();return}
  if(b.dataset.swrate){swClose();setTab("rate");return}
  if(b.dataset.swp){SW.me=b.dataset.swp;QR.me=SW.me;lsSet("totc.me",SW.me);swBuild();swRender();return}
  if(b.dataset.swv!==undefined){swVote(+b.dataset.swv);return}
  if(b.id==="swReset"){swReset();return}
  if(b.id==="swMore"){if(SW.i<SW.deck.length)SW.yes=0;else swBuild();swRender();return}
  if(b.id==="swAny"){const m=swMatches().slice(0,6),c=m[Math.floor(Math.random()*m.length)],x=c&&document.querySelector('#swMain [data-swsel="'+c.id+'"]');if(x)x.click();return}
  if(b.dataset.swsel){swClose();setTab("tonight");UI.tSel=+b.dataset.swsel;renderTonight();window.scrollTo({top:$("#heroWrap").getBoundingClientRect().top+scrollY-90,behavior:"smooth"});return}
  if(b.dataset.eps){if(!$("#actSheet").hidden)closeMore();openEps(+b.dataset.eps);return}
  if(b.dataset.epsS){EPS.S=+b.dataset.epsS;renderEps();return}
  if(b.dataset.epmark){const [s,e]=b.dataset.epmark.split(":").map(Number);markUpTo(s,e);return}
  if(b.dataset.undos){undoTicks(b.dataset.undos.split(","));return}
  if(b.dataset.wl){toggleWatch(+b.dataset.wl);return}
  if(b.dataset.fm){$("#findQ").value="";runFind("",b.dataset.fm);return}
  if(b.dataset.fq!==undefined){$("#findQ").value=b.dataset.fq;runFind(b.dataset.fq);return}
  if(b.dataset.skip){toggleSkip(b.dataset.sp||UI.who,+b.dataset.skip);return}
  if(b.dataset.sel){UI.tSel=+b.dataset.sel;renderTonight();window.scrollTo({top:$("#heroWrap").getBoundingClientRect().top+scrollY-90,behavior:"smooth"});return}
  if(b.id==="unhide"){const p=UI.who;[...S.skip[p]].forEach(id=>toggleSkip(p,id));return}
  if(b.dataset.f){UI.filter=b.dataset.f;UI.rateN=30;document.querySelectorAll("#rFilter button").forEach(x=>x.setAttribute("aria-pressed",x===b));renderRate();return}
  if(b.closest("#rWho")){UI.who=b.dataset.p;UI.recN=12;renderRecs();return}
  if(b.closest("#tWho")){UI.tWho=b.dataset.p;UI.tPage=0;UI.tSel=null;EVE.setWho(UI.tWho);renderTonight();renderMatches();return}
  if(b.id==="fBtn"){UI.fOpen=!UI.fOpen;renderTonight();return}
  if(b.closest("#tTime")){UI.tTime=+b.dataset.t;UI.tPage=0;UI.tSel=null;lsSet("totc.tTime",String(UI.tTime));renderTonight();return}
  if(b.dataset.mood){UI.tMood=b.dataset.mood;UI.tPage=0;UI.tSel=null;lsSet("totc.tMood",UI.tMood);renderTonight();return}
  if(b.id==="svcMore"){UI.svcAll=!UI.svcAll;renderTonight();return}
  if(b.dataset.svc){const cur=new Set(S.services||[]);cur.has(b.dataset.svc)?cur.delete(b.dataset.svc):cur.add(b.dataset.svc);S.services=[...cur];UI.tSel=null;saveServices();return}
  if(b.id==="tMore"||b.id==="tNext"){UI.tPage++;UI.tSel=null;renderTonight();return}
  if(b.getAttribute("role")==="tab"){setTab(b.getAttribute("aria-controls"));return}
  if(b.id==="rateMore"){UI.rateN+=30;renderRate();return}
  if(b.id==="recMore"){UI.recN+=12;renderRecs();return}
  if(b.id==="quickBtn"){qrOpen();return}
  if(b.id==="qClose"||b.id==="qDone"){qrClose();return}
  if(b.id==="qDone2"){qrClose();setTab("tonight");return}
  if(b.id==="startGo"){qrOpen(true);return}
  if(b.id==="startLater"){lsSet("totc.startDone_"+QR.me,true);renderStart();return}
  if(b.id==="qOtherStart"){QR.me=QR.me==="a"?"b":"a";lsSet("totc.me",QR.me);qrBuild();qrRender();return}
  if(b.id==="qOther"){QR.me=QR.me==="a"?"b":"a";lsSet("totc.me",QR.me);qrBuild();qrRender();return}
  if(b.closest("#qMe")){QR.me=b.dataset.p;lsSet("totc.me",QR.me);qrBuild();qrRender();return}
  if(b.dataset.qv!==undefined){const id=QR.queue[QR.i];if(b.dataset.qv!=="skip"){setScore(QR.me,id,+b.dataset.qv);QR.done++;}QR.i++;qrRender();return}
  if(b.id==="emGear"){openSettings(true);return}
  if(b.dataset.tabgo){setTab(b.dataset.tabgo);return}
  if(b.dataset.kind){setKind(b.dataset.kind);return}
  if(b.id==="gear"){openSettings(!settingsOpen());return}
  if(b.id==="setClose"){openSettings(false);if(films())SAFilms.draw();return}
});
document.addEventListener("keydown",e=>{if(!$("#qr").hidden){if(e.key==="Escape")qrClose();else if(/^[0-4]$/.test(e.key)){const b=document.querySelector('[data-qv="'+e.key+'"]');if(b)b.click();}}});
$("#tAll").addEventListener("change",e=>{UI.tAll=e.target.checked;UI.tPage=0;UI.tSel=null;renderTonight();});
$("#recMine").addEventListener("change",e=>{UI.recMine=e.target.checked;renderRecs();});
$("#namesForm").addEventListener("submit",e=>{e.preventDefault();
  
  const a=$("#inA").value.trim()||tx("Partner 1"),b=$("#inB").value.trim()||tx("Partner 2");S.names={a,b};const ok=SOLO?$("#inA").value.trim()?lsSet("totc.nameA",a):(localStorage.removeItem("totc.nameA"),true):lsSet("totc.nameA",a)&&lsSet("totc.nameB",b);renderAll();if(films())SAFilms.draw();showSave(ok?tx("Saved"):tx("Saving failed. Please try again."));
});
let qt;$("#q").addEventListener("input",e=>{clearTimeout(qt);qt=setTimeout(()=>{UI.q=e.target.value;UI.rateN=30;renderRate();},150)});
/* ---------- Ontdek: zoeken in heel Trakt ---------- */
const FIND=new Map();let FINDRES=[],FINDN=50,FINDQ=null,findSeq=0;const NLTXT=new Map();
async function traktGet(path,auth,whole){const h=auth&&window.SAApp.authHeaders?await window.SAApp.authHeaders():TRAKT_HDR;const r=await fetch("https://api.trakt.tv"+path,{headers:h});if(r.status===401&&auth){window.SAApp.markRelogin&&window.SAApp.markRelogin();const e=new Error(tx("Link expired"));e.code="relogin";throw e;}if(!r.ok)throw new Error(tx("Trakt error {code}",{code:r.status}));return whole?{rows:await r.json(),pages:+(r.headers.get("x-pagination-page-count")||1)}:r.json();}
/* Trakt gives at most 250 at a time: ask page after page */
async function traktAll(path,auth){let out=[],n=1,pages=1;do{const r=await traktGet(path+"&limit=250&page="+n,auth,true);out=out.concat(r.rows||[]);pages=r.pages;if(!(r.rows||[]).length)break;}while(++n<=pages);return out;}
function findObj(s){const id=s.ids.trakt;const known=byId.get(id)||C.find(x=>x.id===id);
  const o={id,sl:s.ids.slug,t:s.title,y:s.year,g:s.genres||[],n:s.network||"",r:s.rating||0,v:s.votes||0,ae:s.aired_episodes||0,st:(s.status||"")[0],
    o:s.overview||"",tr:s.trailer||"",pp:((s.images&&s.images.poster)||[])[0]||"",wl:known?known.wl:0,known};
  FIND.set(id,o);return o;}
let FINDMODE="pop";
function setFindMode(m){FINDMODE=m;for(const x of document.querySelectorAll("#findMode button"))x.setAttribute("aria-pressed",x.dataset.fm===m&&!FINDQ);}
async function runFind(q,mode){
  q=(q||"").trim();FINDQ=q;if(mode)FINDMODE=mode;setFindMode(FINDMODE);const seq=++findSeq;
  const wlMode=!q&&FINDMODE==="wl";
  $("#findNote").textContent=q?tx("Searching…"):(wlMode?tx("Loading watchlist…"):tx("Loading what's trending on Trakt…"));
  try{
    let shows;
    if(q)shows=(await traktGet("/search/show?query="+encodeURIComponent(q)+"&extended=full,images&limit=15")).map(x=>x.show);
    else if(wlMode){
      // Trakt watchlist + what was just added and is still on its way to Trakt
      const list=(await traktAll("/users/me/watchlist/shows?extended=full,images&nocache="+Date.now(),true)).map(x=>x.show);
      const have=new Set(list.map(s=>s.ids.trakt));
      for(const w of S.wl.values())if(w.status==="wacht"&&!have.has(w.sid)){try{list.unshift(await traktGet("/shows/"+w.sid+"?extended=full,images"));}catch(e){}}
      shows=list.filter(s=>{const w=S.wl.get(s.ids.trakt);return !(w&&(w.status==="verwijder"||w.status==="weg"));});
      for(const s of shows){const k=C.find(x=>x.id===s.ids.trakt);if(k)k.wl=1;}
    }
    else shows=(await traktGet("/shows/trending?extended=full,images&limit=20")).map(x=>x.show);
    if(seq!==findSeq)return;
    FINDRES=(shows||[]).map(findObj);FINDN=50;
    if(wlMode)FINDRES.forEach(o=>o.wl=1);
    $("#findNote").textContent=q?(FINDRES.length?tx(FINDRES.length===1?"1 result for \u201c{q}\u201d":"{n} results for \u201c{q}\u201d",{n:FINDRES.length,q}):tx("Nothing found for \u201c{q}\u201d. Try the English title.",{q}))
      :wlMode?(FINDRES.length?tx("{n} shows on your watchlist.",{n:FINDRES.length}):tx("Your watchlist is empty. Add shows with the Watchlist button.")):tx("Trending on Trakt. Search by title above.");
    renderFind();
    await findTexts(seq);
  }catch(e){if(seq===findSeq){if(e&&e.code==="relogin"){$("#findNote").innerHTML=esc(tx("Trakt no longer accepts this link. Link again: your check-offs are waiting and go to Trakt afterwards."))+' <button class="linkbtn" type="button" data-linktrakt="1">'+esc(tx("Link again"))+'</button>';return}const nl=e&&e.code==="no_token"||/not linked|no_token/i.test(String(e&&e.message||e))||String(e&&e.message||e)===tx("Not linked to Trakt");if(nl)$("#findNote").innerHTML=esc(tx("Link Trakt to see your watchlist."))+' <button class="linkbtn" type="button" data-linktrakt="1">'+esc(tx("Link Trakt"))+'</button>';else $("#findNote").textContent=loadErr(e);}}
}
function findState(o){
  const k=o.known;
  if(k&&byId.get(o.id)){const a=S.r.a[o.id],b=S.r.b[o.id];const sc=p=>S.r[p][o.id]>=0?S.r[p][o.id]:(S.r[p][o.id]===-1?tx("didn't watch"):"–");
    return '<span class="fstate seen">'+tx("Already watched")+' · '+PP.map(p=>(SOLO?"":esc(S.names[p])+' ')+sc(p)).join(" · ")+'</span>';}
  if(k){const R=getRec();const rows=diversify(R.rows.filter(r=>!S.skip[ALL].has(r.c.id)),KEYOF(ALL));const i=rows.findIndex(r=>r.c.id===o.id);
    return '<span class="fstate">'+(i>=0?tx("In your recommendations · #{n} together",{n:i+1}):tx("Already in the app"))+'</span>';}
  return "";
}
/* descriptions in your language, only for what is on the screen: a long list would mean a request per show */
async function findTexts(seq){if(I18N.lang==="en")return;await Promise.all(FINDRES.slice(0,FINDN).map(async o=>{if(NLTXT.has(o.id))return;try{const t=await traktGet("/shows/"+o.id+"/translations/"+I18N.lang);const nl=(t||[]).find(x=>x.overview);NLTXT.set(o.id,nl?nl.overview:"");}catch(e){NLTXT.set(o.id,"");}}));if(seq!==findSeq)return;const L=$("#findList"),at=[...L.children].findIndex(x=>x.querySelector("h3")===document.activeElement);renderFind();if(at>=0){const h=L.children[at].querySelector("h3");h.tabIndex=-1;h.focus({preventScroll:true});}}
function renderFind(){
  const L=$("#findList");if(!L)return;
  if(FINDQ===null){runFind("");return;}
  L.innerHTML=FINDRES.slice(0,FINDN).map(o=>{
    const img=o.pp?'<img class="poster" src="https://'+esc(o.pp)+'" alt="" width="76" height="114" style="width:76px;height:114px" loading="lazy" decoding="async">':noPoster(76,114);
    const meta=[o.y,o.n,o.ae?tx("{n} eps",{n:o.ae}):"",o.r?"Trakt ★ "+fmt1(o.r):""].filter(Boolean).join(" · ");
    const txt=NLTXT.get(o.id)||o.o;const yt=o.tr?o.tr.replace(/^http:/,"https:"):"https://www.youtube.com/results?search_query="+encodeURIComponent(o.t+" "+(o.y||"")+" trailer");
    return '<article class="rcard find">'+menuPoster(o,"",img)+'<div class="info"><h3>'+esc(o.t)+'</h3><div class="meta num">'+esc(meta)+'</div>'+
      (findState(o)?'<div>'+findState(o)+'</div>':'')+(onWl(o)&&(FINDQ||FINDMODE!=="wl")?'<div><span class="badge2">'+tx("On your watchlist")+'</span></div>':'')+
      '<p class="desc clamp3">'+esc(txt)+'</p><div class="actions"><a class="link" href="'+esc(yt)+'" target="_blank" rel="noopener">'+PLAY+tx("Trailer")+'</a>'+watchBtn(o,"link wlb")+epsBtn(o)+'</div></div></article>';}).join("")+(FINDRES.length>FINDN?'<button class="btn" type="button" id="findMore">'+esc(tx("Show more"))+'</button>':"");
  const m=$("#findMore");if(m)m.onclick=()=>{const from=FINDN;FINDN+=50;renderFind();const h=L.children[from]&&L.children[from].querySelector("h3");if(h){h.tabIndex=-1;h.focus({preventScroll:true});}findTexts(findSeq).catch(()=>{});};
}
$("#epClose").addEventListener("click",closeEps);
$("#actSheet").addEventListener("click",e=>{if(e.target.id==="actSheet")closeMore();});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#actSheet").hidden)closeMore();});
$("#finSheet").addEventListener("click",e=>{if(e.target.id==="finSheet")closeFinale();});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#finSheet").hidden)closeFinale();});
$("#epSheet").addEventListener("click",e=>{if(e.target.id==="epSheet")closeEps();});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#epSheet").hidden)closeEps();});
$("#findForm").addEventListener("submit",e=>{e.preventDefault();const q=$("#findQ");
  if(!q.value.trim()&&!FINDQ){q.focus();return;} // nothing typed: go to the field instead of doing nothing
  q.blur();runFind(q.value);});
const TABS=["tonight","rate","recs","find"];
function setTab(id){if(settingsOpen())openSettings(false);UI.tab=id;for(const t of document.querySelectorAll('[role="tab"]')){const on=t.getAttribute("aria-controls")===id;t.setAttribute("aria-selected",on);$("#"+t.getAttribute("aria-controls")).hidden=!on||films();}
  lsSet("totc.tab",id);window.scrollTo({top:0});if(films()){SAFilms.tab(id);return}if(id==="find"&&FINDQ===null)runFind("");}
/* shows or films: the same four tabs, each with its own screens (films/app.js) */
function films(){return KIND==="films"&&!!window.SAFilms}
function setKind(k){KIND=k==="films"&&window.SAFilms?"films":"series";lsSet("totc.kind",KIND);document.body.classList.toggle("films",films());if(!films()&&UI.tWho!==EVE.who()){renderTonight();renderMatches();}
  for(const b of document.querySelectorAll("#kind button"))b.setAttribute("aria-pressed",b.dataset.kind===KIND);
  if(!films()&&window.SAFilms)SAFilms.tab(null);renderHead();setTab(UI.tab);}
window.SAWho=p=>who(p);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!films()&&UI.tWho!==EVE.who()){renderTonight();renderMatches();}}); // the next day: the two of you again
window.SAKind={get:()=>KIND,set:setKind};
const startTab=(location.hash||"").slice(1);
{const lt=lsGet("totc.tab","tonight");KIND=lsGet("totc.kind","series");if(TABS.includes(startTab))KIND="series";setKind(KIND);setTab(TABS.includes(startTab)?startTab:(TABS.includes(lt)?lt:"tonight"));}

const showPage=()=>{if(lsGet("totc.welcomed",""))document.body.style.visibility="";};
fetch("shows.json").then(r=>{if(!r.ok)throw new Error(r.status);return r.json()}).then(d=>{
  unpack(d);HP=new Set(d.hp||[]);fromSnap();
  $("#foot").innerHTML='<span class="fshows">'+esc(gen?tx("Data from Trakt, fetched {date}. Streaming services, runtimes and themes from TMDB. {w} watched shows, {c} candidates.",{date:dateNL(gen),w:W.length,c:C.length}):"")+'</span><span class="attrib">'+tx("Two on the Couch uses Trakt but is not endorsed or certified by Trakt. This product uses the TMDB API but is not endorsed or certified by TMDB.")+'</span>';
  renderAll();showPage();
}).catch(()=>{showPage();$("#rateList").innerHTML='<div class="note">'+tx("Couldn't load the list of shows. Restart the app.")+'</div>';});
initDb();
})();
