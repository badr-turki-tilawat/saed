'use strict';
/* ===== ساعد — Saed: driver & domestic worker management (v9: real auth + RLS + storage photos) ===== */
const LS_KEY = 'saed_state_v1';
const GREEN = '#0e7a4f';

/* ---------- Urdu UI strings for the worker side ---------- */
const UR = {
  myTasks:'میرے کام', accept:'قبول کریں', donePhoto:'مکمل — تصویر لیں', newTask:'نیا کام',
  time:'وقت', place:'جگہ', openMap:'نقشہ کھولیں', noTasks:'ابھی کوئی کام نہیں',
  accepted:'قبول شدہ', done:'مکمل', fresh:'نیا', placePhoto:'جگہ کی تصویر', notes:'نوٹ',
  locShare:'لوکیشن شیئرنگ', locOn:'چالو ہے — آپ کی لوکیشن مینیجر کو بھیج رہی ہے',
  locOff:'بند ہے', proof:'ثبوت کی تصویر', sent:'بھیج دیا گیا', choose:'اپنا نام چنیں',
  back:'واپس', tasksDone:'مکمل کام', arabic:'العربية', callManager:'مینیجر کو کال کریں',
  wrongCode:'غلط کوڈ — دوبارہ کوشش کریں', codePH:'6 ہندسوں کا کوڈ', enter:'داخل ہوں'
};

/* ---------- Supabase (free tier) ---------- */
const SUPA_URL='https://pcsywxaswpajhweshiyk.supabase.co';
const SUPA_KEY='sb_publishable_o-fREHJ5FYlnSKoPDriWVw__En17bBa';
const LS_SES = LS_KEY+'_session';
let S=null, ONLINE=true;
/* Auth storage: one persistent copy in localStorage (survives closing the app on iOS). Only an explicit logout clears it. */
const PK='saed_persist:';
const remember=()=>true;
const authStorage={
  getItem:k=>localStorage.getItem(PK+k),
  setItem:(k,v)=>{ localStorage.setItem(PK+k,v); },
  removeItem:k=>{ localStorage.removeItem(PK+k); }
};
const sb = supabase.createClient(SUPA_URL, SUPA_KEY, {
  auth:{ storage:authStorage, persistSession:true, autoRefreshToken:true, storageKey:'saed-auth' }
});
/* ---------- biometric app-lock (WebAuthn platform authenticator; free, on-device) ---------- */
const BIO_KEY='saed_bio_cred';
const b64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
const bioSupported=()=>!!(window.PublicKeyCredential&&navigator.credentials&&window.isSecureContext);
const bioOn=()=>!!localStorage.getItem(BIO_KEY);
async function bioRegister(){
  const cred=await navigator.credentials.create({publicKey:{
    challenge:crypto.getRandomValues(new Uint8Array(32)), rp:{name:'ساعد'},
    user:{id:crypto.getRandomValues(new Uint8Array(16)), name:'saed-manager', displayName:'مدير ساعد'},
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'},
    timeout:60000}});
  if(!cred) throw new Error('no cred');
  localStorage.setItem(BIO_KEY,b64(cred.rawId));
}
async function bioVerify(){
  const id=unb64(localStorage.getItem(BIO_KEY));
  const r=await navigator.credentials.get({publicKey:{
    challenge:crypto.getRandomValues(new Uint8Array(32)),
    allowCredentials:[{type:'public-key',id}], userVerification:'required', timeout:60000}});
  if(!r) throw new Error('no assertion');
}

async function manageUser(body){
  const ses=(await sb.auth.getSession()).data.session; if(!ses) throw new Error('no session');
  const r=await fetch(SUPA_URL+'/functions/v1/manage-user',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPA_KEY,'Authorization':'Bearer '+ses.access_token},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(j.error||('http '+r.status)); return j;
}
async function q(p){ const r=await p; if(r&&r.error) throw r.error; return (r&&r.data!==undefined)?r.data:r; }
const upsertRow=(table,row)=>q(sb.from(table).upsert(row));
const updateRow=(table,id,patch)=>q(sb.from(table).update(patch).eq('id',id));
const delRow=(table,col,val)=>q(sb.from(table).delete().eq(col,val));

function toMoneyRow(m){ return {id:m.id,worker_id:m.workerId||null,type:m.type,amount:m.amount,cat:m.cat,note:m.note,date:m.date,paid_by_name:m.paidByName||null,vehicle:m.vehicle||null,photo:m.photo||null}; }
function fromMoneyRow(r){ return {id:r.id,workerId:r.worker_id,type:r.type,amount:r.amount,cat:r.cat,note:r.note,date:r.date,paidBy:r.paid_by,paidByName:r.paid_by_name,vehicle:r.vehicle,photo:r.photo}; }
function toTaskRow(t){ return {id:t.id,worker_id:t.workerId,title_ar:t.title_ar,title_ur:t.title_ur,
  notes_ar:t.notes_ar,notes_ur:t.notes_ur,time:t.time,place:t.place,gmaps:t.gmaps||null,photos:t.photos,status:t.status,
  proof:t.proof,created_at:t.createdAt,done_at:t.doneAt}; }
function fromTaskRow(r){ return {id:r.id,workerId:r.worker_id,title_ar:r.title_ar,title_ur:r.title_ur,
  notes_ar:r.notes_ar,notes_ur:r.notes_ur,time:r.time,place:r.place,gmaps:r.gmaps||null,photos:r.photos||[],status:r.status,
  proof:r.proof,createdAt:r.created_at,doneAt:r.done_at}; }
const DEF_HOURS={track_start:'06:00',track_end:'22:00'};

async function loadAll(){
  const keep={tcache:(S?S.tcache:{}),session:(S?S.session:{role:null,adminId:null,workerId:null}),workerLang:(S?S.workerLang:'ur')};
  const role=keep.session.role;
  if(role==='worker'){
    const wid=keep.session.workerId;
    const r=await Promise.all([
      q(sb.from('tasks').select('*').eq('worker_id',wid)),
      q(sb.from('tracks').select('*').eq('worker_id',wid)),
      q(sb.from('workers').select('*').eq('id',wid)),
      q(sb.from('settings').select('*').eq('id',1)).catch(()=>null)
    ]);
    const tr={}; (r[1]||[]).forEach(x=>{tr[x.worker_id]=x.points||[];});
    const st=r[3]&&r[3][0]?r[3][0]:DEF_HOURS;
    return {admins:[],workers:r[2]||[],tasks:(r[0]||[]).map(fromTaskRow),accounting:[],tracks:tr,settings:st,
      workersPub:(S&&S.workersPub)||[],...keep};
  }
  if(role==='admin'){
    const r=await Promise.all([
      q(sb.from('admins').select('*')), q(sb.from('workers').select('*')), q(sb.from('tasks').select('*')),
      q(sb.from('accounting').select('*')), q(sb.from('tracks').select('*')),
      q(sb.from('settings').select('*').eq('id',1)).catch(()=>null)
    ]);
    const tr={}; (r[4]||[]).forEach(x=>{tr[x.worker_id]=x.points||[];});
    const st=r[5]&&r[5][0]?r[5][0]:DEF_HOURS;
    return {admins:r[0]||[],workers:r[1]||[],tasks:(r[2]||[]).map(fromTaskRow),accounting:(r[3]||[]).map(fromMoneyRow),
      tracks:tr,settings:st,workersPub:(S&&S.workersPub)||[],...keep};
  }
  const pub=await q(sb.from('workers_public').select('*')).catch(()=>[]);
  return {admins:[],workers:[],tasks:[],accounting:[],tracks:{},settings:DEF_HOURS,workersPub:pub||[],...keep};
}
async function refresh(){ S=await loadAll(); saveLocal(); }
function saveLocal(){ try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){ toast(TL('مساحة التخزين ممتلئة','اسٹوریج بھر گیا ہے')); } }
function saveSession(){ try{ localStorage.setItem(LS_SES, JSON.stringify(S.session)); }catch(e){} }
function save(){ saveLocal(); saveSession(); }
function push(fn){ fn().then(()=>{ONLINE=true;}).catch(e=>{ ONLINE=false; toast(TL('تعذر الحفظ في الخادم — سيعاد المحاولة','سرور میں محفوظ نہیں ہو سکا — دوبارہ کوشش ہوگی')); }); }

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const uid = () => 'x'+Math.random().toString(36).slice(2,9);
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (Number(n)||0).toLocaleString('en-US')+' ر.س';
function fmtDT(iso){ if(!iso) return '—'; const d=new Date(iso);
  return d.toLocaleDateString('ar-SA-u-ca-gregory',{weekday:'long',day:'numeric',month:'long'})+' — '+d.toLocaleTimeString('ar-SA',{hour:'2-digit',minute:'2-digit'}); }
function fmtDTur(iso){ if(!iso) return '—'; const d=new Date(iso);
  return d.toLocaleDateString('ur-PK',{day:'numeric',month:'long'})+' — '+d.toLocaleTimeString('ur-PK',{hour:'2-digit',minute:'2-digit'}); }
function ago(t){ const m=Math.max(0,Math.round((Date.now()-t)/60e3));
  if(m<1) return 'الآن'; if(m<60) return 'قبل '+m+' دقيقة'; const h=Math.round(m/60); if(h<24) return 'قبل '+h+' ساعة'; return 'قبل '+Math.round(h/24)+' يوم'; }
function dist(a,b){ const R=6371e3, rad=Math.PI/180;
  const dLa=(b.lat-a.lat)*rad, dLo=(b.lng-a.lng)*rad;
  const h=Math.sin(dLa/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLo/2)**2;
  return 2*R*Math.asin(Math.sqrt(h)); }
const worker = id => S.workers.find(w=>w.id===id) || {name:'—',job:''};
const wLang=()=>{ const w=(location.hash||'').startsWith('#/worker')||(S&&S.session&&S.session.role==='worker'); return w&&!(S&&S.workerLang==='ar')?'ur':'ar'; };
const TL=(ar,ur)=>wLang()==='ur'?ur:ar;
const wUr=()=>wLang()==='ur'&&(location.hash||'').startsWith('#/worker');
function toast(msg){ const t=document.createElement('div'); t.textContent=msg;
  t.style.cssText='position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:#1d2530;color:#fff;padding:10px 18px;border-radius:10px;z-index:2000;font-size:.9rem;max-width:90vw;text-align:center;';
  document.body.appendChild(t); setTimeout(()=>t.remove(),2600); }

