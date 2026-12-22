/* RoutePilot DEV translation layer. No changes to stored route data or OCR. */
(function(){
'use strict';
let lang='sk';try{lang=localStorage.getItem('rp.production.lang')||'sk'}catch{}
const packs=window.RPLanguages||{};
if(!Object.hasOwn(packs,lang))lang='sk';
const dict=packs[lang]?.messages||{};
document.documentElement.lang=lang;
const escRE=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const patterns=Object.keys(dict).filter(k=>/\{\d+\}/.test(k)).sort((a,b)=>b.replace(/\{\d+\}/g,'').length-a.replace(/\{\d+\}/g,'').length).map(k=>{
 const parts=k.split(/(\{\d+\})/),ids=[];
 return {regex:new RegExp('^'+parts.map(p=>{const m=p.match(/^\{(\d+)\}$/);if(m){ids.push(Number(m[1]));return '([\\s\\S]*?)'}return escRE(p)}).join('')+'$'),ids,target:dict[k]};
});
function t(source,...values){
 if(typeof source!=='string')return source;
 if(values.length){const target=dict[source]||packs.en?.messages?.[source]||source;return target.replace(/\{(\d+)\}/g,(_,n)=>String(values[Number(n)]??''));}
 if(lang==='sk')return source;
 if(Object.hasOwn(dict,source))return dict[source];
 for(const p of patterns){const m=source.match(p.regex);if(m){const captured={};p.ids.forEach((id,i)=>captured[id]=m[i+1]);return p.target.replace(/\{(\d+)\}/g,(_,id)=>captured[id]??'');}}
 return packs.en?.messages?.[source]||source;
}
window.RPI18n=Object.freeze({lang,t});
if(lang==='sk')return;
// Only UI text is translated. These nodes contain raw customer/address data,
// diagnostics or already-localised onboarding. Never translate input values.
const excluded='[data-no-translate],script,style,textarea,#languageChoices,#languageCurrent,#languageTitle,#legalPane,.stop-name,.stop-address,#customersList strong,#customersList small,#customersList .note:not(:only-child),.leaflet-container,#geocodeDiagnosticsContent';
const attrs=['title','aria-label','placeholder','alt'];
const seenText=new WeakMap(),seenAttrs=new WeakMap();
function localiseText(n){
 const parent=n.parentElement;if(!parent||parent.closest(excluded))return;
 const original=n.nodeValue;if(!original||seenText.get(n)===original)return;
 const key=original.trim();if(!key)return;
 // Option labels may be changed; semantic values never change.
 if(parent.tagName==='OPTION'&&!parent.hasAttribute('value'))parent.value=parent.textContent;
 const result=t(key);
 if(result!==key){const translated=original.replace(key,()=>result);seenText.set(n,translated);n.nodeValue=translated;}
}
function localiseAttributes(el){
 if(el.closest('script,style,#languageChoices,#languageCurrent,#languageTitle,#legalPane,.leaflet-container'))return;
 let cache=seenAttrs.get(el);if(!cache){cache={};seenAttrs.set(el,cache);}
 for(const key of attrs){const val=el.getAttribute(key);if(!val||cache[key]===val)continue;
  const translated=val.includes('\n')?val.split('\n').map(s=>t(s)).join('\n'):t(val);
  if(translated!==val){cache[key]=translated;el.setAttribute(key,translated);}
 }
}
function scan(root){
 if(root.nodeType===3){localiseText(root);return;}
 if(root.nodeType!==1&&root.nodeType!==9)return;
 if(root.nodeType===1)localiseAttributes(root);
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
 let n;while((n=walker.nextNode())){if(n.nodeType===3)localiseText(n);else localiseAttributes(n);}
}
for(const name of ['alert','confirm','prompt']){
 const native=window[name];
 if(typeof native==='function')window[name]=function(message,...rest){return native.call(window,t(String(message??'')),...rest);};
}
document.addEventListener('DOMContentLoaded',()=>{
 scan(document.body);
 const observer=new MutationObserver(records=>{for(const r of records){
  if(r.type==='characterData')localiseText(r.target);
  else if(r.type==='attributes')localiseAttributes(r.target);
  else for(const n of r.addedNodes)scan(n);
 }});
 observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attrs});
});
})();
