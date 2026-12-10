/* Plánovač trás – generic OCR source adapter | contract 1.0 */
(function(root){'use strict';
 const GenericOCR={version:'1.0.0',contractVersion:'1.0',source:'GENERIC'};
 GenericOCR.recognize=async function(files,options){
  if(!root.OCREngine) throw new Error('Chýba OCR engine.');
  const result=await root.OCREngine.recognize(files,options||{});
  return {source:'GENERIC',text:result.text,pages:result.pages||[]};
 };
 GenericOCR.parseRecords=function(text,options){
  if(!root.OCRParser) throw new Error('Chýba spoločný OCR parser.');
  return root.OCRParser.parseRecords(text,Object.assign({source:'GENERIC'},options||{}));
 };
 root.GenericOCR=GenericOCR;
 if(typeof module!=='undefined'&&module.exports)module.exports=GenericOCR;
})(typeof window!=='undefined'?window:globalThis);
