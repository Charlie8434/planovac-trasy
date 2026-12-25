/* Automatic country selection is independent of language and account. */
(function(root){
'use strict';
const names={SK:'Slovensko',CZ:'Česko',AT:'Rakúsko',PL:'Poľsko'};
const native={SK:'Slovensko',CZ:'Česko',AT:'Österreich',PL:'Polska'};
const codes=Object.keys(names);
const aliases={SK:/^(SK|Slovensko|Slovakia|Slovak Republic)$/i,CZ:/^(CZ|Česko|Cesko|Česká republika|Ceska republika|Czech Republic|Czechia)$/i,AT:/^(AT|Rakúsko|Rakusko|Austria|Österreich|Oesterreich)$/i,PL:/^(PL|Poľsko|Polsko|Poland|Polska)$/i};
const suffix=/(?:,\s*|\s+)(Slovensko|Slovakia|Slovak Republic|Česko|Cesko|Česká republika|Ceska republika|Czech Republic|Czechia|Rakúsko|Rakusko|Austria|Österreich|Oesterreich|Poľsko|Polsko|Poland|Polska)\s*$/i;
function address(input){const original=String(input||'').trim();const m=original.match(/,\s*(SK|CZ|AT|PL)\s*$/i)||original.match(suffix);const country=m?codes.find(c=>aliases[c].test(m[1])):null;return {text:m?original.slice(0,m.index).trim():original,country,explicit:!!m,enabled:true};}
function enabledCodes(){return [...codes];}
function candidates(input,override=''){
 const a=address(input),enabled=enabledCodes();
 if(override&&(!enabled.includes(override)||a.explicit&&a.country!==override))return [];
 if(a.explicit)return a.enabled?[a.country]:[];
 return override?[override]:(root.RPLocalities?.select(a.text,enabled)?.countries||enabled);
}
function qualify(input,known=''){
 const a=address(input),list=candidates(input,known);
 return [a.text,list.length===1?native[list[0]]:''].filter(Boolean).join(', ');
}
// A point is selectable only after all permitted countries have answered.
// Absence of a number is not an authoritative notFound.
async function resolve(input,lookup,override=''){
 if(root.RPLocalities)await root.RPLocalities.ready();
 const a=address(input),list=candidates(input,override);
 if(!list.length)return {registryUnavailable:true,registryCountryDisabled:true,candidateCountries:[]};
 const results=await Promise.all(list.map(async cc=>{
  try{return {cc,result:await lookup(a.text,cc)||{registryUnavailable:true}};}
  catch{return {cc,result:{registryUnavailable:true}};}
 }));
 const hits=results.filter(({result:r})=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&r.approx===false);
 const uncertain=results.filter(({result:r})=>r.registryAmbiguous||r.registryReview||r.registryNoGPS);
 const unavailable=results.filter(({result:r})=>!['registryNotFound','registryIncomplete','registryAmbiguous','registryReview','registryNoGPS'].some(k=>r[k])&&!(Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&r.approx===false));
 const meta={candidateCountries:list,countryResults:results.map(({cc,result:r})=>({country:cc,status:Number.isFinite(r.lat)&&Number.isFinite(r.lon)?'exact':r.registryAmbiguous?'ambiguous':r.registryReview||r.registryNoGPS?'review':r.registryNotFound?'notFound':r.registryIncomplete?'incomplete':'unavailable'}))};
 if(hits.length+uncertain.length>1||uncertain.some(x=>x.result.registryAmbiguous))return {...meta,registryAmbiguous:true};
 if(uncertain.length)return {...meta,registryReview:true,registryNoGPS:true};
 if(unavailable.length)return {...meta,registryUnavailable:true};
 if(hits.length===1)return {...hits[0].result,...meta,registryCountry:hits[0].cc};
 if(results.every(({result:r})=>r.registryNotFound))return {...meta,registryNotFound:true};
 return {...meta,registryIncomplete:true};
}
// Legacy saved country preferences are deliberately ignored (all four are supported).
root.RPCountries={address,qualify,candidates,enabledCodes,resolve,names};
})(globalThis);
