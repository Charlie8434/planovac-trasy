/* Plánovač trás – Packeta Z-BOX GPS lookup | version 1.0.0
 * Načítava verejný register cez existujúci Cloudflare Worker.
 * Automaticky priradí GPS iba pri jednoznačnej zhode mesta, ulice a čísla.
 * API kľúč sa v tomto súbore nenachádza.
 */
(function(root){
 'use strict';
 const API_URL='https://planovac-geocoder.karol-cibulka.workers.dev/packeta/zbox';
 const CACHE_KEY='planner_packeta_zbox_registry_v1';
 const CACHE_TTL=6*60*60*1000;
 let memoryRegistry=null, memoryLoadedAt=0, inflight=null;

 function norm(value){
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
   .toLocaleLowerCase('sk').replace(/[„“"'`´]/g,' ')
   .replace(/[–—−]/g,'-').replace(/[^a-z0-9/ -]/g,' ')
   .replace(/\s+/g,' ').trim();
 }
 function houseParts(value){
  const s=norm(value).replace(/\s+/g,' ').trim();
  const m=s.match(/(?:^|\s)(\d{1,5})(?:\s*\/\s*(\d{1,5}[a-z]?))?\s*([a-z])?\s*$/i);
  if(!m)return null;
  return {main:m[1],orientation:(m[2]||'').toLowerCase(),suffix:(m[3]||'').toLowerCase()};
 }
 function splitStreetHouse(value){
  const raw=String(value||'').trim();
  const h=houseParts(raw);
  if(!h)return null;
  const houseText=(h.main+(h.orientation?'/'+h.orientation:'')+h.suffix).toLowerCase();
  const re=new RegExp('\\s*'+h.main.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+
   (h.orientation?'\\s*\\/\\s*'+h.orientation.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'):'')+
   '\\s*'+(h.suffix||'')+'\\s*$','i');
  const street=norm(raw.replace(re,''));
  return street?{street,house:houseText}:null;
 }
 function parseInputAddress(address){
  const parts=String(address||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(parts.length<2)return null;
  let streetPart=-1,parsed=null;
  for(let i=0;i<parts.length;i++){
   const p=splitStreetHouse(parts[i]);
   if(p){streetPart=i;parsed=p;break;}
  }
  if(streetPart<0)return null;
  const cityParts=parts.filter((_,i)=>i!==streetPart)
   .filter(x=>!/^\d{3}\s?\d{2}$/.test(x));
  if(!cityParts.length)return null;
  // City is usually the part immediately beside the street; for multi-part addresses
  // prefer the shortest locality component, not a country/postcode token.
  const city=norm(cityParts[cityParts.length-1]);
  if(!city)return null;
  return {city,street:parsed.street,house:parsed.house};
 }
 function recordAddress(box){
  const street=splitStreetHouse(box&&box.street);
  return {
   city:norm(box&&box.city),
   street:street&&street.street,
   house:street&&street.house
  };
 }
 function validCoordinates(box){
  const lat=Number(box&&box.latitude),lon=Number(box&&box.longitude);
  return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=47&&lat<=50&&lon>=16&&lon<=23
   ?{lat,lon}:null;
 }
 async function loadRegistry(force){
  const now=Date.now();
  if(!force&&memoryRegistry&&now-memoryLoadedAt<CACHE_TTL)return memoryRegistry;
  if(inflight&&!force)return inflight;
  if(!force){
   try{
    const cached=JSON.parse(sessionStorage.getItem(CACHE_KEY)||'null');
    if(cached&&cached.savedAt&&now-cached.savedAt<CACHE_TTL&&cached.data&&Array.isArray(cached.data.boxes)){
     memoryRegistry=cached.data;memoryLoadedAt=cached.savedAt;return memoryRegistry;
    }
   }catch(e){}
  }
  inflight=(async()=>{
   const response=await fetch(API_URL,{method:'GET',mode:'cors',cache:force?'reload':'default',headers:{'Accept':'application/json'}});
   if(!response.ok)throw new Error('Packeta register HTTP '+response.status);
   const data=await response.json();
   if(!data||!Array.isArray(data.boxes))throw new Error('Odpoveď Packeta API nemá pole boxes.');
   memoryRegistry=data;memoryLoadedAt=Date.now();
   try{sessionStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:memoryLoadedAt,data}));}catch(e){}
   return data;
  })();
  try{return await inflight;}finally{inflight=null;}
 }
 function nameScore(input,box){
  const a=norm(input),b=norm(box&&box.name),c=norm(box&&box.labelName);
  if(!a)return 0;
  if(a===b||a===c)return 100;
  const tokens=a.split(' ').filter(x=>x.length>2&&!['z','box','zbox'].includes(x));
  if(!tokens.length)return 0;
  const target=(b+' '+c).trim();
  const hits=tokens.filter(t=>target.includes(t)).length;
  return hits/tokens.length;
 }
 async function lookup(stop,options){
  options=options||{};
  const name=String(stop&&stop.name||'').trim();
  const address=String(stop&&stop.address||'').trim();
  const input=parseInputAddress(address);
  if(!input)return {status:'needsReview',reason:'Adresa neobsahuje jednoznačne oddelené mesto, ulicu a číslo.',candidates:[]};
  const data=await loadRegistry(!!options.forceRefresh);
  const candidates=(data.boxes||[]).filter(box=>{
   const a=recordAddress(box);
   return a.city===input.city&&a.street===input.street&&a.house===input.house&&validCoordinates(box);
  });
  if(!candidates.length)return {status:'notFound',reason:'V registri sa nenašla presná zhoda mesta, ulice a čísla.',candidates:[]};
  let selected=null;
  if(candidates.length===1)selected=candidates[0];
  else{
   const ranked=candidates.map(box=>({box,score:nameScore(name,box)})).sort((a,b)=>b.score-a.score);
   if(ranked.length&&ranked[0].score>=0.999&&(ranked.length===1||ranked[0].score>ranked[1].score))selected=ranked[0].box;
  }
  if(!selected){
   return {status:'ambiguous',reason:'Na rovnakej adrese je viac Z-BOXov a názov neurčuje jedinú zhodu.',
    candidates:candidates.map(box=>({id:String(box.id),name:box.name,labelName:box.labelName,latitude:Number(box.latitude),longitude:Number(box.longitude)}))};
  }
  const gps=validCoordinates(selected);
  return {status:'matched',box:{id:String(selected.id),name:String(selected.name||''),labelName:String(selected.labelName||''),
   city:String(selected.city||''),street:String(selected.street||''),zip:String(selected.zip||'')},
   gps:{lat:gps.lat,lon:gps.lon},source:'Packeta Z-BOX register'};
 }
 function navigationUrl(point){
  if(!point||!Number.isFinite(Number(point.lat))||!Number.isFinite(Number(point.lon)))return null;
  const coords=Number(point.lat)+','+Number(point.lon);
  return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(coords)+'&travelmode=driving';
 }
 root.PacketaZboxLookup={
  version:'1.0.0',loadRegistry,lookup,navigationUrl,
  clearCache:function(){memoryRegistry=null;memoryLoadedAt=0;inflight=null;try{sessionStorage.removeItem(CACHE_KEY);}catch(e){}}
 };
 if(typeof module!=='undefined'&&module.exports)module.exports=root.PacketaZboxLookup;
})(typeof window!=='undefined'?window:globalThis);
