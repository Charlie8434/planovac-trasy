'use strict';
const $=id=>document.getElementById(id);
const STORE='rp.fleet.dispatch.connection.v1';
let connection=null,mode='offline',rows=[],selectedId=null,all=false,requestId=0,pending=false,map=null,markers=null,failedTiles=false,lastFocus=null,pointList=[],activePoint=null,historySupported=true,connectDialogPending=false,mapEnabled=false,loopTimer=null,controller=null,deviceId=null,authenticated=false;
const fmt=t=>t?new Date(t).toLocaleString('sk-SK',{dateStyle:'short',timeStyle:'short'}):'—';
const txt=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;};
const isActive=r=>r.status==='active';
const stale=r=>Date.now()-r.event_at>15*60000;
const hasGps=r=>!!r&&Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&!!r.gps_at;
const color=id=>'hsl('+([...String(id)].reduce((a,c)=>(a*31+c.charCodeAt(0))%360,0))+' 68% 42%)';
const labels={route_started:'Štart jazdy',stop_completed:'Vybavená zastávka',stop_reopened:'Zastávka znovu otvorená',route_finished:'Koniec jazdy',route_cancelled:'Jazda zrušená'};
function setConnection(label,cls=''){$('connection').textContent=label;$('connection').className='pill '+cls;}
function draw(){
 const active=rows.filter(isActive);$('active').textContent=mode==='offline'?'—':active.length;
 $('remaining').textContent=mode==='offline'?'—':active.reduce((a,r)=>a+Math.max(0,r.total-r.done),0);
 $('done').textContent=mode==='offline'?'—':active.reduce((a,r)=>a+r.done,0);
 $('finished').textContent=mode==='offline'?'—':rows.filter(r=>r.status==='finished').length;
 const list=$('couriers');list.replaceChildren();
 if(!rows.length)list.append(txt('div',mode==='offline'?'Pripoj sa k Fleet serveru.':'Zatiaľ žiadne prijaté údaje.','empty'));
 if(!rows.some(r=>r.courier_id===selectedId))selectedId=rows[0]?.courier_id||null;
 $('allDrivers').disabled=!rows.length;$('allDrivers').classList.toggle('chosen',all);
 for(const r of rows){
  const card=txt('button','','courier'+(!all&&r.courier_id===selectedId?' chosen':''));card.type='button';
  card.onclick=()=>{selectedId=r.courier_id;all=false;activePoint=null;lastFocus=null;draw();};
  const line=txt('div','','row'),name=txt('strong',r.courier_id);name.style.color=color(r.courier_id);
  line.append(name,txt('span',r.status==='finished'?'Ukončená':r.status==='cancelled'?'Zrušená':stale(r)?'Bez novej udalosti >15 min':'Aktívna','tag '+(isActive(r)&&stale(r)?'stale':r.status)));card.append(line,txt('div',fmt(r.event_at),'sub'));
  const bar=txt('div','','bar'),fill=txt('div','');fill.style.width=(r.total?Math.min(100,Math.max(0,r.done/r.total*100)):0)+'%';fill.style.background=color(r.courier_id);bar.append(fill);card.append(bar);
  const c=txt('div','','row count');c.append(txt('span',r.done+' / '+r.total+' vybavených'),txt('span','ETA '+(r.eta||'—')));card.append(c);list.append(card);
 }
 const r=all?null:rows.find(x=>x.courier_id===selectedId),d=$('selected');d.replaceChildren();
 const points=[];
 if(all){
  $('mapHeading').textContent='Posledné polohy všetkých kuriérov';
  d.append(txt('div','Vyber kuriéra v zozname pre zobrazenie všetkých potvrdení jeho poslednej jazdy.'));
  for(const x of rows.filter(hasGps))points.push({...x,label:x.courier_id,short:x.courier_id,color:color(x.courier_id),key:x.courier_id+':'+x.gps_at,last:true});
 }else if(r){
  $('mapHeading').textContent='Zastávky · '+r.courier_id;
  d.append(txt('strong',r.courier_id),txt('div','Začiatok jazdy: '+fmt(r.started_at)+' · posledné dáta: '+fmt(r.event_at)));
  if(r.status==='finished')d.append(txt('div','Koniec jazdy: '+fmt(r.event_at)));
  d.append(txt('div',r.done+' / '+r.total+' vybavených · ETA '+(r.eta||'—')));
  const events=Array.isArray(r.events)?r.events:[];
  const timeline=txt('div','','timeline');
  let number=0;
  for(const e of events){
   if(e.event==='stop_completed')number++;
   const label=(labels[e.event]||e.event)+(e.event==='stop_completed'?' '+e.done+'/'+e.total:'');
   const entry=txt('div','','event-row'),left=txt('div','','event-info');
   left.append(txt('strong',label),txt('small',fmt(e.event_at)));entry.append(left);
   if(hasGps(e)){
    const p={...e,label,short:String(number),color:color(r.courier_id),key:r.courier_id+':'+e.seq};points.push(p);
    const b=txt('button','GPS','event-gps');b.type='button';b.onclick=()=>focusPoint(p);entry.append(b);
    left.append(txt('small',e.lat.toFixed(5)+', '+e.lon.toFixed(5)+' · ±'+Math.round(e.accuracy)+' m'));
   }else left.append(txt('small','Bez GPS'));
   timeline.append(entry);
  }
  // Old server or old journey: show its actual last point, never invent past positions.
  if(hasGps(r)&&!points.some(p=>p.gps_at===r.gps_at&&p.lat===r.lat&&p.lon===r.lon)){
   points.push({...r,label:'Posledná poloha bez histórie',short:'GPS',color:color(r.courier_id),key:r.courier_id+':old:'+r.gps_at});
  }
  if(points.length)points.at(-1).last=true;
  const note=!historySupported?'Worker zatiaľ neposkytuje históriu. Aktualizuj ho podľa návodu.':!events.length?'História tejto jazdy ešte nebola zaznamenaná. Staršie polohy sa nedajú obnoviť.':number+' potvrdení zastávok v histórii · '+points.filter(p=>p.event==='stop_completed').length+' s GPS';
  d.append(txt('div',note,'history-note'),timeline);
 }else{
  $('mapHeading').textContent='Potvrdené zastávky';d.textContent='Vyber kuriéra a zobraz jeho stav.';
 }
 pointList=points;
 if(activePoint&&!points.some(p=>p.key===activePoint))activePoint=null;
 updateMap(points);
}
function clearMap(){if(map){map.remove();map=null;markers=null;}lastFocus=null;}
function showNotice(message,retry=false){const n=$('mapNotice');n.replaceChildren();n.hidden=!message;if(message)n.append(txt('span',message));if(retry){const b=txt('button','Skúsiť mapu znova');b.type='button';b.onclick=()=>{failedTiles=false;updateMap(pointList);};n.append(b);}}
function drawPlot(points){
 const host=$('map');host.replaceChildren();
 const plot=txt('div','','fleet-plot');host.append(plot);
 plot.append(txt('div',points.length?'GPS body – bez cestného podkladu':'Mapa sa zobrazí po prijatí GPS.','plot-label'));
 const out=txt('div','','plot-point');out.id='mapPoint';plot.append(out);
 if(!points.length)return;
 const xs=points.map(p=>p.lon),ys=points.map(p=>p.lat),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 const dx=Math.max(maxX-minX,.001),dy=Math.max(maxY-minY,.001);
 for(const p of points){const b=txt('button',p.short,'gps-dot'+(p.last?' newest':''));b.type='button';b.style.left=(50+(p.lon-(minX+maxX)/2)/dx*72)+'%';b.style.top=(50-(p.lat-(minY+maxY)/2)/dy*60)+'%';b.style.background=p.color;b.title=p.label+' · '+fmt(p.gps_at);b.onclick=()=>focusPoint(p);plot.append(b);}
 if(activePoint){const p=points.find(p=>p.key===activePoint);if(p)focusPoint(p);}
}
function updateMap(points){
 if(!points.length){clearMap();showNotice('');drawPlot(points);return;}
 if(!mapEnabled){clearMap();showNotice('Lokálny graf GPS. Cestnú mapu môžeš načítať samostatne.');drawPlot(points);return;}
 if(!window.L||failedTiles){clearMap();showNotice('Mapový podklad nie je dostupný. GPS body a časy zostávajú zobrazené.',!!window.L);drawPlot(points);return;}
 if(!map){
  $('map').replaceChildren();map=L.map('map').setView([points[0].lat,points[0].lon],14);const instance=map;
  const layer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'});
  layer.on('tileerror',()=>{if(map!==instance||failedTiles)return;failedTiles=true;clearMap();updateMap(pointList);});
  markers=L.layerGroup().addTo(map);layer.addTo(map);
  if(!map)return;
 }
 showNotice('');markers.clearLayers();
 for(const p of points){
  const m=L.circleMarker([p.lat,p.lon],{radius:p.last?12:8,color:'white',weight:2,fillColor:p.color,fillOpacity:.95}).addTo(markers);
  m.bindTooltip(txt('span',p.short+' · '+p.label+' · '+fmt(p.gps_at)));m.on('click',()=>focusPoint(p));
 }
 const signature=JSON.stringify(points.map(p=>[p.key,p.lat,p.lon]));
 if(lastFocus!==signature){lastFocus=signature;if(activePoint){const p=points.find(p=>p.key===activePoint);if(p)focusPoint(p);}else if(points.length===1)map.setView([points[0].lat,points[0].lon],14);else map.fitBounds(points.map(p=>[p.lat,p.lon]),{padding:[35,35],maxZoom:15});}
}
function focusPoint(p){activePoint=p.key;if(map){map.setView([p.lat,p.lon],15);showNotice(p.label+' · '+fmt(p.gps_at)+' · '+p.lat.toFixed(5)+', '+p.lon.toFixed(5));return;}const out=$('mapPoint');if(out)out.textContent=p.label+' · '+fmt(p.gps_at)+' · '+p.lat.toFixed(5)+', '+p.lon.toFixed(5);}
function urlBase(v){const u=new URL(v);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('Zadaj HTTPS adresu Workeru bez cesty.');return u.origin;}
function getStorage(kind){try{return window[kind]}catch{return null}}
function removeSaved(){for(const kind of ['sessionStorage','localStorage'])try{getStorage(kind)?.removeItem(STORE)}catch{}}
function readSaved(){
 for(const kind of ['sessionStorage','localStorage'])try{
  const c=JSON.parse(getStorage(kind)?.getItem(STORE)||'null');
  if(c&&typeof c.key==='string'&&c.key.length>0&&c.key.length<=512)return {url:urlBase(c.url),key:c.key,remember:kind==='localStorage'||c.remember===true};
 }catch{}
 return null;
}
function saveConnection(c){
 // Only persist after a successful authenticated response; always retain within the tab.
 let saved=false;try{const area=getStorage('sessionStorage');if(area){area.setItem(STORE,JSON.stringify(c));saved=true;}}catch{}
 try{const area=getStorage('localStorage');if(c.remember){if(area){area.setItem(STORE,JSON.stringify(c));saved=true;}}else area?.removeItem(STORE);}catch{}
 return saved;
}
async function loadLocal(){rows=await RPFleetStore.current();mode=connection?'live':'local';historySupported=true;draw();}
function schedule(ms=0){clearTimeout(loopTimer);if(connection)loopTimer=setTimeout(()=>refresh(),ms);}
async function request(cfg,path,data,signal){
 const res=await fetch(cfg.url+'/api/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+cfg.key,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,cache:'no-store',signal});
 if(!res.ok){const e=Error('HTTP '+res.status);e.status=res.status;throw e;}return res.json();
}
async function refresh(force=false){
 if(!connection){try{await loadLocal()}catch(e){$('sync').textContent='Lokálne úložisko nedostupné: '+e.message;}return;}
 if(pending&&!force)return;
 if(pending&&force){controller?.abort();}
 const id=++requestId,cfg=connection;pending=true;controller=new AbortController();const signal=controller.signal,controllerForAbort=controller;const timer=setTimeout(()=>controllerForAbort.abort(),18000);
 let delay=5000;
 try{
  deviceId=await RPFleetStore.device();if(id!==requestId)return;
  if(!authenticated){const check=await request(cfg,'check',null,signal);if(!check.mailbox)throw Error('Worker ešte nepoužíva dočasnú schránku D1.');if(id!==requestId)return;
   authenticated=true;const saved=saveConnection(cfg);$('connectError').textContent='';if(connectDialogPending&&$('connectDialog').open)$('connectDialog').close();connectDialogPending=false;
   $('sync').textContent=saved?'Pripojené · archív na tomto PC.':'Pripojené · kľúč sa nepodarilo zapamätať.';
  }
  const polled=await request(cfg,'poll',{device:deviceId},signal);if(id!==requestId)return;
  if(!Array.isArray(polled.messages))throw Error('Neplatná odpoveď schránky.');
  if(polled.messages.length){
   // Acknowledge only records durably committed to IndexedDB.
   const ids=[];
   for(const item of polled.messages){await RPFleetStore.record(item.event);if(id!==requestId)return;ids.push(item.id);}
   const ack=await request(cfg,'ack',{device:deviceId,ids},signal);if(ack.ok!==true)throw Error('Neplatné potvrdenie.');
   if(id!==requestId)return;await loadLocal();$('sync').textContent='Posledný príjem '+fmt(Date.now())+' · uložené v tomto zariadení';
   delay=polled.messages.length===100?0:1000;
  }else if(mode!=='live'){await loadLocal();}
  mode='live';setConnection('Pripojené','live');$('reload').disabled=false;
 }catch(e){
  if(id!==requestId)return;delay=2500;connectDialogPending=false;
  if(e.status===401){disconnect(true);$('connectError').textContent='Kľúč už nie je platný. Pripoj sa znova.';if(!$('connectDialog').open)$('connectDialog').showModal();return;}
  if(e.status===409){$('sync').textContent='Fleet je viazaný na iný profil prehliadača. Použi hlavné zariadenie.';}
  else $('sync').textContent='Príjem čaká: '+e.message+' · nepotvrdené údaje čakajú v D1.';
  setConnection('Čaká na spojenie','error');$('connectError').textContent=e.message;$('reload').disabled=false;
 }finally{clearTimeout(timer);if(id===requestId){pending=false;schedule(delay);}}
}
$('settings').onclick=()=>{const c=connection||readSaved();if(c){$('url').value=c.url;$('remember').checked=c.remember;}$('key').value='';$('key').placeholder=c?'Uložený kľúč – môžeš nechať prázdne':'';$('connectDialog').showModal();};
$('close').onclick=()=>{connectDialogPending=false;$('connectDialog').close();};
$('connectForm').onsubmit=e=>{e.preventDefault();try{
 const url=urlBase($('url').value.trim()),existing=connection||readSaved(),key=$('key').value.trim()||(existing?.url===url?existing.key:'');
 if(!key||key.length>512)throw Error('Zadaj dispečerský kľúč.');
 connection={url,key,remember:$('remember').checked};authenticated=false;connectDialogPending=true;$('key').value='';setConnection('Pripájam…');
 navigator.storage?.persist?.().catch(()=>{});refresh(true);
 }catch(e){$('connectError').textContent=e.message;}};
function disconnect(forget=true){
 const cfg=connection,device=deviceId;
 requestId++;controller?.abort();clearTimeout(loopTimer);connection=null;pending=false;authenticated=false;connectDialogPending=false;mode='local';all=false;activePoint=null;

 if(forget){removeSaved();$('key').value='';$('remember').checked=false;$('key').placeholder='';}
 setConnection('Nepripojené');$('sync').textContent='Lokálne uložené údaje · príjem vypnutý.';$('reload').disabled=false;draw();
}
$('disconnect').onclick=()=>{disconnect(true);$('connectDialog').close();};
$('reload').onclick=()=>refresh(true);$('allDrivers').onclick=()=>{all=true;lastFocus=null;activePoint=null;draw();};
$('enableMap').onclick=()=>{mapEnabled=true;failedTiles=false;updateMap(pointList)};
$('demo').onclick=()=>{
 disconnect(false);mode='demo';historySupported=true;setConnection('Ukážkové dáta','demo');$('sync').textContent='Simulácia rozhrania – žiadne skutočné jazdy.';
 const n=Date.now(),a={courier_id:'DEMO-01',client:'OTHER',status:'active',total:25,done:3,eta:'14:50',started_at:n-7200000,event_at:n-120000,gps_at:n-120000,lat:49.213,lon:18.742,accuracy:15};
 a.events=[{event:'route_started',seq:1,event_at:a.started_at,done:0,total:25},...[[49.208,18.733],[49.216,18.745],[49.213,18.742]].map(([lat,lon],i)=>({event:'stop_completed',seq:i+2,event_at:n-(3-i)*120000,gps_at:n-(3-i)*120000,lat,lon,accuracy:15,done:i+1,total:25}))];
 rows=[a,{courier_id:'DEMO-02',client:'OTHER',status:'active',total:18,done:8,eta:'15:30',started_at:n-3600000,event_at:n-180000,gps_at:n-180000,lat:49.229,lon:18.765,accuracy:22}];draw();
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&connection)refresh(true);});
window.addEventListener('online',()=>{if(connection)refresh(true);});connection=readSaved();draw();loadLocal().then(()=>{if(connection){$('url').value=connection.url;$('remember').checked=connection.remember;setConnection('Pripájam…');refresh(true);}}).catch(e=>{$('sync').textContent='Lokálne úložisko nedostupné: '+e.message;});

$('exportBackup').onclick=async()=>{try{const data=await RPFleetStore.backup(),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='RoutePilot_Fleet_zaloha_'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('sync').textContent=e.message;}};
$('importBackup').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async()=>{const f=$('backupFile').files[0];if(!f)return;try{if(f.size>100*1024*1024)throw Error('Záloha je príliš veľká.');await RPFleetStore.restore(JSON.parse(await f.text()));await loadLocal();$('sync').textContent='Záloha obnovená.';}catch(e){$('sync').textContent='Obnova zlyhala: '+e.message;}finally{$('backupFile').value='';}};
