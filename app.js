'use strict';
/* ===== ساعد — Saed: driver & domestic worker management (v1 demo) ===== */
const LS_KEY = 'saed_state_v1';
const GREEN = '#0e7a4f';

/* ---------- Urdu UI strings for the worker side ---------- */
const UR = {
  myTasks:'میرے کام', accept:'قبول کریں', donePhoto:'مکمل — تصویر لیں', newTask:'نیا کام',
  time:'وقت', place:'جگہ', openMap:'نقشہ کھولیں', noTasks:'ابھی کوئی کام نہیں',
  accepted:'قبول شدہ', done:'مکمل', fresh:'نیا', placePhoto:'جگہ کی تصویر', notes:'نوٹ',
  locShare:'لوکیشن شیئرنگ', locOn:'چالو ہے — آپ کی لوکیشن مینیجر کو بھیج رہی ہے',
  locOff:'بند ہے', proof:'ثبوت کی تصویر', sent:'بھیج دیا گیا', choose:'اپنا نام چنیں',
  back:'واپس', tasksDone:'مکمل کام', arabic:'العربية', callManager:'مینیجر کو کال کریں'
};

/* ---------- state ---------- */
function seed(){
  const now = Date.now();
  return {
    admins:[
      {id:'a1', name:'ياسر', role:'الكفيل', pin:'1234'},
      {id:'a2', name:'أم عبدالله', role:'ربّة المنزل', pin:'0000'}
    ],
    workers:[
      {id:'w1', name:'محمد إقبال', job:'سائق خاص', phone:'', salary:1500, lang:'ur'},
      {id:'w2', name:'رانو بيبي', job:'عاملة منزلية', phone:'', salary:1200, lang:'ur'}
    ],
    tasks:[
      {id:'t1', workerId:'w1', title_ar:'الذهاب إلى السوق وشراء الخضار والفواكه', title_ur:'بازار جا کر سبزیاں اور پھل خریدیں',
       notes_ar:'الشراء من سوق الخضار الكبير فقط', notes_ur:'صرف بڑے سبزی مارکیٹ سے خریداری کریں',
       time: new Date(now+3*3600e3).toISOString(), place:{lat:26.3330,lng:43.9740,label:'سوق الخضار، بريدة'},
       photos:[], status:'accepted', proof:null, createdAt:new Date(now-2*3600e3).toISOString(), doneAt:null},
      {id:'t2', workerId:'w1', title_ar:'أخذ السيارة إلى المغسلة ثم التزود بالوقود', title_ur:'گاڑی کار واش لے جائیں پھر پیٹرول بھروائیں',
       notes_ar:'', notes_ur:'', time:new Date(now+26*3600e3).toISOString(),
       place:{lat:26.3420,lng:43.9650,label:'مغسلة السيارات'}, photos:[], status:'new', proof:null,
       createdAt:new Date(now-1*3600e3).toISOString(), doneAt:null},
      {id:'t3', workerId:'w2', title_ar:'تنظيف المجلس والمطبخ قبل وصول الضيوف', title_ur:'مہمانوں کے آنے سے پہلے بیٹھک اور باورچی خانہ صاف کریں',
       notes_ar:'الضيوف يصلون الساعة الثامنة مساء', notes_ur:'مہمان رات 8 بجے پہنچیں گے', time:new Date(now+5*3600e3).toISOString(),
       place:null, photos:[], status:'new', proof:null, createdAt:new Date(now-30*60e3).toISOString(), doneAt:null}
    ],
    accounting:[
      {id:'m1', workerId:'w1', type:'salary', amount:1500, cat:'راتب', note:'راتب شهر ذي القعدة', date:new Date(now-5*864e5).toISOString().slice(0,10)},
      {id:'m2', workerId:'w1', type:'expense', amount:120, cat:'وقود', note:'تعبئة بنزين', date:new Date(now-2*864e5).toISOString().slice(0,10)},
      {id:'m3', workerId:'w1', type:'car', amount:800, cat:'قسط سيارة', note:'القسط الشهري للسيارة', date:new Date(now-3*864e5).toISOString().slice(0,10)},
      {id:'m4', workerId:'w1', type:'expense', amount:250, cat:'صيانة', note:'تغيير زيت وفلتر', date:new Date(now-1*864e5).toISOString().slice(0,10)}
    ],
    tracks:{ w1:[
      {t:now-150*60e3,lat:26.3260,lng:43.9750},{t:now-120*60e3,lat:26.3290,lng:43.9710},
      {t:now-90*60e3,lat:26.3330,lng:43.9740},{t:now-60*60e3,lat:26.3380,lng:43.9680},
      {t:now-35*60e3,lat:26.3420,lng:43.9650},{t:now-10*60e3,lat:26.3355,lng:43.9700}
    ], w2:[] },
    tcache:{},
    session:{role:null, adminId:null, workerId:null},
    workerLang:'ur'
  };
}
/* ---------- Supabase sync layer (free tier) ---------- */
const SUPA_URL='https://pcsywxaswpajhweshiyk.supabase.co';
const SUPA_KEY='sb_publishable_o-fREHJ5FYlnSKoPDriWVw__En17bBa';
const LS_SES = LS_KEY+'_session';
let S=null, ONLINE=true;

