/* ---------- model v3 ----------
   Sources per show:
   - Trakt neighbours: shows Trakt considers related, weighted by rank (a franchise counts once).
   - Content: overlap in keywords and creators (TMDB) with shows you rated.
   - Genre preference and Trakt quality.
   Scores count relative to your own average. Per person the model finds out which
   mix works best (leave-one-out on your own scores) and reports how well that goes.
   "Not interested" and stopped shows count as a negative signal.
*/
var MD=null;
function family(t){const s=t.toLowerCase().replace(/[^a-z0-9 ]+/g," ").trim().split(/\s+/);return s[0]==="the"||s[0]==="a"?s.slice(0,2).join(" "):s[0];}
function prepModel(){
  const famCnt={};W.forEach(s=>{const f=family(s.t);famCnt[f]=(famCnt[f]||0)+1});
  const FAM={};const famOf=s=>{if(s.fam)return s.fam;const f=family(s.t);return famCnt[f]>1?f:"#"+s.id;};
  W.forEach(s=>FAM[s.id]=famOf(s));C.forEach(c=>FAM[c.id]=famOf(c));
  // keywords and creators, weighted by rarity (common words like "new york city" count little)
  const F={};const feats=id=>{const m=META[id]||{};const f=new Set();(m.kw||[]).forEach(k=>f.add("k:"+k));(m.cr||[]).forEach(c=>f.add("c:"+c));return f;};
  const allItems=W.concat(C);allItems.forEach(s=>F[s.id]=feats(s.id));
  const df={};allItems.forEach(s=>F[s.id].forEach(x=>df[x]=(df[x]||0)+1));
  const N=allItems.length;const idf=x=>{const n=df[x]||1;if(n/N>0.06)return 0;return Math.log(N/n)*(x[0]==="c"?1.5:1);};
  const norm={};allItems.forEach(s=>{let t=0;F[s.id].forEach(x=>t+=idf(x)**2);norm[s.id]=Math.sqrt(t);});
  const jacId=(a,b)=>{const A=F[a],B=F[b];if(!norm[a]||!norm[b])return 0;let t=0;for(const x of A)if(B.has(x))t+=idf(x)**2;return t/(norm[a]*norm[b]);};
  const jac=(a,b)=>{let i=0;for(const x of a)if(b.has(x))i++;return a.size&&b.size?i/Math.sqrt(a.size*b.size):0;};
  // Trakt-links tussen gekeken series (beide richtingen)
  const L={};W.forEach(s=>L[s.id]=new Map());
  for(const a in RW){const A=+a;if(!L[A])continue;for(const [b,r] of RW[a]){if(!L[b]||b===A)continue;
    if(!(L[A].get(b)<=r))L[A].set(b,r);if(!(L[b].get(A)<=r))L[b].set(A,r);}}
  C.forEach(c=>{L[c.id]=new Map();for(const [id,r] of c.l)if(!(L[c.id].get(id)<=r))L[c.id].set(id,r);});
  // content neighbours: for each show the 12 most similar watched shows
  const SIM={};const all=W.concat(C);
  for(const a of all){const lst=[];for(const b of W){if(a.id===b.id||FAM[a.id]===FAM[b.id])continue;const j=jacId(a.id,b.id);if(j>0.08)lst.push([b.id,j]);}lst.sort((x,y)=>y[1]-x[1]);SIM[a.id]=lst.slice(0,12);}
  MD={FAM,F,L,SIM,jac,jacId,tuned:{a:null,b:null}};
}
const FORMAT=new Set(["anime","animation","reality","game-show","talk-show","children"]);
const STATUS_GONE=new Set(["gestopt"]);
function weights(p,hide){
  const vals=[];for(const s of W){if(s.id===hide)continue;const v=S.r[p][s.id];if(v>=0)vals.push(v);}
  const n=vals.length;const mean=n?vals.reduce((a,b)=>a+b,0)/n:2;
  const sd=n>2?Math.sqrt(vals.reduce((a,b)=>a+(b-mean)**2,0)/n):1;
  const w={};
  for(const s of W){if(s.id===hide)continue;const v=S.r[p][s.id];
    if(v>=0)w[s.id]=Math.max(-2.5,Math.min(2.5,(v-mean)/Math.max(sd,0.6)));
    else if(!(s.id in S.r[p])){if(STATUS_GONE.has(statusOf(s).k))w[s.id]=-0.8;else if(n<5)w[s.id]=0.3;}}
  // films: what you thought of the other parts of the same series
  const fs={};for(const s of W)if(s.fam&&w[s.id]!==undefined&&S.r[p][s.id]>=0){const f=fs[s.fam]=fs[s.fam]||{n:0,t:0,best:null,x:0.3};f.n++;f.t+=w[s.id];if(w[s.id]>f.x){f.x=w[s.id];f.best=s.id;}}
  return {w,n,mean,sd:Math.max(sd,0.6),fs};
}
function genreAff(w){const sum={},cnt={};for(const s of W){const x=w[s.id];if(x===undefined)continue;for(const g of s.g){sum[g]=(sum[g]||0)+x;cnt[g]=(cnt[g]||0)+1;}}const a={};for(const g in sum)a[g]=sum[g]/(cnt[g]+3);return a;}
const SERIES=1.5; // measured on 287 film scores of two people (28-12-2026)
function parts(item,w,aff,P,ser,later){
  const fam=MD.FAM[item.id];
  const byFam=new Map();
  for(const [id,r] of MD.L[item.id]||[]){const x=w[id];if(x===undefined||MD.FAM[id]===fam)continue;const sim=1/Math.sqrt(r+1);const f=MD.FAM[id];const c=byFam.get(f);if(!c||Math.abs(x)*sim>Math.abs(c.x)*c.sim)byFam.set(f,{x,sim,id});}
  let num=0,den=0;const pos=[];for(const e of byFam.values()){num+=e.x*e.sim;den+=e.sim;if(e.x>0.3)pos.push({id:e.id,v:e.x*e.sim});}
  const nb=num/(den+P.K);const support=Math.min(1,pos.length/3);
  let cn=0,cd=0,k=0;const cpos=[];
  for(const [id,j] of MD.SIM[item.id]||[]){const x=w[id];if(x===undefined)continue;cn+=x*j;cd+=j;if(x>0.3)cpos.push({id,v:x*j});if(++k>=5)break;}
  const cb=cn/(cd+1);
  let fs=0,fw=0;for(const g of item.g){const wt=g==="drama"?0.35:1;if(aff[g]!==undefined)fs+=aff[g]*wt;fw+=wt;}const fit=fw?fs/fw:0;
  const conf=Math.min(1,Math.log10((item.v||0)+1)/4);const q=((item.r||7)-7.6)*conf;
  // format genres (anime, animation, reality, game shows) someone never watched: don't just recommend them
  let fmt=0;for(const g of item.g)if(FORMAT.has(g)&&aff[g]===undefined){fmt=0.5;break;}
  // an earlier part still unseen? Then that one goes up, not this one
  const sr=item.fam&&ser?ser[item.fam]:null;let own=sr?SERIES*sr.t/(sr.n+1):0;if(later&&own>0)own=0;
  const tot=nb*(0.8+2*support)+P.c*cb+P.g*fit+0.3*q-fmt+own;
  // sources for the explanation: Trakt and content neighbours together, strongest first, one per franchise
  const seen=new Set();const srcs=[];if(sr&&sr.best!=null&&own>0){seen.add(item.fam);srcs.push(sr.best);}
  for(const e of pos.concat(cpos).sort((a,b)=>b.v-a.v)){const f=MD.FAM[e.id];if(seen.has(f))continue;seen.add(f);srcs.push(e.id);}
  let topG=null,topA=0;for(const g of item.g){if((aff[g]||0)>topA){topA=aff[g];topG=g;}}
  return {tot,srcs,best:srcs[0]??null,topG};
}
function spearman(x,y){const rk=a=>{const o=a.map((v,i)=>[v,i]).sort((p,q)=>p[0]-q[0]);const r=new Array(a.length);for(let i=0;i<o.length;){let j=i;while(j+1<o.length&&o[j+1][0]===o[i][0])j++;for(let k=i;k<=j;k++)r[o[k][1]]=(i+j)/2;i=j+1;}return r;};
  const a=rk(x),b=rk(y),n=a.length;if(n<5)return 0;const ma=a.reduce((s,v)=>s+v,0)/n,mb=b.reduce((s,v)=>s+v,0)/n;let num=0,da=0,db=0;for(let i=0;i<n;i++){num+=(a[i]-ma)*(b[i]-mb);da+=(a[i]-ma)**2;db+=(b[i]-mb)**2;}return da&&db?num/Math.sqrt(da*db):0;}
