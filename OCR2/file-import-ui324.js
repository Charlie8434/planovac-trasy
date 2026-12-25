(function(root){
'use strict';
const $=id=>document.getElementById(id),api=()=>root.RPFileImport324;
let book=null,matrix=[],pdf=null,sheetAI=null,loaded=null;
const labels={name:'Názov / meno',surname:'Priezvisko (voliteľné)',address:'Celá adresa',street:'Ulica',house:'Číslo domu',city:'Mesto / obec',postcode:'PSČ',country:'Krajina'};
function option(value,text){const o=document.createElement('option');o.value=value;o.textContent='Import 2.3.44 · '+text;o.setAttribute('data-no-translate','');return o;}
function status(text){$('fileImportStatus').textContent='Import 2.3.44 · '+text;}
function reset(){book=null;matrix=[];pdf=null;sheetAI=null;loaded=null;$('excelUseAI').checked=false;$('legacyPDF').checked=false;$('fileImportDiag').hidden=true;$('fileImportRaw').value='';$('documentFile').value='';$('excelMapping').hidden=true;$('fileImportCheck').disabled=true;$('fileImportPreview').replaceChildren();status('');}
function updateMap(){
 const h=Number($('excelHeader').value),max=Math.min(100,Math.max(0,...matrix.map(r=>r.length)));
 const found=api().infer(h<0?[]:[matrix[h]||[]]).map;
 const container=$('excelColumns');container.replaceChildren();
 for(const k of api().keys){
  const field=document.createElement('div');field.className='field';
  const label=document.createElement('label');label.className='label';label.htmlFor='excelCol_'+k;label.textContent=labels[k];
  const select=document.createElement('select');select.id='excelCol_'+k;select.className='control';select.append(option('','—'));
  for(let i=0;i<max;i++){
   const example=(h>=0?matrix[h]?.[i]:matrix[0]?.[i])||'';
   const col=(i<26?String.fromCharCode(65+i):String.fromCharCode(64+Math.floor(i/26))+String.fromCharCode(65+i%26));
   select.append(option(String(i),col+(example?' · '+String(example).slice(0,65):'')));
  }
  if(found[k]!==undefined)select.value=String(found[k]);
  select.onchange=preview;field.append(label,select);container.append(field);
 }
 preview();
}
function currentRows(){
 if(pdf)return pdf.rows;
 if($('excelUseAI').checked){if(!sheetAI)throw Error('Najprv spracuj hárok pomocou AI.');return sheetAI.rows;}
 const map={};
 for(const k of api().keys){const v=$('excelCol_'+k)?.value;if(v!==undefined&&v!=='')map[k]=Number(v);}
 return api().mappedRows(matrix,Number($('excelHeader').value),map);
}
function preview(){
 const box=$('fileImportPreview');box.replaceChildren();let rows;
 try{rows=currentRows();}catch(e){status(String(e.message||e));$('fileImportCheck').disabled=true;return;}
 const incomplete=rows.filter(r=>!isCompleteOCRStop(r)).length;
 const extra=pdf||sheetAI;
 const methods=pdf?.methods?.join(', ')||(sheetAI?'AI dokumentov':book?'Mapované stĺpce':'');
 status(rows.length+' záznamov'+(incomplete?' · '+incomplete+' neúplných – doplň alebo odstráň pri kontrole.':'')+(methods?' · '+methods:'')+(pdf&&!$('legacyPDF').checked?(loaded?.active?' · dokumentový model: '+loaded.documents+' dokumentov':' · AI model nedostupný: '+(loaded?.reason||'neznáma príčina')):'')+(extra?.review?.length?' · '+extra.review.length+' odložených návrhov – pozri diagnostiku.':'')+(pdf?.issues.length?' · PDF bez výsledku, strany: '+pdf.issues.join(', ')+'. '+(pdf.details||[]).join(' '):''));
 if(extra){const diag=[...(pdf?.rawPages||[]),sheetAI?.raw||'',...(extra.review||[]).map(r=>'ODLOŽENÉ: '+(r.name||'')+' @ '+(r.address||'')+' — '+(r.reason||'')+' '+(r.raw||'')),...(extra.details||[])].filter(Boolean).join('\n\n');$('fileImportRaw').value=diag;$('fileImportDiag').hidden=!diag;}
 for(const r of rows.slice(0,8)){const div=document.createElement('div');div.className='file-preview-row';const n=document.createElement('strong');n.textContent=r.name||'[chýba názov]';const a=document.createElement('div');a.textContent=r.address||'[chýba adresa]';div.append(n,a);box.append(div);}
 if(rows.length>8){const p=document.createElement('p');p.className='note';p.textContent='Náhľad prvých 8 záznamov. Všetky budú dostupné pri kontrole.';box.append(p);}
 $('fileImportCheck').disabled=!rows.length;
}
async function loadSheet(){
 matrix=await book.sheet(Number($('excelSheet').value));
 const h=$('excelHeader');h.replaceChildren(option('-1','Bez hlavičky'));
 for(let i=0;i<Math.min(matrix.length,15);i++)h.append(option(String(i),'Riadok '+(i+1)+' · '+matrix[i].filter(Boolean).join(' | ').slice(0,90)));
 h.value=String(api().infer(matrix).header);sheetAI=null;$('excelUseAI').checked=Number(h.value)<0;$('excelMappingControls').hidden=$('excelUseAI').checked;if($('excelUseAI').checked)await applyExcelAI();else updateMap();
}
async function applyExcelAI(){
 sheetAI=null;$('excelMappingControls').hidden=$('excelUseAI').checked;
 if(!$('excelUseAI').checked){$('fileImportDiag').hidden=true;updateMap();return;}
 status('Rozpoznávam surové údaje hárka…');$('fileImportCheck').disabled=true;
 try{if(!loaded)loaded=await root.RPDocumentImport.load();const raw=root.RPDocumentImport.matrixText(matrix);sheetAI={...root.RPDocumentImport.extract(raw,loaded,'file'),raw};preview();}
 catch(e){status(String(e.message||e));$('fileImportCheck').disabled=true;}
}
async function toggleExcelAI(){
 if(ocrRunning||!book)return;
 ocrRunning=true;$('documentFile').disabled=true;$('excelSheet').disabled=true;
 try{await applyExcelAI();}finally{ocrRunning=false;$('documentFile').disabled=false;$('excelSheet').disabled=false;updateImportChecks();}
}
async function switchSheet(){
 if(!book||ocrRunning)return;
 ocrRunning=true;$('fileImportCheck').disabled=true;$('documentFile').disabled=true;$('excelSheet').disabled=true;
 try{await loadSheet();}catch(e){matrix=[];$('fileImportPreview').replaceChildren();status(String(e.message||e));$('fileImportCheck').disabled=true;}
 finally{ocrRunning=false;$('documentFile').disabled=false;$('excelSheet').disabled=false;updateImportChecks();}
}
async function recognize(blob,pageNo,documentModel,legacy){
 await root.OCR2LoadLibrary();
 const result=await root.OCR2Engine.recognize([{id:String(pageNo),name:'PDF '+pageNo,blob,rotation:0,crop:null}],{languages:['slk','ces','deu','pol','eng'],mode:'contrast',psm:3,scale:1},{onProgress:m=>status('PDF '+pageNo+' · OCR '+Math.round(m.progress*100)+' %')});
 const page=result.pages[0];if(!page||page.error)throw Error(page?.error||'OCR bez výsledku.');
 page.number=pageNo;
 if(!legacy&&root.OCR2Detector.detect(page)!=='packeta'){
  const raw=root.RPDocumentImport.photoText(page);
  return {...root.RPDocumentImport.extract(raw,documentModel,'pdf'),raw,method:'AI OCR'};
 }

 // Only documented carrier formats use their existing parser. Ordinary PDF
 // documents use direct text pairing; every uncertain row is reviewed.
 const source=root.OCR2Detector.detect(page);
 if(source==='toptrans'||source==='packeta'){
  const parsed=(source==='toptrans'?root.OCR2Toptrans:root.OCR2Packeta).parse(page,{isLocality:s=>root.RPLocalities?.hasName?.(s)});
  if(parsed.length)return parsed.map(r=>({...r,source:r.source||'pdf'}));
 }
 return api().textPairs(String(page.text||'').split(/\r?\n/));
}
async function selected(input){
 if(ocrRunning)return;const file=input.files?.[0];if(!file)return;
 book=null;matrix=[];pdf=null;sheetAI=null;loaded=null;$('fileImportDiag').hidden=true;$('fileImportRaw').value='';$('excelMapping').hidden=true;$('fileImportPreview').replaceChildren();$('fileImportCheck').disabled=true;
 ocrRunning=true;input.disabled=true;$('legacyPDF').disabled=true;status('Načítavam súbor…');
 try{
  stopLiveCamera();
  if(!api())throw Error('Importný modul sa nenačítal. Skontroluj nahraté moduly OCR2 na GitHube.');
  if(/\.pdf$/i.test(file.name)){const legacy=$('legacyPDF').checked;loaded=legacy?null:await root.RPDocumentImport.load();pdf=await api().readPDF(file,{onProgress:status,recognize,documentModel:loaded,legacy});preview();}
  else{book=await api().openTable(file);const sheet=$('excelSheet');sheet.replaceChildren(...book.sheets.map((v,i)=>option(String(i),v)));$('excelMapping').hidden=false;await loadSheet();}
 }catch(e){book=null;pdf=null;matrix=[];$('excelMapping').hidden=true;status('Nepodarilo sa načítať súbor: '+String(e.message||e));}
 finally{ocrRunning=false;input.disabled=false;$('legacyPDF').disabled=false;updateImportChecks();}
}
function review(){
 if(ocrRunning)return;
 let rows;try{rows=currentRows();}catch(e){status(String(e.message||e));return;}
 if(!rows.length)return;
 if(pdf?.issues.length&&!confirm('PDF: strany '+pdf.issues.join(', ')+' sa nepodarilo spracovať. Pokračovať s načítanými záznamami?'))return;
 const ignored=(pdf||sheetAI)?.review?.length||0;if(ignored&&!confirm('AI odložila '+ignored+' nejednoznačných návrhov. Porovnaj diagnostiku so zdrojom. Pokračovať s rozpoznanými zastávkami?'))return;
 // Data become route stops only after the existing explicit final confirmation.
 reviewRows(rows.map(r=>({id:uid(),name:r.name,address:r.address,source:r.source||'file',addressStatus:'check',addressCheck:true,packages:'',hasCod:null,type:'dorucenie',done:false,retry:false,_ocr2:true,...(r.source==='packeta'?{packetaStrict:true}:{})})));
}
root.RPFileImportUI324={reset,selected,switchSheet,updateMap,review,toggleExcelAI};
})(globalThis);
