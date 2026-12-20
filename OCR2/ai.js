/* RoutePilot AI 1.0 — local supervised structural model.
   No names, addresses, tokens or training rows are retained in the model. */
(function(root){
'use strict';
const VERSION='1.0.0', FORMAT='routepilot-structural-ai-v1', ROLES=['N','A','I','C'];
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const tidy=s=>String(s??'').trim().replace(/\s+/g,' ');
const tokens=s=>tidy(s).split(' ').filter(Boolean);
const lex=Object.freeze({
 company:/\b(?:s\s*\.\s*r\s*\.\s*o\.?|a\s*\.\s*s\.?|spol\.|ltd|gmbh|kft|sp\.?\s*z\s*o\.?\s*o\.?)\b/i,
 title:/\b(?:ing|mgr|mudr|rndr|judr|phdr|bc|mvdr|dr|prof)\s*\./i,
 box:/\bz\s*[-–—]?\s*box\b/i,
 street:/\b(?:ulica|namestie|nabrezie|trieda|cesta|ul\.|street|strasse|straße|utca|aleja|osiedle|plac|gasse|platz)\b/i,
 scanner:/\b(?:dobierk\w*|pocet\s*pl|skenov\w*|uzavrie\w*|packeta works|zorad\w*\s*pod\w*|strana\s*\d+|vytvoren\w*|na ceste|expedicia)\b/i
});
const slots=Object.freeze({words:['one','two','few','many'],letters:['none','low','high'],digits:['none','few','many'],comma:['no','yes','end'],end:['number','word','punct','other'],case:['upper','title','mixed','none'],frac:['no','house','counter'],company:['no','yes'],title:['no','yes'],box:['no','yes'],street:['no','yes'],scanner:['no','yes'],phone:['no','yes'],date:['no','yes'],edge:['no','yes'],start:['number','letter','other'],prev:['none','number','text','scanner'],next:['none','number','text','scanner']});
const KEYS=Object.keys(slots),MAX=100000000;
function shape(s){
 const t=tidy(s),n=norm(t),w=tokens(t),l=(t.match(/\p{L}/gu)||[]).length,d=(t.match(/\d/g)||[]).length;
 const endsNumber=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\s*$/i.test(t);
 const counter=/(?:^|\s)\d*\s*\/\s*\d+\s*\/\s*\d+(?:\s|$)/.test(t);
 const yes=b=>b?'yes':'no';
 return {words:w.length<=1?'one':w.length===2?'two':w.length<=5?'few':'many',letters:!l?'none':l<5?'low':'high',digits:!d?'none':d<=4?'few':'many',comma:/,\s*$/.test(t)?'end':t.includes(',')?'yes':'no',end:endsNumber?'number':/\p{L}\s*$/u.test(t)?'word':/\p{P}\s*$/u.test(t)?'punct':'other',case:!l?'none':t===t.toUpperCase()?'upper':w.filter(x=>/^\p{Lu}/u.test(x)).length>=Math.max(1,w.length-1)?'title':'mixed',frac:counter?'counter':/\d\s*\/\s*\d/.test(t)?'house':'no',company:yes(lex.company.test(n)),title:yes(lex.title.test(n)),box:yes(lex.box.test(n)),street:yes(lex.street.test(n)),scanner:yes(lex.scanner.test(n)||/^rs\s*\d{6,}/i.test(n)),phone:yes(/(?:\+\d{2,3}|0)\s*\d(?:[ -]?\d){8,10}/.test(t)),date:yes(/\b\d{1,2}[.:]\d{1,2}(?:\.\d{2,4})?\b/.test(t)),edge:yes(/^[|~<>=\[\]{}]+\s|\s[|~<>=\[\]{}]+$/.test(t)),start:/^\d/.test(t)?'number':/^\p{L}/u.test(t)?'letter':'other'};
}
function neighbor(s){if(!tidy(s))return 'none';const f=shape(s);return f.scanner==='yes'?'scanner':f.end==='number'?'number':'text'}
function features(lines,i){return {...shape(lines[i]),prev:neighbor(lines[i-1]),next:neighbor(lines[i+1])}}
const NOISE=['bar','wave','equals','bracket','angle','underscore','other'];
const EDGE=['left','right'];
const noiseKind=t=>/^\|+$/.test(t)?'bar':/^~+$/.test(t)?'wave':/^=+$/.test(t)?'equals':/^[\[\]{}]+$/.test(t)?'bracket':/^[<>]+$/.test(t)?'angle':/^_+$/.test(t)?'underscore':'other';
const eligible=t=>/^[|~=<>{}\[\]_]+$/.test(t);
function createModel(){
 const classes={};for(const r of ROLES){const counts={};for(const k of KEYS)counts[k]=Object.fromEntries(slots[k].map(v=>[v,0]));classes[r]={n:0,counts};}
 const noise={};for(const r of ['N','A','C'])for(const pos of EDGE)for(const kind of NOISE)noise[r+':'+pos+':'+kind]={keep:0,drop:0};
 return {format:FORMAT,version:VERSION,classes,noise,batches:0};
}
function validate(m){
 if(!m||m.format!==FORMAT||m.version!==VERSION)throw Error('Nekompatibilný model. Potrebný je model RoutePilot AI 1.0.');
 const clean=createModel(),number=v=>{if(!Number.isSafeInteger(v)||v<0||v>MAX)throw Error('Neplatné počítadlo modelu.');return v;};
 clean.batches=number(m.batches);
 for(const r of ROLES){const src=m.classes?.[r];if(!src)throw Error('Chýba trieda modelu.');const dst=clean.classes[r];dst.n=number(src.n);for(const k of KEYS){let sum=0;for(const v of slots[k]){const n=number(src.counts?.[k]?.[v]);dst.counts[k][v]=n;sum+=n;}if(sum!==dst.n)throw Error('Neplatné štatistiky triedy.');}}
 for(const k of Object.keys(clean.noise)){clean.noise[k].keep=number(m.noise?.[k]?.keep);clean.noise[k].drop=number(m.noise?.[k]?.drop);}
 return clean;
}
function stats(m){return {rows:ROLES.reduce((n,r)=>n+m.classes[r].n,0),classes:Object.fromEntries(ROLES.map(r=>[r,m.classes[r].n])),drops:Object.values(m.noise).reduce((n,x)=>n+x.drop,0),batches:m.batches}}
function predictLine(m,lines,i){
 const f=features(lines,i),trained=ROLES.filter(r=>m.classes[r].n>0);
 if(trained.length<2)return {role:'?',candidate:null,confidence:0};
 if((f.scanner==='yes'||f.letters==='none')&&m.classes.I.n<3)return {role:'?',candidate:'I',confidence:0};
 // Equal class priors: a large batch of noise lines must not swamp useful rows.
 const scores=trained.map(r=>{const c=m.classes[r];let score=0;for(const k of KEYS){const weight=['prev','next'].includes(k)?.3:['scanner','company','frac','street','box'].includes(k)?1.2:.85;score+=weight*Math.log((c.counts[k][f[k]]+1)/(c.n+slots[k].length));}return {r,score};}).sort((a,b)=>b.score-a.score);
 const top=scores[0],p=1/scores.reduce((a,x)=>a+Math.exp(x.score-top.score),0);
 const accepted=m.classes[top.r].n>=3&&p>=.83&&top.score-scores[1].score>=1.6;
 return {role:accepted?top.r:'?',candidate:top.r,confidence:Math.round(p*100)};
}
function edgeRule(role,pos,t){return role+':'+pos+':'+noiseKind(t);}
function learnNoise(m,role,raw,expected){
 if(!['N','A','C'].includes(role))return;
 const a=tokens(raw),b=tokens(expected);
 if(!b.length||a.length<b.length)return;
 // Learn only unambiguous exact removal of isolated edge symbols.
 let lo=0,hi=a.length;while(lo<hi&&eligible(a[lo]))lo++;while(hi>lo&&eligible(a[hi-1]))hi--;
 const core=a.slice(lo,hi);if(!core.length)return;
 let off=-1;for(let i=0;i<=b.length-core.length;i++)if(core.every((x,j)=>x===b[i+j])){if(off!==-1)return;off=i;}
 if(off<0)return;
 const left=b.slice(0,off),right=b.slice(off+core.length);
 if(!left.every(eligible)||!right.every(eligible))return;
 const obs=(items,kept,pos)=>{if(kept.length>items.length)return;const expectedPart=pos==='left'?items.slice(items.length-kept.length):items.slice(0,kept.length);if(expectedPart.join(' ')!==kept.join(' '))return;items.forEach((t,i)=>{const keep=pos==='left'?i>=items.length-kept.length:i<kept.length;const k=edgeRule(role,pos,t);m.noise[k][keep?'keep':'drop']++;});};
 obs(a.slice(0,lo),left,'left');obs(a.slice(hi),right,'right');
}
function cleanText(m,role,raw){
 const a=tokens(raw),removed=[];
 if(!['N','A','C'].includes(role))return {text:tidy(raw),removed};
 const permitted=(t,pos)=>{if(!eligible(t))return false;const n=m.noise[edgeRule(role,pos,t)];return n&&n.drop>=5&&n.keep===0};
 while(a.length>1&&permitted(a[0],'left'))removed.push(a.shift());
 while(a.length>1&&permitted(a.at(-1),'right'))removed.push(a.pop());
 return {text:a.join(' '),removed};
}
function train(model,rows){
 const m=validate(model);if(!Array.isArray(rows)||!rows.length)throw Error('Najprv priprav riadky.');
 const lines=rows.map(r=>tidy(r.raw));
 let n=0,skipped=0;
 for(let i=0;i<rows.length;i++){const r=rows[i];if(!lines[i]||!ROLES.includes(r.role)){skipped++;continue;}const e=tidy(r.expected);if(r.role!=='I'&&!e)throw Error('Riadok '+(i+1)+': chýba očakávaný text.');
 const c=m.classes[r.role];c.n++;const f=features(lines,i);for(const k of KEYS)c.counts[k][f[k]]++;learnNoise(m,r.role,lines[i],e);n++;}
 if(!n)throw Error('Žiaden označený riadok na tréning.');
 m.batches++;return {model:validate(m),trained:n,skipped};
}
function prepare(input,mode='ocr'){
 const lines=String(input??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>5000)throw Error('Najviac 5 000 riadkov na jednu dávku.');
 if(mode==='clean'){
  if(lines.every(l=>l.includes('@'))){return lines.flatMap((l,i)=>{const at=l.indexOf('@'),a=l.slice(0,at).trim(),b=l.slice(at+1).trim();if(!a||!b||b.includes('@'))throw Error('Neplatný pár na riadku '+(i+1)+'.');return [{raw:a,role:'N',expected:a},{raw:b,role:'A',expected:b}];});}
  if(lines.some(l=>l.includes('@'))||lines.length%2)throw Error('Čistý zoznam musí mať každý pár na jednom riadku s @ alebo presne striedať názov a adresu.');
  return lines.map((raw,i)=>({raw,role:i%2?'A':'N',expected:raw}));
 }
 return lines.map(raw=>({raw,role:'?',expected:raw}));
}
function evaluate(model,rows){
 const lines=rows.map(x=>x.raw),predictions=lines.map((raw,i)=>{const p=predictLine(model,lines,i);const c=cleanText(model,p.role,raw);return {...p,raw,text:p.role==='I'?'':c.text,removed:c.removed};});
 let labeled=0,correct=0,covered=0,exact=0;for(let i=0;i<rows.length;i++){const r=rows[i],p=predictions[i];if(!ROLES.includes(r.role))continue;labeled++;if(p.role!=='?')covered++;if(p.role===r.role){correct++;if(tidy(p.text)===(r.role==='I'?'':tidy(r.expected)))exact++;}}
 const records=[];let record=null;const unresolved=[];
 const flush=()=>{if(record){records.push(record);record=null;}};
 predictions.forEach((p,i)=>{
 if(p.role==='N'){flush();record={name:p.text,address:'',needsReview:true,lines:[i+1]};}
 else if(p.role==='A'){if(record?.address)flush();if(!record)record={name:'',address:'',needsReview:true,lines:[]};record.address=p.text;record.lines.push(i+1);}
 else if(p.role==='C'){if(record?.address){record.address+=' '+p.text;record.lines.push(i+1);}else unresolved.push(i+1);}
 else if(p.role==='?'){unresolved.push(i+1);flush();}
 });flush();
 return {predictions,records,unresolved,labeled,correct,covered,exact};
}
// Integration seam for OCR2: known fields, never overwrite a carrier parser's record.
// Registry callback is local and is provided by RoutePilot, not this model.
async function reviewRecord(model,row,context={}){
 const name=cleanText(model,'N',row.name),address=cleanText(model,'A',row.address);
 const out={...row,name:name.text,address:address.text,addressStatus:'check'};
 if(out.address&&out.source!=='packeta'&&typeof context.lookupAddress==='function'){
  try{const match=await context.lookupAddress(out.address);
   const canonical=s=>norm(s).replace(/[^a-z0-9/]+/g,' ').replace(/\s*\/\s*/g,'/').trim();
   if(match&&!match.registryAmbiguous&&match.formattedAddress&&canonical(match.formattedAddress)===canonical(out.address)){out.address=match.formattedAddress;out.addressStatus='ok';}
  }catch(_){}
 }
 return out;
}
const api={version:VERSION,roles:ROLES,createModel,validate,stats,prepare,train,predictLine,cleanText,evaluate,reviewRecord};
root.RoutePilotAI=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