/* ---------- translation (free Google endpoint, ar -> ur) ---------- */
function _tmo(ms){ const c=new AbortController(); setTimeout(()=>c.abort(),ms); return c.signal; }
async function _trGoogle(q){
  const r=await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=ur&dt=t&q='+encodeURIComponent(q),{signal:_tmo(9000)});
  if(!r.ok) throw new Error('g'+r.status);
  const j=await r.json(); return (j[0]||[]).map(seg=>seg[0]).join('');
}
async function _trMyMemory(q){
  const r=await fetch('https://api.mymemory.translated.net/get?langpair=ar|ur&q='+encodeURIComponent(q),{signal:_tmo(9000)});
  if(!r.ok) throw new Error('m'+r.status);
  const j=await r.json(); const o=j&&j.responseData&&j.responseData.translatedText;
  if(!o||/MYMEMORY|QUERY LENGTH|INVALID/i.test(o)) throw new Error('mm'); return o;
}
async function _trLingva(q){
  const r=await fetch('https://lingva.ml/api/v1/ar/ur/'+encodeURIComponent(q),{signal:_tmo(9000)});
  if(!r.ok) throw new Error('l'+r.status);
  const j=await r.json(); if(!j.translation) throw new Error('l'); return j.translation;
}
async function translateArUr(text){
  text=(text||'').trim(); if(!text) return '';
  S.tcache=S.tcache||{};
  if(S.tcache[text]) return S.tcache[text];
  const parts=text.length>400? (text.match(/[^.!؟?\n]+[.!؟?\n]*/g)||[text]) : [text];
  const outs=[];
  for(const p of parts){
    const q=p.trim(); if(!q) continue;
    let o='';
    for(const fn of [_trGoogle,_trMyMemory,_trGoogle,_trLingva]){
      try{ o=(await fn(q)||'').trim(); if(o&&o!==q) break; o=''; }catch(e){ o=''; }
    }
    if(!o) return '';
    outs.push(o);
  }
  const out=outs.join(' ');
  S.tcache[text]=out; save(); return out;
}
/* translate any task whose Urdu text is missing (failed at send time); managers also save it to the server */
let _trBusy=false;
async function ensureTr(){
  if(_trBusy||!S||!S.session||!navigator.onLine) return; _trBusy=true;
  try{
    let changed=false;
    for(const t of S.tasks){
      const patch={};
      if(!t.title_ur&&t.title_ar){ const o=await translateArUr(t.title_ar); if(o){ t.title_ur=o; patch.title_ur=o; } }
      if(!t.notes_ur&&t.notes_ar){ const o=await translateArUr(t.notes_ar); if(o){ t.notes_ur=o; patch.notes_ur=o; } }
      if(Object.keys(patch).length){ changed=true; if(S.session.role==='admin') push(()=>updateRow('tasks',t.id,patch)); }
    }
    if(changed){ saveLocal(); if(!S.locked&&!document.hidden) render(); }
  }catch(e){} finally{ _trBusy=false; }
}
setInterval(()=>{ if(S&&S.session&&S.tasks&&S.tasks.some(t=>(!t.title_ur&&t.title_ar)||(!t.notes_ur&&t.notes_ar))) ensureTr(); },15000);

/* ---------- photos: compress + Supabase Storage (private bucket, signed links) ---------- */
function fileToPhoto(file){ return new Promise((res,rej)=>{
  const rd=new FileReader();
  rd.onload=()=>{ const img=new Image();
    img.onload=()=>{ const max=880; let {width:w,height:h}=img;
      const sc=Math.min(1, max/Math.max(w,h)); w=Math.round(w*sc); h=Math.round(h*sc);
      const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
      cv.getContext('2d').drawImage(img,0,0,w,h);
      const preview=cv.toDataURL('image/jpeg',0.62);
      cv.toBlob(b=> b?res({blob:b,preview}):rej(new Error('blob')), 'image/jpeg',0.62); };
    img.onerror=rej; img.src=rd.result; };
  rd.onerror=rej; rd.readAsDataURL(file); });
}
async function uploadPhoto(taskId, name, blob){
  const path=taskId+'/'+name;
  await q(sb.storage.from('task-photos').upload(path, blob, {contentType:'image/jpeg', upsert:true}));
  return path;
}
const _signed={};
function imgTag(p){
  if(!p) return '';
  if(String(p).startsWith('data:')) return '<img src="'+p+'" onclick="A.viewPhoto(this.src)">';
  const c=_signed[p];
  if(c&&c.exp>Date.now()) return '<img src="'+c.url+'" onclick="A.viewPhoto(this.src)">';
  return '<img data-p="'+esc(p)+'" onclick="A.viewPhoto(this.src)" alt="…" style="background:#e5e7eb;min-height:56px">';
}
async function hydratePhotos(){
  const els=[...document.querySelectorAll('img[data-p]')];
  for(const el of els){
    const p=el.getAttribute('data-p');
    try{
      let c=_signed[p];
      if(!c||c.exp<Date.now()){
        const d=await q(sb.storage.from('task-photos').createSignedUrl(p,3600));
        c=_signed[p]={url:d.signedUrl,exp:Date.now()+3500e3};
      }
      el.src=c.url; el.removeAttribute('data-p'); el.style.background=''; el.style.minHeight='';
    }catch(e){ /* leave placeholder */ }
  }
}
function viewPhoto(src){ const m=document.createElement('div'); m.className='modal';
  m.innerHTML='<img src="'+src+'">'; m.onclick=()=>m.remove(); document.body.appendChild(m); }

