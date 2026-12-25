/* RoutePilot DEV online address lookup. Only structured address data leaves the device. */
(function(root){
'use strict';
const countries=['SK','CZ','AT','PL'];
const scope=()=> 'pilot';
const cacheName=()=> 'rp.production.registry.exact.v1.'+scope();
// Remove the previously used shared test credential from this tab.
try{sessionStorage.removeItem('rp.production.registry.test-key.pilot');}catch{}
let status='idle',lastHTTP=0;
const recent=new Map();
function signal(value,http=0){status=value;lastHTTP=http;root.document?.dispatchEvent(new Event('rp-registry-status'));}
function unavailable(){return {status:'unavailable',matches:[]};}
async function connect(){
 if(root.RPGatewaySession.ready()){signal('connected',200);return true;}
 signal('connecting');
 try{await root.RPGatewaySession.connect();signal('connected',200);return true;}
 catch(e){signal(e.status||'unavailable',e.http||0);return false;}
}
const norm=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
const bounds={SK:[15,25,47,50],CZ:[11.9,19,48.4,51.2],AT:[9,18.5,46,49.2],PL:[13.8,24.4,48.8,55.1]};
const validPoint=(p,c)=>{const b=bounds[c];return !!(b&&p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lon>b[0]&&p.lon<b[1]&&p.lat>b[2]&&p.lat<b[3]);};
function parse(address,country){
 if(!countries.includes(country))return [];
 let t=String(address||'').trim(),zip='';
 if(country==='PL')t=t.replace(/(?:^|[\s,])(\d{2}-\d{3})(?=[\s,]|$)/,(_,z)=>{zip=z;return ' '});
 else {
  const pattern=country==='AT'?'\\d{4}':'\\d{3}\\s?\\d{2}';
  // A stand-alone trailing postal code is only safe to strip if a street/house
  // number is already present before that comma. A 4/5-digit house number is valid.
  const tail=t.match(new RegExp(',\\s*('+pattern+')\\s*$'));
  if(tail&&/\d[\p{L}]?\s*$/u.test(t.slice(0,tail.index))){zip=tail[1].replace(/\s/g,'');t=t.slice(0,tail.index);}
  if(!zip)t=t.replace(new RegExp('(^|,)\\s*('+pattern+')(?=\\s+\\p{L})','u'),(_,sep,z)=>{zip=z.replace(/\s/g,'');return sep+' ';});
  if(!zip&&country!=='AT')t=t.replace(/(?:^|\s)(\d{3}\s\d{2})(?=\s+\p{L})/u,(_,z)=>{zip=z.replace(/\s/g,'');return ' ';});
 }
 // Separate locality and number-bearing street. No fuzzy guesses or dropped suffixes.
 const parts=t.split(',').map(p=>p.trim()).filter(Boolean);
 const result=[];
 function add(locality,rest){
  locality=locality.trim();rest=rest.trim();
  if(!locality||!rest||locality.length>120||rest.length>180||!/[\p{L}]/u.test(locality))return;
  const modern=country==='AT'||country==='PL';
  const m=modern?rest.match(/(?:^|\s)(\d+[\p{L}]?(?:\s*[-/]\s*\d+[\p{L}]?)*(?:\s+[A-Za-z])?)$/u):rest.match(/(?:^|\s)(?:(č\.?\s*(?:ev|p)\.?|(?:ev|popisné|evidenční)\s*č\.?)\s*)?(\d+[a-z]?)(?:\s*\/\s*(\d+[a-z]?))?$/i);
  if(!m)return;
  let street=rest.slice(0,m.index).trim().replace(/,$/,'').trim();
  if(country==='PL')street=street.replace(/^(?:ul|al)\.\s*/i,'');
  if(street.length>120)return;
  const base={country,locality,street,...(zip?{zip}:{})};
  if(modern){result.push({...base,houseNo:m[1].replace(/\s+/g,'')});return;}
  const type=country==='CZ'&&m[1]?(m[1].toLowerCase().includes('ev')?'č.ev.':'č.p.'):'';
  if(m[3])result.push({...base,houseNo:m[2],orientationNo:m[3],...(type?{type}:{})});
  else {if(!type||/^\d+$/.test(m[2]))result.push({...base,houseNo:m[2],...(type?{type}:{})});if(!type)result.push({...base,orientationNo:m[2]});}
 }
 if(parts.length>1){
  add(parts[0],parts.slice(1).join(' '));add(parts.at(-1),parts.slice(0,-1).join(' '));
  // Locality, street, house number; and street, number, locality.
 }else{
  const w=t.split(/\s+/).filter(Boolean);
  if(w.length>24)return [];
  for(let i=1;i<w.length;i++){add(w.slice(0,i).join(' '),w.slice(i).join(' '));add(w.slice(i).join(' '),w.slice(0,i).join(' '));}
 }
 return [...new Map(result.map(q=>[JSON.stringify(q),q])).values()];
}
let queue=[],timer=null,running=false;
const outstanding=new Map();
async function request(queries){
 try{
  if(!root.RPGatewaySession.ready()&&!await connect())return queries.map(unavailable);
  const data=await root.RPGatewaySession.lookup(queries);
  if(!Array.isArray(data.results)||data.results.length!==queries.length||data.results.some(x=>!x||!['exact','ambiguous','notFound','review','incomplete'].includes(x.status)||!Array.isArray(x.matches)))throw Error('Invalid response');
  signal('connected',200);return data.results;
 }catch(e){signal(e.status||'unavailable',e.http||0);return queries.map(unavailable);}
}
function schedule(){if(!running&&!timer)timer=setTimeout(flush,8);}
async function flush(){
 timer=null;if(running)return;running=true;
 try{
  while(queue.length){
   const group=queue.splice(0,8),results=await request(group.map(x=>x.query));
   group.forEach((x,i)=>{outstanding.delete(x.id);x.resolve(results[i]);});
   if(results.some(r=>r.status==='unavailable')){
    const rest=queue;queue=[];rest.forEach(x=>{outstanding.delete(x.id);x.resolve(unavailable());});
   }
  }
 }finally{running=false;if(queue.length)schedule();}
}
function enqueue(query){
 const id=scope()+'|'+JSON.stringify(query);
 if(outstanding.has(id))return outstanding.get(id);
 const p=new Promise(resolve=>{queue.push({query,resolve,id});schedule()});outstanding.set(id,p);return p;
}
function readCache(){try{return JSON.parse(localStorage.getItem(cacheName())||'{}')||{}}catch{return {}}}
function writeCache(k,x){
 try{const c=readCache();c[k]={at:Date.now(),result:x};
 const entries=Object.entries(c).filter(([,v])=>Date.now()-v.at<30*86400000).sort((a,b)=>b[1].at-a[1].at).slice(0,500);
 localStorage.setItem(cacheName(),JSON.stringify(Object.fromEntries(entries)));}catch{}
}
function matchKey(x){return x.id!=null?String(x.regionCode||'')+'|'+x.id:JSON.stringify([x.municipality,x.part,x.street,x.zip,x.district,x.houseNo,x.orientationNo,x.point]);}
const active=new Map();
async function lookup(address,country){
 const k=country+'|'+norm(address),sc=scope();
 const cached=readCache()[k];
 if(cached&&Date.now()-cached.at<30*86400000&&cached.result?.status==='exact'&&validPoint(cached.result.point,country))return cached.result;
 const queries=parse(address,country);
 if(!queries.length)return {status:'incomplete',matches:[]};
 const id=sc+'|'+k;
 const prev=recent.get(id);if(prev&&Date.now()-prev.at<60000)return prev.result;
 if(active.has(id))return active.get(id);
 const p=(async()=>{
  const results=await Promise.all(queries.map(q=>enqueue(q)));
  if(results.some(r=>r.status==='unavailable'))return {status:'unavailable',matches:[]};
  const matches=[...new Map(results.flatMap(r=>r.matches).map(x=>[matchKey(x),x])).values()];
  if(matches.length>1||results.some(r=>r.status==='ambiguous'))return {status:'ambiguous',matches};
  if(results.some(r=>r.status==='review'))return {status:'review',matches};
  if(!matches.length)return {status:results.every(r=>r.status==='incomplete')?'incomplete':'notFound',matches};
  const x=matches[0];
  if(!validPoint(x.point,country)||!results.some(r=>r.status==='exact'&&validPoint(r.point,country)))return {status:'review',matches};
  const found={status:'exact',matches,point:x.point};
  if(scope()===sc)writeCache(k,found);
  return found;
 })();
 active.set(id,p);try{const result=await p;if(result.status!=='unavailable'){recent.set(id,{at:Date.now(),result});if(recent.size>500)recent.delete(recent.keys().next().value);}return result;}finally{active.delete(id);}
}
// A second pass checks only existing streetless address records. It never
// uses their coordinates, and it does not pretend to search every street.
async function countryEvidence(address,country){
 const queries=[...new Map(parse(address,country).filter(q=>q.street&&q.houseNo).map(q=>{
  const bare={...q,street:''};return [JSON.stringify(bare),bare];
 })).values()];
 if(!queries.length||queries.length>4)return {status:'incomplete'};
 const results=await Promise.all(queries.map(q=>enqueue(q)));
 if(results.some(r=>r.status==='unavailable'))return {status:'unavailable'};
 if(results.some(r=>['exact','ambiguous','review'].includes(r.status)&&r.matches.length))return {status:'match'};
 return {status:results.every(r=>r.status==='incomplete')?'incomplete':'notFound'};
}
async function test(){
 root.RPGatewaySession.retry();
 const r=await enqueue({country:'SK',locality:'Banská Bystrica',street:'Alexandra Matušku',houseNo:'4012',orientationNo:'18',zip:'97401'});
 return r.status==='exact'&&validPoint(r.point,'SK');
}
function clearCache(){recent.clear();try{localStorage.removeItem(cacheName())}catch{}}
root.RPOnlineRegistry={parse,lookup,countryEvidence,test,connect,clearCache,get status(){return status},get http(){return lastHTTP}};
})(globalThis);
