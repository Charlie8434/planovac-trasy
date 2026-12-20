'use strict';
const $=id=>document.getElementById(id);
let connection=null,mode='offline',rows=[],selectedId=null,requestId=0,pending=false,map=null,markers=null,failedTiles=false,lastFocus=null;
const fmt=t=>t?new Date(t).toLocaleString('sk-SK',{dateStyle:'short',timeStyle:'short'}):'—';
const txt=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;};
const isActive=r=>r.status==='active';
const stale=r=>Date.now()-r.event_at>15*60000;
const carrier=r=>({TOPTRANS:'TOPTRANS',PACKETA:'Packeta',OTHER:'Iná spoločnosť'}[r.client]||'—');
function setConnection(label,cls=''){$('connection').textContent=label;$('connection').className='pill '+cls;}
function draw(){
 const active=rows.filter(isActive);$('active').textContent=mode==='offline'?'—':active.length;
 $('remaining').textContent=mode==='offline'?'—':active.reduce((a,r)=>a+Math.max(0,r.total-r.done),0);
 $('done').textContent=mode==='offline'?'—':active.reduce((a,r)=>a+r.done,0);
 $('finished').textContent=mode==='offline'?'—':rows.filter(r=>r.status==='finished').length;
 const list=$('couriers');list.replaceChildren();
 if(!rows.length)list.append(txt('div',mode==='offline'?'Pripoj sa k Fleet serveru.':'Zatiaľ žiadne prijaté údaje.','empty'));
 if(!rows.some(r=>r.courier_id===selectedId))selectedId=rows[0]?.courier_id||null;
 for(const r of rows){
  const card=txt('button','','courier'+(r.courier_id===selectedId?' chosen':''));card.type='button';
  card.onclick=()=>{selectedId=r.courier_id;draw();focusMap(r);};
  const line=txt('div','','row');line.append(txt('strong',r.courier_id),txt('span',r.status==='finished'?'Ukončená':r.status==='cancelled'?'Zrušená':stale(r)?'Bez novej udalosti >15 min':'Aktívna','tag '+(isActive(r)&&stale(r)?'stale':r.status)));card.append(line,txt('div',fmt(r.event_at),'sub'));
  const bar=txt('div','','bar'),fill=txt('div','');fill.style.width=(r.total?Math.min(100,Math.max(0,r.done/r.total*100)):0)+'%';bar.append(fill);card.append(bar);
  const c=txt('div','','row count');c.append(txt('span',r.done+' / '+r.total+' vybavených'),txt('span','ETA '+(r.eta||'—')));card.append(c);list.append(card);
 }
 const r=rows.find(x=>x.courier_id===selectedId);const d=$('selected');d.replaceChildren();
 if(r){
  d.append(txt('strong',r.courier_id),txt('div','Začiatok jazdy: '+fmt(r.started_at)+' · posledné dáta: '+fmt(r.event_at)));
  d.append(txt('div',r.gps_at?'GPS potvrdená: '+fmt(r.gps_at)+' · presnosť ±'+Math.round(r.accuracy)+' m · '+r.lat.toFixed(5)+', '+r.lon.toFixed(5):'GPS zatiaľ nebola prijatá.'));
 }else d.textContent='Vyber kuriéra a zobraz jeho stav.';
 updateMap();
}
const hasGps=r=>!!r&&Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&!!r.gps_at;
function clearMap(){
 if(map){map.remove();map=null;markers=null;}
 lastFocus=null;
}
function mapMessage(message,retry=false){
 const box=txt('div',message,'map-placeholder');
 if(retry){const button=txt('button','Skúsiť mapu znova');button.type='button';button.onclick=()=>{failedTiles=false;updateMap();};box.append(button);}
 $('map').replaceChildren(box);
}
function updateMap(){
 const points=rows.filter(hasGps);
 if(!points.length){clearMap();failedTiles=false;mapMessage('Mapa sa zobrazí po prijatí GPS.');return;}
 if(!window.L){clearMap();mapMessage('Mapa nie je dostupná. Súradnice fungujú aj bez nej.');return;}
 if(failedTiles){mapMessage('Mapový podklad nie je dostupný. GPS súradnice ostávajú nižšie.',true);return;}
 const selected=rows.find(x=>x.courier_id===selectedId);
 const focus=hasGps(selected)?selected:points[0];
 if(!map){
  $('map').replaceChildren();map=L.map('map').setView([focus.lat,focus.lon],14);
  const instance=map;
  const layer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
   maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',
   attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });
  // Stop repeatedly requesting unavailable tiles. Keep the confirmed coordinates visible.
  layer.on('tileerror',()=>{if(map!==instance||failedTiles)return;failedTiles=true;clearMap();mapMessage('Mapový podklad nie je dostupný. GPS súradnice ostávajú nižšie.',true);});
  markers=L.layerGroup().addTo(map);layer.addTo(map);
  if(!map)return;
 }
 markers.clearLayers();
 for(const r of points){
  const marker=L.circleMarker([r.lat,r.lon],{radius:r.courier_id===selectedId?10:7,color:'#fff',weight:2,fillColor:stale(r)?'#97713b':'#245fd0',fillOpacity:1}).addTo(markers);
  marker.bindTooltip(txt('span',r.courier_id+' · '+fmt(r.gps_at)));marker.on('click',()=>{selectedId=r.courier_id;draw();});
 }
 const focusKey=[focus.courier_id,focus.gps_at,focus.lat,focus.lon].join(':');
 if(lastFocus!==focusKey){lastFocus=focusKey;focusMap(focus);}
}
function focusMap(r){if(map&&hasGps(r))map.setView([r.lat,r.lon],14);}
function urlBase(v){const u=new URL(v);if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('Zadaj HTTPS adresu Workeru bez cesty.');return u.origin;}
async function refresh(force=false){
 if(!connection||(pending&&!force))return;const id=++requestId;const cfg=connection;pending=true;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
 try{
  const res=await fetch(cfg.url+'/api/state',{headers:{Authorization:'Bearer '+cfg.key},cache:'no-store',signal:ctl.signal});if(!res.ok)throw Error('HTTP '+res.status);
  const result=await res.json();if(!Array.isArray(result.couriers))throw Error('Neplatná odpoveď Fleet');
  if(id!==requestId)return;
  const first=mode!=='live'||rows.length===0;rows=result.couriers;mode='live';setConnection('Pripojené','live');$('sync').textContent='Posledná obnova '+fmt(Date.now());$('reload').disabled=false;$('connectError').textContent='';if($('connectDialog').open)$('connectDialog').close();draw();
  if(first){const r=rows.find(x=>x.courier_id===selectedId);if(r)focusMap(r);}
 }catch(e){if(id!==requestId)return;setConnection('Chyba spojenia','error');$('sync').textContent='Spojenie nedostupné · zobrazené údaje sa nemusia zhodovať s aktuálnym stavom.';$('connectError').textContent='Pripojenie zlyhalo: '+e.message;$('reload').disabled=false;}
 finally{clearTimeout(timer);if(id===requestId)pending=false;}
}
$('settings').onclick=()=>$('connectDialog').showModal();$('close').onclick=()=>$('connectDialog').close();
$('connectForm').onsubmit=e=>{e.preventDefault();try{connection={url:urlBase($('url').value.trim()),key:$('key').value.trim()};$('key').value='';rows=[];selectedId=null;mode='offline';draw();setConnection('Pripájam…');refresh(true);}catch(e){$('connectError').textContent=e.message;}};
function disconnect(){requestId++;connection=null;pending=false;mode='offline';rows=[];selectedId=null;setConnection('Nepripojené');$('sync').textContent='Pripoj Fleet k testovaciemu serveru.';$('reload').disabled=true;draw();}
$('disconnect').onclick=()=>{disconnect();$('connectDialog').close();};$('reload').onclick=()=>refresh(true);
$('demo').onclick=()=>{disconnect();mode='demo';setConnection('Ukážkové dáta','demo');$('sync').textContent='Simulácia rozhrania – žiadne skutočné jazdy.';const n=Date.now();rows=[{courier_id:'DEMO-01',client:'OTHER',status:'active',total:25,done:14,eta:'14:50',started_at:n-7200000,event_at:n-120000,gps_at:n-120000,lat:49.213,lon:18.742,accuracy:15},{courier_id:'DEMO-02',client:'OTHER',status:'active',total:18,done:8,eta:'15:30',started_at:n-3600000,event_at:n-180000,gps_at:n-180000,lat:49.229,lon:18.765,accuracy:22},{courier_id:'DEMO-03',client:'OTHER',status:'finished',total:16,done:16,eta:null,started_at:n-9000000,event_at:n-600000,lat:null,lon:null,gps_at:null}];draw();focusMap(rows[0]);};
setInterval(()=>refresh(),15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});draw();