/* ---------- maps ---------- */
let liveMaps=[];
function killMaps(){ liveMaps.forEach(m=>{try{m.remove()}catch(e){}}); liveMaps=[]; }
function makeMap(el, center, zoom){
  const m=L.map(el,{attributionControl:true}).setView(center,zoom||13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(m);
  liveMaps.push(m); return m;
}
function markerAt(m,lat,lng,label,color){
  const mk=L.marker([lat,lng]).addTo(m);
  if(label) mk.bindPopup(label);
  return mk;
}

/* ---------- location tracking (worker side, app must be open, work hours only, 24h retention) ---------- */
let watchId=null;
function trackWindow(){ const s=(S&&S.settings)||DEF_HOURS; return {start:s.track_start||'06:00', end:s.track_end||'22:00'}; }
function inWorkHours(d){
  const {start,end}=trackWindow(); d=d||new Date();
  const cur=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
  if(start<=end) return cur>=start && cur<end;
  return cur>=start || cur<end;
}
function pruneTracks(wid){
  const cut=Date.now()-24*3600e3;
  const arr=(S.tracks[wid]||[]).filter(p=>p.t>cut);
  S.tracks[wid]=arr; return arr;
}
const IS_NATIVE=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
let _bgId=null;
function recordPoint(lat,lng,acc){
  const wid=S&&S.session&&S.session.workerId; if(!wid) return;
  const arr=S.tracks[wid]=S.tracks[wid]||[];
  const p={t:Date.now(),lat:+(+lat).toFixed(6),lng:+(+lng).toFixed(6)}; if(acc!=null) p.acc=Math.round(acc); if(document.hidden) p.bg=1;
  const last=arr[arr.length-1];
  if(!last || dist(last,p)>25 || p.t-last.t>45e3){ arr.push(p); if(arr.length>800) arr.splice(0,arr.length-800); saveLocal(); if(!IS_NATIVE) trackSync(wid); }
  localStorage.setItem(LS_KEY+'_trackon','1'); if(_gapMin){ _gapMin=0; render(); }
}
function nativeSvc(){ const C=window.Capacitor; return C.Plugins&&C.Plugins.SaedNative||C.registerPlugin('SaedNative'); }
function nativeBG(){ const C=window.Capacitor; return C.Plugins&&C.Plugins.BackgroundGeolocation||C.registerPlugin('BackgroundGeolocation'); }
function startNative(){
  if(watchId!=null) return; watchId='native';
  nativeBG().addWatcher({
    backgroundTitle:'ساعد — مشاركة الموقع / لوکیشن شیئرنگ',
    backgroundMessage:'التطبيق يرسل موقعك أثناء الدوام / کام کے اوقات میں لوکیشن جا رہی ہے',
    requestPermissions:true, stale:false, distanceFilter:0
  },(loc,err)=>{
    if(err){
      if(err.code==='NOT_AUTHORIZED'){ toast(TL('اسمح للتطبيق بالموقع «طوال الوقت» من الإعدادات','سیٹنگز میں لوکیشن «ہر وقت» کی اجازت دیں')); try{ nativeBG().openSettings(); }catch(e){} }
      stopTracking(); render(); return;
    }
    if(!loc) return;
    if(!inWorkHours()){ stopTracking(); toast(TL('توقفت المشاركة — خارج ساعات العمل','شیئرنگ بند — کام کے اوقات ختم')); render(); return; }
    recordPoint(loc.latitude,loc.longitude,loc.accuracy);
  }).then(id=>{ _bgId=id;
    try{ const w=(S.workers||[]).find(x=>x.id===S.session.workerId)||{}; const tw=trackWindow();
      if(!w.track_key){ toast(TL('مفتاح التتبع غير متوفر — سجّل الدخول من جديد','ٹریکنگ کی دستیاب نہیں — دوبارہ لاگ اِن کریں')); }
      else nativeSvc().start({url:SUPA_URL,anon:SUPA_KEY,worker:S.session.workerId,key:w.track_key,ws:tw.start,we:tw.end}).catch(e=>toast('native: '+(e&&e.message||e)));
    }catch(e){} }).catch(e=>{ watchId=null; toast(TL('تعذر بدء التتبع','ٹریکنگ شروع نہیں ہو سکی')); });
}
function setTracking(on){
  if(on && IS_NATIVE){
    if(!inWorkHours()){ stopTracking(); toast(TL('مشاركة الموقع تعمل فقط خلال ساعات العمل (','لوکیشن صرف کام کے اوقات میں چلتی ہے (')+trackWindow().start+'–'+trackWindow().end+')'); return; }
    localStorage.setItem(LS_KEY+'_trackon','1'); startNative(); return;
  }
  if(on && 'geolocation' in navigator){
    if(!inWorkHours()){ stopTracking(); toast(TL('مشاركة الموقع تعمل فقط خلال ساعات العمل (','لوکیشن صرف کام کے اوقات میں چلتی ہے (')+trackWindow().start+'–'+trackWindow().end+')'); return; }
    wlAcquire();
    if(watchId!=null) return;
    watchId=navigator.geolocation.watchPosition(pos=>{
      if(!inWorkHours()){ stopTracking(); toast(TL('توقفت المشاركة — خارج ساعات العمل','شیئرنگ بند — کام کے اوقات ختم')); render(); return; }
      const wid=S.session.workerId; if(!wid) return;
      const arr=S.tracks[wid]=S.tracks[wid]||[];
      const p={t:Date.now(),lat:+pos.coords.latitude.toFixed(6),lng:+pos.coords.longitude.toFixed(6)};
      const last=arr[arr.length-1];
      if(!last || dist(last,p)>25 || p.t-last.t>45e3){ arr.push(p); if(arr.length>800) arr.splice(0,arr.length-800); saveLocal(); trackSync(wid); }
      localStorage.setItem(LS_KEY+'_trackon','1'); if(_gapMin){ _gapMin=0; render(); }
    }, err=>{ toast(TL('تعذر تحديد الموقع: ','لوکیشن معلوم نہیں ہو سکی: ')+err.message); stopTracking(); }, {enableHighAccuracy:false,maximumAge:30e3,timeout:25e3});
  } else { stopTracking(); }
}
let _wl=null, _hiddenAt=0, _gapMin=0;
function wlAcquire(){ try{ if(!('wakeLock' in navigator)||document.hidden||_wl) return; navigator.wakeLock.request('screen').then(l=>{ _wl=l; l.addEventListener('release',()=>{ if(_wl===l) _wl=null; }); }).catch(()=>{}); }catch(e){} }
function wlRelease(){ try{ if(_wl){ const l=_wl; _wl=null; l.release(); } }catch(e){} }
function stopTracking(){ if(IS_NATIVE){ try{ nativeSvc().stop(); }catch(e){} }
  if(watchId!=null){ if(IS_NATIVE){ if(_bgId!=null){ try{ nativeBG().removeWatcher({id:_bgId}); }catch(e){} _bgId=null; } } else navigator.geolocation.clearWatch(watchId); watchId=null; } localStorage.setItem(LS_KEY+'_trackon','0'); wlRelease(); _gapMin=0; }
function trackingOn(){ return localStorage.getItem(LS_KEY+'_trackon')==='1' && watchId!=null; }
const _trackTimer={};
function trackSync(wid){
  if(_trackTimer[wid]) return;
  _trackTimer[wid]=setTimeout(()=>{ _trackTimer[wid]=null;
    const pts=pruneTracks(wid); saveLocal();
    push(()=>upsertRow('tracks',{worker_id:wid,points:pts,updated_at:new Date().toISOString()}));
  },8000);
}

/* ---------- shell / router ---------- */
function topbar(title, who){
  return '<div class="topbar"><h1>'+title+'</h1><span class="who">'+esc(who||'')+'</span>'+
    '<button onclick="A.logout()">خروج</button></div>';
}
function bottomnav(items, active){
  return '<div class="bottomnav">'+items.map(it=>
    '<a href="'+it.href+'" class="'+(active===it.key?'on':'')+'"><span>'+it.ic+'</span>'+it.label+'</a>').join('')+'</div>';
}
const ADMIN_NAV=[
  {key:'dash',href:'#/admin',ic:'🏠',label:'الرئيسية'},
  {key:'tasks',href:'#/admin/tasks',ic:'📋',label:'المهام'},
  {key:'track',href:'#/admin/track',ic:'📍',label:'التتبع'},
  {key:'money',href:'#/admin/money',ic:'💰',label:'المحاسبة'},
  {key:'set',href:'#/admin/settings',ic:'⚙️',label:'الإعدادات'}
];
function statusPill(st){
  if(st==='done') return '<span class="pill done">مكتملة</span>';
  if(st==='accepted') return '<span class="pill accepted">مقبولة</span>';
  return '<span class="pill new">جديدة</span>';
}
function statusUr(st){ return st==='done'?UR.done : st==='accepted'?UR.accepted : UR.fresh; }

function vLock(){
  return '<div class="wrap"><div class="brandbox" style="margin-top:60px"><img src="icon.svg" alt="ساعد"><h1>ساعد</h1><p>التطبيق مقفل — افتحه بالبصمة أو بالوجه</p></div>'+
  '<button class="btn big" onclick="A.unlock()">🔓 فتح بالبصمة / الوجه</button><div style="height:10px"></div>'+
  '<button class="btn sec" onclick="A.lockLogout()">الدخول بالبريد وكلمة المرور</button></div>';
}
function render(){
  killMaps();
  const h=location.hash||'#/';
  const app=$('#app');
  if(S.locked){ app.innerHTML=vLock(); return; }
  if(h==='#/' ){ if(S.session&&S.session.role==='admin'){ location.hash='#/admin'; return; } if(S.session&&S.session.role==='worker'){ location.hash='#/worker'; return; } app.innerHTML=vHome(); return; }
  if(h==='#/admin/login'){ app.innerHTML=vAdminLogin(); return; }
  if(h.startsWith('#/admin')){
    if(S.session.role!=='admin'){ location.hash='#/admin/login'; return; }
    if(h==='#/admin'){ app.innerHTML=vDash(); dashMap(); }
    else if(h==='#/admin/tasks'){ app.innerHTML=vTasks(); }
    else if(h==='#/admin/tasks/new'){ app.innerHTML=vTaskNew(); taskNewMap(); }
    else if(h.startsWith('#/admin/task/')){ app.innerHTML=vTaskDetail(h.split('/')[3]); }
    else if(h==='#/admin/track'){ app.innerHTML=vTrack(); trackMap(); }
    else if(h==='#/admin/money'){ app.innerHTML=vMoney(); }
    else if(h==='#/admin/settings'){ app.innerHTML=vSettings(); }
    else app.innerHTML=vDash();
    hydratePhotos(); return;
  }
  if(h==='#/worker/login'){ app.innerHTML=vWorkerLogin(); return; }
  if(h.startsWith('#/worker')){
    if(S.session.role!=='worker'){ location.hash='#/worker/login'; return; }
    if(localStorage.getItem(LS_KEY+'_trackon')==='1' && inWorkHours()) setTracking(true);
    if(h==='#/worker'){ app.innerHTML=vWorkerTasks(); }
    else if(h==='#/worker/location'){ app.innerHTML=vWorkerLoc(); }
    else app.innerHTML=vWorkerTasks();
    hydratePhotos(); return;
  }
  app.innerHTML=vHome();
}

/* ---------- entry / login ---------- */
function vHome(){
  return '<div class="wrap"><div class="brandbox"><img src="icon.svg" alt="ساعد"><h1>ساعد</h1>'+
  '<p>إدارة السائق الخاص والعامل المنزلي — مهام، مواقع، ترجمة ومحاسبة</p></div>'+
  '<div class="rolepick">'+
  '<div class="rolecard" onclick="location.hash=\'#/admin/login\'"><div class="ic">🧭</div><div class="nm">لوحة الإدارة</div><div class="ds">إرسال المهام، تتبع الموقع، المحاسبة</div></div>'+
  '<div class="rolecard" onclick="location.hash=\'#/worker/login\'"><div class="ic">🧑‍✈️</div><div class="nm">تطبيق العامل</div><div class="ds">استلام المهام وتنفيذها — ورکر کا ایپ</div></div>'+
  '</div><p class="muted" style="text-align:center;margin-top:18px">بياناتكم محمية: دخول آمن لكل مدير وعامل، ولا يرى أحد إلا ما يخصه</p></div>';
}
function vAdminLogin(){
  return '<div class="wrap"><div class="brandbox" style="margin-top:30px"><h1 style="font-size:1.4rem">دخول الإدارة</h1>'+
  '<p>للمديرين — بالبريد الإلكتروني وكلمة المرور</p></div>'+
  '<div class="card">'+
  '<label>البريد الإلكتروني</label><input type="email" id="a_email" autocomplete="username" style="direction:ltr;text-align:left" placeholder="name@example.com">'+
  '<label>كلمة المرور</label><input type="password" id="a_pass" autocomplete="current-password" style="direction:ltr;text-align:left" onkeydown="if(event.key===\'Enter\')A.tryAdminLogin()">'+
  
  '<div style="height:10px"></div><button class="btn big" id="a_loginbtn" onclick="A.tryAdminLogin()">دخول</button>'+
  '</div><a class="btn sec" href="#/">رجوع</a></div>';
}
function vWorkerLogin(){
  const list=S.workersPub||[];
  return '<div class="wrap"><div class="brandbox" style="margin-top:30px"><h1 style="font-size:1.4rem">'+UR.choose+'</h1></div>'+
  (list.length? '<div class="pinlist">'+list.map(w=>
    '<div class="pitem" onclick="A.pickWorker(\''+w.id+'\')"><div class="av">'+esc((w.name||'؟')[0])+'</div>'+
    '<div class="pn">'+esc(w.name)+'</div><div class="pr">'+esc(w.job||'')+'</div></div>'+
    '<div id="wrow_'+w.id+'" style="display:none;margin:-4px 0 10px"><div style="display:flex;gap:8px">'+
    '<input type="password" inputmode="numeric" id="wcode_'+w.id+'" placeholder="'+UR.codePH+'" style="flex:1" onkeydown="if(event.key===\'Enter\')A.tryWorkerCode(\''+w.id+'\')">'+
    '<button class="btn sm" onclick="A.tryWorkerCode(\''+w.id+'\')">'+UR.enter+'</button></div></div>').join('')+'</div>'
   : '<p class="muted" style="text-align:center">…</p>')+
  '<a class="btn sec" href="#/">'+UR.back+'</a></div>';
}

/* ---------- admin: dashboard ---------- */
function vDash(){
  const me=S.admins.find(a=>a.id===S.session.adminId)||{};
  const today=new Date().toDateString();
  const open=S.tasks.filter(t=>t.status!=='done').length;
  const doneToday=S.tasks.filter(t=>t.doneAt && new Date(t.doneAt).toDateString()===today).length;
  const month=new Date().toISOString().slice(0,7);
  const spent=S.accounting.filter(m=>m.date && m.date.startsWith(month)).reduce((s,m)=>s+Number(m.amount),0);
  let html=topbar('ساعد — لوحة الإدارة', me.name||'');
  html+='<div class="wrap">';
  html+=installCard();
  if(!pushOn()&&(installed()||!isIOS)) html+=pushCard('ar');
  html+='<div class="grid2">'+
    '<div class="stat"><div class="num">'+open+'</div><div class="lbl">مهام مفتوحة</div></div>'+
    '<div class="stat"><div class="num">'+doneToday+'</div><div class="lbl">أُنجزت اليوم</div></div>'+
    '<div class="stat"><div class="num">'+S.workers.length+'</div><div class="lbl">العمال</div></div>'+
    '<div class="stat"><div class="num">'+spent.toLocaleString('en-US')+'</div><div class="lbl">مصاريف الشهر (ر.س)</div></div></div>';
  html+='<div class="card"><h3>آخر مواقع العمال</h3><div id="dashmap" class="mapbox"></div>'+
    '<div class="muted" style="margin-top:6px">آخر تحديث: '+lastSeenText()+'</div></div>';
  const upcoming=S.tasks.filter(t=>t.status!=='done').sort((a,b)=>new Date(a.time)-new Date(b.time)).slice(0,4);
  html+='<div class="card"><h3>المهام القادمة</h3>'+(upcoming.length? upcoming.map(taskRow).join('') : '<p class="muted">لا توجد مهام مفتوحة</p>')+
    '<div class="btnrow"><a class="btn sm" href="#/admin/tasks/new">+ مهمة جديدة</a><a class="btn sm sec" href="#/admin/tasks">كل المهام</a></div></div>';
  html+='</div>'+bottomnav(ADMIN_NAV,'dash');
  return html;
}
function lastSeenText(){
  let best=0; Object.values(S.tracks).forEach(a=>{ if(a.length) best=Math.max(best,a[a.length-1].t); });
  return best? ago(best)+(inWorkHours()&&Date.now()-best>15*60e3?' ⚠️':'') : 'لا يوجد تتبع بعد';
}
function taskRow(t){
  const w=worker(t.workerId);
  return '<div class="task" onclick="location.hash=\'#/admin/task/'+t.id+'\'" style="cursor:pointer">'+
    '<div style="display:flex;justify-content:space-between;gap:8px"><span class="tt">'+esc(t.title_ar)+'</span>'+statusPill(t.status)+'</div>'+
    (t.title_ur?'<div class="ur">'+esc(t.title_ur)+'</div>':'')+
    '<div class="meta"><span>👤 '+esc(w.name)+'</span><span>🕒 '+fmtDT(t.time)+'</span>'+
    (t.place?'<span>📍 '+esc(t.place.label||'موقع محدد')+'</span>':'')+(t.photos.length?'<span>📷 '+t.photos.length+'</span>':'')+'</div></div>';
}
function dashMap(){
  const el=$('#dashmap'); if(!el||typeof L==='undefined') return;
  const pts=[];
  S.workers.forEach(w=>{ const a=S.tracks[w.id]||[]; if(a.length) pts.push({w,p:a[a.length-1]}); });
  const center= pts.length? [pts[0].p.lat,pts[0].p.lng] : [26.3260,43.9750];
  const m=makeMap(el,center,12);
  pts.forEach(({w,p})=> markerAt(m,p.lat,p.lng,'<b>'+esc(w.name)+'</b><br>'+ago(p.t)).openPopup());
}

/* ---------- admin: tasks ---------- */
function vTasks(){
  const sorted=[...S.tasks].sort((a,b)=>new Date(a.time)-new Date(b.time));
  const open=sorted.filter(t=>t.status!=='done'), done=sorted.filter(t=>t.status==='done');
  let html=topbar('المهام','');
  html+='<div class="wrap"><a class="btn big" href="#/admin/tasks/new">+ إرسال مهمة جديدة</a><div style="height:12px"></div>';
  html+='<div class="card"><h3>مفتوحة ('+open.length+')</h3>'+(open.length?open.map(taskRow).join(''):'<p class="muted">لا شيء</p>')+'</div>';
  html+='<div class="card"><h3>مكتملة ('+done.length+')</h3>'+(done.length?done.map(taskRow).join(''):'<p class="muted">لا شيء</p>')+'</div>';
  html+='</div>'+bottomnav(ADMIN_NAV,'tasks');
  return html;
}
let pendingPhotos=[];
function vTaskNew(){
  pendingPhotos=[];
  let html=topbar('مهمة جديدة','');
  html+='<div class="wrap"><div class="card">'+
  '<label>العامل</label><select id="f_worker">'+S.workers.map(w=>'<option value="'+w.id+'">'+esc(w.name)+' — '+esc(w.job)+'</option>').join('')+'</select>'+
  '<label>نص المهمة (بالعربية)</label><textarea id="f_title" placeholder="مثال: اذهب إلى المدرسة وأحضر الأطفال الساعة الثانية"></textarea>'+
  '<label>ملاحظات إضافية (اختياري)</label><textarea id="f_notes" placeholder="تفاصيل أخرى للعامل"></textarea>'+
  '<label>التاريخ والوقت</label><input type="datetime-local" id="f_time">'+
  '<label>رابط خرائط Google (اختياري)</label><input id="f_gmaps" placeholder="الصق رابط أو مشاركة من خرائط Google" oninput="A.parseGmaps(this.value)" style="direction:ltr;text-align:right">'+
  '<div id="gmaps_hint" class="muted" style="font-size:.8rem;min-height:18px"></div>'+
  '<label>الموقع على الخريطة (اختياري) — اضغط على الخريطة لتحديد المكان</label><div id="pickmap" class="mapbox"></div>'+
  '<div class="btnrow"><button class="btn sm sec" onclick="A.useMyLoc()">استخدام موقعي الحالي</button>'+
  '<input id="f_placelabel" style="flex:1" placeholder="اسم المكان (مثال: مدرسة الابتدائية)"></div>'+
  '<label>صور مرفقة للعامل (اختياري)</label><input type="file" id="f_photos" accept="image/*" multiple onchange="A.addPhotos(this)">'+
  '<div id="photobar" class="thumbs"></div>'+
  '<div style="height:14px"></div><button class="btn big" id="sendbtn" onclick="A.sendTask()">إرسال المهمة (تُترجم تلقائياً إلى الأردو)</button>'+
  '<p class="muted" style="margin-top:8px">تصل العامل بالعربية ومترجمة إلى الأردو تلقائياً.</p>'+
  '</div></div>'+bottomnav(ADMIN_NAV,'tasks');
  return html;
}
let pickPoint=null, pickMap=null, pickMarker=null, pickedGmaps=null;
function extractGmaps(text){
  const m=(text||'').match(/https?:\/\/[^\s]*(google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s]*/i);
  return m?m[0]:null;
}
function coordsFromGmaps(url){
  let m=url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/); if(m) return {lat:+m[1],lng:+m[2]};
  m=url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/); if(m) return {lat:+m[1],lng:+m[2]};
  m=url.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),(-?\d+\.\d+)/); if(m) return {lat:+m[1],lng:+m[2]};
  m=url.match(/\/(-?\d+\.\d+),(-?\d+\.\d+)(?:\/|$)/); if(m) return {lat:+m[1],lng:+m[2]};
  return null;
}
function taskNewMap(){
  const el=$('#pickmap'); if(!el||typeof L==='undefined') return;
  const m=makeMap(el,[26.3260,43.9750],12); pickMap=m; pickMarker=null;
  m.on('click',e=>{ setPick(e.latlng.lat,e.latlng.lng); });
}
function setPick(lat,lng){
  pickPoint={lat:+lat.toFixed(6),lng:+lng.toFixed(6)};
  if(pickMarker) pickMarker.remove();
  if(pickMap) pickMarker=markerAt(pickMap,pickPoint.lat,pickPoint.lng,'مكان المهمة').openPopup();
}

