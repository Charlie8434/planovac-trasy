/* RoutePilot Packeta Z-BOX GPS lookup 1.0.2 */
(function(root){'use strict';
const API_URL='https://planovac-geocoder.karol-cibulka.workers.dev/packeta/zbox', CACHE_KEY='planner_packeta_zbox_registry_v1', TTL=21600000;
let registry=null,loaded=0,inflight=null;
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\bz\s*[-–—]?\s*box\b/g,'zbox').replace(/[–—−]/g,'-').replace(/[^a-z0-9/ -]/g,' ').replace(/\s+/g,' ').trim();
const key=v=>norm(v).replace(/\s*([/-])\s*/g,'$1');
const addressKey=v=>key(v).replace(/\b(?:ulica|ul)\b/g,' ').replace(/\s+/g,' ').trim();
const valid=b=>b.latitude!=null&&b.longitude!=null&&Number(b.latitude)>=47&&Number(b.latitude)<=50&&Number(b.longitude)>=16&&Number(b.longitude)<=23;
async function loadRegistry(force){const now=Date.now();if(!force&&registry&&now-loaded<TTL)return registry;if(inflight)return inflight;if(!force)try{const c=JSON.parse(sessionStorage.getItem(CACHE_KEY));if(c&&now-c.savedAt<TTL&&Array.isArray(c.data.boxes)){registry=c.data;loaded=c.savedAt;return registry}}catch(e){}inflight=(async()=>{const r=await fetch(API_URL,{mode:'cors',cache:force?'reload':'default',headers:{Accept:'application/json'}});if(!r.ok)throw Error('Packeta register HTTP '+r.status);const d=await r.json();if(!Array.isArray(d.boxes))throw Error('Packeta API: chýba pole boxes');registry=d;loaded=Date.now();try{sessionStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:loaded,data:d}))}catch(e){}return d})();try{return await inflight}finally{inflight=null}}
function match(stop,data){const name=key(stop.name),address=addressKey(stop.address),boxes=data.boxes.filter(valid);const aliases=b=>[key(b.name),key(b.labelName)];const city=b=>key(b.city);const street=b=>addressKey(b.street);const addressKeys=b=>[city(b)+' '+street(b),street(b)+' '+city(b),city(b)+' '+street(b)+' '+key(b.zip),street(b)+' '+city(b)+' '+key(b.zip)];const exactAddress=b=>addressKeys(b).includes(address);const named=boxes.filter(b=>aliases(b).includes(name));let candidates=named;
// Exact official name is sufficient unless the address identifies another box.
const byAddress=boxes.filter(exactAddress);if(named.length===1&&byAddress.length&&!byAddress.includes(named[0]))return {status:'ambiguous',reason:'Názov a adresa označujú rozdielne Z-BOXy.',candidates:[...named,...byAddress]};
if(!candidates.length){candidates=boxes.filter(b=>{const prefix='zbox '+city(b);if(name!==prefix&&!name.startsWith(prefix+' '))return false;const tail=name.slice(prefix.length).trim();return tail&&aliases(b).some(a=>a===prefix+' '+tail||a.endsWith(' '+tail))&&(!byAddress.length||byAddress.includes(b));});}
if(!candidates.length)candidates=byAddress.filter(b=>{const prefix='zbox '+city(b);return name===prefix||name.startsWith(prefix+' ')||name==='zbox'||!name.startsWith('zbox ')});
if(candidates.length!==1)return {status:candidates.length?'ambiguous':'notFound',reason:candidates.length?'Viac možných Z-BOXov.':'Z-BOX sa nepodarilo jednoznačne identifikovať.',candidates};const b=candidates[0];return {status:'matched',box:{id:String(b.id),name:b.name,labelName:b.labelName,city:b.city,street:b.street,zip:b.zip},gps:{lat:Number(b.latitude),lon:Number(b.longitude)},source:'Packeta Z-BOX register'};}

// Strict OCR-only identity: two fields must agree, no distance/fuzzy fallback.
const stripShop=s=>String(s||'').replace(/\s*\([^)]*\)\s*$/,'').trim();
const addrOf=b=>String(b.city||'')+', '+String(b.street||'');
const aliasesOf=b=>[key(b.name),key(b.labelName)].filter(Boolean);
const addrOfName=n=>addressKey(stripShop(n).replace(/^\s*(?:packeta\s+)?z\s*[-–—]?\s*box\s*/i,''));
function editOne(a,b){
 if(a===b||Math.abs(a.length-b.length)>1)return false;
 let i=0,j=0,d=0;
 while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++d>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++;}}
 return d+(i<a.length||j<b.length?1:0)===1;
}
function matchOCR(stop,data){
 const name=key(stop.name),address=addressKey(stop.address);
 if(!name.startsWith('zbox ')||!address)return {status:'notFound',reason:'Chýba úplný názov alebo adresa.'};
 const boxes=data.boxes.filter(b=>b&&b.id!=null);
 const named=boxes.filter(b=>aliasesOf(b).includes(name));
 const byAddress=boxes.filter(b=>addressKey(addrOf(b))===address);
 // Preserve parenthetical shop information; it can distinguish co-located boxes.
 const hasShop=/\([^)]*\)/.test(stop.name);
 const implied=addrOfName(stop.name);
 let candidates=byAddress.filter(b=>named.includes(b)||(!hasShop&&implied===address));
 if(hasShop)candidates=byAddress.filter(b=>named.includes(b));
 if(named.length&&byAddress.length&&!named.some(b=>byAddress.includes(b)))return {status:'ambiguous',reason:'Názov a adresa označujú rozdielne boxy.',candidates:[...named,...byAddress]};
 if(named.length&&!byAddress.length)return {status:'ambiguous',reason:'Názov existuje, ale adresa nesúhlasí.',candidates:named};
 if(!hasShop&&byAddress.length>1&&implied===address)candidates=byAddress;
 if(candidates.length!==1)return {status:candidates.length?'ambiguous':'notFound',reason:candidates.length?'Viac boxov na rovnakej adrese.':'Bez jednoznačnej zhody názvu a adresy.',candidates};
 const b=candidates[0];
 if(!valid(b))return {status:'unavailable',reason:'Box nemá použiteľné GPS.'};
 const near=boxes.some(x=>String(x.id)!==String(b.id)&&(editOne(key(b.name),key(x.name))||editOne(address,addressKey(addrOf(x)))));
 return {status:'matched',box:{id:String(b.id),name:b.name,labelName:b.labelName,city:b.city,street:b.street,zip:b.zip},gps:{lat:Number(b.latitude),lon:Number(b.longitude)},source:'Packeta Z-BOX register',near};
}
async function lookupOCR(stop){return matchOCR(stop,await loadRegistry(false))}
async function lookup(stop,options={}){return match(stop,await loadRegistry(!!options.forceRefresh))}
function navigationUrl(p){return p&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lon))?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(p.lat+','+p.lon)+'&travelmode=driving':null}
root.PacketaZboxLookup={version:'1.1.0',loadRegistry,lookup,match,lookupOCR,matchOCR,navigationUrl,clearCache(){registry=null;loaded=0;try{sessionStorage.removeItem(CACHE_KEY)}catch(e){}}};if(typeof module!=='undefined')module.exports=root.PacketaZboxLookup;
})(typeof window!=='undefined'?window:globalThis);
