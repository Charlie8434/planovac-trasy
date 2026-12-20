(function(root){
 const C=root.OCR2Common;
 function parse(page,ctx={}){
  const out=[];let name='',address='';
  const flush=()=>{if(name||address)out.push({name,address,source:'generic',page:page.number});name='';address='';};
  for(const r of C.lines(page)){
   if(C.footer(r)||C.ui(r))continue;
   const s=C.clean(r);if(!s)continue;
   if(s.includes('@')){flush();const i=s.indexOf('@');name=C.clean(s.slice(0,i));address=C.clean(s.slice(i+1));flush();continue;}
   if(C.addressLike(s,ctx)||/\p{L}.*\s\d+[a-z]?(?:\/\d+[a-z]?)?$/iu.test(s)){
    if(address)flush();address=s;flush();
   }else{if(name)flush();name=s;}
  }
  flush();return out;
 }
 root.OCR2Generic={parse};
})(globalThis);
