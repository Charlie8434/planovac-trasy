/* Route-local country evidence. Never persist an inferred country as an override. */
(function(root){
'use strict';
const fold=v=>String(v||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/ß/g,'ss').replace(/ł/g,'l').replace(/str\.(?=\s|,|$)/g,'strasse');
const tokens=v=>fold(v).match(/[\p{L}\p{N}]+/gu)||[];
function containsTokens(input,output){
 const counts=new Map();
 for(const t of output)counts.set(t,(counts.get(t)||0)+1);
 return input.every(t=>{const n=counts.get(t)||0;counts.set(t,n-1);return n>0;});
}
function houseMatched(address,result){
 if(!result||result.businessMatch||result.numberVerified!==true)return false;
 const a=tokens(address),b=tokens(result.formattedAddress);
 return a.some(t=>/\p{L}/u.test(t))&&a.some(t=>/\p{N}/u.test(t))&&containsTokens(a,b);
}
// Only accept a street-level fallback when the result identifies a street and
// locality, not a different numbered building or a municipality-only result.
function streetMatched(address,result){
 if(!result||result.businessMatch||!['GEOMETRIC_CENTER','APPROXIMATE'].includes(result.locationType))return false;
 const body=root.RPCountries?.address(result.formattedAddress||'').text||result.formattedAddress||'';
 const parts=body.split(',').map(p=>p.trim()).filter(Boolean);
 if(parts.length<2)return false;
 const street=parts[0],locality=parts.slice(1).join(' ');
 // The returned street must not include a leading or trailing house number.
 const house=/\d{1,5}[a-z]?(?:\s*[/–-]\s*\d{1,5}[a-z]?)?/i;
 if(new RegExp('^'+house.source+'(?:\\s|$)','i').test(street)||new RegExp('(?:^|\\s)'+house.source+'$','i').test(street))return false;
 const st=tokens(street),loc=tokens(locality),all=tokens(body);
 if(!st.some(t=>/\p{L}/u.test(t)))return false;
 function matches(value){
  const a=tokens(value);
  // All remaining input words/numbers must match. A locality token not
  // already accounted for by the street is mandatory.
  if(!containsTokens(st,a)||!containsTokens(a,all))return false;
  const rest=a.slice();
  for(const t of st){const i=rest.indexOf(t);if(i>=0)rest.splice(i,1);}
  return rest.some(t=>/\p{L}/u.test(t)&&loc.includes(t));
 }
 if(matches(address))return true;
 // Google may omit an unknown requested house number. Remove only one
 // plausible house number at the start/end of an input street segment;
 // never drop unmatched street/locality words or arbitrary numeric tokens.
 const input=String(address||'').split(',');
 for(let i=0;i<input.length;i++){
  const part=input[i].trim();
  if(!containsTokens(st,tokens(part)))continue;
  const variants=[
   part.replace(new RegExp('(?:^|\\s)'+house.source+'$','i'),'').trim(),
   part.replace(new RegExp('^'+house.source+'\\s+','i'),'').trim()
  ];
  for(const v of variants)if(v!==part&&matches(input.map((p,j)=>j===i?v:p).join(',')))return true;
 }
 return false;
}
function addressMatchKind(address,result){
 return houseMatched(address,result)?'house':streetMatched(address,result)?'street':'';
}
// One minor typographical error in a long street word, only with separately
// established country and unchanged locality. Never edit the original stop.
function oneEdit(a,b){
 if(a===b||Math.abs(a.length-b.length)>1)return false;
 if(a.length===b.length){
  const diffs=[...a].map((x,i)=>x===b[i]?-1:i).filter(i=>i>=0);
  return diffs.length===1||diffs.length===2&&diffs[1]===diffs[0]+1&&a[diffs[0]]===b[diffs[1]]&&a[diffs[1]]===b[diffs[0]];
 }
 const shorter=a.length<b.length?a:b,longer=a.length<b.length?b:a;
 for(let i=0;i<longer.length;i++)if(longer.slice(0,i)+longer.slice(i+1)===shorter)return true;
 return false;
}
function correctedStreetMatch(address,result,country){
 if(!country||!root.RPOnlineRegistry?.parse)return '';
 const body=root.RPCountries?.address(result.formattedAddress||'').text||result.formattedAddress||'';
 const parts=body.split(',').map(p=>p.trim()).filter(Boolean);
 if(parts.length<2)return '';
 const outputStreet=tokens(parts[0]),outputLocality=tokens(parts.slice(1).join(' ')),found=new Set();
 const queries=root.RPOnlineRegistry.parse(address,country);
 const inputParts=String(address||'').split(',').map(p=>p.trim()).filter(Boolean);
 if(!queries.length&&inputParts.length===2&&!/\d/.test(address))queries.push({locality:inputParts[0],street:inputParts[1]},{locality:inputParts[1],street:inputParts[0]});
 for(const q of queries){
  const locality=tokens(q.locality),street=tokens(q.street);
  if(!locality.length||!containsTokens(locality,outputLocality))continue;
  for(const a of street){
   if(a.length<6||!/^\p{L}+$/u.test(a)||locality.includes(a)||outputStreet.includes(a))continue;
   for(const b of outputStreet){
    if(b.length<5||!/^\p{L}+$/u.test(b)||street.includes(b)||!oneEdit(a,b))continue;
    const original=fold(address);
    const re=new RegExp('(^|[^\\p{L}\\p{N}])'+a+'(?=$|[^\\p{L}\\p{N}])','gu');
    let replacements=0;
    const fixed=original.replace(re,(_,prefix)=>{replacements++;return prefix+b;});
    if(replacements!==1)continue;
    const kind=addressMatchKind(fixed,result);
    if(kind)found.add(kind+'|'+fixed);
   }
  }
 }
 return found.size===1?[...found][0].split('|')[0]:'';
}
function addressMatched(address,result){return !!addressMatchKind(address,result);}
// Address identity and coordinate accuracy are separate.
function addressVerified(address,result){
 return houseMatched(address,result)&&result.locationType==='ROOFTOP'&&!result.partialMatch;
}
function needsReview(p){
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||Math.abs(p.lat)>90||Math.abs(p.lon)>180||p.expiresAt&&p.expiresAt<=Date.now())return true;
 if(googlePoint(p)&&typeof p.addressMatched==='boolean')return !p.addressMatched;
 return !!(p.approx||p.partialMatch||p.countryNeedsReview);
}
function googlePoint(p){return /^Google(?: |$)/.test(String(p?.source||''));}
function precise(p){
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||!p.registryCountry||p.partialMatch)return false;
 return googlePoint(p)?p.addressVerified===true:!p.approx&&!p.countryNeedsReview;
}
function infer(located,enabledCodes){
 const votes=new Map(),seen=new Set(),total=located.length;
 for(const {stop,point} of located){
  if(!precise(point)||!enabledCodes.includes(point.registryCountry))continue;
  // Coincident coordinates count once per country, even with multiple shipments.
  const key=point.registryCountry+':'+point.lat.toFixed(5)+':'+point.lon.toFixed(5);
  if(seen.has(key))continue;seen.add(key);
  votes.set(point.registryCountry,(votes.get(point.registryCountry)||0)+1);
 }
 const [country,count]=[...votes].sort((a,b)=>b[1]-a[1])[0]||['',0];
 return {country:count>=3&&count*100>=total*70?country:'',count,total,percent:total?Math.round(count*1000/total)/10:0};
}
function accept(point,context){
 if(!context.country||!googlePoint(point)||!precise(point)||point.registryCountry!==context.country||!point.countryNeedsReview)return point;
 return {...point,countryNeedsReview:false,approx:false,quality:'presná – kontext trasy ('+context.percent+' %)'};
}
function retryAllowed({point,stop,registry,hint,explicit,outcome},context){
 return !!context.country&&!point&&!stop.countryOverride&&!explicit&&!hint.blocked&&!hint.country&&
  !registry?.registryAmbiguous&&!registry?.registryReview&&!registry?.registryNoGPS&&!registry?.registryUnavailable&&outcome==='ZERO_RESULTS';
}
root.RPRouteCountryContext={correctedStreetMatch,addressMatchKind,addressMatched,addressVerified,needsReview,precise,infer,accept,retryAllowed};
})(globalThis);
