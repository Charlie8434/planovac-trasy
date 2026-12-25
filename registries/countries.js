/* Automatic country selection is independent of language and account. */
(function(root){
'use strict';
const DATA={"SK":["Slovensko","Slovensko","Slovakia","Slovak Republic"],"CZ":["Česko","Česko","Czechia","Czech Republic","Česká republika","Cesko"],"AT":["Rakúsko","Österreich","Austria","Oesterreich","Rakusko"],"PL":["Poľsko","Polska","Poland","Polsko"],"BE":["Belgicko","Belgique","Belgium","België","Belgien"],"BG":["Bulharsko","България","Bulgaria"],"HR":["Chorvátsko","Hrvatska","Croatia"],"CY":["Cyprus","Κύπρος","Kıbrıs"],"DK":["Dánsko","Danmark","Denmark"],"EE":["Estónsko","Eesti","Estonia"],"FI":["Fínsko","Suomi","Finland"],"FR":["Francúzsko","France","Francuzsko","Francúzska republika"],"DE":["Nemecko","Deutschland","Germany"],"GR":["Grécko","Ελλάδα","Greece","Hellas"],"HU":["Maďarsko","Magyarország","Hungary","Madarsko"],"IE":["Írsko","Ireland","Éire"],"IT":["Taliansko","Italia","Italy"],"LV":["Lotyšsko","Latvija","Latvia"],"LT":["Litva","Lietuva","Lithuania"],"LU":["Luxembursko","Luxembourg","Luxemburg"],"MT":["Malta","Malta"],"NL":["Holandsko","Nederland","Netherlands","The Netherlands","Nizozemsko"],"PT":["Portugalsko","Portugal"],"RO":["Rumunsko","România","Romania"],"SI":["Slovinsko","Slovenija","Slovenia"],"ES":["Španielsko","España","Spain","Spanielsko"],"SE":["Švédsko","Sverige","Sweden"]};
const names=Object.fromEntries(Object.entries(DATA).map(([cc,x])=>[cc,x[0]]));
const native=Object.fromEntries(Object.entries(DATA).map(([cc,x])=>[cc,x[1]]));
const codes=Object.keys(DATA),registered=['SK','CZ','AT','PL'];
const fold=v=>String(v||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const aliases=new Map(Object.entries(DATA).flatMap(([cc,arr])=>[cc,...arr].map(a=>[fold(a),cc])));
function address(input){
 const original=String(input||'').trim();let body=original,country=null;
 const comma=original.lastIndexOf(',');if(comma>=0){country=aliases.get(fold(original.slice(comma+1)))||null;if(country)body=original.slice(0,comma).trim();}
 if(!country){for(const [cc,arr] of Object.entries(DATA)){for(const a of arr){if(fold(original).endsWith(' '+fold(a))&&/\d/.test(original.slice(0,-a.length))){country=cc;body=original.slice(0,-a.length).replace(/[ ,]+$/,'');break;}}if(country)break;}}
 return {text:body,country,explicit:!!country,enabled:true};
}
function enabledCodes(){return [...codes];}
function candidates(input,override=''){
 const a=address(input);if(override&&(!codes.includes(override)||a.explicit&&a.country!==override))return [];
 if(a.explicit)return [a.country];if(override)return [override];
 const selected=root.RPLocalities?.select(a.text,registered);return selected?.countries||[...registered];
}
function googleHint(input,override=''){
 const a=address(input);if(override&&(!codes.includes(override)||a.explicit&&a.country!==override))return {blocked:true};
 if(override||a.country)return {country:override||a.country};
 const d=root.RPLocalities?.select(a.text,registered);if(d?.known?.length>1)return {blocked:true};
 if(d?.known?.length===1&&!d.unknown?.length)return {country:d.known[0]};
 return {country:''};
}
function qualify(input,known=''){
 const a=address(input),list=candidates(input,known);
 return [a.text,list.length===1?native[list[0]]:''].filter(Boolean).join(', ');
}
// A point is selectable only after all permitted countries have answered.
// Absence of a number is not an authoritative notFound.
async function resolve(input,lookup,override=''){
 if(root.RPLocalities)await root.RPLocalities.ready();
 const a=address(input),permitted=candidates(input,override),list=permitted.filter(cc=>registered.includes(cc));
 if(permitted.length&&!list.length)return {registryNotFound:true,candidateCountries:permitted,countryResults:[]};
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
 if(uncertain.length)return {...meta,registryReview:true,registryNoGPS:true,...(!unavailable.length&&uncertain[0].result.registryUniqueNoGPS?{registryCountryEvidence:uncertain[0].cc}:{})};
 if(unavailable.length)return {...meta,registryUnavailable:true};
 if(hits.length===1)return {...hits[0].result,...meta,registryCountry:hits[0].cc};
 if(results.every(({result:r})=>r.registryNotFound))return {...meta,registryNotFound:true};
 return {...meta,registryIncomplete:true};
}
// Legacy saved country preferences are deliberately ignored (all four are supported).
root.RPCountries={address,qualify,candidates,googleHint,enabledCodes,registeredCodes:()=>[...registered],resolve,names};
})(globalThis);
