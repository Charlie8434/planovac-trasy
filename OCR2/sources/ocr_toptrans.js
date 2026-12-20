(function(root){
 'use strict';
 const C=root.OCR2Common;
 function parse(page,ctx={}){
  const rows=[];let name='',address='',before=[],ended=false;
  function flush(){if(name){if(!address&&before.length){
    // A non-numeric locality/street line can be the last line before the footer.
    const last=before.at(-1);if(last.includes(',')&&!/,$/.test(last)&&!/^\s*[^,]+,\s*[^,]+,$/.test(last))address=last;
   }
   rows.push({name,address,source:'toptrans',page:page.number});}
   name='';address='';before=[];ended=false;
  }
  const lines=C.lines(page);const head=lines.findIndex(x=>/zorad\w*\s*pod\w*/.test(C.norm(x)));
  for(const raw of (head>=0&&head<8?lines.slice(head+1):lines)){
   if(C.footer(raw)){flush();continue;}
   const numberContinuation=!!address&&/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i.test(C.clean(raw));
   if(C.ui(raw)&&!numberContinuation)continue;
   const counted=/\s+[\[\]()|]?(?:\d+\s*)?\/\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$|\s+[\[\]()|]\s*\d+\s*\/\s*\d+\s*[\])|}:]*\s*$/.test(raw);
   let s=C.stripCount(raw);if(!s||(!C.letters(s)&&!/^\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s)))continue;
   if(!name){if(!C.letters(s))continue;name=s;continue;}
   if(counted){flush();name=s;continue;}
   if(address){
    if(/^\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?$/i.test(s)||/\/\s*$/.test(address)){
     address=(address+' '+s).replace(/\s*\/\s*/g,'/');continue;
    }
    // A street can wrap after a locality-only row; do not concatenate a second stop.
    if(!/\d/.test(address)&&!C.addressLike(s,ctx)&&/\d/.test(s)&&!s.includes(',')){address+=' '+s;continue;}
    flush();if(C.letters(s))name=s;continue;
   }
   if(before.length&&/,$/.test(before.at(-1))&&/\d+[a-z]?(?:\/\d+[a-z]?)?$/i.test(s)&&!s.includes(',')){
    const locality=before.at(-1).replace(/,\s*$/,'');address=locality+', '+s;before=[];continue;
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
 root.OCR2Toptrans={parse};
})(globalThis);
