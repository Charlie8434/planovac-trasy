/* RoutePilot Gateway 1.0 – anonymous pilot. No registry key in the browser. */
const ORIGINS=new Set(['https://charlie8434.github.io']);
const FIELDS=new Set(['country','locality','street','houseNo','orientationNo','zip','type','district','regionCode','municipalityCode']);
const COUNTRIES=new Set(['SK','CZ','AT','PL']);
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const TTL=1800,MAX=16384;
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function unb64(s){if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length>4096)throw Error('encoding');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));}
async function signingKey(secret){return crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function mint(key,origin,now){const payload=b64(enc.encode(JSON.stringify({v:1,aud:'rp-registry',sub:crypto.randomUUID(),origin,iat:now,exp:now+TTL})));return payload+'.'+b64(await crypto.subtle.sign('HMAC',key,enc.encode(payload)));}
async function verify(key,token,origin,now){try{if(token.length>2048)return null;const p=token.split('.');if(p.length!==2)return null;const [body,sig]=p;const raw=unb64(sig);if(raw.length!==32||!await crypto.subtle.verify('HMAC',key,raw,enc.encode(body)))return null;const x=JSON.parse(dec.decode(unb64(body)));return x.v===1&&x.aud==='rp-registry'&&x.origin===origin&&typeof x.sub==='string'&&/^[a-f0-9-]{36}$/.test(x.sub)&&Number.isInteger(x.iat)&&Number.isInteger(x.exp)&&x.iat<=now+5&&x.exp>now&&x.exp-x.iat===TTL?x:null;}catch{return null;}}
class Bad extends Error{constructor(status){super('Invalid request');this.status=status;}}
async function readJson(req){if((req.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()!=='application/json')throw new Bad(415);const len=req.headers.get('Content-Length');if(len&&Number(len)>MAX)throw new Bad(413);if(!req.body)throw new Bad(400);const r=req.body.getReader(),parts=[];let n=0;try{for(;;){const {done,value}=await r.read();if(done)break;n+=value.length;if(n>MAX){await r.cancel();throw new Bad(413);}parts.push(value);}}finally{r.releaseLock();}const bytes=new Uint8Array(n);let i=0;for(const p of parts){bytes.set(p,i);i+=p.length;}try{return JSON.parse(dec.decode(bytes));}catch{throw new Bad(400);}}
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function validate(p){if(!plain(p)||Object.keys(p).length!==1||!Array.isArray(p.queries)||p.queries.length<1||p.queries.length>8)return false;return p.queries.every(q=>plain(q)&&Object.keys(q).every(k=>FIELDS.has(k)&&typeof q[k]==='string'&&q[k].length<=120&&!/[\x00-\x1f\x7f]/.test(q[k]))&&COUNTRIES.has(q.country)&&typeof q.locality==='string'&&q.locality.trim()&&((q.houseNo||'').trim()||(q.orientationNo||'').trim()));}
function configuration(e){return !!(e.REGISTRY?.fetch&&e.IP_LIMIT?.limit&&e.SESSION_LIMIT?.limit&&e.LOOKUP_LIMIT?.limit&&e.POOL_LIMIT?.limit&&typeof e.REGISTRY_KEY==='string'&&e.REGISTRY_KEY.length>=32&&typeof e.TOKEN_SECRET==='string'&&e.TOKEN_SECRET.length>=32&&typeof e.TURNSTILE_SECRET==='string'&&e.TURNSTILE_SECRET.length>10&&e.REGISTRY_KEY!==e.TOKEN_SECRET);}
async function limit(binding,key){return (await binding.limit({key})).success===true;}
export default {async fetch(req,e){
 const u=new URL(req.url),origin=req.headers.get('Origin')||'';
 const headers=new Headers({'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Vary':'Origin'});
 if(ORIGINS.has(origin)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Access-Control-Allow-Methods','POST, OPTIONS');headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');headers.set('Access-Control-Max-Age','600');headers.set('Access-Control-Expose-Headers','Retry-After');}
 const reply=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers});
 const deny=(status,error)=>reply({error},status);
 const throttle=()=>{headers.set('Retry-After','60');return deny(429,'Rate limit exceeded');};
 if(u.search)return deny(400,'Query string not allowed');
 if(u.pathname==='/'&&req.method==='GET')return reply({service:'RoutePilot Gateway',version:'1.0.0',ready:configuration(e)});
 if(!['/api/session','/api/lookup'].includes(u.pathname))return deny(404,'Not found');
 if(!ORIGINS.has(origin))return deny(403,'Origin not allowed');
 if(req.method==='OPTIONS'){if(req.headers.get('Access-Control-Request-Method')!=='POST')return deny(405,'Method not allowed');return new Response(null,{status:204,headers});}
 if(req.method!=='POST')return deny(405,'Method not allowed');
 if(!configuration(e))return deny(503,'Service not configured');
 try{
  const ip=req.headers.get('CF-Connecting-IP');if(!ip)return deny(403,'Client unavailable');
  const key=await signingKey(e.TOKEN_SECRET),now=Math.floor(Date.now()/1000),ipKey=b64(await crypto.subtle.sign('HMAC',key,enc.encode('ip:'+ip)));
  if(!await limit(e.IP_LIMIT,ipKey)||!await limit(e.POOL_LIMIT,'pilot'))return throttle();
  if(u.pathname==='/api/session'){
   if(!await limit(e.SESSION_LIMIT,ipKey))return throttle();
   const p=await readJson(req);if(!plain(p)||Object.keys(p).length!==1||typeof p.challenge!=='string'||p.challenge.length<1||p.challenge.length>2048)return deny(400,'Invalid challenge');
   const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({secret:e.TURNSTILE_SECRET,response:p.challenge,remoteip:ip}),signal:AbortSignal.timeout(8000)});
   if(!check.ok)return deny(503,'Verification unavailable');
   const verified=await check.json();if(verified.success!==true||verified.hostname!==new URL(origin).hostname||verified.action!=='rp_registry')return deny(403,'Verification failed');
   return reply({token:await mint(key,origin,now),expiresIn:TTL});
  }
  const auth=req.headers.get('Authorization')||'';const token=auth.startsWith('Bearer ')?await verify(key,auth.slice(7),origin,now):null;
  if(!token)return deny(401,'Session required');
  if(!await limit(e.LOOKUP_LIMIT,token.sub))return throttle();
  const p=await readJson(req);if(!validate(p))return deny(400,'Invalid queries');
  // Fixed internal destination, only lookup, never forward user headers or raw paths.
  const upstream=await e.REGISTRY.fetch(new Request('https://registry.internal/api/lookup',{method:'POST',headers:{'Authorization':'Bearer '+e.REGISTRY_KEY,'Content-Type':'application/json'},body:JSON.stringify(p)}));
  if(!upstream.ok)return deny(503,'Registry unavailable');
  const data=await upstream.json();if(!Array.isArray(data.results)||data.results.length!==p.queries.length)return deny(503,'Registry unavailable');
  return reply({results:data.results});
 }catch(err){if(err instanceof Bad)return deny(err.status,'Invalid payload');return deny(503,'Service temporarily unavailable');}
}};
export {verify,mint,signingKey,validate};
