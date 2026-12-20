(function(root){
 'use strict';
 const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
 const key=s=>norm(s).replace(/[^a-z0-9/]+/g,' ').replace(/\s*\/\s*/g,'/').trim();
 const letters=s=>/\p{L}{2}/u.test(s);
 function clean(s){return String(s??'').replace(/^[\s|~©«»>\[\]{}:;=_]+|[\s|~©«»<>\[\]{}:;=_&]+$/g,'').replace(/\s+/g,' ').trim();}
 function stripCount(s){return clean(String(s??'').replace(/\s+[\[\]()|]?(?:\d+\s*)?\/\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$/,'').replace(/\s+[\[\]()|]\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$/,''));}
 function footer(s){const n=norm(s).replace(/[^a-z]/g,'');return /dobierk|dahiark|pocetpl|potetpl|rocetpl|bocetpl|foceipl/.test(n);}
 function ui(s){const n=norm(s);return !letters(s)||/rs\s*\d{6,}/i.test(n)||/\b\d{1,2}\.\d{1,2}\.\d{4}\b/.test(n)||/\b(zorad\w*\s*pod\w*|gorad|skenov\w*|uzavrie\w*|uzavriet|packeta works|expedicia|tab p11|vytvor[eěo]n\w*|na cest[eé])\b/.test(n)||/^#{2,}|^nazov$|^jazda$|^zvo[zž]$|^z-boxy$/i.test(n)||/^\d{1,2}:\d{2}/.test(n)||/^[\d\s/|().]+$/.test(n);}
 function lines(page){return String(page.text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);}
 function addressLike(s,ctx={}){if(!letters(s))return false;
  const p=s.split(',').map(x=>x.trim());const first=p[0];
  return (p.length>1&&(/\d/.test(p.slice(1).join(' '))||ctx.isLocality?.(first)||p.slice(1).some(x=>x&&x===x.toUpperCase()&&letters(x))))||
  /\b(?:ulica|namestie|nabrezie|trieda|cesta|ul\.)\b/i.test(norm(s))&&/\d/.test(s)||
  !!ctx.isLocality?.(s.replace(/\s+\d+[a-z]?(?:\/\d+[a-z]?)?$/i,''));
 }
 root.OCR2Common={norm,key,letters,clean,stripCount,footer,ui,lines,addressLike};
})(globalThis);
