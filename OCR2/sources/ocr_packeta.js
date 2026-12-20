/* Packeta-only OCR parser 0.2.0. No guessing missing house numbers. */
(function(root){
 const C=root.OCR2Common;
 const prefix=/\b[z2]\s*[-–—]?\s*b[o0]x\b/i;
 const controls=/\b(?:rucny|kontinualny|prazdny\s+prepravny\s+material|odobrat\s+balik|dokoncit|expedicia|packeta\s+works|sken|jazda|zvoz|z-boxy)\b/i;
 const isScreen=p=>prefix.test(p.text||'')||/packeta\s+works|prazdny\s+prepravny\s+material|kontinualny|odobrat\s+balik/.test(C.norm(p.text));
 function strip(s){
  // Remove scanner-only words even if OCR puts them on the address line.
  const raw=String(s).normalize('NFC');
  const folded=raw.normalize('NFD').replace(/\p{M}/gu,'');
  const ui=folded.search(controls);
  return C.clean((ui>=0?raw.slice(0,ui):raw)
   .replace(/\s+(?:[^\p{L}\p{N}]+)?0\s*\/\s*0(?:\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+)?\s*$/u,'')
   .replace(/\s{2,}[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s*$/u,'')
   .replace(/\s+(?:[oO0]\s*[/|]?\s*[@■□▪]?)\s+\d+\s*$/u,'')
   .replace(/\s+[&|~©«»]+\s*$/g,''));
 }
 function parse(page){
  const rows=[];let label='';
  function flush(){
   if(!label)return;const comma=label.indexOf(',');
   let city=comma>=0?label.slice(0,comma).trim():label,street=comma>=0?label.slice(comma+1).trim():'';
   const suffix=street.match(/\s*(\([^)]*\))\s*$/);const shop=suffix?suffix[1]:'';
   if(shop)street=street.slice(0,suffix.index).trim();
   if(city)rows.push({name:'Z-BOX '+city+(street?', '+street:'')+(shop?' '+shop:''),address:street?city+', '+street:'',source:'packeta',page:page.number});
   label='';
  }
  for(const r of C.lines(page)){
   const hit=prefix.exec(r);
   if(hit){flush();label=strip(r.slice(hit.index+hit[0].length));continue;}
   if(!label)continue;
   if(controls.test(C.norm(r))){flush();continue;}
   const s=strip(r);
   if(!s||C.footer(s))continue;
   if(/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?(?:\s*\([^)]*\))?$/i.test(s)||(!C.ui(s)&&C.letters(s)))label+=' '+s;
  }
  flush();return rows;
 }
 root.OCR2Packeta={version:'0.2.0',parse,isScreen};
})(globalThis);