const GRID=(()=>{const g=[];for(const K of[2.5,4])for(const c of[1,2,3])for(const gg of[0,0.5,1])g.push({K,c,g:gg});return g;})();
function tune(p){
  const rated=W.filter(s=>S.r[p][s.id]>=0);
  if(rated.length<12){MD.tuned[p]={P:{K:2.5,c:2,g:0.5},rho:null,hit:null,n:rated.length};return;}
  // per hidden show, compute weights once, then try every combination
  const cache=rated.map(s=>{const {w,fs}=weights(p,s.id);return {s,w,fs,aff:genreAff(w),v:S.r[p][s.id]};});
  let best=null;
  for(const P of GRID){const pr=cache.map(o=>parts(o.s,o.w,o.aff,P,o.fs).tot);const rho=spearman(pr,cache.map(o=>o.v));
    if(!best||rho>best.rho){const idx=pr.map((v,i)=>i).sort((i,j)=>pr[j]-pr[i]).slice(0,15);best={P,rho,hit:idx.filter(i=>cache[i].v>=3).length,n:rated.length,base:cache.filter(o=>o.v>=3).length/cache.length};}}
  MD.tuned[p]=best;
}
function skipPenalty(c,p){
  let m=0;for(const id of S.skip[p]){if(id===c.id)continue;if(!MD.F[id])continue;const j=MD.jacId(c.id,id);if(j>m)m=j;}
  return m>0.15?m*1.5:0;
}
/* watchlist: zelf gekozen = duidelijk signaal; lijkt erop = kleine duw */
function wlBoost(c){
  if(typeof onWl!=="function")return 0;
  if(onWl(c))return 0.6;
  let m=0;for(const x of C){if(x.id===c.id||!onWl(x)||!MD.F[x.id])continue;const j=MD.jacId(c.id,x.id);if(j>m)m=j;}
  return m>0.15?m*0.8:0;
}
function predScore(tot,wt){return Math.max(0,Math.min(4,wt.mean+wt.sd*1.6*Math.tanh(tot/1.8)));}
function recommend(){
  if(!MD)prepModel();
  for(const p of["a","b"])if(!MD.tuned[p])tune(p);
  const wa=weights("a"),wb=weights("b");const fa=genreAff(wa.w),fb=genreAff(wb.w);
  const Pa=MD.tuned.a.P,Pb=MD.tuned.b.P;
  // optional setting: skip shows that started before a given year (watchlist always counts)
  const MIN_YEAR=I18N.minYear();
  const rows=C.filter(c=>!c.y||c.y>=MIN_YEAR||onWl(c)).map(c=>{
    const A=parts(c,wa.w,fa,Pa,wa.fs,c.later&&c.later.a),B=parts(c,wb.w,fb,Pb,wb.fs,c.later&&c.later.b);
    A.tot-=skipPenalty(c,"a");B.tot-=skipPenalty(c,"b");
    const wlx=wlBoost(c);A.tot+=wlx;B.tot+=wlx;
    A.pr=predScore(A.tot,wa);B.pr=predScore(B.tot,wb);
    const both=A.srcs.filter(id=>B.srcs.includes(id));
    const st=Math.min(A.pr,B.pr)*0.6+(A.pr+B.pr)/2*0.4-skipPenalty(c,"s");
    return {c,A,B,S:{tot:st,pr:st,best:both[0]??A.best??B.best,srcs:both.length?both:[...new Set(A.srcs.concat(B.srcs))],topG:A.topG&&A.topG===B.topG?A.topG:(A.topG||B.topG)}};});
  rows.forEach(r=>{r.A.tot=r.A.pr;r.B.tot=r.B.pr;});
  return {rows,na:wa.n,nb:wb.n};
}
function retune(){if(!MD)return;MD.tuned={a:null,b:null};}
/* diversity: penalty when the same main source is already at the top a lot */
function diversify(rows,key){
  const out=[],used={},rest=rows.slice().sort((x,y)=>y[key].tot-x[key].tot);
  while(rest.length){let bi=0,bv=-1e9;
    for(let i=0;i<Math.min(rest.length,40);i++){const o=rest[i][key];const f=o.best!=null?MD.FAM[o.best]:"-";const v=o.tot-0.25*(used[f]||0);if(v>bv){bv=v;bi=i;}}
    const r=rest.splice(bi,1)[0];const f=r[key].best!=null?MD.FAM[r[key].best]:"-";used[f]=(used[f]||0)+1;out.push(r);}
  return out;
}
