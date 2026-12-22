/* RoutePilot Fleet 0.1.0 – opt-in, no customer/route addresses ever serialized. */
(function(){
'use strict';
const KEY='rp.fleet.v1', EVENTS=['route_started','route_updated','stop_completed','stop_reopened','route_finished','route_cancelled'];
const initial=()=>({config:{enabled:false,url:'',token:'',client:'OTHER'},trip:null,queue:[],seq:0,lastAck:null,error:''});
let data=initial(), blocked=false, busy=false, latest=null;
try{const raw=localStorage.getItem(KEY);if(raw){data={...initial(),...JSON.parse(raw)};latest=data.lastSnapshot||null;}}catch{blocked=true;}
function save(){try{localStorage.setItem(KEY,JSON.stringify(data));return true;}catch{blocked=true;data.error='Lokálne úložisko nie je dostupné.';return false;}}
function base(v){const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Zadaj HTTPS adresu Workeru bez cesty.');return u.origin;}
function snap(s){const total=Number(s?.total), done=Number(s?.done);if(!Number.isInteger(total)||total<0||total>10000||!Number.isInteger(done)||done<0||done>total)return null;return {total,done,eta:/^([01]\d|2[0-3]):[0-5]\d$/.test(s.eta||'')?s.eta:null};}
function publish(event,s,position=false){
 const x=snap(s);if(blocked||!data.config.enabled||!data.trip||!x||!EVENTS.includes(event))return false;
 if(data.queue.length>=1000){data.error='Front je plný. Najprv obnov pripojenie.';refresh();return false;}
 const now=Date.now();const p={seq:Math.max(now,data.seq+1),tripId:data.trip.id,client:data.trip.client,event,...x,startedAt:data.trip.startedAt,eventAt:Math.max(now,data.trip.startedAt)};
 const row={p,pendingUntil:position?now+12000:0};data.seq=p.seq;data.queue.push(row);
 if(!save())return false;
 latest=JSON.stringify(x);data.lastSnapshot=latest;save();refresh();
 if(position&&navigator.geolocation){navigator.geolocation.getCurrentPosition(g=>{
   if(row.pendingUntil&&Date.now()<=row.pendingUntil&&data.queue.includes(row)){const c=g.coords;if(Number.isFinite(c.latitude)&&Number.isFinite(c.longitude)&&Number.isFinite(c.accuracy)&&c.accuracy>=0&&c.accuracy<=100000)row.p.gps={lat:c.latitude,lon:c.longitude,accuracy:c.accuracy,at:Math.max(p.eventAt,Math.min(Date.now(),Math.round(g.timestamp||Date.now())))};row.pendingUntil=0;save();flush();}
 },()=>{row.pendingUntil=0;save();flush();},{enableHighAccuracy:true,maximumAge:0,timeout:10000});}
 else row.pendingUntil=0;
 void flush();return true;
}
async function flush(){
 if(busy||blocked||!data.config.enabled||!data.config.url||!data.config.token)return;
 busy=true;
 try{
  while(data.queue.length&&data.config.enabled){
   const row=data.queue[0];if(row.pendingUntil>Date.now())break;
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
   try{
    const r=await fetch(data.config.url+'/api/event',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.config.token},body:JSON.stringify(row.p),signal:ctl.signal,cache:'no-store'});
    if(!r.ok)throw Error('Fleet HTTP '+r.status);
    const ack=await r.json();if(ack.ok!==true)throw Error('Neplatné potvrdenie');
    if(data.queue[0]===row)data.queue.shift();data.lastAck=Date.now();data.error=ack.applied===false?'Server už má novší alebo uzavretý stav.':'';if(!save())break;
   }finally{clearTimeout(timer);}
  }
 }catch(e){data.error='Prenos čaká: '+e.message;save();}
 finally{busy=false;refresh();}
}
function start(s){if(blocked||!data.config.enabled||data.trip||!snap(s)||s.total<1||data.queue.length>=1000)return false;data.trip={id:crypto.randomUUID(),client:'OTHER',startedAt:Date.now()};if(!publish('route_started',s)){data.trip=null;save();return false;}return true;}
function update(s){const x=snap(s);if(data.trip&&x&&JSON.stringify(x)!==latest)publish('route_updated',x);}
function stop(s,done){if(data.trip)publish(done?'stop_completed':'stop_reopened',s,done);}
function finish(s,cancel=false){if(!data.trip)return false;if(!publish(cancel?'route_cancelled':'route_finished',s))return false;data.trip=null;latest=null;save();refresh();return true;}
const el=id=>document.getElementById(id);
function refresh(){
 const st=el('fleetStatus');if(!st)return;
 st.textContent=(blocked?'Úložisko nedostupné':data.config.enabled?'Fleet zapnutý':'Fleet vypnutý')+' · '+(data.trip?'Aktívna jazda':'Bez aktívnej jazdy')+' · čaká: '+data.queue.length+(data.lastAck?' · posledné potvrdenie '+new Date(data.lastAck).toLocaleTimeString('sk-SK'):'')+(data.error?' · '+data.error:'');
 el('fleetStart').disabled=blocked||!data.config.enabled||!!data.trip;
 el('fleetFinish').disabled=!data.trip;
}
function show(){
 if(!el('fleetStatus'))return;
 el('fleetEnable').checked=data.config.enabled;el('fleetUrl').value=data.config.url;el('fleetToken').value=data.config.token;refresh();
}
function config(){
 try{
  const enabled=el('fleetEnable').checked,url=el('fleetUrl').value.trim(),token=el('fleetToken').value.trim();
  const next={enabled,url:url?base(url):'',token,client:'OTHER'};
  if(enabled&&(!next.url||token.length<24))throw Error('Vyplň URL Workeru a kuriérsky kľúč (min. 24 znakov).');
  if((data.trip||data.queue.length)&&(next.url!==data.config.url||next.token!==data.config.token))throw Error('Najprv ukonči jazdu a odošli čakajúce udalosti.');
  if(!enabled&&data.config.enabled&&(data.trip||data.queue.length)){if(!confirm('Vypnúť prenos ihneď? Neodoslané údaje sa odstránia a jazda vo Fleete zostane v poslednom prijatom stave.'))return;data.trip=null;data.queue=[];latest=null;}
  data.config=next;data.error='';save();refresh();void flush();
 }catch(e){alert(e.message);}
}
window.RPFleet={start,update,stop,finish,show,config,flush,hasTrip:()=>!!data.trip};
window.addEventListener('online',flush);document.addEventListener('visibilitychange',()=>{if(!document.hidden)flush();});setInterval(flush,15000);
})();
