/* RoutePilot OCR 2.0 — universal engine 0.1.1.
   No carrier rules, parsing, address lookup, training or persistent user data. */
(function(root){
 'use strict';
 const VERSION='0.1.1';
 const LANGS=['slk','ces','eng','pol','hun','deu'];
 const PSM=[3,6,11];
 const MODES=['original','gray','contrast','binary'];
 const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
 function options(input={}){
  const languages=Array.isArray(input.languages)?[...new Set(input.languages)]:['slk','eng'];
  if(!languages.length||languages.some(x=>!LANGS.includes(x)))throw Error('Vyber platný jazyk OCR.');
  const psm=Number(input.psm??3);
  if(!PSM.includes(psm))throw Error('Neplatný režim rozloženia.');
  const mode=input.mode??'contrast';
  if(!MODES.includes(mode))throw Error('Neplatná úprava obrazu.');
  const scale=Number(input.scale??1);
  if(![1,1.5,2].includes(scale))throw Error('Neplatné zväčšenie.');
  return {languages,psm,mode,scale};
 }
 function loadImage(blob){
  if(!(blob instanceof Blob))return Promise.reject(Error('Neplatný obrázok.'));
  return new Promise((resolve,reject)=>{
   const url=URL.createObjectURL(blob),img=new Image();
   img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
   img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Formát obrázka sa nepodarilo otvoriť. Použi JPG, PNG alebo WEBP.'));};
   img.src=url;
  });
 }
 function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,w);c.height=Math.max(1,h);return c;}
 function rotationOf(value){const n=((Number(value||0)%360)+360)%360;if(![0,90,180,270].includes(n))throw Error('Neplatná rotácia.');return n;}
 function normalizeCrop(crop){
  if(!crop)return{x:0,y:0,w:1,h:1};
  if(![crop.x,crop.y,crop.w,crop.h].every(Number.isFinite))throw Error('Neplatný orez.');
  const x=clamp(crop.x,0,1),y=clamp(crop.y,0,1),w=clamp(crop.w,0,1-x),h=clamp(crop.h,0,1-y);
  if(w<.005||h<.005)throw Error('Orez je príliš malý.');
  return{x,y,w,h};
 }
 function rotatedCanvas(img,rotation=0,maxSide=3600,maxPixels=10000000){
  const r=rotationOf(rotation),iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
  if(!iw||!ih)throw Error('Obrázok je prázdny.');
  const scale=Math.min(1,maxSide/Math.max(iw,ih),Math.sqrt(maxPixels/(iw*ih)));
  const w=Math.max(1,Math.round(iw*scale)),h=Math.max(1,Math.round(ih*scale)),swap=r===90||r===270;
  const c=canvas(swap?h:w,swap?w:h),ctx=c.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
  ctx.translate(c.width/2,c.height/2);ctx.rotate(r*Math.PI/180);ctx.drawImage(img,-w/2,-h/2,w,h);
  return c;
 }
 function grayValue(r,g,b){return Math.round(.299*r+.587*g+.114*b);}
 function filterPixels(data,mode){
  if(mode==='original')return data;
  const hist=new Uint32Array(256);let count=0;
  for(let i=0;i<data.length;i+=4){const g=grayValue(data[i],data[i+1],data[i+2]);hist[g]++;count++;data[i]=data[i+1]=data[i+2]=g;}
  if(mode==='gray'||!count)return data;
  let lo=0,hi=255,sum=0;
  while(lo<255&&(sum+=hist[lo])<count*.015)lo++;
  sum=0;while(hi>0&&(sum+=hist[hi])<count*.015)hi--;
  if(hi-lo<24){lo=0;hi=255;}
  let threshold=127;
  if(mode==='binary'){
   // Otsu threshold; optional, not default, to avoid losing light gray text.
   let whole=0,weight=0,left=0,best=-1;
   for(let i=0;i<256;i++)whole+=i*hist[i];
   for(let i=0;i<256;i++){weight+=hist[i];left+=i*hist[i];if(!weight||weight===count)continue;
    const score=weight*(count-weight)*(left/weight-(whole-left)/(count-weight))**2;
    if(score>best){best=score;threshold=i;}}
  }
  for(let i=0;i<data.length;i+=4){const g=data[i];const v=mode==='binary'?(g>threshold?255:0):clamp(Math.round((g-lo)*255/(hi-lo)),0,255);data[i]=data[i+1]=data[i+2]=v;}
  return data;
 }
 async function preparePage(page,settings={}){
  const o=options(settings),img=await loadImage(page.blob),rotation=rotationOf(page.rotation),crop=normalizeCrop(page.crop);
  const original=rotatedCanvas(img,rotation);
  const x=Math.floor(original.width*crop.x),y=Math.floor(original.height*crop.y);
  const w=Math.min(original.width-x,Math.max(1,Math.round(original.width*crop.w))),h=Math.min(original.height-y,Math.max(1,Math.round(original.height*crop.h)));
  const scale=Math.min(o.scale,3600/Math.max(w,h),Math.sqrt(10000000/(w*h)));
  const c=canvas(Math.round(w*scale),Math.round(h*scale)),ctx=c.getContext('2d',{willReadFrequently:o.mode!=='original',alpha:false});
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(original,x,y,w,h,0,0,c.width,c.height);
  if(o.mode!=='original'){const pixels=ctx.getImageData(0,0,c.width,c.height);filterPixels(pixels.data,o.mode);ctx.putImageData(pixels,0,0);}
  return c;
 }
 function parseTSV(tsv){
  // Use word-level TSV, group by block/paragraph/line, retain coordinates and confidences.
  const groups=new Map();
  for(const row of String(tsv||'').split(/\r?\n/)){
   const f=row.split('\t');if(f.length<12||f[0]!=='5')continue;
   const [page,block,paragraph,line,word,x,y,w,h,conf]=f.slice(1,11).map(Number);
   const text=f.slice(11).join('\t');
   if(!text.trim()||![page,block,paragraph,line,word,x,y,w,h,conf].every(Number.isFinite)||w<0||h<0)continue;
   const key=[page,block,paragraph,line].join(':');
   if(!groups.has(key))groups.set(key,{page,block,paragraph,line,words:[]});
   groups.get(key).words.push({text,confidence:conf>=0?conf:null,bbox:{x,y,w,h},word});
  }
  return [...groups.values()].map(g=>{
   const words=g.words.sort((a,b)=>a.word-b.word);
   const x=Math.min(...words.map(w=>w.bbox.x)),y=Math.min(...words.map(w=>w.bbox.y));
   const right=Math.max(...words.map(w=>w.bbox.x+w.bbox.w)),bottom=Math.max(...words.map(w=>w.bbox.y+w.bbox.h));
   const valid=words.filter(w=>w.confidence!==null);
   return {...g,words,text:words.map(w=>w.text).join(' '),confidence:valid.length?valid.reduce((sum,w)=>sum+w.confidence,0)/valid.length:null,bbox:{x,y,w:right-x,h:bottom-y}};
  });
 }
 // Estimate stroke thickness from black-on-light word crops. Each crop gets
 // its own contrast threshold; the area/perimeter ratio is scale-normalized.
 // This is a relative visual signal, NOT a Tesseract font-weight property.
 function inkWeight(data,width,height){
  if(width<7||height<9||data.length!==width*height*4)return null;
  const n=width*height,hist=new Uint32Array(256),gray=new Uint8Array(n);
  for(let i=0;i<n;i++){const j=i*4;gray[i]=Math.round(grayValue(data[j],data[j+1],data[j+2]));hist[gray[i]]++;}
  function quantile(q){let a=0;for(let i=0;i<256;i++){a+=hist[i];if(a>=n*q)return i;}return 255;}
  const lo=quantile(.10),hi=quantile(.85);
  if(hi-lo<45)return null;
  const threshold=lo+(hi-lo)*.48,bits=new Uint8Array(n);
  let area=0,perimeter=0;
  for(let i=0;i<n;i++){bits[i]=gray[i]<=threshold?1:0;area+=bits[i];}
  if(area/n<.07||area/n>.66)return null;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x;if(!bits[i])continue;
   perimeter+=(x===0||!bits[i-1])+(x===width-1||!bits[i+1])+(y===0||!bits[i-width])+(y===height-1||!bits[i+width]);
  }
  return perimeter?2*area/perimeter/height:null;
 }
 function annotateInk(lines,prepared){
  const ctx=prepared.getContext('2d',{willReadFrequently:true});
  // Bound analysis cost. Rejected/uncertain word crops remain unclassified.
  let budget=2500000;
  for(const line of lines)for(const word of line.words){
   if(!/\p{L}{2}/u.test(word.text)||word.confidence===null||word.confidence<40)continue;
   const b=word.bbox,x=Math.max(0,b.x),y=Math.max(0,b.y),w=Math.min(b.w,prepared.width-x),h=Math.min(b.h,prepared.height-y);
   if(w<7||h<9||w*h>budget)continue;
   budget-=w*h;
   try{const img=ctx.getImageData(x,y,w,h);word.inkWeight=inkWeight(img.data,w,h);}catch(_){word.inkWeight=null;}
  }
  return lines;
 }
 function formatText(pages){return pages.filter(p=>!p.error).map(p=>'### STRANA '+p.number+' ###\n'+p.text).join('\n\n');}
 function notify(fn,p){if(typeof fn==='function')fn(p);}
 async function recognize(pages,settings={},callbacks={}){
  const o=options(settings);
  if(!Array.isArray(pages)||!pages.length)throw Error('Najprv pridaj fotografiu.');
  if(!root.Tesseract||typeof root.Tesseract.createWorker!=='function')throw Error('OCR knižnica sa nenačítala. Skontroluj internet a obnov stránku.');
  const start=performance.now(),results=[];let worker=null,index=0,phase='init',progress=0;
  const emit=(p,status)=>{progress=Math.max(progress,clamp(p,0,1));notify(callbacks.onProgress,{progress,status,page:index+1,total:pages.length});};
  let fatalReject;
  const fatal=new Promise((_,reject)=>{fatalReject=reject;});fatal.catch(()=>{});
  const guarded=(promise,label,ms=120000)=>{
   let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+': časový limit vypršal. Skús znova.')),ms);});
   return Promise.race([promise,fatal,timeout]).finally(()=>clearTimeout(timer));
  };
  try{
   emit(0,'Načítavam OCR knižnicu a jazyky');
   const creation=root.Tesseract.createWorker(o.languages,1,{
    logger:m=>{
     if(phase==='init')emit(Math.min(.075,Math.max(0,Number(m.progress)||0)*.075),'Načítavam OCR knižnicu a jazyky');
     else if(m.status==='recognizing text')emit(.08+.92*(index+.1+.86*clamp(Number(m.progress)||0,0,1))/pages.length,'Rozpoznávam stranu '+(index+1));
    },
    errorHandler:e=>fatalReject(e instanceof Error?e:Error(String(e)))
   });
   try{worker=await guarded(creation,'Načítanie OCR');}
   catch(e){Promise.resolve(creation).then(w=>w.terminate()).catch(()=>{});throw e;}
   await guarded(worker.setParameters({tessedit_pageseg_mode:String(o.psm),preserve_interword_spaces:'1'}),'Nastavenie OCR');
   for(index=0;index<pages.length;index++){
    if(callbacks.signal?.aborted)break;
    phase='prepare';emit(.08+.92*index/pages.length,'Pripravujem stranu '+(index+1));
    const page=pages[index],t=performance.now();let prepared;
    try{prepared=await preparePage(page,o);}
    catch(e){const record={number:index+1,id:page.id,name:page.name,error:String(e.message||e),elapsedMs:Math.round(performance.now()-t)};results.push(record);notify(callbacks.onPage,record);emit(.08+.92*(index+1)/pages.length,'Strana sa nepodarila pripraviť');continue;}
    phase='recognize';
    const {data}=await guarded(worker.recognize(prepared,{}, {text:true,tsv:true}),'Rozpoznanie strany '+(index+1));
    const confidence=Number.isFinite(data.confidence)&&data.confidence>=0?data.confidence:null;
    const lines=parseTSV(data.tsv);
    try{annotateInk(lines,prepared);}catch(_){/* text-only fallback */}
    const record={number:index+1,id:page.id,name:page.name,text:String(data.text||''),confidence,lines,width:prepared.width,height:prepared.height,rotation:rotationOf(page.rotation),crop:normalizeCrop(page.crop),elapsedMs:Math.round(performance.now()-t)};
    results.push(record);notify(callbacks.onPage,record);
    prepared.width=1;prepared.height=1;
    emit(.08+.92*(index+1)/pages.length,'Strana '+(index+1)+' dokončená');
   }
   const cancelled=!!callbacks.signal?.aborted&&results.length<pages.length;
   if(!cancelled)emit(1,'Dokončené');
   return {schemaVersion:'1.0',engineVersion:VERSION,settings:o,pages:results,text:formatText(results),cancelled,elapsedMs:Math.round(performance.now()-start)};
  }finally{if(worker)try{await worker.terminate();}catch(e){console.warn('Ukončenie OCR worker:',e);}}
 }
 root.OCR2Engine={version:VERSION,options,loadImage,rotatedCanvas,preparePage,normalizeCrop,filterPixels,parseTSV,inkWeight,annotateInk,formatText,recognize};
 if(typeof module!=='undefined'&&module.exports)module.exports=root.OCR2Engine;
})(typeof window!=='undefined'?window:globalThis);