function vTaskDetail(id){
  const t=S.tasks.find(x=>x.id===id); if(!t) return topbar('مهمة','')+'<div class="wrap"><p>غير موجودة</p></div>';
  const w=worker(t.workerId);
  let html=topbar('تفاصيل المهمة','');
  html+='<div class="wrap"><div class="card">'+
    '<div style="display:flex;justify-content:space-between"><span class="tt" style="font-size:1.1rem;font-weight:800">'+esc(t.title_ar)+'</span>'+statusPill(t.status)+'</div>'+
    (t.title_ur?'<div class="ur" style="margin-top:6px">'+esc(t.title_ur)+'</div>':'<p class="muted">(تعذرت الترجمة — تظهر بالعربية للعامل)</p>')+
    '<div class="meta"><span>👤 '+esc(w.name)+' ('+esc(w.job)+')</span><span>🕒 '+fmtDT(t.time)+'</span></div>'+
    (t.notes_ar?'<p style="margin-top:8px">📝 '+esc(t.notes_ar)+'</p>'+(t.notes_ur?'<div class="ur">'+esc(t.notes_ur)+'</div>':''):'')+
    (t.place?'<p style="margin-top:8px">📍 '+esc(t.place.label||'')+' ('+t.place.lat+', '+t.place.lng+') <a href="https://www.google.com/maps/dir/?api=1&destination='+t.place.lat+','+t.place.lng+'" target="_blank">الاتجاهات</a></p>':'')+
    (t.gmaps?'<p style="margin-top:8px"><a class="btn sm sec" href="'+esc(t.gmaps)+'" target="_blank">🗺️ فتح في خرائط Google</a></p>':'')+
    (t.photos.length?'<div class="thumbs">'+t.photos.map(imgTag).join('')+'</div>':'')+
    (t.proof?'<p style="margin-top:10px;font-weight:700;color:var(--green-d)">صورة إثبات الإنجاز:</p><div class="thumbs">'+imgTag(t.proof)+'</div>':'')+
    (t.doneAt?'<p class="muted" style="margin-top:6px">أُنجزت '+fmtDT(t.doneAt)+'</p>':'')+
    '<div class="btnrow"><button class="btn sm red" onclick="A.delTask(\''+t.id+'\')">حذف المهمة</button>'+
    '<a class="btn sm sec" href="#/admin/tasks">رجوع</a></div>'+
    '</div></div>'+bottomnav(ADMIN_NAV,'tasks');
  return html;
}

/* ---------- admin: tracking ---------- */
function vTrack(){
  const {start,end}=trackWindow();
  let html=topbar('تتبع المواقع','');
  html+='<div class="wrap">';
  html+='<div class="notice">التتبع يعمل فقط خلال ساعات العمل ('+start+'–'+end+') وطالما تطبيق العامل مفتوح. تُحذف النقاط الأقدم من 24 ساعة تلقائياً.</div>';
  html+='<div class="card"><h3>خريطة التتبع (آخر 24 ساعة)</h3><div id="trackmap" class="mapbox tall"></div></div>';
  S.workers.forEach(w=>{
    const a=S.tracks[w.id]||[];
    html+='<div class="card"><h3>'+esc(w.name)+'</h3>'+
      (a.length? '<p class="muted"'+(inWorkHours()&&Date.now()-a[a.length-1].t>15*60e3?' style="color:#b42318;font-weight:700"':'')+'>آخر ظهور: '+ago(a[a.length-1].t)+(inWorkHours()&&Date.now()-a[a.length-1].t>15*60e3?' ⚠️ لم يُرسل موقعاً منذ مدة (التطبيق مغلق أو في الخلفية أو الشاشة مقفلة)':'')+' — نقاط مسجلة: '+a.length+'</p>'+
        '<div class="btnrow"><button class="btn sm sec" onclick="A.clearTrack(\''+w.id+'\')">مسح السجل</button></div>'
       : '<p class="muted">لا توجد نقاط مسجلة بعد</p>')+'</div>';
  });
  html+='</div>'+bottomnav(ADMIN_NAV,'track');
  return html;
}
function trackMap(){
  const el=$('#trackmap'); if(!el||typeof L==='undefined') return;
  const m=makeMap(el,[26.3260,43.9750],12);
  const colors=[GREEN,'#1d4ed8','#b7791f','#7c3aed'];
  let any=false;
  S.workers.forEach((w,i)=>{
    const a=S.tracks[w.id]||[]; if(!a.length) return; any=true;
    const latlngs=a.map(p=>[p.lat,p.lng]);
    L.polyline(latlngs,{color:colors[i%colors.length],weight:4,opacity:.8}).addTo(m);
    markerAt(m,a[a.length-1].lat,a[a.length-1].lng,'<b>'+esc(w.name)+'</b><br>آخر ظهور '+ago(a[a.length-1].t));
    markerAt(m,a[0].lat,a[0].lng,'بداية '+esc(w.name));
  });
  if(any){ const all=[]; S.workers.forEach(w=>(S.tracks[w.id]||[]).forEach(p=>all.push([p.lat,p.lng])));
    m.fitBounds(L.latLngBounds(all).pad(0.2)); }
}

/* ---------- admin: accounting ---------- */
const ACC_CATS=['وقود','تغيير زيت','صيانة وإصلاح','غسيل السيارة','تأمين ورسوم','مخالفات','مشتريات منزل','راتب','قسط سيارة','أخرى'];
const curMonth=()=>{ const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };
const myAdmin=()=>S.admins.find(a=>a.id===S.session.adminId)||{};
function accRows(){
  const mo=S._accMonth||curMonth(), who=S._accWho||'all';
  return S.accounting.filter(m=>m.date&&m.date.startsWith(mo)&&(who==='all'||(m.paidByName||'—')===who)).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}
