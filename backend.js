// Saves on this device first, then syncs to a private GitHub repository.
// Layout there: people/<name>/main.json (plan, gyms, today) and people/<name>/log-<year>.json (workouts).
// Each entry is {t: time changed, v: value, or null when deleted}. The newest change to an entry wins.
const API='https://api.github.com',H=k=>({Authorization:'Bearer '+k,'X-GitHub-Api-Version':'2022-11-28'});
const idb=new Promise((ok,no)=>{const r=indexedDB.open('family-workouts',1);r.onupgradeneeded=()=>{r.result.createObjectStore('cfg');r.result.createObjectStore('docs')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const tx=async(s,m,f)=>{const d=await idb;return new Promise((ok,no)=>{const t=d.transaction(s,m),r=f(t.objectStore(s));t.oncomplete=()=>ok(r?.result);t.onerror=t.onabort=()=>no(t.error)})};
const enc=s=>{const b=new TextEncoder().encode(s);let o='';for(let i=0;i<b.length;i+=8192)o+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(o)};
const fail=(code,wait)=>Object.assign(Error(code),{code,wait});
const pathOf=(id,v,old)=>v?.kind==='workout'?'log-'+new Date(v.start).getFullYear():old?.p||'main';
const dir=(repo,...p)=>`/repos/${repo}/contents/${p.map(encodeURIComponent).join('/')}`;

export async function start(onState){
 let cfg=await tx('cfg','readonly',s=>s.get('cfg'))||{},E={},sha={},next=()=>{},busy=false,again=false,timer=0,due=0,gen=0,pull0=0;
 const save=()=>tx('cfg','readwrite',s=>s.put(cfg,'cfg'));
 async function call(url,o={},c=cfg){let r;
  try{r=await fetch(API+url,{...o,cache:'no-store',headers:{...H(c.key),Accept:'application/vnd.github+json',...o.headers}})}catch{throw fail('offline')}
  if(r.ok)return r;if(r.status===401)throw fail('key');
  if(r.status===429||r.status===403&&(r.headers.get('retry-after')||r.headers.get('x-ratelimit-remaining')==='0'))throw fail('limit',Math.min(36e5,Math.max(60,+r.headers.get('retry-after')||300)*1000));
  if(r.status===403)throw fail(o.method==='PUT'?'write':'repo');
  if(r.status===404)throw fail(o.method==='PUT'?'write':'missing');
  if(r.status===409||r.status===422)throw fail('conflict');throw fail('offline')}
 const pending=()=>Object.values(E).filter(e=>!e.s).length,emit=()=>next(Object.fromEntries(Object.entries(E).filter(([,e])=>e.v).map(([k,e])=>[k,e.v])));
 const keep=(who,l)=>tx('docs','readwrite',s=>{for(const[id,e]of l)s.put(e,who+'/'+id)});
 async function pull(who,g){
  let l;try{l=await(await call(dir(cfg.repo,'people',who))).json()}catch(e){if(e.code!=='missing')throw e;await call('/repos/'+cfg.repo).catch(e=>{throw e.code==='missing'?fail('repo'):e});l=[]}
  let hit=false;
  for(const f of l){const p=f.name.replace(/\.json$/,'');if(p===f.name||sha[p]===f.sha)continue;
   const d=JSON.parse(await(await call(`/repos/${cfg.repo}/git/blobs/${f.sha}`,{headers:{Accept:'application/vnd.github.raw+json'}})).text()),ch=[];
   if(g!==gen)return;
   for(const id in d.docs){const a=d.docs[id],b=E[id];if(!b||a.t>b.t){E[id]={t:a.t,v:a.v,p,s:1};ch.push([id,E[id]]);hit=true}else if(b.p===p&&b.t>a.t&&b.s){b.s=0;ch.push([id,b])}else if(b.t===a.t&&!b.s&&b.p===p){b.s=1;ch.push([id,b])}}
   sha[p]=f.sha;await keep(who,ch)}
  if(hit&&g===gen)emit()}
 async function push(who,g){
  for(const p of new Set(Object.values(E).filter(e=>!e.s).map(e=>e.p))){
   const mine=Object.entries(E).filter(([,e])=>e.p===p),docs=Object.fromEntries(mine.map(([id,e])=>[id,{t:e.t,v:e.v}])),was=new Map(mine.map(([id,e])=>[id,e.t]));
   const r=await(await call(dir(cfg.repo,'people',who,p+'.json'),{method:'PUT',body:JSON.stringify({message:'Workout data',content:enc(JSON.stringify({docs})),...(sha[p]?{sha:sha[p]}:{})})})).json();
   if(g!==gen)return;sha[p]=r.content.sha;const ch=[];for(const[id,t]of was)if(E[id].t===t&&!E[id].s){E[id].s=1;ch.push([id,E[id]])}await keep(who,ch)}}
 async function sync(){
  if(!cfg.who||!cfg.key)return;if(busy){again=true;return}busy=true;clearTimeout(timer);due=0;const g=gen,who=cfg.who;let wait=30000,st='ok';
  try{for(let n=0;;n++){try{await pull(who,g);if(g===gen)await push(who,g);break}catch(e){if(e.code!=='conflict'||n>4)throw e;await new Promise(r=>setTimeout(r,300+Math.random()*900))}}if(g===gen)pull0=Date.now()}
  catch(e){st=e.code||'offline';if(st==='conflict')st='offline';wait=e.wait||(st==='offline'?15000:3e5)}
  busy=false;if(g!==gen)return sync();onState({code:st,pending:pending(),at:pull0});
  if(again&&st==='ok'){again=false;wait=2000}again=false;if(!document.hidden||pending())plan(wait)}
 function plan(ms){const t=Date.now()+ms;if(due&&due<=t)return;clearTimeout(timer);due=t;timer=setTimeout(sync,ms)}
 let stuck=false;const note0=onState;onState=s=>{stuck=!['ok','offline'].includes(s.code);note0(s)};
 async function put(id,v){const old=E[id],e={t:Math.max(Date.now(),(old?.t||0)+1),v,p:pathOf(id,v,old),s:0};E[id]=e;await keep(cfg.who,[[id,e]]);if(!stuck)plan(e.p==='main'?6000:300)}
 async function load(who){gen++;E={};sha={};const d=await idb,pre=who+'/';await new Promise((ok,no)=>{const r=d.transaction('docs').objectStore('docs').openCursor(IDBKeyRange.bound(pre,pre+'\uffff'));r.onsuccess=()=>{const c=r.result;if(!c)return ok();E[c.key.slice(pre.length)]=c.value;c.continue()};r.onerror=()=>no(r.error)})}
 addEventListener('online',sync);document.addEventListener('visibilitychange',sync);navigator.storage?.persist?.().catch(()=>{});
 if(cfg.who)await load(cfg.who);
 return{cfg:()=>({who:cfg.who,repo:cfg.repo,has:!!cfg.key}),pending,sync,
  // checks the key and that the data repository is private, then lists the people in it
  async connect(repo,key){const c={...cfg,repo:repo.trim().replace(/^https?:\/\/(www\.)?github\.com\//,'').replace(/\/+$|\.git$/g,''),key:key.trim()};if(!/^[\w.-]+\/[\w.-]+$/.test(c.repo)||/^\.+$/.test(c.repo.split('/')[1]))throw fail('name');
   const r=await(await call('/repos/'+c.repo,{},c)).json();if(!r.private)throw fail('public');
   const l=await call(dir(c.repo,'people'),{},c).then(r=>r.json(),e=>{if(e.code==='missing')return[];throw e});if(cfg.repo&&cfg.repo!==c.repo&&pending())throw fail('unsent');cfg=c;gen++;sha={};stuck=false;await save();return l.filter(f=>f.type==='dir').map(f=>f.name)},
  connectAgain(){return this.connect(cfg.repo,cfg.key)},
  // gives this device to one person and fetches what they already have
  async choose(who){await load(who);cfg.who=who;const g=gen;try{await pull(who,g)}catch(e){cfg.who=undefined;await save();throw e}await save();pull0=Date.now();emit();sync()},
  async leave(){gen++;cfg.who=undefined;E={};sha={};await save()},
  set:(id,v)=>put(id,v),del:id=>put(id,null),watch(f){next=f;emit();sync()}}}
