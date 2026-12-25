/* RoutePilot anonymous gateway session. Public Site Key only; bearer kept in RAM. */
(function(root){
'use strict';
const BASE='https://routepilot-gateway.karol-cibulka.workers.dev';
const SITEKEY='0x4AAAAAAHBBvXqvZSut-ffl';
const ORIGINS=new Set(['https://charlie8434.github.io']);
const SCRIPT='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptTask=null,sessionTask=null,token='',expires=0,blockedUntil=0,blockedCode=0,blockedStatus='unavailable';
function error(status,http=0){return Object.assign(new Error(status),{status,http});}
function report(err){blockedCode=err.http||0;blockedStatus=err.status||'unavailable';blockedUntil=Date.now()+(blockedCode===429?60000:15000);}
function t(s){return root.RPI18n?.t?.(s)||s;}
async function loadScript(){
 if(root.turnstile?.render)return root.turnstile;
 if(scriptTask)return scriptTask;
 scriptTask=new Promise((resolve,reject)=>{
  const el=document.createElement('script');el.src=SCRIPT;el.async=true;
  const timer=setTimeout(()=>{el.remove();reject(error('unavailable'));},15000);
  el.onload=()=>{clearTimeout(timer);if(root.turnstile?.render)resolve(root.turnstile);else{el.remove();reject(error('unavailable'));}};
  el.onerror=()=>{clearTimeout(timer);el.remove();reject(error('unavailable'));};
  document.head.append(el);
 }).catch(e=>{scriptTask=null;throw e;});
 return scriptTask;
}
async function challenge(){
 const api=await loadScript();
 return new Promise((resolve,reject)=>{
  const panel=document.createElement('section'),message=document.createElement('p'),slot=document.createElement('div'),cancel=document.createElement('button');
  panel.className='rp-registry-challenge';panel.setAttribute('aria-label',t('Bezpečnostné overenie registra'));
  message.textContent=t('Potvrď bezpečnostné overenie registra.');
  cancel.type='button';cancel.textContent=t('Zrušiť');cancel.className='rp-registry-cancel';
  panel.append(message,slot,cancel);document.body.append(panel);
  let id=null,finished=false;
  const timer=setTimeout(()=>finish(error('unavailable')),120000);
  function cleanup(){clearTimeout(timer);try{if(id!==null)api.remove(id);}catch{}panel.remove();}
  function finish(err,value){if(finished)return;finished=true;cleanup();if(err)reject(err);else resolve(value);}
  cancel.onclick=()=>finish(error('auth'));
  try{
   id=api.render(slot,{sitekey:SITEKEY,action:'rp_registry',appearance:'interaction-only',size:'flexible',language:document.documentElement.lang||'sk',
    callback:value=>finish(null,value),
    'before-interactive-callback':()=>panel.classList.add('interactive'),
    'after-interactive-callback':()=>panel.classList.remove('interactive'),
    'error-callback':()=>{finish(error('auth'));return true;},
    'expired-callback':()=>finish(error('auth')),
    'timeout-callback':()=>finish(error('unavailable'))});
   if(finished){try{api.remove(id);}catch{}}
  }catch{finish(error('auth'));}
 });
}
async function post(path,payload,bearer=''){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),18000);
 try{return await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json',...(bearer?{'Authorization':'Bearer '+bearer}:{})},body:JSON.stringify(payload),cache:'no-store',credentials:'omit',signal:controller.signal});}
 finally{clearTimeout(timeout);}
}
function ready(){return !!token&&Date.now()+15000<expires;}
async function connect(){
 if(ready())return token;
 if(sessionTask)return sessionTask;
 if(Date.now()<blockedUntil)throw error(blockedStatus,blockedCode);
 if(!ORIGINS.has(root.location?.origin))throw error('origin');
 if(root.navigator?.onLine===false)throw error('unavailable');
 sessionTask=(async()=>{
  try{
   const proof=await challenge();
   const r=await post('/api/session',{challenge:proof});
   if(!r.ok)throw error(r.status===429?'limited':r.status===401||r.status===403?'auth':'unavailable',r.status);
   const p=await r.json();if(typeof p.token!=='string'||p.token.length<1||p.token.length>2048||!Number.isFinite(p.expiresIn)||p.expiresIn<30||p.expiresIn>1800)throw error('unavailable');
   token=p.token;expires=Date.now()+p.expiresIn*1000;blockedUntil=0;return token;
  }catch(e){const err=e.status?e:error('unavailable');report(err);throw err;}
 })();
 try{return await sessionTask;}finally{sessionTask=null;}
}
async function request(path,payload){
 if(Date.now()<blockedUntil)throw error(blockedStatus,blockedCode);
 try{
  let current=await connect(),r=await post(path,payload,current);
  if(r.status===401){
   if(token===current){token='';expires=0;}
   current=await connect();r=await post(path,payload,current);
  }
  if(!r.ok)throw error(r.status===429?'limited':r.status===401||r.status===403?'auth':'unavailable',r.status);
  const p=await r.json();blockedUntil=0;return p;
 }catch(e){const err=e.status?e:error('unavailable');report(err);throw err;}
}
function lookup(queries){return request('/api/lookup',{queries});}
function geocode(address,country,name=''){return request('/api/geocode',{address,country,name});}
function retry(){if(blockedCode!==429)blockedUntil=0;}
root.RPGatewaySession=Object.freeze({connect,lookup,geocode,ready,retry});
})(globalThis);
