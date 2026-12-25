/* RoutePilot AI 1.5.0: supervised sequence lab, no customer strings in model.
   Feature buckets contain fixed linguistic/structural features, never arbitrary word hashes. */
(function(root){
'use strict';
const Legacy=typeof module==='object'&&module.exports?require('./ai.js'):root.RoutePilotAI;
const localities=new Set((typeof module==='object'&&module.exports?require('./localities.js'):root.RPAILocalities)||[]);
const SIZE=8192,K=5,VERSION='rp-document-sequence-v1',LABELS=['I','N-start','N','A-start','A'];
const tidy=s=>String(s??'').trim().replace(/\s+/gu,' ');
const fold=s=>String(s??'').toLowerCase().replace(/ł/g,'l').replace(/ß/g,'ss').normalize('NFD').replace(/\p{M}/gu,'');
const locality=s=>fold(s).replace(/[^a-z0-9]+/g,' ').trim();
const voc=new Set(('t rp comfort scan sken skan tel telefon kontakt kontaktná osoba contact ansprechpartner empfänger príjemca příjemce odbiorca nadawca objednal auftraggeber vykládka entladestelle rozładunek ulice straße strasse ulica ort mesto obec miejscowość plz psč psc kod pocztowy doručenie doručení zustellung dostawa adresa adresse adres delivery date vytlačené vytištěno gedruckt wydrukowano stredisko středisko depot oddział strana seite stránka rz vodič hmot váha waga gewicht dobierka dobírka nachnahme pobranie qty ks szt stk bal packst opak krt pal kus box bal pk eur pln kč scan status celkom celkem gesamt razem poznámka hinweis uwagi nr číslo obj zlecenia sendungsnr prepravná zmluva smlouva doklad test neplatný ano áno nie ne ja nein tak nie ul al pl nám namestie nábrežie trieda cesta č č.p č.ev súp gasse platz weg straße strasse aleja osiedle rondo s r o a spol gmbh gesmbh ag kg og egen eu sp z oo sc sa phu fhu pphu ing mgr bc mudr mvdr judr phd dr prof mag di dipl ma msc csc mba llm').split(' ').map(fold));
const meta=/^(?:comfort|scan|sken|skan|tel|telefon|kontakt|kontaktn[ai]|osoba|ansprechpartner|pozn[aá]mka|hinweis|uwagi|dobierka|dobirka|nachnahme|pobranie|vytlacene|vytisteno|gedruckt|wydrukowano|stredisko|depot|oddzial|strana|seite|celkom|celkem|gesamt|razem|rz|vodic|prepravna|zmluva|doklad|sendungsnr)$/;
const street=/^(?:ul|al|pl|ulica|ulice|namestie|namesti|nabrezie|trieda|cesta|aleja|osiedle|rondo|plac|gasse|platz|weg|strasse|str|c|cp|cev|sup)$/;
const legal=/^(?:s|r|o|a|spol|gmbh|gesmbh|ag|kg|og|egen|eu|sp|z|oo|sc|sa|sro|phu|fhu|pphu|k|v|n)$/;
const pack=/^(?:krt|pal|kus|box|bal|pk|eur|pln|kc|stk|szt|ks)$/;
const title=/^(?:ing|mgr|bc|mudr|mvdr|judr|phd|dr|prof|mag|di|dipl|ma|msc|csc|mba|llm|rndr|phdr|doc|inz)$/;
function classify(t){
 const w=fold(t).replace(/[^a-z0-9]+/g,'');
 if(/^[,;|]$/.test(t))return 'separator';
 if(/^rp[-a-z0-9]*\d/i.test(t)||/^\d{7,}$/.test(t))return 'id';
 if(/^\d{1,2}[.:]\d{2}(?:\.\d{2,4})?$/.test(t)||/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(t))return 'date';
 if(/^\d{2}-\d{3}$/.test(t))return 'zip';
 if(/^\d+[a-z]?(?:\/\d*[a-z]?)?$/i.test(t))return t.includes('/')?'house':t.length===4||t.length===5?'num4':'num';
 if(/^\d+[.,]\d+$/.test(t))return 'decimal';
 if(meta.test(w))return 'meta';
 if(street.test(w)||/(?:strasse|gasse|platz|weg|allee|str)$/i.test(w))return 'street';
 if(legal.test(w)||/^(?:sro|aso|spzoo|gmbh|gesmbh|s\.r\.o\.)$/.test(w))return 'legal';
 if(title.test(w))return 'title';
 if(pack.test(w))return 'pack';
 if(!/\p{L}/u.test(t))return 'symbol';
 return t===t.toUpperCase()?'upper':/^\p{Lu}/u.test(t)?'capital':'lower';
}
function tokenize(raw){
 const list=[];let line=0,prevEnd=0;
 for(const m of raw.matchAll(/[^\s,;|]+|[,;|]/gu)){
  const gap=raw.slice(prevEnd,m.index);line+=(gap.match(/\n/g)||[]).length;
  const t=m[0],n=locality(t),w=fold(t).replace(/[^a-z0-9]+/g,'');
  list.push({t,n,w,k:classify(t),start:m.index,end:m.index+t.length,line,gap,loc:'0'});prevEnd=m.index+t.length;
 }
 let beg=0;
 while(beg<list.length){let end=beg+1;while(end<list.length&&list[end].line===list[beg].line)end++;
  const lineTokens=list.slice(beg,end),first=lineTokens[0],second=lineTokens[1],code=(first.w==='t'&&second?.k==='id')||first.k==='id';
  const hasSep=lineTokens.some(x=>x.t===';'||x.t==='|'),hadMeta=lineTokens.some(x=>x.k==='meta'),big=lineTokens.some(x=>x.k==='id');
  for(let i=beg;i<end;i++){const x=list[i];x.pos=i-beg;x.rev=end-i-1;x.len=end-beg;x.profile=(code?'code':hasSep?'sep':hadMeta?'meta':big?'id':'plain');x.first=first.k;x.firstWord=voc.has(first.w)?first.w:'~';x.col=Math.min(8,lineTokens.slice(0,i-beg).filter(y=>y.t===';'||y.t==='|'||/ {2,}|\t/.test(y.gap)).length);x.lineStart=tidy(first.t).endsWith(':')?'label':first.k;}
  for(let i=beg;i<end;i++){if(!list[i].n||list[i].k==='id'||list[i].k==='num'||list[i].k==='num4')continue;let phrase='',best=0;
   for(let j=i;j<Math.min(end,i+6);j++){if(!list[j].n||['id','num','num4','house','zip','separator'].includes(list[j].k))break;phrase+=(phrase?' ':'')+list[j].n;if(localities.has(phrase))best=j-i+1;}
   if(best){for(let j=i;j<i+best;j++)list[j].loc=best===1?'S':j===i?'B':j===i+best-1?'E':'M';i+=best-1;}
  }
  beg=end;
 }
 return list;
}
const cache=new Map();
function hash(f){let n=cache.get(f);if(n!==undefined)return n;let h=2166136261;for(let i=0;i<f.length;i++)h=Math.imul(h^f.charCodeAt(i),16777619);n=(h>>>0)%SIZE;if(cache.size<100000)cache.set(f,n);return n;}
const bin=n=>n<5?String(n):n<10?'5-9':n<20?'10-19':'20+';
function features(ts,i){
 const x=ts[i],p=ts[i-1],q=ts[i+1],pp=ts[i-2],qq=ts[i+2];
 const w=v=>v&&voc.has(v.w)?v.w:'~',shape=v=>v?v.k+'/'+v.loc:'^';
 const gap=v=>!v?'end':v.gap.includes('\n')?'line':/ {2,}|\t/.test(v.gap)?'col':v.gap?'space':'touch';
 const same=(a,b)=>a&&b&&a.line===b.line?'y':'n';
 const f=['bias','k='+x.k,'loc='+x.loc,'w='+w(x),'p='+shape(p),'q='+shape(q),'pp='+shape(pp),'qq='+shape(qq),'pw='+w(p),'qw='+w(q),'pos='+bin(x.pos),'rev='+bin(x.rev),'line='+x.profile,'first='+x.first,'firstWord='+x.firstWord,'firstWord/k='+x.firstWord+'/'+x.k,'firstWord/pos='+x.firstWord+'/'+bin(x.pos),'firstWord/rev='+x.firstWord+'/'+bin(x.rev),'col='+x.col,'gap='+gap(x),'after='+gap(q),'lineStart='+x.lineStart,'colon='+String(x.t.endsWith(':')),'len='+bin(x.t.length),'slash='+String(x.t.includes('/')),'k/loc='+shape(x),'k/p='+x.k+'/'+shape(p),'k/q='+x.k+'/'+shape(q),'k/gap='+x.k+'/'+gap(x),'k/pos='+x.k+'/'+bin(x.pos),'loc/p='+x.loc+'/'+shape(p),'loc/q='+x.loc+'/'+shape(q),'profile/k='+x.profile+'/'+x.k,'profile/pos='+x.profile+'/'+bin(x.pos),'profile/col='+x.profile+'/'+x.col,'profile/w='+x.profile+'/'+w(x),'near='+shape(p)+'/'+shape(x)+'/'+shape(q),'same='+same(p,x)+'/'+same(x,q),'endmeta='+x.k+'/'+x.lineStart];
 return f.map(hash);
}
function fresh(){return {format:VERSION,documents:0,tokens:0,batches:0,weights:Array(SIZE*K).fill(0),transitions:Array((K+1)*K).fill(0),trainedFiles:[]};}
function validateDoc(d){
 if(!d)return fresh();
 if(d.format!==VERSION||!Number.isSafeInteger(d.documents)||d.documents<0||!Number.isSafeInteger(d.tokens)||d.tokens<0||!Number.isSafeInteger(d.batches)||d.batches<0)throw Error('Invalid document model');
 const check=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=100000000);
 if(!check(d.weights,SIZE*K)||!check(d.transitions,(K+1)*K)||!Array.isArray(d.trainedFiles)||d.trainedFiles.length>10000||!d.trainedFiles.every(x=>/^[a-f0-9]{64}$/.test(x))||new Set(d.trainedFiles).size!==d.trainedFiles.length)throw Error('Invalid sequence weights');
 return {format:VERSION,documents:d.documents,tokens:d.tokens,batches:d.batches,weights:d.weights.slice(),transitions:d.transitions.slice(),trainedFiles:d.trainedFiles.slice()};
}
function annotations(doc,ts){
 if(typeof doc.raw_text!=='string'||!Array.isArray(doc.spans)||!Array.isArray(doc.expected_stops))throw Error('Invalid corpus document');
 let last=0;
 for(const p of doc.spans){if(!Number.isSafeInteger(p.start)||!Number.isSafeInteger(p.end)||p.start<last||p.end<=p.start||p.end>doc.raw_text.length||doc.raw_text.slice(p.start,p.end)!==p.text||!['N','D','A','C','I'].includes(p.role))throw Error('Invalid corpus span '+doc.document_id);last=p.end;}
 let j=0,prevSpan=-1;
 return ts.map(t=>{while(j<doc.spans.length&&doc.spans[j].end<=t.start)j++;
  const p=doc.spans[j];if(!p||p.start>=t.end||p.end<=t.start)return 0;
  if(p.start>t.start||p.end<t.end)throw Error('Token crosses annotation boundary '+doc.document_id+' '+t.t);
  const beginning=j!==prevSpan;prevSpan=j;
  return p.role==='N'?(beginning?1:2):p.role==='D'?2:p.role==='A'?(beginning?3:4):p.role==='C'?4:0;
 });
}
function emission(weights,fs){const z=new Int32Array(K);for(const h of fs){const off=h*K;for(let k=0;k<K;k++)z[k]+=weights[off+k];}return z;}
function decode(weights,tr,fs){
 const prev=new Float64Array(K),curr=new Float64Array(K),back=new Uint8Array(fs.length*K);
 if(!fs.length)return [];
 let e=emission(weights,fs[0]);for(let k=0;k<K;k++)prev[k]=e[k]+tr[K*K+k];
 for(let i=1;i<fs.length;i++){e=emission(weights,fs[i]);for(let k=0;k<K;k++){let best=-Infinity,idx=0;for(let j=0;j<K;j++){const v=prev[j]+tr[j*K+k];if(v>best){best=v;idx=j;}}curr[k]=best+e[k];back[i*K+k]=idx;}prev.set(curr);}
 let k=0;for(let j=1;j<K;j++)if(prev[j]>prev[k])k=j;
 const out=Array(fs.length);for(let i=fs.length-1;i>=0;i--){out[i]=k;k=back[i*K+k];}return out;
}
// Structured perceptron with supervised gold transition and feature updates.
function trainDocument(state,doc){
 const ts=tokenize(doc.raw_text),y=annotations(doc,ts),fs=ts.map((_,i)=>features(ts,i));
 const pred=decode(state.weights,state.transitions,fs);let errors=0;
 for(let i=0;i<y.length;i++){
  if(y[i]!==pred[i]){errors++;for(const h of fs[i]){state.weights[h*K+y[i]]++;state.weights[h*K+pred[i]]--;}}
  const p=i?y[i-1]:K,q=i?pred[i-1]:K;if(p!==q||y[i]!==pred[i]){state.transitions[p*K+y[i]]++;state.transitions[q*K+pred[i]]--;}
 }
 state.documents++;state.tokens+=ts.length;
 return {tokens:ts.length,errors};
}

// Optional geometry retained in raw text (spaces/tabs). Generic header vocabulary;
// no carrier name or company-specific format. Only runs on a clearly aligned table.
// Coordinates/spacing come from the supplied text; no addresses are invented.
function alignedTable(raw){
 const lines=raw.split(/\r?\n/);
 const nHeader=/\b(?:vykl[aá]dka|pr[ií]jemca|p[rř][ií]jemce|empf[aä]nger|entladestelle|odbiorca|roz[łl]adunek)\b/i;
 const aHeader=/\b(?:ulice|ulica|stra(?:ß|ss)e|zustelladresse|adres dostawy|adresa doru[cč]enia|doru[cč]ovac[ií] adresa)\b/i;
 const iHeader=/\b(?:objednal|auftraggeber|nadawca|odosielate[lľ]|odes[ií]latel)\b/i;
 const order=/^\s*(?:[A-Z]{1,3}\s+)?(?:[A-Z]{1,5}-)?\d{7,}\s{2,}/i;
 let h=null;
 for(let i=0;i<Math.min(lines.length,50);i++){
  const line=lines[i],n=nHeader.exec(line),a=aHeader.exec(line),f=iHeader.exec(line);
  if(n&&a&&f&&n.index+10<a.index&&a.index+8<f.index&&/\s{2,}/.test(line)){h={i,n:n.index,a:a.index,f:f.index};break;}
 }
 if(!h)return null;
 let offsets=[],starts=[];
 for(let i=h.i+1;i<lines.length;i++){let line=lines[i];if(!order.test(line))continue;
  const cells=[...line.matchAll(/\S(?:.*?\S)?(?=\s{2,}|$)/g)].map(m=>({t:m[0],x:m.index}));
  // Candidate cell starts nearest to header positions, excluding shipment ID.
  const rec=cells.filter(c=>Math.abs(c.x-h.n)<=9).sort((a,b)=>Math.abs(a.x-h.n)-Math.abs(b.x-h.n))[0];
  const adr=cells.filter(c=>Math.abs(c.x-h.a)<=11&&c.x>=h.n+12).sort((a,b)=>Math.abs(a.x-h.a)-Math.abs(b.x-h.a))[0];
  const send=cells.filter(c=>Math.abs(c.x-h.f)<=7&&c.x>h.a+5).sort((a,b)=>Math.abs(a.x-h.f)-Math.abs(b.x-h.f))[0];
  if(rec&&adr&&send&&rec.x<adr.x&&adr.x<send.x)offsets.push({i,rec,adr,send});
  starts.push(i);
 }
 if(starts.length<2||offsets.length<Math.ceil(starts.length*.8))return null;
 const matches=new Map(offsets.map(o=>[o.i,o]));
 const records=[],review=[];
 for(let j=0;j<starts.length;j++){
  const i=starts[j],m=matches.get(i),next=starts[j+1]??lines.length;
  if(!m){review.push({name:'',address:'',reason:'Nejasné stĺpce v riadku '+(i+1),raw:tidy(lines[i]),needsReview:true});continue;}
  let name=m.rec.t,city='';
  const ts=tokenize(name);
  // A locality at the end of the recipient column is an observed address field.
  for(let k=0;k<ts.length;k++)if(k>0&&localities.has(locality(name.slice(ts[k].start)))){city=tidy(name.slice(ts[k].start));name=tidy(name.slice(0,ts[k].start));break;}
  let address=m.adr.t;
  for(let k=i+1;k<next;k++){
   const line=lines[k];
   if(/^\s*(?:tel\.?|telefon|scan|sken|skan|pozn[aá]mka|hinweis|uwagi|testovac|celkom|celkem|gesamt|razem)\b/i.test(line))continue;
   const cell=[...line.matchAll(/\S(?:.*?\S)?(?=\s{2,}|$)/g)].find(c=>Math.abs(c.index-m.adr.x)<=9&&c.index<h.f-5&&c.index>h.n+10);
   if(cell&&/^(?:\d+[A-Za-z]?(?:\/\d+[A-Za-z]?)?|\/\d+[A-Za-z]?|[\p{L}]{1,4})$/u.test(tidy(cell[0])))address+=' '+tidy(cell[0]);
  }
  address=tidy((city?city+', ':'')+address).replace(/\s+\/\s*(?=\d)/g,'/');
  const item={name,address,needsReview:true,reason:!city?'Obec v stĺpci príjemcu nerozpoznaná':!(/\d/.test(address))?'Adresa bez čísla':'Skontroluj navrhnutú zastávku',line:i+1};
  if(name&&address)records.push(item);else review.push(item);
 }
 return {records,review,tokens:tokenize(raw).length,layout:'aligned-header'};
}

function extractStops(model,raw){
 const d=model.documentAI||model;if(!d?.documents)return {records:[],review:[],message:'Najprv nauč model korpusom.',tokens:0};
 if(typeof raw!=='string'||raw.length>2000000)throw Error('Surový text je príliš veľký.');
 const table=alignedTable(raw);if(table)return table;
 const ts=tokenize(raw),fs=ts.map((_,i)=>features(ts,i)),y=decode(d.weights,d.transitions,fs),records=[],review=[];
 let rec=null,lastRole=0,lastToken=null;
 function flush(){
  if(!rec)return;
  const name=tidy(rec.n.join(' ')),address=tidy(rec.a.join(' ')).replace(/\s+([,;])/g,'$1').replace(/\/\s+(?=\d)/g,'/');
  if(name||address){const item={name,address,needsReview:true,reason:!name?'Chýba názov':!address?'Chýba adresa':!(/\d/.test(address))?'Adresa bez čísla':'Skontroluj navrhnutú zastávku',start:rec.start,end:rec.end};if(name&&address)records.push(item);else review.push(item);}
  rec=null;lastRole=0;lastToken=null;
 }
 for(let i=0;i<ts.length;i++){
  const t=ts[i],k=y[i];if(k===0){lastRole=0;lastToken=null;continue;}
  if(k===1){flush();rec={n:[],a:[],start:t.start,end:t.end};}
  if(!rec){rec={n:[],a:[],start:t.start,end:t.end};}
  if(k===3&&rec.a.length){flush();rec={n:[],a:[],start:t.start,end:t.end};}
  if(k===2&&rec.a.length){flush();rec={n:[],a:[],start:t.start,end:t.end};}
  const role=k===1||k===2?'n':'a',arr=rec[role];
  if(lastRole===role&&lastToken&&arr.length){const gap=raw.slice(lastToken.end,t.start);arr[arr.length-1]+=gap+t.t;}else arr.push(t.t);
  rec.end=t.end;lastRole=role;lastToken=t;
 }
 flush();
 // Repeated order identifiers provide a generic document boundary cue. Restrict
 // output to at most one proposal starting on each anchored line (not footer
 // or subsequent contact). Keep other predictions explicitly for review.
 const anchors=[];for(const m of raw.matchAll(/^\s*(?:[A-Z]{1,3}\s+)?(?:[A-Z]{1,5}-)?\d{7,}[ \t]+(?=\S)/gm)){const x=m.index+m[0].length;anchors.push({start:m.index,body:x,lineEnd:raw.indexOf('\n',x)===-1?raw.length:raw.indexOf('\n',x)});}
 if(anchors.length>=3){
  const kept=[],used=new Set();
  for(let i=0;i<anchors.length;i++){
   const a=anchors[i],end=anchors[i+1]?.start??raw.length;
   const good=records.filter(r=>r.start>=a.body&&r.start<a.lineEnd&&r.end<=end);
   if(good.length===1){kept.push(good[0]);used.add(good[0]);}
   else{review.push({name:'',address:'',reason:good.length?'Viac kandidátov pri jednom čísle zásielky':'Pri čísle zásielky chýba jednoznačný návrh',raw:tidy(raw.slice(a.body,a.lineEnd)),needsReview:true});}
  }
  for(const r of records)if(!used.has(r))review.push({...r,reason:'Mimo jednoznačného bloku čísla zásielky'});
  return {records:kept,review,tokens:ts.length,layout:'repeated-id'};
 }
 return {records,review,tokens:ts.length};
}
const baseValidate=Legacy.validate,baseCreate=Legacy.createModel,baseTrain=Legacy.train;
function validate(m){const b=baseValidate(m);if(m.documentAI)b.documentAI=validateDoc(m.documentAI);return b;}
function createModel(){return baseCreate();}
function train(model,rows,options){const out=baseTrain(model,rows,options);if(model.documentAI)out.model.documentAI=validateDoc(model.documentAI);return out;}
const API={...Legacy,version:'1.5.0',validate,createModel,train,documentVersion:VERSION,createDocumentModel:fresh,validateDocument:validateDoc,trainDocument,extractStops,tokenize,annotations};
root.RoutePilotAI=API;if(typeof module==='object'&&module.exports)module.exports=API;
})(globalThis);
