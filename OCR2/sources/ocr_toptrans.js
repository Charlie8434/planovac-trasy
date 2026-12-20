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

 function parse(page,ctx={}){
  const rows=[];let name='',address='',before=[],ended=false,contactSeen=false,anchoredName=false;
  const houseTail=/\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
  const numberOnly=/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i;
  const companyTail=/^r\s*\.\s*o\s*\.?$/i;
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
   if(name&&!address&&!before.length&&!contactSeen&&( (/\b(?:spol\.\s*s\.?|s\.)$/i.test(name)&&companyTail.test(cleanRaw))||(/\bspol\.$/i.test(name)&&fullSuffix.test(cleanRaw))||(/\bs\.\s*r\.$/i.test(name)&&/^o\.?$/i.test(cleanRaw))||(!/\b(?:s\.\s*r\.\s*o\.?|a\.\s*s\.?|k\.\s*s\.?)$/i.test(name)&&fullSuffix.test(cleanRaw)))){name+=' '+cleanRaw;continue;}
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
 root.OCR2Toptrans={version:'0.1.2',parse};
})(globalThis);
