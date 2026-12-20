/* Lazy load the universal OCR library. No image upload. */
(function(root){
 let pending;
 root.OCR2LoadLibrary=function(){
  if(root.Tesseract?.createWorker)return Promise.resolve(root.Tesseract);
  if(pending)return pending;
  pending=new Promise((resolve,reject)=>{
   const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
   const fail=()=>{clearTimeout(timer);s.remove();pending=null;reject(Error('OCR knižnica sa nenačítala. Skontroluj internet.'));};
   const timer=setTimeout(fail,60000);
   s.onerror=fail;s.onload=()=>{clearTimeout(timer);if(root.Tesseract?.createWorker)resolve(root.Tesseract);else fail();};
   document.head.appendChild(s);
  });return pending;
 };
})(globalThis);
