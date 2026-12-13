/* RoutePilot TOPTRANS OCR 1.0.3 — contract 1.0 */
(function(root){'use strict';
const fold=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const clean=s=>String(s||'').trim().replace(/^[\s|:;,]+|[\s|:;]+$/g,'').replace(/^(?:i|I|fi|j)\s+(?=\p{Lu})/u,'').replace(/\s+/g,' ').trim();
const footer=s=>/dobierk|(?:po[cč]et|potet|ocet|podet|rocet|bocet)\s*pl/i.test(fold(s));
const counter=/\s+[\[(/)]*\d{0,2}\s*\/?\s*\d{1,2}\s*\/\s*\d{1,3}\s*[\]) :|]*(?:\s+[a-z]{1,2})?$/i;
const addr=s=>/^\p{L}[\p{L}.\s-]*,\s*(?:\p{L}|\d)/u.test(s);
const number=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
const noise=s=>!s||! /\p{L}/u.test(s)||/^(?:[a-z]{1,2}|[a-z]\s+[a-z])$/i.test(s)||/RS\d{6,}|\d{1,2}\.\d{1,2}\.\d{4}|\b\d{1,2}:\d{2}\b|%|zorad|skenov|uzavri/i.test(fold(s));
const continuation=s=>/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\s*\/?$/i.test(s);
const nameClean=s=>clean(s.replace(counter,'').replace(/\s+(?:AV|ava)$/i,'')).replace(/\s+[ij]$/i,'').trim();
// Remove separated OCR debris, never suffixes attached to a house number.
function cleanAddress(s){
 s=s.replace(/(?:^|\s)[&~]+(?=\s|$)/g,' ').replace(/\s+/g,' ').trim();
 s=s.replace(/^(?:BN|BE)\s+(?=\p{Lu})/u,'');
 s=s.replace(/\s+\([Il]\b/g,'');
 s=s.replace(/(\d+[a-z]?(?:\/\d+[a-z]?)?)\s+(?:\p{L}{1,2}|VEJ|\d)$/iu,'$1');
 // A lone uppercase glyph after an unnumbered street is probable OCR noise.
 if(!/\d/.test(s))s=s.replace(/\s+\p{Lu}$/u,'');
 return s;
}
function parse(text){const result=[];
 for(const page of String(text||'').split(/^\s*###\s*STRANA\s+\d+\s*###\s*$/im)){
 let lines=page.split(/\r?\n/).map(clean);const start=lines.findIndex(s=>/zorad/i.test(fold(s)));if(start>=0)lines=lines.slice(start+1);
 let name='',body=[];
 function flush(){if(name){let a=[];for(let i=body.length-1;i>=0;i--){const s=body[i];if(addr(s)){a=[s];for(let j=i+1;j<body.length;j++){const next=cleanAddress(body[j]);if(continuation(next)||(!number.test(cleanAddress(a.join(' ')))&&/^\p{L}[\p{L}\s.-]*\s+\d+[a-z]?(?:\/\d+[a-z]?)?$/iu.test(next)))a.push(next);else break;}break;}if(/,$/.test(s)&&i+1<body.length&&number.test(body[i+1])){a=[s,body[i+1]];break;}}
 let address=a.map(cleanAddress).join(' ').replace(/\s*\/\s*/g,'/').replace(/,\s*(?=\d)/g,' ').replace(/\s+[a-z]$/i,'').replace(/\s+/g,' ').trim();
 address=cleanAddress(address);
 if(address)result.push({name,address,addressStatus:number.test(address)&&address.includes(',')?'ok':'check'});}
 name='';body=[];}
 for(let i=0;i<lines.length;i++){const s=lines[i];if(/skenov|uzavri/i.test(fold(s))){flush();break;}if(footer(s)){flush();continue;}
 if(noise(s)&&!continuation(s))continue;
 const stripped=nameClean(s);const counted=counter.test(s)&&!addr(s)&&!addr(stripped);const company=counter.test(s)&&/s\s*\.\s*r\s*\.\s*[o0]|\ba\s*\.\s*s\s*\.|:/i.test(stripped);
 // A counter is a card marker even for company names containing commas.
 const explicit=(counted||company)&&/\p{L}/u.test(stripped);
 const upcoming=lines.slice(i+1,i+5);const fallback=!addr(s)&&!continuation(s)&&!noise(s)&&/\p{L}.*\s+\p{L}/u.test(s)&&(!name||body.some(addr))&&upcoming.some(addr)&&!upcoming.slice(0,upcoming.findIndex(addr)).some(x=>footer(x)||counter.test(x));
 if(explicit||fallback){flush();name=stripped;continue;}if(name)body.push(s);
 }flush();}
 const out=[];const key=s=>fold(s).replace(/[^a-z0-9]/g,'');const base=s=>key(s.replace(/\s+\d+[a-z]?(?:\/\d+[a-z]?)?$/i,''));
 for(const r of result){const old=out.find(x=>key(x.name)===key(r.name)&&(key(x.address)===key(r.address)||base(x.address)===base(r.address)&&(!number.test(x.address)||!number.test(r.address))));if(!old)out.push(r);else if(r.address.length>old.address.length)Object.assign(old,r);}return out;}
async function recognize(files,options){if(!root.OCREngine)throw Error('OCREngine nie je načítaný.');if(typeof root.OCREngine.getTesseract==='function')await root.OCREngine.getTesseract();const r=await root.OCREngine.recognize(files,options||{});const text=r.pages&&r.pages.length?r.pages.map((p,i)=>'### STRANA '+(i+1)+' ###\n'+p.text).join('\n\n'):r.text;return {text,pages:r.pages||[],rows:parse(text)};}
root.ToptransOCR={version:'1.0.3',contractVersion:'1.0',source:'TOPTRANS',recognize,parse,parseRecords:parse,cleanLine:clean};
})(typeof window!=='undefined'?window:globalThis);
