/* Packeta-only OCR parser 0.2.3. No guessing missing house numbers. */
(function(root){
 const C=root.OCR2Common;
 const prefix=/\b[z27]\s*[-–—]?\s*[b8][o0]x\b/i;
 const controls=/\b(?:rucny|kontinualny|prazdny\s+prepravny\s+material|odobrat\s+balik|dokoncit|expedicia|packeta\s+works|sken|jazda|zvoz|z-boxy)\b/i;
 const isScreen=p=>prefix.test(p.text||'')||/packeta\s+works|prazdny\s+prepravny\s+material|kontinualny|odobrat\s+balik/.test(C.norm(p.text));
 function strip(s){
  // Remove scanner-only words even if OCR puts them on the address line.
  // preserve the left label column; a wide gap followed only by short
  // icon-like tokens is scanner noise, not another address component.
  const original=String(s).normalize('NFC');
  const raw=original.replace(/\s{2,}(?=(?:[^\p{L}\p{N}\s]*[\p{L}\p{N}]{0,2}[^\p{L}\p{N}\s]*\s*){1,4}$)[^\n]*$/u,(tail,offset)=>{
   // A wide space before a real house number is not sufficient evidence
   // of a scanner column. Keep digits unless the left label is complete.
   if(/\d/.test(tail)&&! /\d+[a-z]?(?:\/(?:\d+[a-z]?|[a-z]))?(?:\s*\([^)]*\))?$/i.test(original.slice(0,offset).trim()))return tail;
   if(/^\s*\d+[a-z]?(?:\/(?:\d+[a-z]?|[a-z]))?\s*$/i.test(tail))return tail;
   return '';
  });
  const folded=raw.normalize('NFD').replace(/\p{M}/gu,'');
  const ui=folded.search(controls);
  return C.clean((ui>=0?raw.slice(0,ui):raw)
   .replace(/\s+(?:[^\p{L}\p{N}]+)?0\s*\/\s*0(?:\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+)?\s*$/u,'')
   .replace(/\s{2,}[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s+[^\p{L}\p{N}]*\d+\s*\/\s*\d+\s*$/u,'')
   .replace(/\s+(?:[oO0]\s*[/|]?\s*[@■□▪]?)\s+\d+\s*$/u,'')
   .replace(/\s+[&|~©«»]+\s*$/g,''));
 }
 function parse(page){
  const rows=[];let label='',numberBase='',alternatives=[];
  function makeRow(value){
   const comma=value.indexOf(',');
   let city=comma>=0?value.slice(0,comma).trim():value,street=comma>=0?value.slice(comma+1).trim():'';
   const suffix=street.match(/\s*(\([^)]*\))\s*$/);const shop=suffix?suffix[1]:'';
   if(shop)street=street.slice(0,suffix.index).trim();
   return city?{name:'Z-BOX '+city+(street?', '+street:'')+(shop?' '+shop:''),address:street?city+', '+street:'',source:'packeta',page:page.number}:null;
  }
  function flush(){
   if(label){const row=makeRow(label);if(row){
    const choices=[...new Set(alternatives)].map(makeRow).filter(x=>x&&x.address&&x.address!==row.address);
    if(choices.length)row.packetaAlternatives=choices;
    rows.push(row);
   }}
   label='';numberBase='';alternatives=[];
  }
  function numberContinuation(value){
   // Only consider a second candidate for an address whose number was
   // originally on a separate line. Never replace an inline house number.
   if(numberBase){const candidate=numberBase+' '+value;if(candidate!==label)alternatives.push(candidate);return;}
   if(/\d+[a-z]?(?:\/(?:\d+[a-z]?|[a-z]))?(?:\s*\([^)]*\))?$/i.test(label))return;
   numberBase=label.replace(/\s+(?:g|q|o|go|qo|oo|[~|©]+\s+[a-z])$/i,'');
   label=numberBase+' '+value;
  }
  const lines=C.lines(page);
  // A damaged Z-BOX logo may become "EO" or "Cig". In a confirmed
  // Packeta page, a repeated, known locality followed by a comma still
  // marks a new row. The registry must independently verify that row.
  const cities=new Set();
  for(const r of lines){const hit=prefix.exec(r);if(hit){const m=r.slice(hit.index+hit[0].length).match(/^\s*([^,]+),/);if(m)cities.add(m[1].trim());}}
  function getStart(r){
   const hit=prefix.exec(r);if(hit)return r.slice(hit.index+hit[0].length);
   const comma=r.indexOf(',');if(comma<0)return null;
   const before=r.slice(0,comma).trim();
   for(const city of cities){
    if(C.norm(before)===C.norm(city))return r;
    const ending=before.slice(-city.length);
    const lead=before.slice(0,-city.length).trim();
    if(C.norm(ending)===C.norm(city)&&lead.length<=12&&/^\s*[\p{L}\p{N}\p{P}\p{S} ]+$/u.test(lead))return r.slice(comma-city.length);
   }
   return null;
  }
  for(const r of lines){
   const entry=getStart(r);
   if(entry!==null){flush();label=strip(entry);continue;}
   if(!label)continue;
   if(controls.test(C.norm(r))){flush();continue;}
   let s=strip(r);
   if(!s||C.footer(s))continue;
   // An isolated house number on the second line must not be discarded
   // just because a scanner icon was recognized alongside it.
   s=s.replace(/^[\s()[\]{}|]+(?=\d)/,'');
   const numberLine=s.match(/^(\d+[a-z]?(?:\s*\/\s*(?:\d+[a-z]?|[a-z]))?)(?:\s+([a-z])|\s+(?:[a-z]{2}|[^\p{L}\p{N}]+))?$/iu);
   if(numberLine){
    numberContinuation(numberLine[1]+(numberLine[2]||''));
    continue;
   }
   if(/^\d+[a-z]?(?:\s*\/\s*(?:\d+[a-z]?|[a-z]))?\s*\([^)]*\)\s*$/i.test(s)){
    numberContinuation(s);continue;
   }
   if(/^\([^)]*\)$/.test(s)){label+=' '+s;alternatives=alternatives.map(a=>a+' '+s);continue;}
   // Do not append orphan rows/icons after a complete address, which
   // previously corrupted the valid "Prielohy 1 (METRO)" record.
   if(/\d+[a-z]?(?:\/(?:\d+[a-z]?|[a-z]))?(?:\s*\([^)]*\))?$/i.test(label))continue;
   if(!C.ui(s)&&C.letters(s)&&!/[|©]/.test(s))label+=' '+s;
  }
  flush();return rows;
 }
 // Navigation label plus ratio-like scanner counters are a probe hint,
 // not evidence of a recognized Z-BOX or a reason to run a generic parser.
 function scannerHint(page){
  const t=C.norm(page.text);
  return /(?:^|\s)sken(?:\s|$)/.test(t)&&/\b\d+\s*\/\s*\d+\b/.test(t);
 }
 root.OCR2Packeta={scannerHint,version:'0.2.3',parse,isScreen};
})(globalThis);
