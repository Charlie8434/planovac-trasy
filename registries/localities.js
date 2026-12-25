/* Compact locality directory, built from the same exact lookup keys as the R2 packs.
 * It selects candidate countries only. It never supplies GPS or guesses a house.
 */
(function(root){
'use strict';
const codes=['SK','CZ','AT','PL'];
const minNames={SK:3000,CZ:9000,AT:4000,PL:10000};
const expected={SK:1746412,CZ:3024881,AT:2529222,PL:8645850};
const norm=(value,cc)=>{let s=String(value??'').toLowerCase();if(cc==='PL'||cc==='AT')s=s.replace(/ł/g,'l').replace(/ß/g,'ss');return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();};
const dirs=new Map();
let loading=null;
function install(cc,data){
 if(!codes.includes(cc)||data?.country!==cc||data.version!==1||data.complete!==true||data.sourceAddressCount!==expected[cc]||!Array.isArray(data.names)||data.names.length<minNames[cc]||data.names.some(n=>typeof n!=='string'||!n||n!==norm(n,cc)))return false;
 const names=new Set(data.names);if(names.size!==data.names.length)return false;
 dirs.set(cc,names);return true;
}
function ready(){
 if(!loading)loading=Promise.all(codes.map(async cc=>{
  if(dirs.has(cc))return;
  try{const r=await fetch('registries/localities/'+cc.toLowerCase()+'.json',{cache:'no-cache',credentials:'same-origin'});if(r.ok)install(cc,await r.json());}catch{}
 })).then(()=>{root.document?.dispatchEvent(new Event('rp-localities-changed'));});
 return loading;
}
function namesFor(text,cc,parse){
 const queries=typeof parse==='function'?parse(text,cc):[];
 const out=new Set(queries.map(q=>norm(q.locality,cc)).filter(Boolean));
 // A street-only address can still carry a city; the localities list never supplies GPS.
 if(!queries.length){
  const parts=String(text||'').split(',').map(p=>p.trim()).filter(Boolean);
  if(parts.length>1){out.add(norm(parts[0],cc));out.add(norm(parts.at(-1),cc));}
  else {const w=String(text||'').trim().split(/\s+/).filter(Boolean);for(let i=1;i<=Math.min(w.length,12);i++){out.add(norm(w.slice(0,i).join(' '),cc));out.add(norm(w.slice(-i).join(' '),cc));}}
 }
 return out;
}
function select(text,enabled,parse=root.RPOnlineRegistry?.parse){
 const known=codes.filter(cc=>dirs.has(cc)&&[...namesFor(text,cc,parse)].some(n=>dirs.get(cc).has(n)));
 const unknown=enabled.filter(cc=>!dirs.has(cc));
 if(!known.length)return {countries:[...enabled],known,unknown};
 // A missing list is not proof of no match. Query that country too.
 return {countries:enabled.filter(cc=>known.includes(cc)||unknown.includes(cc)),known,unknown};
}
root.RPLocalities={ready,select,install,hasName:value=>codes.some(c=>dirs.get(c)?.has(norm(value,c))),get loaded(){return codes.filter(c=>dirs.has(c));},get missing(){return codes.filter(c=>!dirs.has(c));},get counts(){return Object.fromEntries([...dirs].map(([k,v])=>[k,v.size]));}};
})(globalThis);
