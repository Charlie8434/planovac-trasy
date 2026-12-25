/* RoutePilot AI 1.0 — local supervised structural model.
   No names, addresses, tokens or training rows are retained in the model. */
(function(root){
'use strict';
const VERSION='1.4.0', RUNTIME_VERSION='1.5.0', FORMAT='routepilot-structural-ai-v1', ROLES=['N','A','I','C'];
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
// Only a finite vocabulary of legal-form character shapes is retained.
const FORMS=['r:0','1:o','1:0','l:o','l:0','i:o','i:0'];
function companyEnding(value){
 const t=tidy(value);
 // Require two periods, a standalone terminal suffix and an actual name.
 const m=t.match(/^(.+\S|\S)\s+s\s*\.\s*([r1li])\s*\.\s*([o0])\s*\.?$/i);
 if(!m||!/\p{L}/u.test(m[1]))return null;
 return {base:m[1],key:m[2].toLowerCase()+':'+m[3].toLowerCase(),correct:m[2].toLowerCase()==='r'&&m[3].toLowerCase()==='o'};
}
function learnCorrection(m,role,raw,expected){
 if(role!=='N')return;
 const a=companyEnding(raw),b=companyEnding(expected);
 if(!a||!FORMS.includes(a.key))return;
 const rule=m.corrections[a.key];
 if(tidy(raw)===tidy(expected))rule.keep++;
 else if(b&&b.correct&&a.base===b.base)rule.fix++;
}
// Fixed vocabulary of observed OCR fragments; never store user-supplied tokens.
// These rules produce review suggestions, NEVER silent changes to a name/address.
const EDGE_FRAGMENTS=['i','I','j','k','a','o','O','m','BE','FI','PI','NE','Bl','1','2','4','7','8','0','(m','(I','(i','(a','(o','(O'];
const EDGE_CONTEXTS=['company','twoWords','uppercase','addressHouse'];
function fragmentKey(role,pos,token,core){
 if(!EDGE_FRAGMENTS.includes(token))return null;
 const t=core.join(' ');let context=null;
 if(role==='N'){
  if(companyEnding(t)?.correct||/\b(?:a\s*\.\s*s\.|s\s*\.\s*r\s*\.\s*o\.?|gmbh|ltd)$/i.test(t))context='company';
  else if(/^[\p{Lu}]{2,}(?:\s+[\p{Lu}]{2,})+$/u.test(t))context='uppercase';
  else if(/^(?:\p{Lu}\p{Ll}{1,})(?:\s+\p{Lu}\p{Ll}{1,}){1,3}$/u.test(t))context='twoWords';
 }else if(role==='A'&&/^[\p{L}][\p{L}\s.-]*,\s*.+\s\d+[a-z]?(?:\/\d+[a-z]?)?$/iu.test(t))context='addressHouse';
 return context?role+':'+pos+':'+token+':'+context:null;
}
function fragmentCandidates(role,value){
 const a=tokens(value),out=[];
 if(a.length<3)return out;
 for(const pos of EDGE){
  const token=pos==='left'?a[0]:a.at(-1),core=pos==='left'?a.slice(1):a.slice(0,-1);
  const key=fragmentKey(role,pos,token,core);
  if(key)out.push({key,text:core.join(' '),token,position:pos});
 }
 return out;
}
function learnFragments(m,role,raw,expected){
 const e=tidy(expected);
 for(const c of fragmentCandidates(role,raw)){
  const r=m.fragments[c.key];if(!r)continue;
  if(tidy(raw)===e)r.keep++;
  else if(c.text===e)r.drop++;
 }
}
function proposeEdge(m,role,text){
 const allowed=key=>{const r=m.fragments[key];return r&&r.drop>=5&&r.keep===0;};
 const a=tokens(text),core=a.slice(1,-1);
 if(a.length>=4&&allowed(fragmentKey(role,'left',a[0],core))&&allowed(fragmentKey(role,'right',a.at(-1),core)))return null;
 const candidates=fragmentCandidates(role,text).filter(c=>allowed(c.key));
 // If both ends could be noise, abstain rather than guess.
 return candidates.length===1?candidates[0].text:null;
}
// Fixed visual-confusion inventory. Learn only aggregates, not words or names.
const INNER_PAIRS_UP=[['0','O'],['1','I'],['5','S'],['8','B'],['2','Z'],['RN','M']];
const INNER_PAIRS_LOW=[['0','o'],['1','i'],['1','l'],['5','s'],['8','b'],['2','z'],['rn','m']];
const INNER_CONTEXTS=['company','name','locality','street'];
function innerKey(context,shape,from,to){return context+':'+shape+':'+from+':'+to;}
function innerCandidates(role,value){
 const text=tidy(value);
 if(!['N','A','C'].includes(role)||lex.box.test(norm(text)))return [];
 // In addresses only suggest changes in the locality/street text before the
 // final house number. Without a recognizable boundary, do not guess.
 let body=text,comma=-1;
 if(role!=='N'){
  const house=text.match(/\s+\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i);
  if(!house||!text.includes(','))return [];
  body=text.slice(0,house.index);comma=body.indexOf(',');
  if(comma<1)return [];
 }
 const out=[];
 for(const match of body.matchAll(/[^\s,;()\[\]\/.:&+-]+/gu)){
  const w=match[0],at=match.index;
  if(w.length<5||!/^\p{L}[\p{L}01258]+\p{L}$/u.test(w))continue;
  const letters=w.replace(/\d/g,'');
  if((w.match(/\d/g)||[]).length>1)continue;
  const shape=letters===letters.toUpperCase()?'upper':/^(?:\p{Lu})?\p{Ll}+$/u.test(letters)?'lower':null;
  if(!shape)continue;
  const context=role==='N'?(lex.company.test(norm(text))?'company':'name'):(at<comma?'locality':'street');
  for(const [from,to] of shape==='upper'?INNER_PAIRS_UP:INNER_PAIRS_LOW){
   for(let i=1;i+from.length<w.length;i++){
    if(w.slice(i,i+from.length)!==from||!/^\p{L}$/u.test(w[i-1])||!/^\p{L}$/u.test(w[i+from.length]))continue;
    const candidate=w.slice(0,i)+to+w.slice(i+from.length);
    out.push({key:innerKey(context,shape,from,to),text:text.slice(0,at)+candidate+text.slice(at+w.length)});
   }
  }
 }
 return out;
}
function learnInner(m,role,raw,expected){
 const e=tidy(expected);
 for(const c of innerCandidates(role,raw)){
  const r=m.inner[c.key];if(!r)continue;
  if(tidy(raw)===e)r.keep++;
  else if(c.text===e)r.fix++;
 }
}
function proposeInner(m,role,text){
 const candidates=innerCandidates(role,text).filter(c=>{const r=m.inner[c.key];return r&&r.fix>=5&&r.keep===0;});
 const unique=[...new Set(candidates.map(c=>c.text))];
 if(unique.length!==1)return null;
 const candidate=unique[0];
 // A second mixed letter/digit token can be a code or another OCR error.
 // Do not suggest a partial change in that case. House number is excluded.
 const body=role==='N'?candidate:candidate.replace(/\s+\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i,'');
 if(tokens(body).some(w=>/\p{L}/u.test(w)&&/\d/.test(w)))return null;
 return candidate;
}
const BLOCK_ROLES=['N','D','A','C','I'];
const blockSlots={...slots,hint:['none','contactBeforeAddress','streetAfterComma','houseAfterAddress'],position:['single','first','middle','last'],pattern:['meta','contact','houseonly','address','addressFragment','description','shortword','text','other'],prevPattern:['none','meta','contact','houseonly','address','addressFragment','description','shortword','text','other'],nextPattern:['none','meta','contact','houseonly','address','addressFragment','description','shortword','text','other']};
const BLOCK_KEYS=Object.keys(blockSlots);
function linePattern(raw){
 const t=tidy(raw),n=norm(t);
 if(!t)return 'none';
 if(/^(?:tel(?:efon)?\.?|phone|mobile|mobil)\s*[:.]?\s*\d/i.test(n)||lex.scanner.test(n)||/^rs\s*\d{6,}/i.test(n)||/^(?:#{2,}|(?:strana|page|seite|strona)\b|\d{1,2}:\d{2}\b|\d+\s*\/\s*\d+\s*\/\s*\d+\s*$|\d{1,2}\.\d{1,2}\.\d{4}\b)/i.test(n)||/^(?:pocet|dobierk|pocet\s*pl|baliky|zasielky|celkom|spolu|telefon|tel\.|kontakt|email|tracking|id zasielky|cod|pieces|packages|recipient id|datum|status)\b/i.test(n)||/^(?:tab p11|\(©|©)/i.test(n))return 'meta';
 if(/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i.test(t))return 'houseonly';
 if(/^\p{L}[\p{L}\s.-]*,\s*[^\d]+$/u.test(t))return 'contact';
 if(/\p{L}/u.test(t)&&/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\s*$/i.test(t)&&(/,/.test(t)||!lex.company.test(n)))return 'address';
 if(/,\s*$/.test(t)||lex.street.test(n))return 'addressFragment';
 if(/^(?:prevadzka|pobocka|ambulancia|oddelenie|sklad|recepcia|predajna|ordinacia|servisne stredisko|office|warehouse)\b/i.test(n))return 'description';
 if(!/\p{L}/u.test(t))return 'other';
 if(!/\s/.test(t))return 'shortword';
 return 'text';
}
function blockFeatures(lines,i){
 const n=lines.length,t=tidy(lines[i]),prev=tidy(lines[i-1]),next=tidy(lines[i+1]),pattern=linePattern(t);
 const hint=pattern==='contact'&&next.includes(',')&&linePattern(next)==='address'?'contactBeforeAddress':pattern==='address'&&!t.includes(',')&&prev.endsWith(',')?'streetAfterComma':pattern==='houseonly'&&['address','addressFragment','contact'].includes(linePattern(prev))?'houseAfterAddress':'none';
 return {...features(lines,i),hint,position:n===1?'single':i===0?'first':i===n-1?'last':'middle',pattern:linePattern(lines[i]),prevPattern:linePattern(lines[i-1]),nextPattern:linePattern(lines[i+1])};
}
function newBlockClasses(){
 const out={};for(const r of BLOCK_ROLES){const counts={};for(const k of BLOCK_KEYS)counts[k]=Object.fromEntries(blockSlots[k].map(v=>[v,0]));out[r]={n:0,counts};}return out;
}
function predictBlockLine(m,lines,i){
 const f=blockFeatures(lines,i),trained=BLOCK_ROLES.filter(r=>m.blockClasses[r].n>0);
 if(trained.length<2)return {role:'?',candidate:null,confidence:0};
 // A documented scanner/metadata pattern cannot become a recipient or address.
 if(f.pattern==='meta'&&m.blockClasses.I.n>=3)return {role:'I',candidate:'I',confidence:null};
 const scores=trained.map(r=>{const c=m.blockClasses[r];let score=0;for(const k of BLOCK_KEYS){const weight=k==='hint'?(f.hint==='none'?.3:4):k==='pattern'?3:k==='position'?1.1:['prevPattern','nextPattern'].includes(k)?.55:['prev','next'].includes(k)?.2:['company','scanner','frac','street','box'].includes(k)?1:.65;score+=weight*Math.log((c.counts[k][f[k]]+1)/(c.n+blockSlots[k].length));}return {r,score};}).sort((a,b)=>b.score-a.score);
 const top=scores[0],p=1/scores.reduce((a,x)=>a+Math.exp(x.score-top.score),0);
 const accepted=m.blockClasses[top.r].n>=3&&p>=.83&&top.score-scores[1].score>=1.6;
 return {role:accepted?top.r:'?',candidate:top.r,confidence:Math.round(p*100)};
}
function blockGroups(rows){
 const groups=[];const used=new Set();
 for(let i=0;i<rows.length;i++){const r=rows[i];if(typeof r.block!=='string'||!r.block)throw Error('Chýba hranica bloku.');let group=groups.at(-1);if(!group||group.id!==r.block){if(used.has(r.block))throw Error('Blok musí byť súvislý.');used.add(r.block);group={id:r.block,items:[]};groups.push(group);}group.items.push({...r,index:i});}
 return groups;
}
function trainBlocks(model,rows){
 const m=validate(model);let n=0;
 for(const group of blockGroups(rows)){const lines=group.items.map(r=>tidy(r.raw));for(let i=0;i<group.items.length;i++){const r=group.items[i];if(!BLOCK_ROLES.includes(r.role))continue;if(!lines[i]||r.role!=='I'&&!tidy(r.expected))throw Error('Neplatný označený riadok v bloku '+group.id);const c=m.blockClasses[r.role],f=blockFeatures(lines,i);c.n++;for(const k of BLOCK_KEYS)c.counts[k][f[k]]++;n++;}}
 if(!n)throw Error('Žiaden označený riadok na tréning.');m.batches++;return {model:validate(m),trained:n,skipped:rows.length-n};
}
function assembleBlock(items){
 let name='',address='',invalid=false;
 for(const p of items){
  const t=tidy(p.text);
  if(p.role==='I')continue;
  if(!t||p.role==='?'){invalid=true;continue;}
  if(p.role==='N'){if(name||address)invalid=true;else name=t;}
  else if(p.role==='D'){if(!name||address)invalid=true;else name+=' '+t;}
  else if(p.role==='A'){if(address)invalid=true;else address=t;}
  else if(p.role==='C'){if(!address)invalid=true;else address+=' '+t;}
  else invalid=true;
 }
 // If address appears before name, the block is ambiguous and must not pass.
 return {name,address,complete:!!name&&!!address&&!invalid,reason:invalid?'neisté alebo rozporné riadky':!name?'chýba názov':!address?'chýba adresa':''};
}
const tuple=r=>JSON.stringify([tidy(r.name).normalize('NFC').toLowerCase(),tidy(r.address).normalize('NFC').toLowerCase()]);
function evaluateBlocks(model,rows){
 const predictions=[],records=[],rejected=[],duplicates=[],decisions=Object.create(null),gold=new Set(),passed=new Set(),stats={labeled:0,correct:0,covered:0,exact:0,expectedComplete:0,completeBlocks:0,incompleteBlocks:0,correctIgnored:0,wrongPassed:0,correctPairs:0,missedPairs:0,roles:Object.fromEntries(BLOCK_ROLES.map(r=>[r,{total:0,correct:0}]))};
 for(const group of blockGroups(rows)){
  const lines=group.items.map(r=>r.raw),actual=[],expected=[];
  for(let i=0;i<group.items.length;i++){const r=group.items[i];const p=predictBlockLine(model,lines,i);const c=cleanText(model,p.role==='D'?'N':p.role,r.raw);const q={...p,raw:r.raw,text:p.role==='I'?'':c.text,suggestion:c.suggestion||null};predictions.push(q);actual.push(q);expected.push({role:r.role,text:r.role==='I'?'':r.expected});
   if(BLOCK_ROLES.includes(r.role)){const count=stats.roles[r.role];count.total++;stats.labeled++;if(p.role!=='?')stats.covered++;if(p.role===r.role){count.correct++;stats.correct++;if(q.text===(r.role==='I'?'':tidy(r.expected)))stats.exact++;}}
  }
  const want=assembleBlock(expected),got=assembleBlock(actual);
  if(got.complete&&(!/\p{L}/u.test(got.address)||!/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\s*$/i.test(got.address)||linePattern(got.address)==='meta'||linePattern(got.name)==='meta'||actual.some(p=>['N','A','C','D'].includes(p.role)&&linePattern(p.text)==='meta'))){
   got.complete=false;got.reason='adresa neoveriteľná alebo údaj vyzerá ako metadáta';
  }
  const known=group.items.every(r=>BLOCK_ROLES.includes(r.role));
  if(known&&want.complete){stats.completeBlocks++;gold.add(tuple(want));}else if(known)stats.incompleteBlocks++;
  // Gate: only one ordered complete pair wholly inside a supplied block.
  if(!got.complete){rejected.push({id:group.id,...got});decisions[group.id]='Neposunuté: '+got.reason;if(known&&!want.complete)stats.correctIgnored++;continue;}
  if(known&&(!want.complete||tuple(want)!==tuple(got)))stats.wrongPassed++;
  const key=tuple(got);if(passed.has(key)){duplicates.push({id:group.id,...got});decisions[group.id]='Preskočená presná duplicita';continue;}passed.add(key);records.push({id:group.id,...got});decisions[group.id]='Posunuté';
 }
 stats.expectedComplete=gold.size;stats.correctPairs=[...passed].filter(k=>gold.has(k)).length;stats.missedPairs=gold.size-stats.correctPairs;
 return {...stats,predictions,records,rejected,duplicates,decisions};
}
function createModel(){
 const classes={};for(const r of ROLES){const counts={};for(const k of KEYS)counts[k]=Object.fromEntries(slots[k].map(v=>[v,0]));classes[r]={n:0,counts};}
 const noise={};for(const r of ['N','A','C'])for(const pos of EDGE)for(const kind of NOISE)noise[r+':'+pos+':'+kind]={keep:0,drop:0};
 const fragments={};for(const role of ['N','A'])for(const pos of EDGE)for(const token of EDGE_FRAGMENTS)for(const context of EDGE_CONTEXTS)if((role==='A')===(context==='addressHouse'))fragments[role+':'+pos+':'+token+':'+context]={keep:0,drop:0};
 const inner={};for(const context of INNER_CONTEXTS)for(const [shape,pairs] of [['upper',INNER_PAIRS_UP],['lower',INNER_PAIRS_LOW]])for(const [from,to] of pairs)inner[innerKey(context,shape,from,to)]={keep:0,fix:0};
 return {format:FORMAT,version:VERSION,classes,noise,fragments,inner,blockClasses:newBlockClasses(),corrections:Object.fromEntries(FORMS.map(k=>[k,{fix:0,keep:0}])),batches:0};
}
function validate(m){
 if(!m||m.format!==FORMAT||!['1.0.0','1.1.0','1.2.0','1.3.0',VERSION].includes(m.version))throw Error('Nekompatibilný model. Potrebný je model RoutePilot AI 1.0 až 1.4.');
 const clean=createModel(),number=v=>{if(!Number.isSafeInteger(v)||v<0||v>MAX)throw Error('Neplatné počítadlo modelu.');return v;};
 clean.batches=number(m.batches);
 for(const r of ROLES){const src=m.classes?.[r];if(!src)throw Error('Chýba trieda modelu.');const dst=clean.classes[r];dst.n=number(src.n);for(const k of KEYS){let sum=0;for(const v of slots[k]){const n=number(src.counts?.[k]?.[v]);dst.counts[k][v]=n;sum+=n;}if(sum!==dst.n)throw Error('Neplatné štatistiky triedy.');}}
 for(const k of Object.keys(clean.noise)){clean.noise[k].keep=number(m.noise?.[k]?.keep);clean.noise[k].drop=number(m.noise?.[k]?.drop);}
 if(m.version!=='1.0.0')for(const k of FORMS){clean.corrections[k].fix=number(m.corrections?.[k]?.fix);clean.corrections[k].keep=number(m.corrections?.[k]?.keep);}
 if(['1.2.0','1.3.0',VERSION].includes(m.version))for(const k of Object.keys(clean.fragments)){clean.fragments[k].keep=number(m.fragments?.[k]?.keep);clean.fragments[k].drop=number(m.fragments?.[k]?.drop);}
 if(['1.3.0',VERSION].includes(m.version))for(const k of Object.keys(clean.inner)){clean.inner[k].keep=number(m.inner?.[k]?.keep);clean.inner[k].fix=number(m.inner?.[k]?.fix);}
 if(m.version===VERSION)for(const r of BLOCK_ROLES){const src=m.blockClasses?.[r],dst=clean.blockClasses[r];if(!src)throw Error('Chýba trieda blokov.');dst.n=number(src.n);for(const k of BLOCK_KEYS){let sum=0;for(const v of blockSlots[k]){const n=number(src.counts?.[k]?.[v]);dst.counts[k][v]=n;sum+=n;}if(sum!==dst.n)throw Error('Neplatné štatistiky blokov.');}}
 return clean;
}
function stats(m){return {rows:ROLES.reduce((n,r)=>n+m.classes[r].n,0)+BLOCK_ROLES.reduce((n,r)=>n+m.blockClasses[r].n,0),classes:Object.fromEntries(BLOCK_ROLES.map(r=>[r,(m.classes[r]?.n||0)+m.blockClasses[r].n])),drops:Object.values(m.noise).reduce((n,x)=>n+x.drop,0),corrections:Object.values(m.corrections).reduce((n,x)=>n+x.fix,0),fragments:Object.values(m.fragments).reduce((n,x)=>n+x.drop,0),inner:Object.values(m.inner).reduce((n,x)=>n+x.fix,0),batches:m.batches}}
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
 let text=a.join(' ');const suffix=role==='N'?companyEnding(text):null;
 const c=suffix&&m.corrections[suffix.key];
 if(c&&c.fix>=5&&c.keep===0)text=suffix.base+' s.r.o.';
 const edge=proposeEdge(m,role,text),inside=proposeInner(m,role,text);
 return {text,removed,suggestion:edge&&inside?null:edge||inside};
}
function train(model,rows,options={}){
 if(options.blocks)return trainBlocks(model,rows);
 const m=validate(model);if(!Array.isArray(rows)||!rows.length)throw Error('Najprv priprav riadky.');
 const lines=rows.map(r=>tidy(r.raw));
 let n=0,skipped=0;
 for(let i=0;i<rows.length;i++){const r=rows[i];if(!lines[i]||!ROLES.includes(r.role)){skipped++;continue;}const e=tidy(r.expected);if(r.role!=='I'&&!e)throw Error('Riadok '+(i+1)+': chýba očakávaný text.');
 if(!options.correctionsOnly){const c=m.classes[r.role];c.n++;const f=features(lines,i);for(const k of KEYS)c.counts[k][f[k]]++;}learnNoise(m,r.role,lines[i],e);learnCorrection(m,r.role,lines[i],e);learnFragments(m,r.role,lines[i],e);learnInner(m,r.role,lines[i],e);n++;}
 if(!n)throw Error('Žiaden označený riadok na tréning.');
 m.batches++;return {model:validate(m),trained:n,skipped};
}
function prepare(input,mode='ocr'){
 const lines=String(input??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>5000)throw Error('Najviac 5 000 riadkov na jednu dávku.');
 if(mode==='blocks'){
  const rows=lines.map((l,i)=>{const a=l.split('\t');if(a.length!==3||!a[0]||!BLOCK_ROLES.includes(a[1])||!tidy(a[2]))throw Error('Riadok '+(i+1)+': blok, typ N/D/A/C/I, text oddelené tabulátormi.');return {block:a[0],role:a[1],raw:tidy(a[2]),expected:a[1]==='I'?'':tidy(a[2])};});blockGroups(rows);return rows;
 }
 if(mode==='corrections'){
  return lines.map((l,i)=>{const a=l.split('\t');if(a.length!==3||!['N','A','C'].includes(a[0])||!tidy(a[1])||!tidy(a[2]))throw Error('Riadok '+(i+1)+': očakávam typ N/A/C, pôvodný a správny text oddelené tabulátormi.');return {role:a[0],raw:tidy(a[1]),expected:tidy(a[2])};});
 }
 if(mode==='clean'){
  if(lines.every(l=>l.includes('@'))){return lines.flatMap((l,i)=>{const at=l.indexOf('@'),a=l.slice(0,at).trim(),b=l.slice(at+1).trim();if(!a||!b||b.includes('@'))throw Error('Neplatný pár na riadku '+(i+1)+'.');return [{raw:a,role:'N',expected:a},{raw:b,role:'A',expected:b}];});}
  if(lines.some(l=>l.includes('@'))||lines.length%2)throw Error('Čistý zoznam musí mať každý pár na jednom riadku s @ alebo presne striedať názov a adresu.');
  return lines.map((raw,i)=>({raw,role:i%2?'A':'N',expected:raw}));
 }
 return lines.map(raw=>({raw,role:'?',expected:raw}));
}
function evaluate(model,rows,options={}){
 if(options.blocks)return evaluateBlocks(model,rows);
 const lines=rows.map(x=>x.raw),predictions=lines.map((raw,i)=>{const p=options.correctionsOnly&&ROLES.includes(rows[i].role)?{role:rows[i].role,candidate:rows[i].role,confidence:null}:predictLine(model,lines,i);const c=cleanText(model,p.role,raw);return {...p,raw,text:p.role==='I'?'':c.text,removed:c.removed,suggestion:c.suggestion||null};});
 let labeled=0,correct=0,covered=0,exact=0,suggestedExact=0;for(let i=0;i<rows.length;i++){const r=rows[i],p=predictions[i];if(!ROLES.includes(r.role))continue;labeled++;if(p.role!=='?')covered++;if(p.role===r.role){correct++;const expected=r.role==='I'?'':tidy(r.expected);if(tidy(p.text)===expected)exact++;if(tidy(p.suggestion||p.text)===expected)suggestedExact++;}}
 const records=[];let record=null;const unresolved=[];
 const flush=()=>{if(record){records.push(record);record=null;}};
 predictions.forEach((p,i)=>{
 if(p.role==='N'){flush();record={name:p.text,address:'',needsReview:true,lines:[i+1]};}
 else if(p.role==='A'){if(record?.address)flush();if(!record)record={name:'',address:'',needsReview:true,lines:[]};record.address=p.text;record.lines.push(i+1);}
 else if(p.role==='C'){if(record?.address){record.address+=' '+p.text;record.lines.push(i+1);}else unresolved.push(i+1);}
 else if(p.role==='?'){unresolved.push(i+1);flush();}
 });flush();
 return {predictions,records,unresolved,labeled,correct,covered,exact,suggestedExact};
}
// The local registry is authoritative for address text, not for names.
// Check every learned candidate; contradictory evidence is resolved only
// by an exact unique registry record, never by the model score.
const registryKeyText=s=>norm(s).replace(/[^a-z0-9/]+/g,' ').replace(/\s*\/\s*/g,'/').trim();
const exactPoint=m=>!!m&&!m.registryAmbiguous&&!m.registryUnavailable&&!m.registryNoGPS&&!m.partialMatch&&m.approx===false&&(m.registryOnline===true&&['SK','CZ','AT','PL'].includes(m.registryCountry)&&Number.isFinite(m.lat)&&Number.isFinite(m.lon)||m.source==='Register adries SR'&&Number.isFinite(m.lat)&&Number.isFinite(m.lon)&&m.lat>=47&&m.lat<=50&&m.lon>=16&&m.lon<=23)&&!!tidy(m.formattedAddress)&&typeof m.registryKey==='string'&&!!m.registryKey;
const canonicalAddress=(value,m)=>registryKeyText(value)===registryKeyText(m.formattedAddress)?m.formattedAddress:value;
const MAX_REGISTRY_VARIANTS=12;
function registryAddressCandidates(model,raw){
 const text=tidy(raw),out=new Set();
 if(!text||lex.box.test(norm(text)))return [];
 const push=v=>{v=tidy(v);if(v&&v!==text)out.add(v);};
 // Symbol cleaning learned earlier, before verifying any changed string.
 const base=cleanText(model,'A',text).text;
 push(base);
 // A learned letter fragment may be noise; digits are never removed at an
 // address edge. Keep both versions of a separated single house-letter:
 // "166 I" could be 166I or a stray I. Check both, not the preferred one.
 for(const value of new Set([text,base])){
  for(const c of fragmentCandidates('A',value)){
   const r=model.fragments[c.key];
   if(r&&r.drop>=5&&!/\d/.test(c.token))push(c.text);
  }
  if(/\d\s+[a-z]$/i.test(value))push(value.replace(/(\d)\s+([a-z])$/i,'$1$2'));
  // Unlike an unverified suggestion, the register can disambiguate i/l and
  // rn/m. Include all learned alternatives, even with keep evidence.
  for(const c of innerCandidates('A',value)){
   const r=model.inner[c.key];if(r&&r.fix>=5)push(c.text);
  }
 }
 return [...out];
}
async function verifyAndCorrectAddress(model,raw,lookup){
 const original=tidy(raw);
 const check=(reason)=>({address:original,addressStatus:'check',addressCorrection:false,reason});
 if(!original||typeof lookup!=='function')return check('registryUnavailable');
 let exact;
 try{exact=await lookup(original);}catch(_){return check('registryUnavailable');}
 // An already valid original always wins, even if an OCR alternative also exists.
 if(exactPoint(exact))return {address:canonicalAddress(original,exact),addressStatus:'ok',addressCorrection:false,reason:'originalExact'};
 // Absence of coordinates, ambiguity or failed lookup is NOT a negative match.
 if(!exact?.registryNotFound)return check(exact?.registryAmbiguous?'ambiguousOriginal':'registryUnavailableOrIncomplete');
 const variants=registryAddressCandidates(model,original);
 if(!variants.length)return check('notFound');
 if(variants.length>MAX_REGISTRY_VARIANTS)return check('tooManyVariants');
 const found=new Map();
 for(const candidate of variants){
  let match;try{match=await lookup(candidate);}catch(_){return check('registryUnavailable');}
  if(exactPoint(match)){
   if(!found.has(match.registryKey))found.set(match.registryKey,{candidate,match});
   if(found.size>1)return check('ambiguousCorrection');
  }else if(!match?.registryNotFound)return check(match?.registryAmbiguous?'ambiguousCorrection':'registryUnavailableOrIncomplete');
 }
 if(found.size!==1)return check('notFound');
 const {candidate,match}=found.values().next().value;
 return {address:canonicalAddress(candidate,match),addressStatus:'ok',addressCorrection:true,originalAddress:original,reason:'correctedExact'};
}
// Integration seam for OCR2: known fields, never overwrite a carrier parser's record.
// Registry callback is local and is provided by RoutePilot, not this model.
async function reviewRecord(model,row,context={}){
 const name=cleanText(model,'N',row.name),address=cleanText(model,'A',row.address);
 const out={...row,name:name.text,address:address.text,addressStatus:'check'};
 if(typeof context.registryLookup==='function'){
  // Keep the original OCR address untouched when the registry cannot verify it.
  // Never send Packeta or Z-BOX data through the national-address correction.
  if(row.source==='packeta'||lex.box.test(norm(row.name))||lex.box.test(norm(row.address)))return {...row,addressStatus:'check'};
  return {...out,...await verifyAndCorrectAddress(model,row.address,context.registryLookup)};
 }
 if(out.address&&out.source!=='packeta'&&typeof context.lookupAddress==='function'){
  try{const match=await context.lookupAddress(out.address);
   const canonical=s=>norm(s).replace(/[^a-z0-9/]+/g,' ').replace(/\s*\/\s*/g,'/').trim();
   if(match&&!match.registryAmbiguous&&match.formattedAddress&&canonical(match.formattedAddress)===canonical(out.address)){out.address=match.formattedAddress;out.addressStatus='ok';}
  }catch(_){}
 }
 return out;
}
const api={version:RUNTIME_VERSION,modelVersion:VERSION,roles:ROLES,blockRoles:BLOCK_ROLES,assembleBlock,createModel,validate,stats,prepare,train,predictLine,cleanText,evaluate,reviewRecord,registryAddressCandidates,verifyAndCorrectAddress};
root.RoutePilotAI=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
