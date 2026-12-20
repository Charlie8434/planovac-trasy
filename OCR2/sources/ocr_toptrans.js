(function(root){
 'use strict';
 const C=root.OCR2Common;
 // A badly scanned TOPTRANS footer can read e.g. 'Daňat DI +1 Nahiarku-Nia'.
 // Require BOTH the distorted package-label and COD-label signatures, so a
 // normal customer name containing a single similar word is not discarded.
 function isFooter(raw){
  const n=C.norm(raw);
  return C.footer(raw)||/\b(?:danat|danet|pocet|potet|rocet|bocet)\s+(?:di|pl)\b[^\n]*\b(?:nahiark|dahiark|dobierk)\w*/.test(n);
 }

 function parseText(page,ctx={}){
  const rows=[];let name='',address='',before=[],ended=false,contactSeen=false,anchoredName=false;
  const houseTail=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
  const numberOnly=/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
  const companyTail=/^r\s*\.?\s*[o0]\s*\.?$/i;
  const fullSuffix=/^(?:s\s*\.\s*r\s*\.\s*o\.?|a\s*\.\s*s\.?|k\s*\.\s*s\.?|v\s*\.\s*o\s*\.\s*s\.?)$/i;
  const streetWord=/^(?:namestie|ulica|cesta|trieda|nabrezie|aleja|sad)\b/i;
  function splitPrefix(line,next){
   const parts=String(line||'').split(',').map(x=>x.trim());
   if(parts.length!==2||!parts[0]||!parts[1]||!C.letters(parts[0])||/\d/.test(line))return false;
   const a=C.key(parts[0]),b=C.key(parts[1]);
   return !!ctx.isLocality?.(parts[0])||a===b||a.startsWith(b+' ')||b.startsWith(a+' ')||
      contactSeen||before.length>=2||streetWord.test(C.norm(next));
  }
  function flush(){if(name){if(!address&&before.length){
    // A non-numeric locality/street line can be the last line before the footer.
    const last=before.at(-1);if(last.includes(',')&&!/,$/.test(last)&&!/^\s*[^,]+,\s*[^,]+,$/.test(last))address=last;
   }
   rows.push({name,address,source:'toptrans',page:page.number});}
   name='';address='';before=[];ended=false;contactSeen=false;anchoredName=false;
  }
  const lines=C.lines(page);const head=lines.findIndex(x=>/zorad\w*\s*pod\w*/.test(C.norm(x)));
  const body=head>=0&&head<8?lines.slice(head+1):lines;
  const countMarker=/\s+[\[\]()|]?(?:\d+\s*)?\/\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$|\s+[\[\]()|]\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$/;
  function explicitContact(s){return /^\s*,\s*$/.test(s)||(!/\d/.test(s)&&s.includes(',')&&!ctx.isLocality?.(s.split(',')[0].trim())&&s.split(',').length===2);}
  for(let i=0;i<body.length;i++){
   const raw=body[i];
   if(isFooter(raw)){flush();continue;}
   // TOPTRANS can wrap the bold legal suffix onto a line containing only
   // r.o.; generic OCR UI filtering would discard this short punctuation token.
   const cleanRaw=C.clean(raw);
   if(name&&!address&&!before.length&&!contactSeen&&( (/\b(?:spol\.\s*s\.?|s\.)$/i.test(name)&&companyTail.test(cleanRaw))||(/\bspol\.$/i.test(name)&&fullSuffix.test(cleanRaw))||(/\bs\.\s*r\.$/i.test(name)&&/^o\.?$/i.test(cleanRaw))||(!/\b(?:s\.\s*r\.\s*o\.?|a\.\s*s\.?|k\.\s*s\.?)$/i.test(name)&&fullSuffix.test(cleanRaw)))){name+=' '+(companyTail.test(cleanRaw)?'r.o.':cleanRaw);continue;}
   if(name&&!address&&/^\s*,\s*$/.test(raw)){contactSeen=true;continue;}
   const prior=before.at(-1);
   const numberContinuation=numberOnly.test(cleanRaw)&&(!!address||!!prior&&splitPrefix(prior,cleanRaw));
   if(C.ui(raw)&&!numberContinuation)continue;
   const counted=countMarker.test(raw);
   let s=C.stripCount(raw);if(!s||(!C.letters(s)&&!/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s)))continue;
   if(!name){if(!C.letters(s))continue;name=s;anchoredName=counted;continue;}
   if(counted){flush();name=s;anchoredName=true;continue;}
   // A counted title followed by additional text, an explicit contact row
   // and an address indicates a wrapped title. Do not absorb unmarked contacts.
   if(anchoredName&&!address&&!before.length&&!contactSeen&&!s.includes(',')&&!C.addressLike(s,ctx)&&!isFooter(s)&&i+2<body.length&&explicitContact(body[i+1])&&!countMarker.test(body[i+1])&&!countMarker.test(body[i+2])&&!isFooter(body[i+2])&& (C.addressLike(body[i+2],ctx)|| (body[i+2].includes(',')&&i+3<body.length&&houseTail.test(body[i+3])&&!countMarker.test(body[i+3])))){name+=' '+s;continue;}
   if(address){
    if(/,$/.test(address)&&!s.includes(',')&&!/\d/.test(s)&&i+1<body.length&&numberOnly.test(C.clean(body[i+1]))){address+=' '+s;continue;}
    if(/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i.test(s)||/\/\s*$/.test(address)){
     address=(address+' '+s).replace(/\s*\/\s*/g,'/');continue;
    }
    // Explicit line wrap after a dangling dash (e.g. locality - part 20).
    // The following line may itself look like a municipality/part address.
    // A counted customer row was already handled above; never join another
    // comma-delimited address or a non-address continuation here.
    if(!/\d/.test(address)&&/[-–—]\s*$/.test(address)&&!s.includes(',')&&/^\p{L}.*\s\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/iu.test(s)){address+=' '+s;continue;}
    // A street can wrap after a locality-only row; do not concatenate a second stop.
    if(!/\d/.test(address)&&!s.includes(',')&&houseTail.test(s)&&(!C.addressLike(s,ctx)||splitPrefix(address,s))){address+=' '+s;continue;}
    flush();if(C.letters(s))name=s;continue;
   }
   // A locality, street and house number can each occupy a separate line.
   if(prior&&/,$/.test(prior)&&!s.includes(',')&&!/\d/.test(s)&&i+1<body.length&&numberOnly.test(C.clean(body[i+1]))&&(contactSeen||before.length>=2||ctx.isLocality?.(prior.replace(/,$/,'')))){address=prior+' '+s;before=[];continue;}
   if(before.length&&/,$/.test(before.at(-1))&&/\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s)&&!s.includes(',')){
    const locality=before.at(-1).replace(/,\s*$/,'');address=locality+', '+s;before=[];continue;
   }
   // With a split address the first line can be mistaken for a contact.
   // Require a recognizable locality/address prefix or structural evidence
   // from the preceding contact and a house number at the end of the next line.
   if(prior&&!s.includes(',')&&houseTail.test(s)&&splitPrefix(prior,s)){
    address=prior+' '+s;before=[];continue;
   }
   if(C.addressLike(s,ctx)){
    // Ignore contact rows, duplicate locality lines, and leading commas.
    address=s.replace(/^,\s*/,'');before=[];continue;
   }
   if(/,$/.test(s)||/^[\p{L} .-]+,\s*[\p{L} .-]+$/u.test(s)){before.push(s);continue;}
   if(before.length&&/^\d/.test(s)){address=before.at(-1).replace(/,\s*$/,'')+' '+s;before=[];continue;}
   // Wrapped business name known from structure, not customer data.
   if(/\b(?:a|and)\s*$/i.test(name)&&/^(?:potrav\.|ustav|ústav|spol\.|s\.r\.o)/i.test(s)){name+=' '+s;continue;}
   before.push(s);
  }
  flush();return rows;
 }
 // Group TSV fragments sharing a visual baseline (e.g. the right-hand
 // parcel counter and the left-hand customer title). No dependence on footers.
 const marker=/\s+[\[\]()|]?(?:\d+\s*)?\/\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$|\s+[\[\]()|]\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$/;
 const numberOnly=/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
 const houseTail=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
 const streetWord=/^(?:namestie|ulica|cesta|trieda|nabrezie|aleja|sad)\b/i;
 const median=xs=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null;};
 function visualLines(page){
  const blocks=(page.lines||[]).filter(l=>l.bbox&&Array.isArray(l.words)&&l.words.length).sort((a,b)=>a.bbox.y-b.bbox.y||a.bbox.x-b.bbox.x);
  const groups=[];
  for(const l of blocks){const b=l.bbox,cy=b.y+b.h/2;
   let g=groups.slice(-3).reverse().find(g=>Math.abs(g.cy-cy)<=.37*Math.min(b.h,g.h));
   if(!g){g={cy,h:b.h,words:[]};groups.push(g);}
   g.words.push(...l.words);
  }
  return groups.sort((a,b)=>a.cy-b.cy).map(g=>{
   const words=g.words.sort((a,b)=>a.bbox.x-b.bbox.x),raw=words.map(w=>w.text).join(' ');
   const score=median(words.filter(w=>C.letters(w.text)).map(w=>w.inkWeight));
   return {raw,score};
  });
 }
 // Verify the TSV contains essentially the same words as the text engine.
 // Avoid silently using truncated geometry or a different OCR reading.
 function coverage(text,lines){
  const tokens=s=>C.norm(s).match(/[a-z0-9]+/g)||[],counts=new Map();
  for(const t of tokens(lines.map(l=>l.raw).join(' ')))counts.set(t,(counts.get(t)||0)+1);
  const a=tokens(text);let found=0;
  for(const t of a){const n=counts.get(t)||0;if(n){found++;counts.set(t,n-1);}}
  const extra=[...counts.values()].reduce((x,y)=>x+y,0);
  return a.length?found/Math.max(a.length,found+extra):0;
 }
 function visualCalibration(body,ctx){
  const usable=body.filter(l=>Number.isFinite(l.score)&&!isFooter(l.raw)&&!C.ui(l.raw));
  // Known address rows provide a page-local normal-weight reference; the
  // counter is OPTIONAL corroboration for title rows, not a required delimiter.
  const norm=usable.filter(l=>!marker.test(l.raw)&&l.raw.includes(',')&&houseTail.test(l.raw)&&C.addressLike(l.raw,ctx)).map(l=>l.score);
  const counted=usable.filter(l=>marker.test(l.raw)).map(l=>l.score);
  if(norm.length<2)return null;
  const normal=median(norm);
  const strong=usable.filter(l=>!l.raw.includes(',')&&!houseTail.test(l.raw)&&l.score>=normal*1.35).map(l=>l.score);
  const bold=median(counted.length?counted:strong);
  if(!Number.isFinite(normal)||!Number.isFinite(bold)||bold<normal*1.27||(!counted.length&&strong.length<2))return null;
  // Do not infer two classes when reference samples overlap too widely.
  const maxNormal=Math.max(...norm),minBold=counted.length?Math.min(...counted):Math.min(...strong);
  if(minBold<=maxNormal*1.04)return null;
  const middle=(normal+bold)/2,margin=(bold-normal)*.12;
  return {low:middle-margin,high:middle+margin};
 }
 function parseVisual(page,ctx={}){
  const lines=visualLines(page);
  if(lines.length<5||coverage(page.text,lines)<.90)return null;
  const head=lines.findIndex(l=>/zorad\w*\s*pod\w*/.test(C.norm(l.raw)));
  if(head<0||head>10)return null; // header not found: clipped photos use text fallback
  const body=lines.slice(head+1),cal=visualCalibration(body,ctx);
  if(!cal)return null;
  const rows=[];let name='',parts=[],phase='none',uncertain=false;
  function flush(){if(name)rows.push({name,address:parts.join(' ').replace(/\s*\/\s*/g,'/').replace(/^,\s*/,''),source:'toptrans',page:page.number});name='';parts=[];phase='none';}
  function addressStart(s){const p=s.split(',')[0].trim();
   return (s.includes(',')&&!!ctx.isLocality?.(p))||C.addressLike(s,ctx);
  }
  for(const l of body){
   const raw=l.raw,sc=l.score,counted=marker.test(raw),s=C.stripCount(raw);
   if(isFooter(raw)){flush();continue;}
   if(/^\s*,\s*$/.test(raw)){if(name&&phase==='title')phase='contact';continue;}
   if(!s)continue;
   if(/^r\s*\.?\s*[o0]\s*\.?$/i.test(s)&&phase==='title'&&/\b(?:spol\.\s*s\.?|s\.)$/i.test(name)){name+=' r.o.';continue;}
   if(C.ui(raw)&&!numberOnly.test(s))continue;
   const addr=addressStart(s),num=numberOnly.test(s);
   const clearContinuation=phase==='address'&&(num||(!houseTail.test(parts.join(' '))&&streetWord.test(C.norm(s))&&!s.includes(',')));
   const style=Number.isFinite(sc)?(sc>=cal.high?'bold':sc<=cal.low?'normal':'unknown'):'unknown';
   const title=counted||(style==='bold'&&!addr&&!num&&!clearContinuation);
   if(title){
    if(phase==='title'&&!counted){name+=' '+s;continue;}
    flush();name=s;phase='title';continue;
   }
   if(!name)continue; // clipped preceding block
   if(phase==='title'){
    // Contact row is normally present. If OCR omitted it, retain an obvious
    // locality/address instead of throwing the first address line away.
    if(addr){parts.push(s);phase='address';}
    else if(style==='unknown'&&!s.includes(',')){uncertain=true;break;}
    else phase='contact';
    continue;
   }
   if(phase==='contact'){
    if(num){uncertain=true;break;}
    if(!addr&&!s.includes(',')){uncertain=true;break;}
    parts.push(s);phase='address';continue;
   }
   if(phase==='address'){
    // Normal-weight lines before the next title/footer remain in the
    // current address, including arbitrary split street names and numbers.
    // Unknown weight after a fully numbered address might be a lost title.
    if(!counted&&s.includes(',')&&addr&&houseTail.test(parts.join(' '))){uncertain=true;break;}
    if(!clearContinuation&&!num&&houseTail.test(parts.join(' '))&&!/\/\s*$/.test(parts.join(' '))){uncertain=true;break;}
    parts.push(s);
   }
  }
  flush();
  if(uncertain||!rows.some(r=>r.address))return null;
  return rows;
 }
 function parse(page,ctx={}){
  const fallback=parseText(page,ctx),visual=parseVisual(page,ctx);
  // A low-confidence image must not remove already recognized complete rows.
  const complete=rows=>rows.filter(r=>r.name&&r.address).length;
  if(visual&&complete(visual)>=complete(fallback)){
   page.toptransMode='visual';return visual;
  }
  page.toptransMode='text';return fallback;
 }
 root.OCR2Toptrans={version:'0.2.0',parse,parseVisual};
})(globalThis);