async function api(path,opts){
  opts=opts||{};
  const r=await fetch(SUPA_URL+'/rest/v1/'+path,{method:opts.method||'GET',
    headers:{apikey:SUPA_KEY,Authorization:'Bearer '+SUPA_KEY,'Content-Type':'application/json',Prefer:opts.prefer||'return=minimal'},
    body:opts.body?JSON.stringify(opts.body):undefined});
  if(!r.ok) throw new Error('api '+r.status);
  if(r.status===204) return null;
  const t=await r.text(); return t?JSON.parse(t):null;
}
const upsertRow=(table,row)=>api(table,{method:'POST',body:row,prefer:'resolution=merge-duplicates,return=minimal'});
function toMoneyRow(m){ return {id:m.id,worker_id:m.workerId,type:m.type,amount:m.amount,cat:m.cat,note:m.note,date:m.date}; }
function fromMoneyRow(r){ return {id:r.id,workerId:r.worker_id,type:r.type,amount:r.amount,cat:r.cat,note:r.note,date:r.date}; }
const delRow=(table,col,val)=>api(table+'?'+col+'=eq.'+encodeURIComponent(val),{method:'DELETE'});

function toTaskRow(t){ return {id:t.id,worker_id:t.workerId,title_ar:t.title_ar,title_ur:t.title_ur,
  notes_ar:t.notes_ar,notes_ur:t.notes_ur,time:t.time,place:t.place,gmaps:t.gmaps||null,photos:t.photos,status:t.status,
  proof:t.proof,created_at:t.createdAt,done_at:t.doneAt}; }
function fromTaskRow(r){ return {id:r.id,workerId:r.worker_id,title_ar:r.title_ar,title_ur:r.title_ur,
  notes_ar:r.notes_ar,notes_ur:r.notes_ur,time:r.time,place:r.place,gmaps:r.gmaps||null,photos:r.photos||[],status:r.status,
  proof:r.proof,createdAt:r.created_at,doneAt:r.done_at}; }

async function seedRemote(s){
  for(const a of s.admins) await upsertRow('admins',a);
  for(const w of s.workers) await upsertRow('workers',w);
  for(const t of s.tasks) await upsertRow('tasks',toTaskRow(t));
  for(const m of s.accounting) await upsertRow('accounting',toMoneyRow(m));
  for(const wid of Object.keys(s.tracks)) await upsertRow('tracks',{worker_id:wid,points:s.tracks[wid],updated_at:new Date().toISOString()});
}
async function loadAll(){
  const res=await Promise.all([api('admins?select=*'),api('workers?select=*'),api('tasks?select=*'),api('accounting?select=*'),api('tracks?select=*')]);
  const admins=res[0],workers=res[1],tasks=res[2],accounting=res[3].map(fromMoneyRow),tracks=res[4];
  if(!admins.length && !workers.length){ const s=seed(); await seedRemote(s); return s; }
  const tr={}; tracks.forEach(r=>{tr[r.worker_id]=r.points||[];});
  return {admins:admins,workers:workers,tasks:tasks.map(fromTaskRow),accounting:accounting,tracks:tr,
    tcache:(S?S.tcache:{}),session:(S?S.session:{role:null,adminId:null,workerId:null}),workerLang:(S?S.workerLang:'ur')};
}
function saveLocal(){ try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){ toast('مساحة التخزين ممتلئة — احذف بعض الصور'); } }
function saveSession(){ try{ sessionStorage.setItem(LS_SES, JSON.stringify(S.session)); }catch(e){} }
function save(){ saveLocal(); saveSession(); }
function push(fn){ fn().then(()=>{ONLINE=true;}).catch(e=>{ ONLINE=false; toast('تعذر الحفظ في الخادم — سيعاد المحاولة'); }); }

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
function toast(msg){ const t=document.createElement('div'); t.textContent=msg;
  t.style.cssText='position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:#1d2530;color:#fff;padding:10px 18px;border-radius:10px;z-index:2000;font-size:.9rem;max-width:90vw;text-align:center;';
  document.body.appendChild(t); setTimeout(()=>t.remove(),2600); }

