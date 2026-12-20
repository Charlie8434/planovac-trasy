(function(root){
 async function process(recognition,ctx={}){
  if(!recognition||!Array.isArray(recognition.pages))throw Error('Chýba výstup OCR.');
  const rows=[],issues=[];
  for(const page of recognition.pages){
   if(page.error||!String(page.text||'').trim()){issues.push(page.number);continue;}
   const source=root.OCR2Detector.detect(page);
   const parser={toptrans:root.OCR2Toptrans,packeta:root.OCR2Packeta,generic:root.OCR2Generic}[source];
   let found=parser.parse(page,ctx);if(!found.length&&source!=='generic')found=root.OCR2Generic.parse(page,ctx);if(!found.length)issues.push(page.number);rows.push(...found);
  }
  return {rows:await root.OCR2Cleaner.clean(rows,ctx),issues};
 }
 root.OCR2Pipeline={version:'0.1.0',process};
})(globalThis);
