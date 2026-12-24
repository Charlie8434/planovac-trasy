/* Fleet local-only event log. A promise resolves only after IndexedDB transaction completion. */
(function(){
'use strict';
const DB_NAME='rp-fleet-local-014';
const status={route_started:'active',route_updated:'active',stop_completed:'active',stop_reopened:'active',route_finished:'finished',route_cancelled:'cancelled'};
const allowed=['courier_id','seq','tripId','client','event','total','done','eta','startedAt','eventAt','gps'];
function clean(p){
 if(!p||Object.keys(p).some(k=>!allowed.includes(k))||!/^[A-Z0-9_-]{1,32}$/.test(p.courier_id)||!Number.isSafeInteger(p.seq)||p.seq<1||!/^[a-zA-Z0-9-]{16,64}$/.test(p.tripId)||!Object.hasOwn(status,p.event)||!['TOPTRANS','PACKETA','OTHER'].includes(p.client)||!Number.isInteger(p.total)||p.total<0||p.total>10000||!Number.isInteger(p.done)||p.done<0||p.done>p.total||!Number.isSafeInteger(p.eventAt)||!Number.isSafeInteger(p.startedAt)||p.eventAt<p.startedAt||(p.eta!==null&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.eta)))throw Error('Neplatná udalosť');
 const g=p.gps;if(g!==undefined&&(p.event!=='stop_completed'||!g||Object.keys(g).some(k=>!['lat','lon','accuracy','at'].includes(k))||!Number.isFinite(g.lat)||Math.abs(g.lat)>90||!Number.isFinite(g.lon)||Math.abs(g.lon)>180||!Number.isFinite(g.accuracy)||g.accuracy<0||g.accuracy>100000||!Number.isSafeInteger(g.at)))throw Error('Neplatná GPS');
 return {id:p.courier_id+':'+p.tripId+':'+p.seq,courier_id:p.courier_id,seq:p.seq,trip_id:p.tripId,client:p.client,status:status[p.event],event:p.event,total:p.total,done:p.done,eta:p.eta,started_at:p.startedAt,event_at:p.eventAt,lat:g?.lat??null,lon:g?.lon??null,accuracy:g?.accuracy??null,gps_at:g?.at??null};
}
function reduce(prev,e){
 if(prev&&prev.trip_id===e.trip_id&&e.seq<=prev.seq)return prev;
 if(prev&&prev.trip_id!==e.trip_id&&e.started_at<prev.started_at)return prev;
 if(prev&&prev.trip_id===e.trip_id&&prev.status!=='active')return prev;
 const same=prev?.trip_id===e.trip_id;
 const result={...e};
 if(same&&e.gps_at===null){for(const k of ['lat','lon','accuracy','gps_at'])result[k]=prev[k];}
 return result;
}
let dbPromise;
function open(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB_NAME,1);
  req.onupgradeneeded=()=>{const db=req.result;db.createObjectStore('events',{keyPath:'id'}).createIndex('journey',['courier_id','trip_id']);db.createObjectStore('states',{keyPath:'courier_id'});db.createObjectStore('meta');};
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();dbPromise=null};resolve(db)};
  req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Lokálna databáza je zablokovaná.'));
 }).catch(e=>{dbPromise=null;throw e;});
 return dbPromise;
}
function writeTx(db,stores){try{return db.transaction(stores,'readwrite',{durability:'strict'})}catch{return db.transaction(stores,'readwrite')}}
function finished(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Lokálne uloženie zlyhalo.'));tx.onerror=()=>{};})}
async function device(){
 const db=await open(),tx=writeTx(db,['meta']),done=finished(tx),store=tx.objectStore('meta'),req=store.get('device');let id;
 req.onsuccess=()=>{id=req.result||crypto.randomUUID();if(!req.result)store.put(id,'device');};await done;return id;
}
async function record(payload){
 const e=clean(payload),db=await open(),tx=writeTx(db,['states','events']),done=finished(tx),events=tx.objectStore('events'),states=tx.objectStore('states');
 const existing=events.get(e.id);
 existing.onsuccess=()=>{
  if(existing.result){if(JSON.stringify(existing.result)!==JSON.stringify(e))tx.abort();return;}
  const old=states.get(e.courier_id);
  old.onsuccess=()=>{events.add(e);const next=reduce(old.result,e);if(next!==old.result)states.put(next);};
 };
 await done;
}
async function current(){
 const db=await open(),tx=db.transaction(['states','events'],'readonly'),done=finished(tx),states=tx.objectStore('states').getAll(),index=tx.objectStore('events').index('journey');let rows=[];
 states.onsuccess=()=>{rows=states.result;for(const row of rows){const q=index.getAll([row.courier_id,row.trip_id]);q.onsuccess=()=>{row.events=q.result.filter(e=>e.event!=='route_updated').sort((a,b)=>a.seq-b.seq);};}};
 await done;return rows;
}
async function backup(){
 const db=await open(),tx=db.transaction(['events'],'readonly'),done=finished(tx),req=tx.objectStore('events').getAll();await done;
 return {format:'rp-fleet-events-v1',events:req.result.map(e=>({courier_id:e.courier_id,seq:e.seq,tripId:e.trip_id,client:e.client,event:e.event,total:e.total,done:e.done,eta:e.eta,startedAt:e.started_at,eventAt:e.event_at,...(e.gps_at!==null?{gps:{lat:e.lat,lon:e.lon,accuracy:e.accuracy,at:e.gps_at}}:{})}))};
}
async function restore(data){
 if(data?.format!=='rp-fleet-events-v1'||!Array.isArray(data.events)||data.events.length>100000)throw Error('Neplatná záloha.');
 const events=data.events.map(clean),db=await open(),tx=writeTx(db,['states','events']),done=finished(tx),store=tx.objectStore('events'),states=tx.objectStore('states');
 // All writes are atomic. Rebuild relevant states in chronological order.
 const sorted=events.sort((a,b)=>a.started_at-b.started_at||a.seq-b.seq);
 function next(i){if(i>=sorted.length)return;const e=sorted[i],existing=store.get(e.id);
 existing.onsuccess=()=>{if(existing.result){if(JSON.stringify(existing.result)!==JSON.stringify(e)){tx.abort();return;}next(i+1);return;}
 const old=states.get(e.courier_id);old.onsuccess=()=>{store.add(e);const state=reduce(old.result,e);if(state!==old.result)states.put(state);next(i+1);};};}
 next(0);await done;
}
window.RPFleetStore={device,record,current,clean,reduce,backup,restore};
})();