/* ---------- translation (free Google endpoint, ar -> ur) ---------- */
async function translateArUr(text){
  text=(text||'').trim(); if(!text) return '';
  if(S.tcache[text]) return S.tcache[text];
  try{
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=ur&dt=t&q='+encodeURIComponent(text));
    const j = await r.json();
    const out = (j[0]||[]).map(seg=>seg[0]).join('');
    S.tcache[text]=out; save(); return out;
  }catch(e){ return ''; }
}

/* ---------- photo compress ---------- */
function fileToThumb(file){ return new Promise((res,rej)=>{
  const rd=new FileReader();
  rd.onload=()=>{ const img=new Image();
    img.onload=()=>{ const max=880; let {width:w,height:h}=img;
      const sc=Math.min(1, max/Math.max(w,h)); w=Math.round(w*sc); h=Math.round(h*sc);
      const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
      cv.getContext('2d').drawImage(img,0,0,w,h);
      res(cv.toDataURL('image/jpeg',0.62)); };
    img.onerror=rej; img.src=rd.result; };
  rd.onerror=rej; rd.readAsDataURL(file); });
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

/* ---------- location tracking (worker side, app must be open) ---------- */
let watchId=null;
function setTracking(on){
  if(on && 'geolocation' in navigator){
    if(watchId!=null) return;
    watchId=navigator.geolocation.watchPosition(pos=>{
      const wid=S.session.workerId; if(!wid) return;
      const arr=S.tracks[wid]=S.tracks[wid]||[];
      const p={t:Date.now(),lat:+pos.coords.latitude.toFixed(6),lng:+pos.coords.longitude.toFixed(6)};
      const last=arr[arr.length-1];
      if(!last || dist(last,p)>25 || p.t-last.t>45e3){ arr.push(p); if(arr.length>800) arr.splice(0,arr.length-800); saveLocal(); trackSync(wid); }
      localStorage.setItem(LS_KEY+'_trackon','1');
    }, err=>{ toast('تعذر تحديد الموقع: '+err.message); stopTracking(); }, {enableHighAccuracy:false,maximumAge:30e3,timeout:25e3});
  } else { stopTracking(); }
}
function stopTracking(){ if(watchId!=null){ navigator.geolocation.clearWatch(watchId); watchId=null; } localStorage.setItem(LS_KEY+'_trackon','0'); }
function trackingOn(){ return localStorage.getItem(LS_KEY+'_trackon')==='1' && watchId!=null; }
const _trackTimer={};
function trackSync(wid){
  if(_trackTimer[wid]) return;
  _trackTimer[wid]=setTimeout(()=>{ _trackTimer[wid]=null;
    push(()=>upsertRow('tracks',{worker_id:wid,points:S.tracks[wid]||[],updated_at:new Date().toISOString()}));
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

function render(){
  killMaps();
  const h=location.hash||'#/';
  const app=$('#app');
  if(h==='#/' ){ app.innerHTML=vHome(); return; }
  if(h==='#/admin/login'){ app.innerHTML=vAdminLogin(); return; }
  if(h.startsWith('#/admin')){
    if(S.session.role!=='admin'){ location.hash='#/admin/login'; return; }
    if(h==='#/admin'){ app.innerHTML=vDash(); dashMap(); }
    else if(h==='#/admin/tasks'){ app.innerHTML=vTasks(); }
    else if(h==='#/admin/tasks/new'){ app.innerHTML=vTaskNew(); taskNewMap(); }
    else if(h.startsWith('#/admin/task/')){ app.innerHTML=vTaskDetail(h.split('/')[3]); taskDetailMap(); }
    else if(h==='#/admin/track'){ app.innerHTML=vTrack(); trackMap(); }
    else if(h==='#/admin/money'){ app.innerHTML=vMoney(); }
    else if(h==='#/admin/settings'){ app.innerHTML=vSettings(); }
    else app.innerHTML=vDash();
    return;
  }
  if(h==='#/worker/login'){ app.innerHTML=vWorkerLogin(); return; }
  if(h.startsWith('#/worker')){
    if(S.session.role!=='worker'){ location.hash='#/worker/login'; return; }
    if(localStorage.getItem(LS_KEY+'_trackon')==='1') setTracking(true);
    if(h==='#/worker'){ app.innerHTML=vWorkerTasks(); }
    else if(h==='#/worker/location'){ app.innerHTML=vWorkerLoc(); }
    else app.innerHTML=vWorkerTasks();
    return;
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
  '</div><p class="muted" style="text-align:center;margin-top:18px">نسخة أولى تجريبية — البيانات متزامنة سحابياً بين الأجهزة</p></div>';
}
function vAdminLogin(){
  return '<div class="wrap"><div class="brandbox" style="margin-top:30px"><h1 style="font-size:1.4rem">دخول الإدارة</h1>'+
  '<p>اختر حسابك وأدخل الرقم السري</p></div>'+
  '<div class="pinlist">'+S.admins.map(a=>
    '<div class="pitem" onclick="A.pickAdmin(\''+a.id+'\')"><div class="av">'+esc(a.name[0])+'</div>'+
    '<div class="pn">'+esc(a.name)+'</div><div class="pr">'+esc(a.role)+'</div></div>'+
    '<div id="pinrow_'+a.id+'" style="display:none;margin:-4px 0 10px"><div style="display:flex;gap:8px">'+
    '<input type="password" inputmode="numeric" id="pin_'+a.id+'" placeholder="الرقم السري" style="flex:1" onkeydown="if(event.key===\'Enter\')A.tryPin(\''+a.id+'\')">'+
    '<button class="btn sm" onclick="A.tryPin(\''+a.id+'\')">دخول</button></div></div>').join('')+
  '</div><div class="notice">نسخة تجريبية: الأرقام السرية الحالية '+
  S.admins.map(a=>esc(a.name)+' <span class="kbd">'+esc(a.pin)+'</span>').join('، ')+'</div>'+
  '<a class="btn sec" href="#/">رجوع</a></div>';
}
function vWorkerLogin(){
  return '<div class="wrap"><div class="brandbox" style="margin-top:30px"><h1 style="font-size:1.4rem">'+UR.choose+'</h1></div>'+
  '<div class="pinlist">'+S.workers.map(w=>
    '<div class="pitem" onclick="A.pickWorker(\''+w.id+'\')"><div class="av">'+esc(w.name[0])+'</div>'+
    '<div class="pn">'+esc(w.name)+'</div><div class="pr">'+esc(w.job)+'</div></div>').join('')+
  '</div><a class="btn sec" href="#/">'+UR.back+'</a></div>';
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
  return best? ago(best) : 'لا يوجد تتبع بعد';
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
function taskDetailMap(){}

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
    (t.photos.length?'<div class="thumbs">'+t.photos.map(p=>'<img src="'+p+'" onclick="A.viewPhoto(this.src)">').join('')+'</div>':'')+
    (t.proof?'<p style="margin-top:10px;font-weight:700;color:var(--green-d)">صورة إثبات الإنجاز:</p><div class="thumbs"><img src="'+t.proof+'" onclick="A.viewPhoto(this.src)"></div>':'')+
    (t.doneAt?'<p class="muted" style="margin-top:6px">أُنجزت '+fmtDT(t.doneAt)+'</p>':'')+
    '<div class="btnrow"><button class="btn sm red" onclick="A.delTask(\''+t.id+'\')">حذف المهمة</button>'+
    '<a class="btn sm sec" href="#/admin/tasks">رجوع</a></div>'+
    '</div></div>'+bottomnav(ADMIN_NAV,'tasks');
  return html;
}

/* ---------- admin: tracking ---------- */
function vTrack(){
  let html=topbar('تتبع المواقع','');
  html+='<div class="wrap">';
  html+='<div class="notice">التتبع مستمر طالما تطبيق العامل مفتوح ومشاركة الموقع مفعّلة من جهازه.</div>';
  html+='<div class="card"><h3>خريطة التتبع (اليوم)</h3><div id="trackmap" class="mapbox tall"></div></div>';
  S.workers.forEach(w=>{
    const a=S.tracks[w.id]||[];
    html+='<div class="card"><h3>'+esc(w.name)+'</h3>'+
      (a.length? '<p class="muted">آخر ظهور: '+ago(a[a.length-1].t)+' — نقاط مسجلة: '+a.length+'</p>'+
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
function vMoney(){
  const sel=S._moneyWorker||'all';
  const month=new Date().toISOString().slice(0,7);
  const rows=S.accounting.filter(m=>sel==='all'||m.workerId===sel).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const sum=ty=>rows.filter(m=>m.type===ty).reduce((s,m)=>s+Number(m.amount),0);
  const monthTotal=rows.filter(m=>m.date&&m.date.startsWith(month)).reduce((s,m)=>s+Number(m.amount),0);
  let html=topbar('المحاسبة الداخلية','');
  html+='<div class="wrap">';
  html+='<div class="card"><label>العامل</label><select onchange="A.moneyWorker(this.value)">'+
    '<option value="all"'+(sel==='all'?' selected':'')+'>الكل</option>'+
    S.workers.map(w=>'<option value="'+w.id+'"'+(sel===w.id?' selected':'')+'>'+esc(w.name)+'</option>').join('')+'</select></div>';
  html+='<div class="grid2">'+
    '<div class="stat"><div class="num">'+sum('salary').toLocaleString('en-US')+'</div><div class="lbl">رواتب مدفوعة</div></div>'+
    '<div class="stat"><div class="num">'+sum('expense').toLocaleString('en-US')+'</div><div class="lbl">مصاريف</div></div>'+
    '<div class="stat"><div class="num">'+sum('car').toLocaleString('en-US')+'</div><div class="lbl">أقساط السيارة</div></div>'+
    '<div class="stat"><div class="num">'+monthTotal.toLocaleString('en-US')+'</div><div class="lbl">إجمالي هذا الشهر</div></div></div>';
  html+='<div class="card"><h3>إضافة قيد</h3>'+
    '<label>العامل</label><select id="m_worker">'+S.workers.map(w=>'<option value="'+w.id+'">'+esc(w.name)+'</option>').join('')+'</select>'+
    '<label>النوع</label><select id="m_type"><option value="salary">راتب</option><option value="expense">مصروف</option><option value="car">قسط سيارة</option></select>'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>المبلغ (ر.س)</label><input type="number" id="m_amount" min="0" step="any"></div>'+
    '<div><label>التاريخ</label><input type="date" id="m_date" value="'+new Date().toISOString().slice(0,10)+'"></div></div>'+
    '<label>البيان</label><input id="m_note" placeholder="مثال: تعبئة بنزين">'+
    '<div class="btnrow"><button class="btn" onclick="A.addMoney()">حفظ القيد</button>'+
    '<button class="btn sec" onclick="A.paySalary()">صرف راتب هذا الشهر</button></div></div>';
  html+='<div class="card"><h3>السجل ('+rows.length+')</h3>';
  html+= rows.length? rows.map(m=>'<div class="mrow"><div><b>'+esc(m.note||m.cat)+'</b><br><span class="muted">'+esc(worker(m.workerId).name)+' — '+esc(m.cat)+' — '+esc(m.date)+'</span></div>'+
    '<div><span class="amt out">-'+money(m.amount)+'</span><br><a href="javascript:A.delMoney(\''+m.id+'\')" class="muted" style="font-size:.75rem">حذف</a></div></div>').join('') : '<p class="muted">لا توجد قيود</p>';
  html+='</div></div>'+bottomnav(ADMIN_NAV,'money');
  return html;
}

/* ---------- admin: settings ---------- */
function vSettings(){
  let html=topbar('الإعدادات','');
  html+='<div class="wrap">';
  html+='<div class="card"><h3>حسابات الإدارة ('+S.admins.length+')</h3>'+
    S.admins.map(a=>'<div class="mrow"><div><b>'+esc(a.name)+'</b> <span class="muted">'+esc(a.role)+'</span></div>'+
      '<div class="btnrow" style="margin:0"><button class="btn sm sec" onclick="A.changePin(\''+a.id+'\')">تغيير الرقم</button>'+
      (S.admins.length>1?'<button class="btn sm red" onclick="A.delAdmin(\''+a.id+'\')">حذف</button>':'')+'</div></div>').join('')+
    '<label>إضافة مدير جديد</label><input id="na_name" placeholder="الاسم">'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>الصفة</label><input id="na_role" placeholder="مثال: رب الأسرة"></div>'+
    '<div><label>الرقم السري</label><input id="na_pin" placeholder="4 أرقام"></div></div>'+
    '<div class="btnrow"><button class="btn" onclick="A.addAdmin()">إضافة المدير</button></div>'+
    '<p class="muted">كل مدير يدخل برقمه السري ويرسل مهام للعمال.</p></div>';
  html+='<div class="card"><h3>العمال ('+S.workers.length+')</h3>'+
    S.workers.map(w=>'<div class="mrow"><div><b>'+esc(w.name)+'</b><br><span class="muted">'+esc(w.job)+' — راتب '+money(w.salary)+'</span></div>'+
      (S.workers.length>1?'<button class="btn sm red" onclick="A.delWorker(\''+w.id+'\')">حذف</button>':'')+'</div>').join('')+
    '<label>إضافة عامل</label><input id="nw_name" placeholder="الاسم">'+
    '<div class="grid2" style="grid-template-columns:1fr 1fr"><div><label>المهنة</label><input id="nw_job" placeholder="سائق / عاملة منزلية"></div>'+
    '<div><label>الراتب الشهري (ر.س)</label><input type="number" id="nw_salary" min="0"></div></div>'+
    '<div class="btnrow"><button class="btn" onclick="A.addWorker()">إضافة العامل</button></div></div>';
  html+='<div class="card"><h3>البيانات</h3><p class="muted">كل البيانات محفوظة ومتزامنة سحابياً بين أجهزة المديرين والعمال (نسخة تجريبية أولى).</p>'+
    '<div class="btnrow"><button class="btn red" onclick="A.resetAll()">إعادة تعيين كل البيانات</button></div></div>';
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
function vWorkerTasks(){
  const w=S.session.workerId;
  const mine=S.tasks.filter(t=>t.workerId===w).sort((a,b)=>new Date(a.time)-new Date(b.time));
  const open=mine.filter(t=>t.status!=='done'), done=mine.filter(t=>t.status==='done');
  const ar=S.workerLang==='ar';
  let html=wTop();
  html+='<div class="wrap">';
  if(!trackingOn()) html+='<div class="notice" style="direction:rtl">'+(ar?'مشاركة الموقع متوقفة — فعّلها من تبويب الموقع':UR.locOff)+' — <a href="#/worker/location">📍</a></div>';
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
    (t.photos.length?'<p class="muted" style="margin-top:8px">'+UR.placePhoto+':</p><div class="thumbs">'+t.photos.map(p=>'<img src="'+p+'" onclick="A.viewPhoto(this.src)">').join('')+'</div>':'');
  if(t.status==='new') html+='<div class="btnrow"><button class="btn big" onclick="A.accept(\''+t.id+'\')">'+UR.accept+'</button></div>';
  else if(t.status==='accepted') html+='<div class="btnrow"><button class="btn big amber" onclick="A.askProof(\''+t.id+'\')">'+UR.donePhoto+'</button>'+
    '<input type="file" id="proof_'+t.id+'" accept="image/*" capture="environment" style="display:none" onchange="A.sendProof(\''+t.id+'\',this)"></div>';
  else if(t.proof) html+='<p class="muted" style="margin-top:8px">'+UR.proof+' ✓</p><div class="thumbs"><img src="'+t.proof+'" onclick="A.viewPhoto(this.src)"></div>';
  html+='</div>';
  return html;
}
function vWorkerLoc(){
  const ar=S.workerLang==='ar';
  let html=wTop();
  html+='<div class="wrap">';
  html+='<div class="togglebar"><div><b>'+(ar?'مشاركة الموقع':UR.locShare)+'</b><br>'+
    '<span class="muted">'+(trackingOn()?(ar?'تعمل — موقعك يظهر للإدارة':UR.locOn):(ar?'متوقفة':UR.locOff))+'</span></div>'+
    '<label class="switch"><input type="checkbox" '+(trackingOn()?'checked':'')+' onchange="A.toggleTrack(this.checked)"><span class="sl"></span></label></div>';
  const a=S.tracks[S.session.workerId]||[];
  html+='<div class="card"><h3>'+(ar?'نقاط مسجلة':'محفوظ شدہ نقاط')+': '+a.length+'</h3>'+
    (a.length?'<p class="muted">'+(ar?'آخر نقطة':'آخری نکتہ')+': '+a[a.length-1].lat+', '+a[a.length-1].lng+' — '+ago(a[a.length-1].t)+'</p>':'<p class="muted">—</p>')+'</div>';
  html+='<div class="notice">'+(ar?'ملاحظة: يعمل التتبع ما دام التطبيق مفتوحاً على جهازك.':'نوٹ: ایپ کھلی ہونے تک لوکیشن بھیجی جاتی ہے۔')+'</div>';
  html+='</div>'+bottomnav(WNAV.map(n=>({...n,label:ar?(n.key==='tasks'?'مهامي':'الموقع'):n.label})),'loc');
  return html;
}

/* ---------- actions ---------- */
const A={
  logout(){ S.session={role:null,adminId:null,workerId:null}; stopTracking(); save(); location.hash='#/'; },
  pickAdmin(id){
    const row=$('#pinrow_'+id); if(!row) return;
    row.style.display = row.style.display==='none' ? 'block' : 'none';
    const inp=$('#pin_'+id); if(row.style.display==='block'&&inp) inp.focus();
  },
  tryPin(id){
    const a=S.admins.find(x=>x.id===id); if(!a) return;
    const inp=$('#pin_'+id); const pin=inp?inp.value.trim():'';
    if(pin===a.pin){ S.session={role:'admin',adminId:id,workerId:null}; save(); location.hash='#/admin'; }
    else toast('رقم سري غير صحيح');
  },
  pickWorker(id){ S.session={role:'worker',adminId:null,workerId:id}; save(); location.hash='#/worker'; },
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
    for(const f of input.files){ try{ pendingPhotos.push(await fileToThumb(f)); }catch(e){} }
    const bar=$('#photobar'); if(bar) bar.innerHTML=pendingPhotos.map(p=>'<img src="'+p+'">').join('');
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
      place:pickPoint?{...pickPoint,label}:null,gmaps:pickedGmaps||null,photos:[...pendingPhotos],status:'new',proof:null,
      createdAt:new Date().toISOString(),doneAt:null};
    S.tasks.push(t); pendingPhotos=[]; pickPoint=null; pickMarker=null; pickedGmaps=null; save();
    push(()=>upsertRow('tasks',toTaskRow(t)));
    toast(tur?'أُرسلت المهمة مترجمة ✓':'أُرسلت بالعربية (تعذرت الترجمة الآن)');
    location.hash='#/admin/task/'+t.id;
  },
  delTask(id){ if(!confirm('حذف هذه المهمة؟')) return; S.tasks=S.tasks.filter(t=>t.id!==id); save(); push(()=>delRow('tasks','id',id)); location.hash='#/admin/tasks'; },
  accept(id){ const t=S.tasks.find(x=>x.id===id); if(t){ t.status='accepted'; save(); push(()=>upsertRow('tasks',toTaskRow(t))); render(); toast(UR.accepted+' ✓'); } },
  askProof(id){ const inp=$('#proof_'+id); if(inp) inp.click(); },
  async sendProof(id,input){
    if(!input.files||!input.files[0]) return;
    const t=S.tasks.find(x=>x.id===id); if(!t) return;
    try{ t.proof=await fileToThumb(input.files[0]); t.status='done'; t.doneAt=new Date().toISOString(); save(); push(()=>upsertRow('tasks',toTaskRow(t))); render(); toast(UR.sent+' ✓'); }
    catch(e){ toast('تعذر حفظ الصورة'); }
  },
  clearTrack(wid){ if(!confirm('مسح سجل النقاط؟')) return; S.tracks[wid]=[]; save(); push(()=>upsertRow('tracks',{worker_id:wid,points:[],updated_at:new Date().toISOString()})); render(); },
  moneyWorker(v){ S._moneyWorker=v; render(); },
  addMoney(){
    const amount=Number($('#m_amount').value);
    if(!amount||amount<=0) return toast('أدخل مبلغاً صحيحاً');
    const type=$('#m_type').value;
    const cat=type==='salary'?'راتب':type==='car'?'قسط سيارة':($('#m_note').value.includes('بنزين')?'وقود':'مصروف');
    const row={id:uid(),workerId:$('#m_worker').value,type,amount,cat,note:$('#m_note').value.trim(),date:$('#m_date').value};
    S.accounting.push(row);
    save(); push(()=>upsertRow('accounting',toMoneyRow(row))); render(); toast('حُفظ القيد ✓');
  },
  paySalary(){
    const wid=$('#m_worker').value; const w=worker(wid);
    if(!w.salary) return toast('لا يوجد راتب مسجل لهذا العامل');
    const month=new Date().toISOString().slice(0,7);
    if(S.accounting.some(m=>m.workerId===wid&&m.type==='salary'&&m.date&&m.date.startsWith(month))) return toast('راتب هذا الشهر مدفوع مسبقاً');
    const row={id:uid(),workerId:wid,type:'salary',amount:w.salary,cat:'راتب',note:'راتب شهر '+month,date:new Date().toISOString().slice(0,10)};
    S.accounting.push(row);
    save(); push(()=>upsertRow('accounting',toMoneyRow(row))); render(); toast('صُرف الراتب '+money(w.salary)+' ✓');
  },
  delMoney(id){ if(!confirm('حذف القيد؟')) return; S.accounting=S.accounting.filter(m=>m.id!==id); save(); push(()=>delRow('accounting','id',id)); render(); },
  addAdmin(){
    const name=$('#na_name').value.trim(), pin=$('#na_pin').value.trim();
    if(!name||pin.length<4) return toast('أدخل الاسم ورقماً سرياً من 4 خانات');
    const row={id:uid(),name,role:$('#na_role').value.trim()||'مدير',pin};
    S.admins.push(row); save(); push(()=>upsertRow('admins',row)); render(); toast('أُضيف المدير ✓');
  },
  delAdmin(id){ if(!confirm('حذف هذا المدير؟')) return; S.admins=S.admins.filter(a=>a.id!==id); save(); push(()=>delRow('admins','id',id)); render(); },
  changePin(id){ const a=S.admins.find(x=>x.id===id); const p=prompt('الرقم السري الجديد لـ '+a.name+':');
    if(p&&p.trim().length>=4){ a.pin=p.trim(); save(); push(()=>upsertRow('admins',a)); toast('تغيّر الرقم ✓'); } },
  addWorker(){
    const name=$('#nw_name').value.trim(); if(!name) return toast('أدخل اسم العامل');
    const row={id:uid(),name,job:$('#nw_job').value.trim()||'عامل',phone:'',salary:Number($('#nw_salary').value)||0,lang:'ur'};
    S.workers.push(row);
    save(); push(()=>upsertRow('workers',row)); render(); toast('أُضيف العامل ✓');
  },
  delWorker(id){ if(!confirm('حذف العامل وكل مهامه؟')) return;
    S.workers=S.workers.filter(w=>w.id!==id); S.tasks=S.tasks.filter(t=>t.workerId!==id);
    S.accounting=S.accounting.filter(m=>m.workerId!==id); delete S.tracks[id]; save();
    push(async()=>{ await delRow('workers','id',id); await delRow('tasks','worker_id',id); await delRow('accounting','worker_id',id); await delRow('tracks','worker_id',id); });
    render(); },
  toggleTrack(on){ if(on){ setTracking(true); setTimeout(render,700); } else { stopTracking(); render(); } },
  resetAll(){ if(!confirm('سيتم مسح كل شيء والعودة للبيانات التجريبية. متابعة؟')) return;
    stopTracking(); localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_KEY+'_trackon');
    (async()=>{ try{
      await api('tasks?id=neq.__none__',{method:'DELETE'});
      await api('accounting?id=neq.__none__',{method:'DELETE'});
      await api('tracks?worker_id=neq.__none__',{method:'DELETE'});
      await api('workers?id=neq.__none__',{method:'DELETE'});
      await api('admins?id=neq.__none__',{method:'DELETE'});
      S=seed(); await seedRemote(S); save(); location.hash='#/'; location.reload();
    }catch(e){ toast('تعذرت إعادة التعيين من الخادم'); } })(); }
};
window.A=A;
window.addEventListener('hashchange',render);

async function boot(){
  try{ S=await loadAll(); ONLINE=true; }
  catch(e){ ONLINE=false; try{ S=JSON.parse(localStorage.getItem(LS_KEY)); }catch(e2){} if(!S) S=seed(); }
  try{ const ses=JSON.parse(sessionStorage.getItem(LS_SES)||'null'); if(ses&&ses.role) S.session=ses; }catch(e){}
  saveLocal(); render();
  if(!ONLINE) toast('وضع غير متصل — البيانات من الذاكرة المحلية');
}
let _pollBusy=false;
setInterval(async()=>{
  if(!S||_pollBusy||document.hidden) return;
  const h=location.hash||'';
  if(h.includes('tasks/new')) return;
  _pollBusy=true;
  try{
    const fresh=await loadAll();
    const wid=S.session&&S.session.workerId;
    if(wid&&trackingOn()){ const lt=S.tracks[wid]||[]; if(lt.length>((fresh.tracks[wid]||[]).length)) fresh.tracks[wid]=lt; }
    const a=JSON.stringify({admins:fresh.admins,workers:fresh.workers,tasks:fresh.tasks,accounting:fresh.accounting,tracks:fresh.tracks});
    const b=JSON.stringify({admins:S.admins,workers:S.workers,tasks:S.tasks,accounting:S.accounting,tracks:S.tracks});
    if(a!==b){ fresh.session=S.session; fresh.workerLang=S.workerLang; fresh.tcache=S.tcache; S=fresh; saveLocal();
      const dirty=[...document.querySelectorAll('input,textarea')].some(el=>el.type!=='file'&&el.type!=='checkbox'&&el.value&&el.offsetParent);
      if(!dirty) render(); }
    ONLINE=true;
  }catch(e){ ONLINE=false; }
  _pollBusy=false;
},12000);

boot();
if('serviceWorker' in navigator){ navigator.serviceWorker.register('sw.js').catch(()=>{}); }
