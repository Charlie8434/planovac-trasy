/* RoutePilot TOPTRANS OCR 1.0.0 — new implementation, contract 1.0 */
(function(root){'use strict';
const fold=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const tidy=s=>String(s||'').trim().replace(/\s+/g,' ');
const clean=s=>tidy(s).replace(/^(?:i|fi|j)\s+(?=\p{Lu})/u,'').replace(/\s+[ij]$/i,'').trim();
const footer=s=>/dobierk|(?:po[cč]et|potet|ocet|pocet)\s*pl/i.test(fold(s));
const counter=/\s+[\[/]?(?:\d{1,2}\s*\/\s*)?\d{1,2}\s*\/\s*\d{1,2}(?:\s+[ij])?\s*$/i;
const number=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
const addressLike=s=>/^\p{L}[\p{L}.\s-]*,\s*\p{L}/u.test(s)||/^\p{L}[\p{L}.\s-]*,\s*\d/u.test(s);
function noise(s){return !s||! /\p{L}/u.test(s)||/^(?:[a-z]{1,2}|[a-z]\s+[a-z])$/i.test(s)||/RS\d{6,}|\d{1,2}\.\d{1,2}\.\d{4}|\b\d{1,2}:\d{2}\b|%|zorad|skenov|uzavri/i.test(fold(s));}
function heading(s){return !noise(s)&&!footer(s)&&counter.test(s)&&!addressLike(s.replace(counter,'')) || (!noise(s)&&!footer(s)&&counter.test(s)&&/s\s*\.\s*r\s*\.\s*o|:/i.test(s));}
function parse(text){
 const result=[];
 for(const page of String(text||'').split(/^\s*###\s*STRANA\s+\d+\s*###\s*$/im)){
  let lines=page.split(/\r?\n/).map(clean); let start=lines.findIndex(s=>/zorad/i.test(fold(s))); if(start>=0)lines=lines.slice(start+1);
  let name='',body=[];
  function flush(){
   if(!name)return;
   const b=body.filter(s=>!noise(s)||/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s));
   // Work backwards: address is the final content of a card, not the contact.
   let end=b.length-1; let a=[];
   if(end>=0){let last=b[end];
    if(addressLike(last)||(end>0&& /,$/.test(b[end-1])&&number.test(last))||(/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(last)&&end>0&&addressLike(b[end-1]))){
     a=[last]; if(end>0&&(/^\d/i.test(last)|| /,\s*$/.test(b[end-1])&&fold(last).startsWith(fold(b[end-1].replace(/,$/,'')))))a.unshift(b[end-1]);
    }
   }
   let address=a.join(' ').replace(/\s*\/\s*/g,'/').replace(/,\s*(?=\d)/g,' ').replace(/\s+/g,' ').trim();
   if(address)result.push({name,address,addressStatus:number.test(address)&&address.includes(',')?'ok':'check'});
   name='';body=[];
  }
  for(let i=0;i<lines.length;i++){
   let s=lines[i]; if(/skenov|uzavri/i.test(fold(s))){flush();break;}
   if(footer(s)){flush();continue;}
   if(noise(s)&&!/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s))continue;
   const next=lines.slice(i+1,i+4).find(x=>!noise(x));
   const fallback=!s.includes(',')&&!addressLike(s)&&!noise(s)&&!footer(s)&&/\p{L}/u.test(s)&&next&&addressLike(next)&&(!name||body.some(addressLike));
   if(heading(s)||fallback){flush();name=s.replace(counter,'').trim();continue;}
   if(name)body.push(s);
  }
  flush();
 }
 const out=[]; const key=s=>fold(s).replace(/[^a-z0-9]/g,'');
 const base=s=>key(s.replace(/\s+\d+[a-z]?(?:\/\d+[a-z]?)?$/i,''));
 for(const r of result){const old=out.find(x=>key(x.name)===key(r.name)&&(key(x.address)===key(r.address)||base(x.address)===base(r.address)&&(!number.test(x.address)||!number.test(r.address)))); if(!old)out.push(r);else if(r.address.length>old.address.length)Object.assign(old,r);}
 return out;
}
async function recognize(files,options){if(!root.OCREngine)throw Error('OCREngine nie je načítaný.');if(typeof root.OCREngine.getTesseract==='function')await root.OCREngine.getTesseract();const r=await root.OCREngine.recognize(files,options||{});const text=r.pages&&r.pages.length?r.pages.map((p,i)=>'### STRANA '+(i+1)+' ###\n'+p.text).join('\n\n'):r.text;return {text,pages:r.pages||[],rows:parse(text)};}
root.ToptransOCR={version:'1.0.0',contractVersion:'1.0',source:'TOPTRANS',recognize,parse,parseRecords:parse,cleanLine:clean};
})(typeof window!=='undefined'?window:globalThis);
