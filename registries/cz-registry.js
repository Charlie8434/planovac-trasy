/* RÚIAN Czech registry, separate from the existing Slovak database. */
(function(root){
'use strict';
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const n=v=>String(v??'').replace(/\s/g,'').toUpperCase();
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const complete=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onerror=t.onabort=()=>reject(t.error||Error('IndexedDB'))});
const VERSION='2026-11-30', URL='/OCR/registries/address_registry_cz.json.gz';
let dbPromise, installing;
function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open('routepilot_address_cz_v3',1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('groups',{autoIncrement:true}).createIndex('locality','localities',{multiEntry:true});d.createObjectStore('meta')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>{dbPromise=null;reject(r.error)}})}
async function status(){const d=await db();return (await request(d.transaction('meta').objectStore('meta').get('current')))||{ready:false};}
async function* groups(stream,headerCallback){
 const reader=stream.pipeThrough(new TextDecoderStream()).getReader();let header='',started=false,ended=false,depth=0,quoted=false,escape=false,buf='',tail='';
 try{while(true){const {value,done}=await reader.read();if(done)break;let chunk=value;
 if(!started){header+=chunk;const m=/"groups"\s*:\s*\[/.exec(header);if(!m){if(header.length>65536)throw Error('Missing groups');continue;}const h=JSON.parse(header.slice(0,m.index)+'"groups":[]}');if(h.schemaVersion!==3||h.country!=='CZ'||h.sourceFile!=='20261130_OB_ADR_csv.zip'||h.count!==3024881||h.geoCount!==3023987)throw Error('Invalid CZ dataset');headerCallback(h);chunk=header.slice(m.index+m[0].length);header='';started=true;}
 for(const c of chunk){if(ended){tail+=c;if(tail.length>1024)throw Error('Invalid ending');continue;}if(!depth){if(c===']'){ended=true;continue;}if(/[\s,]/.test(c))continue;if(c!=='[')throw Error('Invalid group');depth=1;buf='[';continue;}buf+=c;if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='[')depth++;else if(c===']'&&!--depth){yield JSON.parse(buf);buf='';}}}
 if(!started||!ended||depth||tail.trim()!=='}')throw Error('Incomplete CZ registry');
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function coords(r){if(r[2]===''||r[3]==='')return null;const lon=Number(r[2]),lat=Number(r[3]);return lon>11.9&&lon<19&&lat>48.4&&lat<51.2?{lon,lat}:null;}
function group(g){const [municipalityCode,municipality,districtCode,district,pragueDistrict,partCode,part,streetCode,street,zip,rows]=g;return {municipalityCode,municipality,districtCode,district,pragueDistrict,partCode,part,streetCode,street,zip,rows,localities:[...new Set([municipality,district,pragueDistrict,part].map(norm).filter(Boolean))]};}
async function install({force=false,onProgress=()=>{}}={}){
 if(installing)return installing;
 installing=(async()=>{const old=await status();if(old.ready&&old.version===VERSION&&!force)return old;
 const response=await fetch(URL,{cache:'no-cache'});if(!response.ok||!response.body)throw Error('CZ HTTP '+response.status);if(!root.DecompressionStream)throw Error('GZIP unsupported');
 const d=await db();let tx=d.transaction(['groups','meta'],'readwrite'),done=complete(tx);tx.objectStore('groups').clear();tx.objectStore('meta').delete('current');await done;
 let batch=[],count=0,geoCount=0,header;
 async function flush(){if(!batch.length)return;const t=d.transaction('groups','readwrite'),p=complete(t),s=t.objectStore('groups');for(const g of batch)s.add(g);await p;batch=[];onProgress({count,total:header.count,percent:Math.floor(count/header.count*100)});}
 for await(const g of groups(response.body.pipeThrough(new DecompressionStream('gzip')),h=>header=h)){if(g.length!==11||!Array.isArray(g[10]))throw Error('Invalid group structure');for(const r of g[10]){if(!Array.isArray(r)||r.length!==6)throw Error('Invalid row');count++;if(coords(r))geoCount++;}batch.push(group(g));if(batch.length>=100)await flush();}
 await flush();if(count!==header.count||geoCount!==header.geoCount)throw Error('CZ count mismatch');
 const meta={ready:true,version:VERSION,count,geoCount};tx=d.transaction('meta','readwrite');done=complete(tx);tx.objectStore('meta').put(meta,'current');await done;return meta;
 })();try{return await installing}finally{installing=null}
}
function match(g,q){const l=norm(q.locality),s=norm(q.street);if(!g.localities.includes(l))return [];if(q.zip&&q.zip!==g.zip)return [];
 if(g.street?s!==norm(g.street):s&&!g.localities.includes(s))return [];
 const h=n(q.houseNo),o=n(q.orientationNo);if(!h&&!o)return [];
 return g.rows.filter(r=>(!h||n(r[0])===h)&&(!o||n(r[1])===o)&&(!q.type||q.type===r[4])).map(r=>({id:r[5],municipality:g.municipality,part:g.part,street:g.street,zip:g.zip,houseNo:r[0],orientationNo:r[1],type:r[4],point:coords(r)}));
}
function queries(address){
 let t=String(address||'').trim(),zip='';t=t.replace(/(?:^|\s|,)(\d{3}\s?\d{2})(?=\s|,|$)/g,(m,z,offset)=>{if(!zip&& (offset===0||/\s/.test(z)||/[,]/.test(m))){zip=z.replace(/\s/g,'');return ' ';}return m;});
 const out=[];function add(locality,rest){
 locality=locality.trim();rest=rest.trim();const m=rest.match(/(?:^|\s|,)(?:(č\.?\s*(?:ev|p)\.?|(?:ev|popisné|evidenční)\s*č\.?)\s*)?(\d+[a-z]?)(?:\s*\/\s*(\d+[a-z]?))?$/i);
 if(!locality||!m)return;const street=rest.slice(0,m.index).trim().replace(/,$/,'').trim(),type=m[1]?(norm(m[1]).includes('ev')?'č.ev.':'č.p.'):'';
 const base={locality,street,zip,type};if(m[3]){if(/^\d+$/.test(m[2]))out.push({...base,houseNo:m[2],orientationNo:m[3]});}else{if(/^\d+$/.test(m[2]))out.push({...base,houseNo:m[2]});if(!type)out.push({...base,orientationNo:m[2]});}
 }
 const parts=t.split(',').map(s=>s.trim()).filter(Boolean);if(parts.length>1){add(parts[0],parts.slice(1).join(' '));add(parts.at(-1),parts.slice(0,-1).join(' '));}
 const words=t.replace(/,/g,' ').trim().split(/\s+/);for(let i=1;i<words.length;i++){add(words.slice(0,i).join(' '),words.slice(i).join(' '));add(words.slice(i).join(' '),words.slice(0,i).join(' '));}
 return out;
}
async function lookup(address){if(!(await status()).ready)return {status:'notReady',matches:[]};let qs=queries(address),d=await db(),found=[];for(const q of qs){const idx=d.transaction('groups').objectStore('groups').index('locality');await new Promise((resolve,reject)=>{const r=idx.openCursor(IDBKeyRange.only(norm(q.locality)));r.onerror=()=>reject(r.error);r.onsuccess=()=>{const c=r.result;if(!c)return resolve();found.push(...match(c.value,q));c.continue();}});}
 const matches=[...new Map(found.map(x=>[x.id,x])).values()];return {status:matches.length===1?'exact':matches.length?'ambiguous':'notFound',matches};}
root.RPCzRegistry={status,install,lookup};if(typeof module!=='undefined')module.exports={queries,match,coords,group,groups};
})(globalThis);
