/* Plánovač trás – OCR pipeline | version 1.0.0 | contract 1.0 */
(function(root){'use strict';
 const Pipeline={version:'1.0.0',contractVersion:'1.0'};
 const modules={TOPTRANS:()=>root.ToptransOCR,PACKETA:()=>root.PacketaOCR,GENERIC:()=>root.GenericOCR};
 function normalizeRows(rows,source){
  const seen=new Set(),out=[];
  for(const item of rows||[]){
   const row={name:String(item&&item.name||'').replace(/\s+/g,' ').trim(),address:String(item&&item.address||'').replace(/\s+/g,' ').trim(),addressStatus:item&&item.addressStatus==='ok'?'ok':'check'};
   if(!row.name&&!row.address)continue;
   const key=(row.name+'|'+row.address).toLocaleLowerCase('sk');
   if(seen.has(key))continue;seen.add(key);out.push(row);
  }
  return {contractVersion:'1.0',source,records:out,summary:{total:out.length,needsReview:out.filter(x=>x.addressStatus==='check').length}};
 }
 Pipeline.getModule=function(source){const key=String(source||'GENERIC').toUpperCase();const getter=modules[key];if(!getter)throw new Error('Nepodporovaný OCR zdroj: '+key);const mod=getter();if(!mod)throw new Error('OCR modul '+key+' nie je načítaný.');return mod;};
 Pipeline.recognize=async function(files,options){
  options=options||{};const source=String(options.source||'GENERIC').toUpperCase();
  const mod=Pipeline.getModule(source);
  const result=await mod.recognize(files,options);
  return {contractVersion:'1.0',source,text:String(result&&result.text||''),pages:result&&result.pages||[],rows:Array.isArray(result&&result.rows)?result.rows:null};
 };
 Pipeline.parse=function(text,options){
  options=options||{};const source=String(options.source||'GENERIC').toUpperCase();
  const mod=Pipeline.getModule(source);
  let records;
  if(typeof mod.parseRecords==='function') records=mod.parseRecords(text,options);
  else if(root.OCRParser) records=root.OCRParser.parseRecords(text,Object.assign({},options,{source}));
  else throw new Error('Nie je dostupný parser pre zdroj '+source+'.');
  return normalizeRows(records,source);
 };
 Pipeline.run=async function(files,options){
  options=options||{};const source=String(options.source||'GENERIC').toUpperCase();
  const recognized=await Pipeline.recognize(files,options);
  const parsed=Array.isArray(recognized.rows)
   ? normalizeRows(recognized.rows,source)
   : Pipeline.parse(recognized.text,{source,placeNames:options.placeNames||[]});
  return Object.assign(parsed,{text:recognized.text,pages:recognized.pages});
 };
 root.PlannerOCR=Pipeline;
 if(typeof module!=='undefined'&&module.exports)module.exports=Pipeline;
})(typeof window!=='undefined'?window:globalThis);
