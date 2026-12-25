import assert from 'node:assert/strict';
const origin='https://charlie8434.github.io';
Object.defineProperty(globalThis,'location',{value:{origin},configurable:true});
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const node=()=>({children:[],classList:{add(){},remove(){}},append(...x){this.children.push(...x)},setAttribute(){},remove(){}});
globalThis.document={createElement:node,body:node(),head:node(),documentElement:{lang:'sk'},dispatchEvent(){}};
let challengeCount=0,sessionCount=0,lookupCount=0,failNext=false,rateLimit=false,all=[];
globalThis.turnstile={render(slot,opts){assert.equal(opts.sitekey,'0x4AAAAAAHBBvXqvZSut-ffl');assert.equal(opts.action,'rp_registry');assert.equal(opts.appearance,'interaction-only');challengeCount++;queueMicrotask(()=>opts.callback('proof-'+challengeCount));return challengeCount},remove(){}};
const stored=new Map([['rp.production.registry.test-key.pilot','old-key']]);
globalThis.sessionStorage={removeItem:k=>stored.delete(k),setItem(){throw Error('must not store bearer')}};
const cache=new Map();
globalThis.localStorage={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
globalThis.fetch=async (url,opts)=>{
 assert.ok(url.startsWith('https://routepilot-gateway.karol-cibulka.workers.dev/api/'));
 assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');
 const p=JSON.parse(opts.body);
 if(url.endsWith('/session')){assert.deepEqual(Object.keys(p),['challenge']);assert.equal(opts.headers.Authorization,undefined);sessionCount++;return Response.json({token:'test-token-'+sessionCount,expiresIn:1800});}
 assert.equal(opts.headers.Authorization,'Bearer test-token-'+sessionCount);lookupCount++;
 if(failNext){failNext=false;return Response.json({error:'expired'},{status:401});}
 if(rateLimit)return Response.json({error:'limit'},{status:429});
 assert.ok(p.queries.length<=8);all.push(...p.queries);
 return Response.json({results:p.queries.map(q=>{const point={lat:48.74,lon:19.14};return {status:'exact',matches:[{id:q.locality+'|'+q.street+'|'+(q.houseNo||q.orientationNo),point}],point}})});
};
await import('../registries/gateway-session.js');
await import('../registries/online-registry.js');
assert.equal(stored.size,0);
await Promise.all([RPOnlineRegistry.connect(),RPOnlineRegistry.connect(),RPOnlineRegistry.connect()]);
assert.equal(sessionCount,1);assert.equal(challengeCount,1);
assert.ok(await RPOnlineRegistry.test());assert.equal(sessionCount,1);
const result=await RPOnlineRegistry.lookup('Banská Bystrica, Alexandra Matušku 4012/18','SK');assert.equal(result.status,'exact');
const n=lookupCount;await RPOnlineRegistry.lookup('Banská Bystrica, Alexandra Matušku 4012/18','SK');assert.equal(lookupCount,n);
failNext=true;assert.ok(await RPOnlineRegistry.test());assert.equal(sessionCount,2);assert.equal(challengeCount,2);
rateLimit=true;assert.equal(await RPOnlineRegistry.test(),false);assert.equal(RPOnlineRegistry.status,'limited');const after=lookupCount;assert.equal(await RPOnlineRegistry.test(),false);assert.equal(lookupCount,after);
assert.equal(stored.size,0);assert.ok([...cache.values()].every(s=>!s.includes('test-token')));
assert.ok(all.length>0);
console.log('PASS: shared session, automatic authentication, cache, legacy key deletion, one 401 retry, 429 backoff, no token persistence.');
