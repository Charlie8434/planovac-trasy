/* RoutePilot local document import 1.0: no customer data upload or persistence. */
(function(root){
'use strict';
const base=new URL('../import/',document.currentScript.src), MAX_BYTES=25*1024*1024, MAX_ROWS=5000,MAX_COLS=100,MAX_PAGES=50;
const tidy=x=>String(x??'').replace(/\s+/gu,' ').trim();
const norm=x=>tidy(x).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
const aliases={
 name:['nazov','nazov meno','nazov zakaznika','meno zakaznika','meno','meno a priezvisko','zakaznik','firma','prijemca','odberatel','nazev','jmeno','jmeno a prijmeni','prijemce','odberatel','recipient','customer','customer name','name','company','empfanger','kunde','kundenname','firma name','odbiorca','nazwa','nazwa odbiorcy','imie i nazwisko','imie','vorname','first name'],
 surname:['priezvisko','prijmeni','surname','last name','nachname','nazwisko'],
 address:['adresa','dorucovacia adresa','adresa dorucenia','adresa prijemcu','cela adresa','dorucovaci adresa','adresa prijemce','address','delivery address','full address','anschrift','adresse','zustelladresse','lieferadresse','adres','adres dostawy','adres odbiorcy','pelny adres'],
 street:['ulica','ulice','street','strasse','ul','ulica i numer','ulica a cislo','ulice a cislo','street and number','strasse hausnummer'],
 house:['cislo','cislo domu','popisne cislo','supisne cislo','orientacne cislo','cislo popisne','cislo orientacni','house number','hausnummer','nr domu','numer domu','numer'],
 city:['mesto','obec','mesto obec','city','town','municipality','ort','stadt','gemeinde','miasto','miejscowosc'],
 postcode:['psc','postove smerovacie cislo','zip','zip code','postal code','postcode','plz','postleitzahl','kod pocztowy'],
 country:['stat','krajina','zeme','country','land','staat','kraj'],
};
const keys=Object.keys(aliases);
const identify=x=>keys.find(k=>aliases[k].includes(norm(x)));
function infer(matrix){
 let best={header:-1,map:{},score:0};
 for(let i=0;i<Math.min(matrix.length,15);i++){
  const map={};
  matrix[i].forEach((v,j)=>{const k=identify(v);if(k&&map[k]===undefined)map[k]=j;});
  const score=Object.keys(map).length+(map.name!==undefined?2:0)+(map.address!==undefined||map.street!==undefined?2:0);
  if(score>best.score&&map.name!==undefined&&(map.address!==undefined||map.street!==undefined||map.city!==undefined))best={header:i,map,score};
 }
 return best;
}
function mappedRows(matrix,header,map){
 const indices=keys.map(k=>map[k]).filter(Number.isInteger);
 if(map.name===undefined||!['address','street','city'].some(k=>map[k]!==undefined))throw Error('Vyber stĺpec názvu a najmenej jeden adresný stĺpec.');
 if(new Set(indices).size!==indices.length)throw Error('Každý stĺpec môže byť priradený len raz.');
 const rows=[];
 for(const a of matrix.slice(header+1)){
  if(!a.some(tidy))continue;
  const get=k=>Number.isInteger(map[k])?tidy(a[map[k]]):'';
  if(identify(get('name'))==='name'&&(identify(get('address'))==='address'||identify(get('street'))==='street'))continue;
  const name=[get('name'),get('surname')].filter(Boolean).join(' ');
  const street=[get('street'),get('house')].filter(Boolean).join(' ');
  const address=[get('address'),street,[get('postcode'),get('city')].filter(Boolean).join(' '),get('country')].filter(Boolean).join(', ');
  if(name||address)rows.push({name,address,source:'file'});
 }
 return rows;
}
function parseCSV(text,delimiter){
 const scan=d=>{const out=[];let row=[],s='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){s+='"';i++;}else if(q||!s)q=!q;else s+=c;}
  else if(c===d&&!q){row.push(s);s='';}else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&text[i+1]==='\n')i++;row.push(s);if(row.some(tidy))out.push(row);row=[];s='';}else s+=c;
  if(out.length>MAX_ROWS||row.length>MAX_COLS)throw Error('Tabuľka prekračuje limit 5 000 riadkov alebo 100 stĺpcov.');}
 if(q)throw Error('CSV obsahuje neukončené úvodzovky.');row.push(s);if(row.some(tidy))out.push(row);return out;};
 if(delimiter)return scan(delimiter);
 const options=[';','\t',','].map(d=>{try{const data=scan(d);const sizes=data.slice(0,20).map(r=>r.length);const counts={};for(const n of sizes)if(n>1)counts[n]=(counts[n]||0)+1;return {data,score:Math.max(0,...Object.entries(counts).map(([n,m])=>m*100+Number(n)))};}catch(e){return {error:e,score:-1};}});
 options.sort((a,b)=>b.score-a.score);if(!options[0].data)throw options[0].error;return options[0].data;
}
function xml(s){if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('Nepovolená XML deklarácia.');const doc=new DOMParser().parseFromString(s,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Poškodená Excel tabuľka.');return doc;}
const elements=(e,n)=>Array.from(e.getElementsByTagNameNS('*',n));
const attr=(e,n)=>e.getAttribute(n);
function column(ref){let n=0;for(const c of (ref.match(/^[A-Z]+/i)||[''])[0].toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1;}
async function unzip(bytes){
 const b=new Uint8Array(bytes),dv=new DataView(b.buffer,b.byteOffset,b.byteLength),u16=o=>dv.getUint16(o,true),u32=o=>dv.getUint32(o,true);
 let end=-1;for(let p=b.length-22;p>=Math.max(0,b.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===b.length){end=p;break;}
 if(end<0||u16(end+4)||u16(end+6))throw Error('XLSX nie je platný ZIP alebo je rozdelený na časti.');
 const count=u16(end+10),size=u32(end+12),start=u32(end+16);if(count>3000||start+size>end)throw Error('Príliš veľký alebo poškodený XLSX.');
 const entries=new Map();let p=start,total=0;
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)throw Error('Poškodený index XLSX.');
  const flags=u16(p+8),method=u16(p+10),packed=u32(p+20),raw=u32(p+24),n=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42);
  if(p+46+n+extra+comment>end||flags&1||raw>40*1024*1024||(total+=raw)>100*1024*1024)throw Error('XLSX je šifrovaný alebo po rozbalení príliš veľký.');
  const name=new TextDecoder().decode(b.slice(p+46,p+46+n));if(entries.has(name))throw Error('Duplicitný obsah XLSX.');
  entries.set(name,{method,packed,raw,offset});p+=46+n+extra+comment;
 }
 return async name=>{
  const e=entries.get(name);if(!e)return null;
  const o=e.offset;if(o+30>start||u32(o)!==0x04034b50)throw Error('Poškodené dáta XLSX.');
  const begin=o+30+u16(o+26)+u16(o+28);if(begin+e.packed>start)throw Error('Poškodené dáta XLSX.');
  const data=b.subarray(begin,begin+e.packed);let decoded;
  if(e.method===0)decoded=data;
  else if(e.method===8){
   if(!root.DecompressionStream)throw Error('Tento prehliadač nevie rozbaliť XLSX. Aktualizuj ho alebo ulož Excel ako CSV.');
   const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let len=0;const chunks=[];
   try{while(true){const {value,done}=await reader.read();if(done)break;len+=value.length;if(len>e.raw)throw Error('Poškodená veľkosť XLSX.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
   decoded=new Uint8Array(len);let pos=0;for(const v of chunks){decoded.set(v,pos);pos+=v.length;}
  }else throw Error('Nepodporovaná kompresia XLSX.');
  if(decoded.length!==e.raw)throw Error('Poškodená veľkosť XLSX.');
  return new TextDecoder('utf-8',{fatal:true}).decode(decoded);
 };
}
function relPath(s){const parts=(s.startsWith('/')?s.slice(1):'xl/'+s).split('/'),out=[];for(const p of parts){if(p==='..')out.pop();else if(p&&p!=='.')out.push(p);}return out.join('/');}
async function readXLSX(bytes){
 const get=await unzip(bytes),wb=await get('xl/workbook.xml'),rels=await get('xl/_rels/workbook.xml.rels');if(!wb||!rels)throw Error('Chýba zošit Excel.');
 const references=new Map(elements(xml(rels),'Relationship').filter(e=>attr(e,'TargetMode')!=='External').map(e=>[attr(e,'Id'),relPath(attr(e,'Target')||'')]));
 const shared=await get('xl/sharedStrings.xml'),strings=shared?elements(xml(shared),'si').map(e=>elements(e,'t').map(t=>t.textContent).join('')):[];
 const styles=await get('xl/styles.xml'),numericFormats=[];
 if(styles){const sd=xml(styles),formats=new Map(elements(sd,'numFmt').map(e=>[attr(e,'numFmtId'),attr(e,'formatCode')]));
   const xf=elements(sd,'cellXfs')[0];if(xf)for(const e of elements(xf,'xf'))numericFormats.push(formats.get(attr(e,'numFmtId'))||'');
 }
 const fixedNumber=(v,style)=>{const f=numericFormats[Number(style)]||'';if(!/^0[0 -]*0$/.test(f)||!/^\d+$/.test(v))return v;
  const count=(f.match(/0/g)||[]).length;if(v.length>count)return v;let i=0;const digits=v.padStart(count,'0');return f.replace(/0/g,()=>digits[i++]);};
 const sheets=elements(xml(wb),'sheet').filter(e=>attr(e,'state')!=='hidden'&&attr(e,'state')!=='veryHidden').map(e=>({name:attr(e,'name'),path:references.get(attr(e,'r:id')||e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'))})).filter(s=>s.path&&s.path.startsWith('xl/'));
 if(!sheets.length)throw Error('Excel neobsahuje viditeľný hárok.');
 return {sheets:sheets.map(s=>s.name),async sheet(i){
   const f=await get(sheets[i]?.path);if(!f)throw Error('Hárok sa nepodarilo načítať.');
   const out=[];for(const r of elements(xml(f),'row')){
    const row=[];for(const c of elements(r,'c')){let j=column(attr(c,'r')||'');if(j<0)j=row.length;if(j>=MAX_COLS)continue;
     const t=attr(c,'t'),v=elements(c,'v')[0]?.textContent??'';
     if(t==='e')row[j]='';else if(t==='s')row[j]=strings[Number(v)]??'';else if(t==='inlineStr')row[j]=elements(c,'t').map(e=>e.textContent).join('');else row[j]=t==='n'||!t?fixedNumber(v,attr(c,'s')):v;
    }if(row.some(tidy)){out.push(Array.from({length:row.length},(_,j)=>row[j]??''));if(out.length>MAX_ROWS)throw Error('Hárok prekračuje 5 000 riadkov. Rozdeľ ho na menšie súbory.');}
   }return out;
 }};
}
async function openTable(file){
 if(file.size>MAX_BYTES)throw Error('Maximálna veľkosť súboru je 25 MB.');
 if(/\.xlsx$/i.test(file.name))return readXLSX(await file.arrayBuffer());
 if(/\.csv$/i.test(file.name)){const bytes=await file.arrayBuffer();let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{ text=new TextDecoder('windows-1250').decode(bytes); }const data=parseCSV(text.replace(/^\uFEFF/,''));return {sheets:['CSV'],sheet:async()=>data};}
 throw Error('Použi Excel .xlsx alebo .csv. Starý formát .xls najprv ulož ako .xlsx.');
}
// PDF lines are reconstructed by visual baseline and gaps, not PDF stream order.
function pdfLines(items){
 const groups=[];
 for(const item of items.filter(x=>x.str&&x.transform).sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])){
  const x=item.transform[4],y=item.transform[5],h=Math.abs(item.height||item.transform[3]||10);
  let group=groups.at(-1);if(!group||Math.abs(group.y-y)>Math.max(2,Math.min(h,group.h)*.28)){group={y,h,items:[]};groups.push(group);}
  group.items.push({x,w:item.width||0,t:item.str,h});
 }
 return groups.map(g=>{const cells=[];let prev=null;
  for(const s of g.items.sort((a,b)=>a.x-b.x)){if(!tidy(s.t))continue;const gap=prev?s.x-(prev.x+prev.w):0;if(!prev||gap>Math.max(12,g.h*1.6)){cells.push({x:s.x,text:tidy(s.t)});}else{let c=cells.at(-1);c.text+=((gap>g.h*.12||/\s$/.test(prev.t)||/^\s/.test(s.t))?' ':'')+tidy(s.t);}prev=s;}
  return {cells,text:cells.map(c=>c.text).join('  ')};
 }).filter(x=>x.text);
}
const headers=/^(?:(?:medzinarodny )?rozvozovy list|rozvozovy seznam|zustellliste|lista dostaw|delivery (?:list|manifest)|prijemca dorucovacia adresa|prijemce dorucovaci adresa|empfanger zustelladresse|odbiorca adres dostawy|testovacie udaje|testovaci udaje|strana \d+|page \d+|seite \d+|strona \d+)/;
const contact=/^(?:kontakt(?:na osoba|ni osoba)?|contact(?: person)?|ansprechpartner|zu handen|z hd|osoba kontaktowa|telefon|tel|phone|mobile|email|pocet pl|dobierk\w*|dobirk\w*|pobranie|nachnahme|liczba paczek|pakete)\b/;
const looksAddress=s=>/\p{L}/u.test(s)&&/\d/.test(s)&&(/(?:\s|,)\d+[a-z]?(?:\/\d+[a-z]?)?(?:\s|,|$)/i.test(s)||/^\d{2,5}(?:[- ]\d{2,3})?\s+\p{L}/u.test(s));
function textPairs(lines){
 const out=[];let pending=null;
 const flush=()=>{if(pending)out.push(pending);pending=null;};
 for(const raw of lines){const s=tidy(raw),n=norm(s);if(!s||headers.test(n)||/^\d+\s*\/\s*\d+$/.test(s)||contact.test(n)||s===',')continue;
  const sep=s.indexOf('@');if(sep>0){flush();out.push({name:tidy(s.slice(0,sep)),address:tidy(s.slice(sep+1)),source:'pdf'});continue;}
  if(looksAddress(s)){
   if(pending&&!pending.address){pending.address=s;flush();}else out.push({name:'',address:s,source:'pdf'});
  }else{flush();pending={name:s,address:'',source:'pdf'};}
 }flush();return out;
}
function pdfRows(lines){
 for(let i=0;i<Math.min(lines.length,20);i++){
  const cols=lines[i].cells;if(cols.length<2)continue;
  const inferred=infer([cols.map(c=>c.text)]);if(inferred.header<0)continue;
  const matrix=[cols.map(c=>c.text)];
  for(const row of lines.slice(i+1)){if(headers.test(norm(row.text)))continue;const values=cols.map(()=>[]);
   for(const c of row.cells){let k=0;for(let j=1;j<cols.length;j++)if(c.x>=cols[j].x-4)k=j;values[k].push(c.text);}
   matrix.push(values.map(a=>a.join(' ')));
  }
  return mappedRows(matrix,0,inferred.map).map(r=>({...r,source:'pdf'}));
 }
 return textPairs(lines.map(r=>r.text));
}
let pdfModule;
function simplePDFRows(lines){
 for(let i=0;i<Math.min(lines.length,20);i++){
  const cols=lines[i].cells;if(cols.length<2)continue;
  const m=infer([cols.map(c=>c.text)]);if(m.header>=0)return pdfRows(lines);
 }
 const pairs=textPairs(lines.map(r=>r.text));
 return pairs.length>0&&pairs.every(r=>r.name&&r.address)?pairs:null;
}
async function readPDF(file,{onProgress=()=>{},recognize,documentModel=null,legacy=false}={}){
 if(file.size>MAX_BYTES)throw Error('Maximálna veľkosť PDF je 25 MB.');
 if(!pdfModule)pdfModule=import(new URL('pdfjs/pdf.min.mjs',base).href).catch(e=>{pdfModule=null;throw e;});
 const pdfjs=await pdfModule;pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs/pdf.worker.min.mjs',base).href;
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,cMapUrl:new URL('pdfjs/cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('pdfjs/standard_fonts/',base).href,wasmUrl:new URL('pdfjs/wasm/',base).href,iccUrl:new URL('pdfjs/iccs/',base).href,enableXfa:false,stopAtErrors:true});
 task.onPassword=()=>{task.destroy();};
 const rows=[],issues=[],review=[],rawPages=[],methods=new Set(),details=[];let doc;
 try{
  doc=await task.promise;if(doc.numPages>MAX_PAGES)throw Error('PDF má viac než 50 strán. Rozdeľ ho na menšie súbory.');
  for(let i=1;i<=doc.numPages;i++){onProgress('PDF '+i+' / '+doc.numPages);let page,canvas;
   try{page=await doc.getPage(i);const content=await page.getTextContent(),lines=pdfLines(content.items);
    let parsed;
    if(lines.map(x=>x.text).join('').replace(/\s/g,'').length<12){
     if(!recognize)throw Error('Sken potrebuje OCR.');
     const initial=page.getViewport({scale:1}),scale=Math.min(2.5,3200/Math.max(initial.width,initial.height),Math.sqrt(6500000/(initial.width*initial.height))),viewport=page.getViewport({scale});
     canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
     await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport}).promise;
     const blob=await new Promise((resolve,reject)=>canvas.toBlob(x=>x?resolve(x):reject(Error('Stranu sa nepodarilo previesť na obrázok.')),'image/png'));
     const result=await recognize(blob,i,documentModel,legacy);
     if(Array.isArray(result)){parsed=result;methods.add('pôvodné OCR');}
     else{parsed=result.rows;rawPages.push(result.raw||'');review.push(...(result.review||[]));methods.add(result.method||'AI OCR');}
    }else{
     const raw=root.RPDocumentImport?.alignedCells(lines)||lines.map(r=>r.text).join('\n');rawPages.push(raw);
     if(legacy){parsed=pdfRows(lines);methods.add('pôvodný import');}
     else{
      const simple=simplePDFRows(lines);
      if(simple){parsed=simple;methods.add('priame dvojice/stĺpce');}
      else{const result=root.RPDocumentImport.extract(raw,documentModel,'pdf');parsed=result.rows;review.push(...result.review.map(r=>({...r,page:i})));methods.add('AI dokumentov ('+result.layout+')');}
     }
    }
    if(!parsed.length)issues.push(i);else rows.push(...parsed);
   }catch(e){issues.push(i);details.push('Strana '+i+': '+String(e.message||e));onProgress(details.at(-1));}
   finally{if(canvas){canvas.width=1;canvas.height=1;}page?.cleanup();}
   if(rows.length>MAX_ROWS)throw Error('PDF prekračuje 5 000 zastávok.');
  }
 }finally{await task.destroy().catch(()=>{});}
 return {rows,issues,review,rawPages,methods:[...methods],details};
}
root.RPFileImport324={openTable,parseCSV,readXLSX,infer,mappedRows,pdfLines,pdfRows,textPairs,simplePDFRows,readPDF,keys};
})(globalThis);
