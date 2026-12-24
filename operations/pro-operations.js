/* Standalone Courier PRO. Device-local local settings and report preparation;
   no HTTP calls and no changes to the Fleet client or company policies. */
(function(){
'use strict';
const keys=Object.freeze(['plate','odometer','loadPercent','loadingGate','deliveries','pickups','prepareReport']);
const prefix='rp.production.operations';
const configKey=prefix+'.settings',reportKey=prefix+'.lastReport';
const C=k=>window.RPLanguages[window.RPI18n.lang].companies[k]||k;
const T=k=>window.RPI18n.t(k);
function normalize(raw){return Object.fromEntries(keys.map(k=>[k,raw?.[k]===true]));}
function driverName(){return localStorage.getItem(prefix+".driver")||"";}
function saveDriverName(name){localStorage.setItem(prefix+".driver",String(name).trim().slice(0,100));}
function settings(){try{return normalize(JSON.parse(localStorage.getItem(configKey)||'null'));}catch{return normalize(null);}}
function saveSettings(raw){localStorage.setItem(configKey,JSON.stringify(normalize(raw)));}
function active(ride){return !!ride&&['active','paused'].includes(ride.status);}
function policy(ride){return active(ride)?normalize(ride.policy):settings();}
function field(title,label,spec,context=''){
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='rp-test-dialog';const form=document.createElement('form');d.append(form);
  const h=document.createElement('h2');h.textContent=title;form.append(h);
  if(context){const p=document.createElement('p');p.className='stop-name';p.style.cssText='font-size:15px;white-space:normal;overflow-wrap:anywhere';p.textContent=context;form.append(p);}
  const l=document.createElement('label');l.textContent=label;const i=document.createElement('input');i.className='control';i.required=true;i.autofocus=true;i.autocomplete='off';i.value=spec.value??'';
  if(spec.numeric){i.type='number';i.inputMode='numeric';i.min=String(spec.min);i.max=String(spec.max);i.step='1';}else{i.type='text';i.maxLength=20;i.autocapitalize='characters';}
  l.append(i);form.append(l);
  if(spec.minKm!=null){const p=document.createElement('p');p.textContent=T('Počiatočný stav')+': '+spec.minKm+' km';form.append(p);const delta=document.createElement('p');i.addEventListener('input',()=>{delta.textContent=T('Najazdené kilometre')+': '+(i.value!==''&&i.checkValidity()?Number(i.value)-spec.minKm:'—')+' km';});form.append(delta);}
  const ok=document.createElement('button');ok.type='submit';ok.className='submit';ok.textContent=T('Potvrdiť');const cancel=document.createElement('button');cancel.type='button';cancel.className='submit secondary';cancel.textContent=T('Zrušiť');form.append(ok,cancel);
  const done=v=>{d.close();d.remove();resolve(v);};cancel.onclick=()=>done(null);d.addEventListener('cancel',e=>{e.preventDefault();done(null);});
  form.onsubmit=e=>{e.preventDefault();if(!i.checkValidity())return;const v=spec.numeric?Number(i.value):i.value.trim().toUpperCase();if(spec.numeric?(i.value===''||!Number.isInteger(v)||v<spec.min||v>spec.max):(!v||v.length>20||/[\x00-\x1f\x7f]/.test(v)))return;done(v);};
  document.body.append(d);d.showModal();i.focus();
 });
}
async function prepareStart(stops,ride,plate){
 if(ride?.status==='paused')return {resume:true};
 const opts=settings();if(!keys.some(k=>opts[k]))return {};
 if((opts.deliveries||opts.pickups||opts.prepareReport)&&stops.some(s=>s.done))throw Error(C('proStartClean'));
 const title=T('Začiatok jazdy'),data={};let v;
 const number=(label,min,max)=>field(title,label,{numeric:true,min,max});
 if(opts.plate){v=await field(title,T('EČV vozidla'),{value:plate});if(v===null)return null;data.plate=v;}
 if(opts.odometer){v=await number(T('Stav tachometra (km)'),0,99999999);if(v===null)return null;data.kmStart=v;}
 if(opts.loadPercent){v=await number(C('vehicleLoad'),0,100);if(v===null)return null;data.loadStart=v;}
 if(opts.loadingGate){v=await number(C('loadingGate'),0,9999);if(v===null)return null;data.loadingGate=v;}
 return {policy:opts,data};
}
function begin(meta,ride,stops,startedAt=Date.now()){
 if(meta?.resume&&ride?.status==='paused'){ride.status='active';return ride;}
 for(const s of stops)delete s.proOperational;
 if(!meta?.policy)return null;
 return {version:1,id:crypto.randomUUID(),driver:driverName(),status:'active',policy:normalize(meta.policy),startedAt,...meta.data};
}
async function prepareStop(ride,stop,next){
 if(!active(ride))return {};
 const opts=normalize(ride.policy);
 if(!next)return {};
 if(ride.status==='paused'&&(opts.deliveries||opts.pickups||opts.prepareReport))throw Error(C('proResumeFirst'));
 const data={},title=C('proStopTitle');let v;
 if(opts.deliveries){v=await field(title,C('proDeliveries'),{numeric:true,min:0,max:999999},stop.name);if(v===null)return null;data.deliveryCount=v;}
 if(opts.pickups){v=await field(title,C('pickups'),{numeric:true,min:0,max:999999},stop.name);if(v===null)return null;data.pickupCount=v;}
 return data;
}
function applyStop(ride,stop,next,meta){
 if(!next){delete stop.proOperational;return;}
 if(!active(ride))return;
 stop.proOperational={confirmedAt:Date.now(),...(Number.isInteger(meta.deliveryCount)?{deliveryCount:meta.deliveryCount}:{}),...(Number.isInteger(meta.pickupCount)?{pickupCount:meta.pickupCount}:{})};
}
async function prepareFinish(ride){
 if(!active(ride))return {};
 const opts=normalize(ride.policy),title=T('Ukončenie jazdy'),data={};let v;
 if(opts.odometer){v=await field(title,T('Stav tachometra (km)'),{numeric:true,min:ride.kmStart,max:99999999,minKm:ride.kmStart});if(v===null)return null;data.kmEnd=v;}
 if(opts.loadPercent){v=await field(title,C('vehicleLoad'),{numeric:true,min:0,max:100});if(v===null)return null;data.loadEnd=v;}
 return data;
}
function totals(stops){const completed=stops.filter(s=>s.done&&s.proOperational);const sum=k=>completed.reduce((n,s)=>n+(Number.isInteger(s.proOperational[k])?s.proOperational[k]:0),0);return {deliveryTotal:sum('deliveryCount'),pickupTotal:sum('pickupCount')};}
function finish(ride,meta,stops,origin,end){
 if(!active(ride))return null;
 const sums=totals(stops);const completed={...ride,...meta,status:'finished',finishedAt:Date.now(),deliveryTotal:ride.policy.deliveries?sums.deliveryTotal:null,pickupTotal:ride.policy.pickups?sums.pickupTotal:null};
 if(Number.isInteger(completed.kmStart)&&Number.isInteger(completed.kmEnd))completed.kmDriven=completed.kmEnd-completed.kmStart;
 if(completed.policy.prepareReport){
  const report={...completed,origin,end,stops:stops.map(s=>({id:s.id,name:s.name,address:s.address,done:!!s.done,...(s.proOperational||{})}))};
  try{localStorage.setItem(reportKey,JSON.stringify(report));completed.reportPrepared=true;}catch{completed.reportPrepared=false;}
 }
 return completed;
}
function lastReport(){try{return JSON.parse(localStorage.getItem(reportKey)||'null');}catch{return null;}}
function clearLastReport(){localStorage.removeItem(reportKey);}
window.RPProOperations={keys,driverName,saveDriverName,settings,saveSettings,active,policy,prepareStart,begin,prepareStop,applyStop,prepareFinish,finish,totals,lastReport,clearLastReport};
})();