function accStats(rows){
  const by=(k)=>{ const o={}; rows.forEach(m=>{ const key=k(m)||'—'; o[key]=(o[key]||0)+Number(m.amount||0); }); return Object.entries(o).sort((a,b)=>b[1]-a[1]); };
  return {total:rows.reduce((s,m)=>s+Number(m.amount||0),0), cats:by(m=>m.cat), mgrs:by(m=>m.paidByName)};
}
function accText(){
  const mo=S._accMonth||curMonth(); const rows=S.accounting.filter(m=>m.date&&m.date.startsWith(mo)); const st=accStats(rows);
  let t='تقرير مصاريف ساعد — '+mo+'\n\nالإجمالي: '+money(st.total)+'\n\nحسب من دفع:\n'+(st.mgrs.map(x=>'• '+x[0]+': '+money(x[1])).join('\n')||'—')+'\n\nحسب الفئة:\n'+(st.cats.map(x=>'• '+x[0]+': '+money(x[1])).join('\n')||'—')+'\n\nالتفاصيل:\n'+
    (rows.sort((a,b)=>a.date.localeCompare(b.date)).map(m=>m.date+' | '+m.cat+' | '+money(m.amount)+' | '+(m.paidByName||'—')+(m.note?' | '+m.note:'')).join('\n')||'—');
  return t;
}
function accReportHtml(){
  const mo=S._accMonth||curMonth(); const rows=S.accounting.filter(m=>m.date&&m.date.startsWith(mo)).sort((a,b)=>a.date.localeCompare(b.date)); const st=accStats(rows);
  const tb=(arr)=>'<table style="width:100%;border-collapse:collapse;margin:6px 0 14px">'+arr.map(x=>'<tr><td style="border:1px solid #ccc;padding:5px 8px">'+esc(x[0])+'</td><td style="border:1px solid #ccc;padding:5px 8px;text-align:left;direction:ltr">'+money(x[1])+'</td></tr>').join('')+'</table>';
  return '<h2 style="margin:0 0 4px">تقرير مصاريف ساعد</h2><p style="margin:0 0 12px;color:#555">الشهر: '+esc(mo)+'</p>'+
    '<h3>الإجمالي: '+money(st.total)+'</h3><h4>حسب من دفع</h4>'+tb(st.mgrs)+'<h4>حسب الفئة</h4>'+tb(st.cats)+
    '<h4>التفاصيل ('+rows.length+')</h4><table style="width:100%;border-collapse:collapse;font-size:.85rem"><tr style="background:#eee"><th style="border:1px solid #ccc;padding:4px">التاريخ</th><th style="border:1px solid #ccc;padding:4px">الفئة</th><th style="border:1px solid #ccc;padding:4px">البيان</th><th style="border:1px solid #ccc;padding:4px">دفعه</th><th style="border:1px solid #ccc;padding:4px">المبلغ</th></tr>'+
    rows.map(m=>'<tr><td style="border:1px solid #ccc;padding:4px">'+esc(m.date)+'</td><td style="border:1px solid #ccc;padding:4px">'+esc(m.cat)+'</td><td style="border:1px solid #ccc;padding:4px">'+esc([m.note,m.vehicle,m.workerId?worker(m.workerId).name:''].filter(Boolean).join(' — '))+'</td><td style="border:1px solid #ccc;padding:4px">'+esc(m.paidByName||'—')+'</td><td style="border:1px solid #ccc;padding:4px;direction:ltr">'+money(m.amount)+'</td></tr>').join('')+'</table>';
}
function vMoney(){
  const mo=S._accMonth||curMonth(), who=S._accWho||'all';
  const monthRows=S.accounting.filter(m=>m.date&&m.date.startsWith(mo));
  const st=accStats(monthRows); const rows=accRows();
  const me=myAdmin(); const mgrNames=[...new Set(S.accounting.map(m=>m.paidByName).filter(Boolean))];
  let html=topbar('المحاسبة','');
  html+='<div class="wrap">';
  html+='<div class="card"><div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>الشهر</label><input type="month" id="acc_month" value="'+esc(mo)+'" onchange="A.accMonth(this.value)"></div>'+
    '<div><label>من دفع</label><select onchange="A.accWho(this.value)"><option value="all">الكل</option>'+mgrNames.map(n=>'<option value="'+esc(n)+'"'+(who===n?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select></div></div></div>';
  html+='<div class="card"><h3>تقرير الشهر</h3><div class="stat" style="margin-bottom:8px"><div class="num">'+st.total.toLocaleString('en-US')+'</div><div class="lbl">إجمالي المصاريف (ر.س)</div></div>'+
    '<b>حسب من دفع</b>'+(st.mgrs.length?st.mgrs.map(x=>'<div class="mrow"><span>'+esc(x[0])+'</span><b>'+money(x[1])+'</b></div>').join(''):'<p class="muted">لا توجد قيود</p>')+
    '<b style="display:block;margin-top:8px">حسب الفئة</b>'+(st.cats.length?st.cats.map(x=>'<div class="mrow"><span>'+esc(x[0])+'</span><b>'+money(x[1])+'</b></div>').join(''):'<p class="muted">—</p>')+
    '<div class="btnrow"><button class="btn sm" onclick="A.accPdf()">تصدير PDF</button><button class="btn sm sec" onclick="A.accShare()">مشاركة كنص</button></div></div>';
  html+='<div class="card"><h3>إضافة مصروف</h3>'+
    '<p class="muted" style="margin:0 0 6px">الدافع: <b>'+esc(me.name||'')+'</b></p>'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>التاريخ</label><input type="date" id="m_date" value="'+new Date().toISOString().slice(0,10)+'"></div>'+
    '<div><label>المبلغ (ر.س)</label><input type="number" id="m_amount" min="0" step="any"></div></div>'+
    '<label>الفئة</label><select id="m_cat">'+ACC_CATS.map(c=>'<option>'+c+'</option>').join('')+'</select>'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>السيارة (اختياري)</label><input id="m_vehicle" placeholder="مثال: الكامري"></div>'+
    '<div><label>العامل (اختياري)</label><select id="m_worker"><option value="">—</option>'+S.workers.map(w=>'<option value="'+w.id+'">'+esc(w.name)+'</option>').join('')+'</select></div></div>'+
    '<label>البيان (اختياري)</label><input id="m_note" placeholder="مثال: تعبئة بنزين 91">'+
    '<label>صورة الفاتورة (اختياري)</label><input type="file" id="m_photo" accept="image/*">'+
    '<div class="btnrow"><button class="btn" id="m_save" onclick="A.addMoney()">حفظ المصروف</button><button class="btn sec" onclick="A.paySalary()">صرف راتب هذا الشهر</button></div></div>';
  html+='<div class="card"><h3>القيود ('+rows.length+')</h3>';
  const uidMe=myAdmin().auth_id, owner=!!myAdmin().is_owner;
  html+= rows.length? rows.map(m=>'<div class="mrow"><div><b>'+esc(m.note||m.cat)+'</b><br><span class="muted">'+esc(m.cat)+' — '+esc(m.date)+' — دفع: '+esc(m.paidByName||'—')+
      (m.vehicle?' — '+esc(m.vehicle):'')+(m.workerId?' — '+esc(worker(m.workerId).name):'')+'</span>'+(m.photo?'<div class="thumbs">'+imgTag(m.photo)+'</div>':'')+'</div>'+
    '<div><span class="amt out">-'+money(m.amount)+'</span>'+((owner||m.paidBy===uidMe)?'<br><a href="javascript:A.delMoney(\''+m.id+'\')" class="muted" style="font-size:.75rem">حذف</a>':'')+'</div></div>').join('') : '<p class="muted">لا توجد قيود في هذا الشهر</p>';
  html+='</div></div>'+bottomnav(ADMIN_NAV,'money');
  return html;
}

/* ---------- admin: settings ---------- */
function vSettings(){
  const {start,end}=trackWindow();
  const me=S.admins.find(a=>a.id===S.session.adminId)||{};
  const iown=!!me.is_owner;
  let html=topbar('الإعدادات','');
  html+='<div class="wrap">';
  html+=installCard();
  html+=(installed()||!isIOS)?pushCard('ar'):'';
  html+='<div class="card"><h3>حسابات الإدارة ('+S.admins.length+')</h3>'+
    (S._newAdmin?'<div class="notice">حساب <b>'+esc(S._newAdmin.name)+'</b> جاهز — بريد الدخول: <span class="kbd" style="direction:ltr">'+esc(S._newAdmin.email)+'</span> وكلمة المرور التي اخترتها. أعطِه إياها الآن، لا يظهر البريد مرة أخرى.</div>':'')+
    S.admins.map(a=>'<div class="mrow"><div><b>'+esc(a.name)+'</b> <span class="muted">'+esc(a.role)+(a.is_owner?' — المالك':'')+'</span></div>'+
      '<div class="btnrow" style="margin:0">'+
      (a.id===S.session.adminId?'<button class="btn sm sec" onclick="A.changeMyPass()">تغيير كلمة مروري</button>':'')+
      (iown&&S.admins.length>1&&!a.is_owner?'<button class="btn sm red" onclick="A.delAdmin(\''+a.id+'\')">حذف</button>':'')+'</div></div>').join('')+
    (iown?
    '<label>إضافة مدير جديد</label><input id="na_name" placeholder="الاسم">'+
    '<label>كلمة المرور</label><input type="password" id="na_pass" style="direction:ltr;text-align:left" placeholder="6 أحرف على الأقل — اخترها وأخبره بها">'+
    '<div class="btnrow"><button class="btn" onclick="A.addAdmin()">إضافة المدير</button></div>'+
    '<p class="muted">يكتفي التطبيق بالاسم وكلمة المرور ويُنشئ بريد دخول تلقائياً يظهر لك بعد الإضافة. كل مدير يدخل ويرسل مهام للعمال.</p>'
    :'<p class="muted">إضافة المديرين وحذفهم متاحة للمالك (ياسر) فقط.</p>')+'</div>';
  html+='<div class="card"><h3>العمال ('+S.workers.length+')</h3>'+
    (S._newWorker?'<div class="notice">رمز دخول <b>'+esc(S._newWorker.name)+'</b>: <span class="kbd" style="font-size:1.2rem">'+esc(S._newWorker.code)+'</span> — اكتبه له الآن، لا يظهر مرة أخرى.</div>':'')+
    S.workers.map(w=>'<div class="mrow"><div><b>'+esc(w.name)+'</b><br><span class="muted">'+esc(w.job)+' — راتب '+money(w.salary)+'</span></div>'+
      (S.workers.length>1?'<button class="btn sm red" onclick="A.delWorker(\''+w.id+'\')">حذف</button>':'')+'</div>').join('')+
    '<label>إضافة عامل</label><input id="nw_name" placeholder="الاسم">'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>المهنة</label><input id="nw_job" placeholder="سائق / عاملة منزلية"></div>'+
    '<div><label>الراتب الشهري (ر.س)</label><input type="number" id="nw_salary" min="0"></div></div>'+
    '<div class="btnrow"><button class="btn" onclick="A.addWorker()">إضافة العامل</button></div>'+
    '<p class="muted">يُنشأ للعامل رمز دخول من 6 أرقام يدخل به من تطبيقه.</p></div>';
  html+='<div class="card"><h3>الدخول السريع</h3>'+
    '<p class="muted">'+(remember()?'تسجيل الدخول محفوظ على هذا الجهاز.':'تسجيل الدخول غير محفوظ — سجّل خروجاً ثم دخولاً مع تفعيل «ابقَ مسجلاً».')+'</p>'+
    (bioSupported()?
      (bioOn()?'<p class="muted">القفل بالبصمة / الوجه: <b>مفعّل</b></p><div class="btnrow"><button class="btn sm red" onclick="A.disableBio()">إيقاف القفل</button></div>'
              :'<div class="btnrow"><button class="btn" onclick="A.enableBio()">تفعيل القفل بالبصمة / الوجه</button></div><p class="muted">يُطلب فتح التطبيق ببصمة جهازك أو وجهك عند كل تشغيل.</p>')
      :'<p class="muted">جهازك أو متصفحك لا يدعم القفل بالبصمة.</p>')+'</div>';
  html+='<div class="card"><h3>ساعات العمل والتتبع</h3>'+
    '<p class="muted">لا تُسجل مواقع العامل إلا داخل هذه الفترة، وتُحذف النقاط الأقدم من 24 ساعة تلقائياً.</p>'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>من</label><input type="time" id="h_start" value="'+esc(start)+'"></div>'+
    '<div><label>إلى</label><input type="time" id="h_end" value="'+esc(end)+'"></div></div>'+
    '<div class="btnrow"><button class="btn" onclick="A.saveHours()">حفظ الساعات</button></div></div>';
  html+='<div class="card"><h3>البيانات</h3><p class="muted">كل البيانات محفوظة ومتزامنة سحابياً ومحمية بصلاحيات: المدير يرى كل شيء، والعامل يرى مهامه ومواقعه فقط، والمحاسبة للمديرين فقط.</p></div>';
  html+='</div>'+bottomnav(ADMIN_NAV,'set');
  return html;
}

/* ---------- worker side (Urdu first) ---------- */
const WNAV=[
  {key:'tasks',href:'#/worker',ic:'📋',label:UR.myTasks},
  {key:'loc',href:'#/worker/location',ic:'📍',label:UR.locShare}
];
function wTop(){
  const w=worker(S.session.workerId);
  return '<div class="topbar"><h1>'+esc(w.name)+'</h1><span class="who">'+esc(w.job)+'</span>'+
    '<button onclick="A.toggleWLang()">'+(S.workerLang==='ur'?'العربية':'اردو')+'</button>'+
    '<button onclick="A.logout()">✕</button></div>';
}
function wLastPt(){ const a=(S.tracks[S.session.workerId]||[]); return a.length?a[a.length-1].t:0; }
function wWarn(ar){
  if(!inWorkHours()) return '';
  let msg='';
  const mins=t=>Math.max(1,Math.round((Date.now()-t)/60e3));
  if(!trackingOn()) msg=ar?'⚠️ مشاركة الموقع متوقفة الآن — المدير لا يرى موقعك. افتح تبويب «الموقع» وفعّلها.':'⚠️ لوکیشن شیئرنگ بند ہے — مینیجر آپ کی جگہ نہیں دیکھ سکتا۔ نیچے «لوکیشن» ٹیب کھول کر اسے آن کریں۔';
  else if(_gapMin>=2) msg=ar?'⚠️ كان التطبيق في الخلفية نحو '+_gapMin+' دقيقة ولم يُرسل موقعك. أبقِ التطبيق مفتوحاً وشاشة الجوال شغّالة.':'⚠️ ایپ تقریباً '+_gapMin+' منٹ پس منظر میں رہی اور لوکیشن نہیں بھیجی گئی۔ ایپ کھلی رکھیں اور فون کی اسکرین آن رکھیں۔';
  else if(!IS_NATIVE){ const lp=wLastPt(); if(lp&&Date.now()-lp>4*60e3) msg=ar?'⚠️ لا يتحدّث موقعك منذ '+mins(lp)+' دقائق — تأكد أن GPS الجوال شغّال.':'⚠️ '+mins(lp)+' منٹ سے آپ کی لوکیشن اپڈیٹ نہیں ہوئی — فون کا GPS چیک کریں۔'; }
  return msg?'<div class="notice" dir="'+(ar?'rtl':'rtl')+'" style="background:#fdecea;border:1px solid #e8a39b;color:#8a1f11;font-weight:600;line-height:2">'+msg+'</div>':'';
}
document.addEventListener('visibilitychange',()=>{
  if(!S||!S.session) return;
  if(document.hidden){ _hiddenAt=Date.now(); return; }
  if(S.session.role==='worker'){
    if(trackingOn()) wlAcquire();
    if(!IS_NATIVE&&_hiddenAt&&trackingOn()&&inWorkHours()){ const g=Math.round((Date.now()-_hiddenAt)/60e3); if(g>=2){ _gapMin=g; } }
    _hiddenAt=0;
    if(!S.locked) render();
  }
});
let _wwKey='';
setInterval(()=>{ if(!S||!S.session||S.session.role!=='worker'||document.hidden||S.locked) return; const k=wWarn(S.workerLang==='ar'); if(k!==_wwKey){ _wwKey=k; if((location.hash||'').startsWith('#/worker')) render(); } },20000);
function vWorkerTasks(){
  const w=S.session.workerId;
  const mine=S.tasks.filter(t=>t.workerId===w).sort((a,b)=>new Date(a.time)-new Date(b.time));
  const open=mine.filter(t=>t.status!=='done'), done=mine.filter(t=>t.status==='done');
  const ar=S.workerLang==='ar';
  let html=wTop();
  html+='<div class="wrap">';
  html+=wWarn(ar);
  html+=installCard();
  if(!pushOn()&&(installed()||!isIOS)) html+=pushCard(ar?'ar':'ur');
  html+= open.length? open.map(t=>wTaskCard(t,ar)).join('') : '<div class="card"><p class="muted" style="text-align:center;padding:16px">'+UR.noTasks+'</p></div>';
  if(done.length) html+='<div class="card"><h3>'+UR.tasksDone+' ('+done.length+')</h3>'+done.map(t=>wTaskCard(t,ar)).join('')+'</div>';
  html+='</div>'+bottomnav(WNAV.map(n=>({...n,label:ar?(n.key==='tasks'?'مهامي':'الموقع'):n.label})),'tasks');
  return html;
}
function wTaskCard(t,ar){
  const title = ar? t.title_ar : (t.title_ur||t.title_ar);
  const sub = ar? (t.title_ur||'') : t.title_ar;
  const notes = ar? t.notes_ar : (t.notes_ur||t.notes_ar);
  let html='<div class="task">'+
    '<div style="display:flex;justify-content:space-between;gap:8px"><span class="tt">'+esc(title)+'</span><span class="pill '+t.status+'">'+statusUr(t.status)+'</span></div>'+
    (sub?'<div class="ur" style="color:var(--muted);font-size:.85rem">'+esc(sub)+'</div>':'')+
    '<div class="meta"><span>🕒 '+fmtDTur(t.time)+'</span></div>'+
    (notes?'<p style="margin-top:6px">📝 '+esc(notes)+'</p>':'')+
    ((t.gmaps||t.place)?'<div class="btnrow"><a class="btn sm sec" target="_blank" href="'+(t.gmaps?esc(t.gmaps):('https://www.google.com/maps/dir/?api=1&destination='+t.place.lat+','+t.place.lng))+'">📍 '+UR.openMap+(t.place&&t.place.label?' — '+esc(t.place.label):'')+'</a></div>':'')+
    (t.photos.length?'<p class="muted" style="margin-top:8px">'+UR.placePhoto+':</p><div class="thumbs">'+t.photos.map(imgTag).join('')+'</div>':'');
  if(t.status==='new') html+='<div class="btnrow"><button class="btn big" onclick="A.accept(\''+t.id+'\')">'+UR.accept+'</button></div>';
  else if(t.status==='accepted') html+='<div class="btnrow"><button class="btn big amber" onclick="A.askProof(\''+t.id+'\')">'+UR.donePhoto+'</button>'+
    '<input type="file" id="proof_'+t.id+'" accept="image/*" capture="environment" style="display:none" onchange="A.sendProof(\''+t.id+'\',this)"></div>';
  else if(t.proof) html+='<p class="muted" style="margin-top:8px">'+UR.proof+' ✓</p><div class="thumbs">'+imgTag(t.proof)+'</div>';
  html+='</div>';
  return html;
}
function vWorkerLoc(){
  const ar=S.workerLang==='ar';
  const {start,end}=trackWindow();
  let html=wTop();
  html+='<div class="wrap">';
  html+=wWarn(ar);
  html+='<div class="togglebar"><div><b>'+(ar?'مشاركة الموقع':UR.locShare)+'</b><br>'+
    '<span class="muted">'+(trackingOn()?(ar?'تعمل — موقعك يظهر للإدارة':UR.locOn):(ar?'متوقفة':UR.locOff))+'</span></div>'+
    '<label class="switch"><input type="checkbox" '+(trackingOn()?'checked':'')+' onchange="A.toggleTrack(this.checked)"><span class="sl"></span></label></div>';
  const a=S.tracks[S.session.workerId]||[];
  html+='<div class="card"><h3>'+(ar?'نقاط مسجلة':'محفوظ شدہ نقاط')+': '+a.length+'</h3>'+
    (a.length?'<p class="muted">'+(ar?'آخر نقطة':'آخری نکتہ')+': '+a[a.length-1].lat+', '+a[a.length-1].lng+' — '+ago(a[a.length-1].t)+'</p>':'<p class="muted">—</p>')+'</div>';
  html+='<p class="muted" style="margin:6px 4px" dir="rtl">'+(ar?'أثناء المشاركة تبقى شاشة الجوال شغّالة طالما التطبيق مفتوح أمامك.':'لوکیشن شیئرنگ کے دوران ایپ کھلی ہو تو فون کی اسکرین آن رہتی ہے۔ ایپ بند کرنے یا اسکرین لاک ہونے پر لوکیشن رک جاتی ہے۔')+'</p>';
  html+='<div class="notice">'+(ar?
    'خصوصيتك: تُشارك موقعك فقط خلال ساعات العمل ('+start+' – '+end+') وطالما التطبيق مفتوح. تُحذف النقاط الأقدم من 24 ساعة تلقائياً ولا يحتفظ بها التطبيق.':
    'آپ کی رازداری: لوکیشن صرف کام کے اوقات ('+start+' – '+end+') میں اور ایپ کھلی ہونے تک بھیجی جاتی ہے۔ 24 گھنٹے سے پرانے نقاط خودکار طور پر حذف ہو جاتے ہیں۔')+'</div>';
  html+='</div>'+bottomnav(WNAV.map(n=>({...n,label:ar?(n.key==='tasks'?'مهامي':'الموقع'):n.label})),'loc');
  return html;
}

/* ---------- actions ---------- */
/* ---------- push notifications (Web Push via free Supabase Edge Function) ---------- */
const VAPID_PUB='BGKzxj-FQEa1429UrD0EFMqjtFuppOk4kHm0XxX6XvLOPFSpQVLa7NakSeY6_vimcT4PK4x2HLHXWmfBUfr4NDE';
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isStandalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const pushSupported=()=>('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
const u8=s=>{ const p='='.repeat((4-s.length%4)%4); const r=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(r,c=>c.charCodeAt(0)); };
async function pushSave(sub){
  const j=sub.toJSON(); const u=(await sb.auth.getUser()).data.user; if(!u) throw new Error('no user');
  await q(sb.from('push_subs').upsert({auth_id:u.id,endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth},{onConflict:'endpoint'}));
}
async function pushEnable(){
  try{
    if(!pushSupported()) { toast(isIOS?TL('على آيفون: أضف التطبيق إلى الشاشة الرئيسية أولاً','آئی فون پر: پہلے ایپ کو ہوم اسکرین میں شامل کریں'):TL('المتصفح لا يدعم الإشعارات','یہ براؤزر اطلاعات کو سپورٹ نہیں کرتا')); return; }
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){ toast(TL('لم يُسمح بالإشعارات — فعّلها من إعدادات الجهاز','اطلاعات کی اجازت نہیں ملی — فون کی سیٹنگز میں آن کریں')); render(); return; }
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub) sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:u8(VAPID_PUB)});
    await pushSave(sub); localStorage.setItem('saed_push_on','1'); toast(TL('تم تفعيل الإشعارات ✓','اطلاعات فعال ہو گئیں ✓')); render();
  }catch(e){ toast(TL('تعذر تفعيل الإشعارات','اطلاعات فعال نہیں ہو سکیں')); }
}
async function pushResync(){
  try{
    if(!pushSupported()||Notification.permission!=='granted'||!(S&&S.session&&S.session.role)) return;
    const reg=await navigator.serviceWorker.ready; let sub=await reg.pushManager.getSubscription();
    if(!sub) sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:u8(VAPID_PUB)});
    await pushSave(sub);
    if(localStorage.getItem('saed_push_on')!=='1'){ localStorage.setItem('saed_push_on','1'); if(S&&!S.locked) render(); }
  }catch(e){}
}
let _lastPerm=(typeof Notification!=='undefined')?Notification.permission:'';
function pushRecheck(){
  if(typeof Notification==='undefined') return;
  const cur=Notification.permission;
  if(cur!==_lastPerm){ _lastPerm=cur; if(cur!=='granted') localStorage.removeItem('saed_push_on'); if(S&&!S.locked&&S.session&&S.session.role) render(); }
  if(cur==='granted') pushResync();
}
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) pushRecheck(); });
window.addEventListener('focus',pushRecheck);
window.addEventListener('pageshow',pushRecheck);
try{ navigator.permissions&&navigator.permissions.query({name:'notifications'}).then(ps=>{ ps.onchange=pushRecheck; }).catch(()=>{}); }catch(e){}
setInterval(()=>{ if(!document.hidden) pushRecheck(); },3000);
function pushOn(){ return pushSupported()&&Notification.permission==='granted'&&localStorage.getItem('saed_push_on')==='1'; }
function pushCard(lang){
  const T={ar:{h:'الإشعارات',on:'الإشعارات مفعّلة على هذا الجهاز ✓',btn:'تفعيل الإشعارات',ios:'على آيفون: افتح التطبيق من Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، ثم افتحه من الأيقونة وفعّل الإشعارات.',no:'هذا المتصفح لا يدعم الإشعارات.',
             den:'الإشعارات محظورة. على أندرويد: اضغط مطولاً على أيقونة «ساعد» ← معلومات التطبيق ← الإشعارات ← تفعيل. أو في Chrome: ⋮ ← الإعدادات ← إعدادات الموقع ← الإشعارات ← اسمح لهذا الموقع. على آيفون: الإعدادات ← الإشعارات ← ساعد ← السماح. ثم ارجع للتطبيق وسيُفعَّل تلقائياً.'},
           ur:{h:'اطلاعات (نوٹیفیکیشن)',on:'اس فون پر اطلاعات فعال ہیں ✓',btn:'اطلاعات فعال کریں',ios:'آئی فون پر: سفاری میں کھولیں ← شیئر بٹن ← «ہوم اسکرین میں شامل کریں»، پھر آئیکن سے کھول کر اطلاعات فعال کریں۔',no:'یہ براؤزر اطلاعات کو سپورٹ نہیں کرتا۔',
             den:'اطلاعات بند ہیں۔ اینڈرائیڈ پر: «ساعد» کے آئیکن کو دیر تک دبائیں ← ایپ کی معلومات ← اطلاعات ← آن کریں۔ یا Chrome میں: ⋮ ← سیٹنگز ← سائٹ سیٹنگز ← اطلاعات ← اس سائٹ کو اجازت دیں۔ آئی فون پر: سیٹنگز ← اطلاعات ← ساعد ← اجازت دیں۔ پھر ایپ میں واپس آئیں، خود بخود فعال ہو جائے گا۔'}}[lang];
  let b;
  if(isIOS&&!isStandalone()) b='<p class="muted">'+T.ios+'</p>';
  else if(!pushSupported()) b='<p class="muted">'+T.no+'</p>';
  else if(Notification.permission==='denied') b='<p class="muted" style="line-height:2">'+T.den+'</p>';
  else if(pushOn()) b='<p class="muted">'+T.on+'</p>';
  else b='<div class="btnrow"><button class="btn" onclick="pushEnable()">'+T.btn+'</button></div>';
  return '<div class="card"'+(lang==='ur'?' dir="rtl"':'')+'><h3>'+T.h+'</h3>'+b+'</div>';
}
window.pushEnable=pushEnable;
/* ---------- install app button ---------- */
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); deferredInstall=e; if(S&&S.session&&S.session.role&&!(location.hash||'').includes('tasks/new')) render(); });
window.addEventListener('appinstalled',()=>{ deferredInstall=null; localStorage.setItem('saed_installed','1'); toast(TL('تم التثبيت ✓ افتح التطبيق من أيقونته وفعّل الإشعارات','انسٹال ہو گیا ✓ آئیکن سے ایپ کھولیں اور اطلاعات فعال کریں')); });
const installed=()=>isStandalone();
async function installApp(){
  if(deferredInstall){
    deferredInstall.prompt();
    try{ const r=await deferredInstall.userChoice; if(r&&r.outcome==='accepted') localStorage.setItem('saed_installed','1'); }catch(e){}
    deferredInstall=null; render(); return;
  }
  const m=document.createElement('div'); m.className='modal';
  const ios=isIOS;
  const ar=ios?'1) افتح هذه الصفحة في Safari. 2) اضغط زر المشاركة (المربع والسهم للأعلى). 3) اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة». 4) افتح «ساعد» من الأيقونة وفعّل الإشعارات.'
            :'اضغط على قائمة المتصفح ⋮ ثم «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». ثم افتح «ساعد» من الأيقونة وفعّل الإشعارات.';
  const ur=ios?'1) اس صفحے کو سفاری میں کھولیں۔ 2) شیئر بٹن دبائیں (چوکور اور اوپر تیر)۔ 3) «ہوم اسکرین میں شامل کریں» چنیں پھر «شامل کریں»۔ 4) آئیکن «ساعد» سے کھولیں اور اطلاعات فعال کریں۔'
            :'براؤزر کے مینو ⋮ میں «ایپ انسٹال کریں» یا «ہوم اسکرین میں شامل کریں» دبائیں۔ پھر آئیکن «ساعد» سے کھولیں اور اطلاعات فعال کریں۔';
  m.innerHTML='<div class="box" style="max-width:420px;padding:18px;background:#fff;color:#222;border-radius:14px;max-height:90vh;overflow:auto">'+(wUr()?'<h3 dir="rtl">ایپ انسٹال کریں</h3><p style="line-height:2" dir="rtl">'+ur+'</p><div class="btnrow"><button class="btn" onclick="this.closest(\'.modal\').remove()">ٹھیک ہے</button></div>':'<h3>تثبيت التطبيق / ایپ انسٹال کریں</h3><p style="line-height:1.9">'+ar+'</p><hr><p style="line-height:1.9" dir="rtl">'+ur+'</p><div class="btnrow"><button class="btn" onclick="this.closest(\'.modal\').remove()">حسناً / ٹھیک ہے</button></div>')+'</div>';
  document.body.appendChild(m);
}
function installCard(){
  if(installed()) return '';
  if(wUr()) return '<div class="card" dir="rtl"><h3>ایپ انسٹال کریں</h3><p class="muted">«ساعد» کو ہوم اسکرین پر انسٹال کریں تاکہ اطلاعات ملیں۔</p><div class="btnrow"><button class="btn" onclick="installApp()">ایپ انسٹال کریں</button></div></div>';
  return '<div class="card"><h3>تثبيت التطبيق / ایپ انسٹال کریں</h3><p class="muted">ثبّت «ساعد» على شاشتك الرئيسية ليعمل كتطبيق ويصلك الإشعارات.<br>«ساعد» کو ہوم اسکرین پر انسٹال کریں تاکہ اطلاعات ملیں۔</p><div class="btnrow"><button class="btn" onclick="installApp()">📲 تثبيت التطبيق / انسٹال</button></div></div>';
}
window.installApp=installApp;
const A={
  async logout(){
    stopTracking();
    S.session={role:null,adminId:null,workerId:null}; saveSession();
    try{ await sb.auth.signOut(); }catch(e){}
    localStorage.removeItem('saed_persist_admin'); localStorage.removeItem(LS_SES); Object.keys(localStorage).filter(k=>k.startsWith(PK)).forEach(k=>localStorage.removeItem(k));
    try{ await refresh(); }catch(e){}
    location.hash='#/';
  },
  pickWorker(id){
    const row=$('#wrow_'+id); if(!row) return;
    row.style.display = row.style.display==='none' ? 'block' : 'none';
    const inp=$('#wcode_'+id); if(row.style.display==='block'&&inp) inp.focus();
  },
  async tryAdminLogin(){
    const email=$('#a_email').value.trim(), pass=$('#a_pass').value;
    if(!email||!pass) return toast('أدخل البريد وكلمة المرور');
    const btn=$('#a_loginbtn'); if(btn){ btn.disabled=true; btn.textContent='جارٍ الدخول…'; }
    try{
      const d=await q(sb.auth.signInWithPassword({email, password:pass}));
      const rows=await q(sb.from('admins').select('*').eq('auth_id', d.user.id));
      if(!rows||!rows.length){ await sb.auth.signOut(); toast('هذا الحساب ليس حساب مدير'); }
      else{
        S.session={role:'admin',adminId:rows[0].id,workerId:null}; saveSession();
        await refresh(); location.hash='#/admin'; return;
      }
    }catch(e){ toast('بيانات الدخول غير صحيحة'); }
    if(btn){ btn.disabled=false; btn.textContent='دخول'; }
  },
  async tryWorkerCode(id){
    const inp=$('#wcode_'+id); const code=inp?inp.value.trim():'';
    if(!code) return;
    try{
      await q(sb.auth.signInWithPassword({email:'w-'+id+'@saed.app', password:'saed-'+id+'-'+code}));
      S.session={role:'worker',adminId:null,workerId:id}; saveSession();
      await refresh(); location.hash='#/worker';
    }catch(e){ toast(UR.wrongCode); }
  },
  async unlock(){
    try{ await bioVerify(); S.locked=false; await refresh(); render(); }
    catch(e){ toast('تعذر التحقق — حاول مرة أخرى'); }
  },
  lockLogout(){ S.locked=false; A.logout(); },
  async enableBio(){
    if(!remember()) return toast('فعّل «ابقَ مسجلاً» عند الدخول أولاً');
    try{ await bioRegister(); toast('فُعّل القفل بالبصمة ✓'); render(); }
    catch(e){ toast('تعذر التفعيل — تأكد أن الجهاز فيه بصمة أو Face ID'); }
  },
  disableBio(){ localStorage.removeItem(BIO_KEY); toast('أُوقف القفل'); render(); },
  toggleWLang(){ S.workerLang=S.workerLang==='ur'?'ar':'ur'; save(); render(); },
  viewPhoto(src){ viewPhoto(src); },
  useMyLoc(){
    if(!('geolocation' in navigator)) return toast('الموقع غير مدعوم');
    navigator.geolocation.getCurrentPosition(p=>{
      setPick(p.coords.latitude,p.coords.longitude);
      if(pickMap) pickMap.setView([p.coords.latitude,p.coords.longitude],15);
      toast('تم تحديد موقعك الحالي');
    }, e=>toast('تعذر: '+e.message));
  },
  parseGmaps(val){
    pickedGmaps=extractGmaps(val);
    const hint=$('#gmaps_hint');
    if(!pickedGmaps){ if(hint) hint.textContent=val.trim()?'لم يُعثر على رابط خرائط Google في النص':''; return; }
    const c=coordsFromGmaps(pickedGmaps);
    if(c){
      setPick(c.lat,c.lng);
      if(pickMap) pickMap.setView([c.lat,c.lng],15);
      if(hint) hint.textContent='✓ استُخرج الموقع من الرابط ووُضعت الدبوسة على الخريطة';
    } else if(hint){
      hint.textContent='✓ سيُحفظ الرابط زراً للعامل. رابط مختصر — لا يمكن استخراج الإحداثيات منه في المتصفح، حدّد النقطة على الخريطة إن رغبت';
    }
  },
  async addPhotos(input){
    for(const f of input.files){ try{ pendingPhotos.push(await fileToPhoto(f)); }catch(e){} }
    const bar=$('#photobar'); if(bar) bar.innerHTML=pendingPhotos.map(p=>'<img src="'+p.preview+'">').join('');
    input.value='';
  },
  async sendTask(){
    const title=$('#f_title').value.trim();
    if(!title) return toast('اكتب نص المهمة أولاً');
    const btn=$('#sendbtn'); btn.disabled=true; btn.textContent='جارٍ الترجمة والإرسال…';
    const notes=$('#f_notes').value.trim();
    const [tur,nur]=await Promise.all([translateArUr(title),translateArUr(notes)]);
    const label=$('#f_placelabel').value.trim();
    const t={id:uid(),workerId:$('#f_worker').value,title_ar:title,title_ur:tur,notes_ar:notes,notes_ur:nur,
      time:$('#f_time').value?new Date($('#f_time').value).toISOString():new Date().toISOString(),
      place:pickPoint?{...pickPoint,label}:null,gmaps:pickedGmaps||null,photos:[],status:'new',proof:null,
      createdAt:new Date().toISOString(),doneAt:null};
    let created=false;
    try{ await upsertRow('tasks',toTaskRow(t)); created=true; }catch(e){}
    for(const ph of pendingPhotos){
      try{ t.photos.push(await uploadPhoto(t.id, uid()+'.jpg', ph.blob)); }
      catch(e){ t.photos.push(ph.preview); }
    }
    pendingPhotos=[]; pickPoint=null; pickMarker=null; pickedGmaps=null;
    S.tasks.push(t); save();
    if(created){ if(t.photos.length) push(()=>updateRow('tasks',t.id,{photos:t.photos})); }
    else push(()=>upsertRow('tasks',toTaskRow(t)));
    toast(tur?'أُرسلت المهمة مترجمة ✓':'أُرسلت بالعربية (تعذرت الترجمة الآن)');
    location.hash='#/admin/task/'+t.id;
  },
  delTask(id){ if(!confirm('حذف هذه المهمة؟')) return; S.tasks=S.tasks.filter(t=>t.id!==id); save(); push(()=>delRow('tasks','id',id)); location.hash='#/admin/tasks'; },
  accept(id){ const t=S.tasks.find(x=>x.id===id); if(t){ t.status='accepted'; save(); push(()=>updateRow('tasks',id,{status:'accepted'})); render(); toast(UR.accepted+' ✓'); } },
  askProof(id){ const inp=$('#proof_'+id); if(inp) inp.click(); },
  async sendProof(id,input){
    if(!input.files||!input.files[0]) return;
    const t=S.tasks.find(x=>x.id===id); if(!t) return;
    try{
      const ph=await fileToPhoto(input.files[0]);
      let proof=ph.preview;
      try{ proof=await uploadPhoto(t.id,'proof.jpg',ph.blob); }catch(e){}
      t.proof=proof; t.status='done'; t.doneAt=new Date().toISOString(); save();
      push(()=>updateRow('tasks',t.id,{status:'done',done_at:t.doneAt,proof:proof}));
      render(); toast(UR.sent+' ✓');
    }catch(e){ toast(TL('تعذر حفظ الصورة','تصویر محفوظ نہیں ہو سکی')); }
  },
  clearTrack(wid){ if(!confirm('مسح سجل النقاط؟')) return; S.tracks[wid]=[]; save(); push(()=>upsertRow('tracks',{worker_id:wid,points:[],updated_at:new Date().toISOString()})); render(); },
  accMonth(v){ S._accMonth=v||curMonth(); render(); },
  accWho(v){ S._accWho=v; render(); },
  async addMoney(){
    const amount=Number($('#m_amount').value);
    if(!amount||amount<=0) return toast('أدخل مبلغاً صحيحاً');
    const cat=$('#m_cat').value; const type=cat==='راتب'?'salary':cat==='قسط سيارة'?'car':'expense';
    const btn=$('#m_save'); if(btn){ btn.disabled=true; btn.textContent='جارٍ الحفظ…'; }
    const row={id:uid(),workerId:$('#m_worker').value||null,type,amount,cat,note:$('#m_note').value.trim(),vehicle:$('#m_vehicle').value.trim(),date:$('#m_date').value||new Date().toISOString().slice(0,10),paidByName:myAdmin().name,paidBy:myAdmin().auth_id,photo:null};
    const f=$('#m_photo')&&$('#m_photo').files[0];
    if(f){ try{ const ph=await fileToPhoto(f); row.photo=await uploadPhoto('acc/'+row.id, uid()+'.jpg', ph.blob); }catch(e){ toast('تعذر رفع الصورة — سيُحفظ القيد بدونها'); } }
    S.accounting.push(row); S._accMonth=row.date.slice(0,7);
    save(); push(()=>upsertRow('accounting',toMoneyRow(row))); render(); toast('حُفظ المصروف ✓');
  },
  paySalary(){
    const wid=$('#m_worker').value; if(!wid) return toast('اختر العامل أولاً');
    const w=worker(wid);
    if(!w.salary) return toast('لا يوجد راتب مسجل لهذا العامل');
    const month=curMonth();
    if(S.accounting.some(m=>m.workerId===wid&&m.type==='salary'&&m.date&&m.date.startsWith(month))) return toast('راتب هذا الشهر مدفوع مسبقاً');
    const row={id:uid(),workerId:wid,type:'salary',amount:w.salary,cat:'راتب',note:'راتب شهر '+month,date:new Date().toISOString().slice(0,10),paidByName:myAdmin().name,paidBy:myAdmin().auth_id};
    S.accounting.push(row);
    save(); push(()=>upsertRow('accounting',toMoneyRow(row))); render(); toast('صُرف الراتب '+money(w.salary)+' ✓');
  },
  delMoney(id){ if(!confirm('حذف القيد؟')) return; S.accounting=S.accounting.filter(m=>m.id!==id); save(); push(()=>delRow('accounting','id',id)); render(); },
  accShare(){
    const t=accText();
    if(navigator.share){ navigator.share({title:'تقرير مصاريف ساعد',text:t}).catch(()=>{}); }
    else if(navigator.clipboard){ navigator.clipboard.writeText(t).then(()=>toast('نُسخ التقرير — الصقه في واتساب'),()=>toast('تعذر النسخ')); }
    else toast('المشاركة غير مدعومة');
  },
  accPdf(){
    const d=document.createElement('div'); d.id='printview';
    d.innerHTML='<div class="noprint" style="text-align:center;margin-bottom:10px"><button class="btn" onclick="window.print()">طباعة / حفظ PDF</button> <button class="btn sec" onclick="document.getElementById(\'printview\').remove()">إغلاق</button><p class="muted">في نافذة الطباعة اختر «حفظ كـ PDF».</p></div>'+accReportHtml();
    document.body.appendChild(d);
  },
  async addAdmin(){
    const name=$('#na_name').value.trim(), pass=$('#na_pass').value;
    if(!name||pass.length<6) return toast('أدخل الاسم وكلمة مرور من 6 أحرف على الأقل');
    const id=uid(), email='m-'+id+'@saed.app';
    try{
      const d=await manageUser({action:'create',kind:'admin',email,password:pass});
      const row={id,name,role:'مدير',auth_id:d.id,is_owner:false};
      await q(sb.from('admins').insert(row));
      S.admins.push(row); S._newAdmin={name,email}; saveLocal(); render(); toast('أُضيف المدير ✓');
    }catch(e){ toast('تعذر إضافة المدير — تأكد أن كلمة المرور 6 أحرف فأكثر'); }
  },
  delAdmin(id){ if(!confirm('حذف هذا المدير؟ سيُغلق حساب دخوله نهائياً.')) return;
    const a=S.admins.find(x=>x.id===id)||{};
    S.admins=S.admins.filter(x=>x.id!==id); save(); push(async()=>{ await delRow('admins','id',id); if(a.auth_id) await manageUser({action:'delete',auth_id:a.auth_id}).catch(()=>{}); }); render(); },
  async changeMyPass(){
    const p=prompt('كلمة المرور الجديدة (6 أحرف على الأقل):');
    if(!p||p.trim().length<6) return toast('كلمة المرور قصيرة');
    try{ await q(sb.auth.updateUser({password:p.trim()})); toast('تغيّرت كلمة المرور ✓'); }
    catch(e){ toast('تعذر تغيير كلمة المرور'); }
  },
  async addWorker(){
    const name=$('#nw_name').value.trim(); if(!name) return toast('أدخل اسم العامل');
    const id=uid();
    const code=String(Math.floor(100000+Math.random()*900000));
    try{
      const d=await manageUser({action:'create',kind:'worker',email:'w-'+id+'@saed.app',password:'saed-'+id+'-'+code});
      const row={id,name,job:$('#nw_job').value.trim()||'عامل',phone:'',salary:Number($('#nw_salary').value)||0,lang:'ur',auth_id:d.id};
      await q(sb.from('workers').insert(row));
      S.workers.push(row); S._newWorker={name,code}; saveLocal(); render(); toast('أُضيف العامل ✓');
    }catch(e){ toast('تعذر إضافة العامل'); }
  },
  delWorker(id){ if(!confirm('حذف العامل وكل مهامه؟')) return;
    const wa=(S.workers.find(w=>w.id===id)||{}).auth_id;
    S.workers=S.workers.filter(w=>w.id!==id); S.tasks=S.tasks.filter(t=>t.workerId!==id);
    S.accounting=S.accounting.filter(m=>m.workerId!==id); delete S.tracks[id]; save();
    push(async()=>{ await delRow('workers','id',id); await delRow('tasks','worker_id',id); await delRow('accounting','worker_id',id); await delRow('tracks','worker_id',id); if(wa) await manageUser({action:'delete',auth_id:wa}).catch(()=>{}); });
    render(); },
  async saveHours(){
    const s=$('#h_start').value||'06:00', e=$('#h_end').value||'22:00';
    S.settings={...(S.settings||{}),track_start:s,track_end:e}; saveLocal();
    try{ await q(sb.from('settings').upsert({id:1,track_start:s,track_end:e})); toast('حُفظت ساعات العمل ✓'); }
    catch(err){ toast('تعذر الحفظ في الخادم'); }
    render();
  },
  toggleTrack(on){ if(on){ setTracking(true); setTimeout(render,700); } else { stopTracking(); render(); } }
};
window.A=A;
window.addEventListener('hashchange',render);

