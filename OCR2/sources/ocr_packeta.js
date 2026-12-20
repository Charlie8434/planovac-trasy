(function(root){
 const C=root.OCR2Common;
 function parse(page){
  const rows=[];let label='';
  const isBox=s=>/\bz\s*[-–—]?\s*box\b/i.test(s);
  // Preserve a lone house-number fraction (8/13). Only strip a recognizable
  // scanner counter pair or the explicit 0/0 pickup counter.
  function strip(s){return C.clean(s.replace(/\s+(?:[^\p{L}\p{N}]+)?0\s*\/\s*0(?:\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+)?\s*$/u,'').replace(/\s{2,}[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s*$/u,''));}
  function flush(){if(!label)return;const raw=label.replace(/^.*?\bz\s*[-–—]?\s*box\s*/i,'').trim();const comma=raw.indexOf(',');
   let city=comma>=0?raw.slice(0,comma).trim():raw,street=comma>=0?raw.slice(comma+1).trim():'';
   const suffix=street.match(/\s*(\([^)]*\))\s*$/);let shop=suffix?suffix[1]:'';
   if(shop)street=street.slice(0,suffix.index).trim();
   if(city)rows.push({name:'Z-BOX '+city+(street?', '+street:'')+(shop?' '+shop:''),address:street?city+', '+street:'',source:'packeta',page:page.number});
   label='';
  }
  for(const r of C.lines(page)){
   if(isBox(r)){flush();label=strip(r);continue;}
   if(!label||C.footer(r)||(C.ui(r)&&!/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(C.clean(r))))continue;
   const s=strip(r);if(s&&C.letters(s)||/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s))label+=' '+s;
  }
  flush();return rows;
 }
 root.OCR2Packeta={parse};
})(globalThis);
