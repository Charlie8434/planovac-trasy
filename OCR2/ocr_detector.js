(function(root){
 function detect(page){
  const n=root.OCR2Common.norm(page.text);
  if(/\bz\s*[-–—]?\s*box\b/.test(n)||/packeta\s+works/.test(n))return 'packeta';
  if(/rs\s*\d{6,}/.test(n)||(/dobierk/.test(n)&&/p[ooc]?[cčt]et\s*pl|zorad/.test(n)))return 'toptrans';
  return 'generic';
 }
 root.OCR2Detector={detect};
})(globalThis);