async function boot(){
  let ses=null; try{ ses=JSON.parse(localStorage.getItem(LS_SES)||'null'); }catch(e){}
  let restored=!!(ses&&ses.role);
  if(ses&&ses.role){
    try{ const d=await sb.auth.getSession(); if(!d||!d.data||!d.data.session){ ses=null; restored=false; } }catch(e){ /* offline: keep session, refresh later */ }
  }
  S={tcache:{},session:ses||{role:null,adminId:null,workerId:null},workerLang:'ur',settings:DEF_HOURS,workersPub:[]};
  try{ const old=JSON.parse(localStorage.getItem(LS_KEY)); if(old){ if(old.tcache) S.tcache=old.tcache; if(old.workerLang) S.workerLang=old.workerLang; } }catch(e){}
  S.session=S.session||{};
  try{ S=await loadAll(); ONLINE=true; }catch(e){ ONLINE=false; }
  if(restored && S.session.role==='admin'){ saveSession(); if(bioOn()&&bioSupported()) S.locked=true; }
  saveLocal(); render();
  if(!ONLINE) toast(TL('تعذر الاتصال بالخادم — أعد المحاولة','سرور سے رابطہ نہیں ہو سکا — دوبارہ کوشش کریں'));
}
let _pollBusy=false;
setInterval(async()=>{
  if(!S||_pollBusy||document.hidden||S.locked) return;
  const h=location.hash||'';
  if(h.includes('tasks/new')) return;
  if(S.session.role==='worker' && trackingOn() && !inWorkHours()){ stopTracking(); render(); }
  _pollBusy=true;
  try{
    const fresh=await loadAll();
    const wid=S.session&&S.session.workerId;
    if(wid&&trackingOn()){ const lt=pruneTracks(wid); if(lt.length>((fresh.tracks[wid]||[]).length)) fresh.tracks[wid]=lt; }
    const a=JSON.stringify({admins:fresh.admins,workers:fresh.workers,tasks:fresh.tasks,accounting:fresh.accounting,tracks:fresh.tracks,settings:fresh.settings,workersPub:fresh.workersPub});
    const b=JSON.stringify({admins:S.admins,workers:S.workers,tasks:S.tasks,accounting:S.accounting,tracks:S.tracks,settings:S.settings,workersPub:S.workersPub});
    if(a!==b){ fresh.session=S.session; fresh.workerLang=S.workerLang; fresh.tcache=S.tcache; fresh._accMonth=S._accMonth; fresh._accWho=S._accWho; fresh._newAdmin=S._newAdmin; fresh._newWorker=S._newWorker; S=fresh; saveLocal();
      const dirty=[...document.querySelectorAll('input,textarea')].some(el=>el.type!=='file'&&el.type!=='checkbox'&&el.value&&el.offsetParent);
      if(!dirty) render(); }
    ONLINE=true;
  }catch(e){ ONLINE=false; }
  _pollBusy=false;
},12000);

boot().then(()=>pushResync());
if('serviceWorker' in navigator){ navigator.serviceWorker.register('sw.js').catch(()=>{}); }
