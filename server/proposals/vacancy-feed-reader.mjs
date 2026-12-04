// Inactive server-only feed retrieval proposal. No scheduler or publication.
// Only trusted server-owned exact feed URLs; never arbitrary browser URLs.
import {resolve4} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {isIPv4} from 'node:net';
import {planVacancyImport} from './vacancy-import-plan.mjs';
const maxBytes=524288,timeoutMs=8000;
export function publicFeedIPv4(ip){
 if(typeof ip!=='string'||!isIPv4(ip))return false;
 const [a,b,c]=ip.split('.').map(Number);
 // Conservative public IPv4 policy: excludes private, loopback, link-local,
 // CGNAT, documentation, benchmarking, special-use and multicast/reserved.
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===0||b===168||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function feedURL(source){
 if(typeof source?.feedUrl!=='string'||source.feedUrl.length>2048||/[\s\\]/u.test(source.feedUrl))throw Error('Invalid feed URL');
 const u=new URL(source.feedUrl);
 if(u.protocol!=='https:'||u.origin!==source.origin||u.username||u.password||u.port||u.hash||u.search||!u.hostname.includes('.')||!/^[a-z0-9.-]+$/.test(u.hostname)||u.hostname.endsWith('.')||/^\d+(?:\.\d+)*$/.test(u.hostname)||/\.(?:localhost|local|internal|invalid|test)$/.test(u.hostname))throw Error('Invalid feed URL');
 return u;
}
async function deadline(fn,ms){
 let timer;try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Feed operation timed out')),ms);})]);}finally{clearTimeout(timer);}
}
// Connect directly to the validated IP, preserving original hostname for
// Host, SNI and certificate validation. No proxy, redirect or compression.
function pinnedJSON({url,ip,signal}){
 return new Promise((resolve,reject)=>{
  const req=httpsRequest({protocol:'https:',hostname:ip,port:443,path:url.pathname,method:'GET',servername:url.hostname,rejectUnauthorized:true,agent:false,signal,headers:{Host:url.host,Accept:'application/json','Accept-Encoding':'identity','User-Agent':'PkaaJobs-AuthorizedFeed/1.0'}},res=>{
   const fail=()=>{res.destroy();req.destroy();reject(Error('Feed response rejected'));};
   if(res.statusCode!==200||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(res.headers['content-type']||'')||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity')return fail();
   const declared=res.headers['content-length'];if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxBytes))return fail();
   const chunks=[];let total=0;
   res.on('data',chunk=>{total+=chunk.length;if(total>maxBytes)return fail();chunks.push(chunk);});
   res.on('error',reject);
   res.on('end',()=>{if(!res.complete)return reject(Error('Incomplete feed'));try{resolve(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch(e){reject(e);}});
  });
  req.on('error',reject);req.end();
 });
}
export function createVacancyFeedReader({enabled=false,loadAuthorizedSource,verifyPermission,resolveHost=resolve4,transport=pinnedJSON,beforeTransport=async()=>true,now=Date.now}={}){
 if([loadAuthorizedSource,verifyPermission,resolveHost,transport,beforeTransport,now].some(f=>typeof f!=='function'))throw Error('Trusted feed dependencies required');
 return async sourceId=>{
  if(enabled!==true)throw Error('Feed retrieval unavailable');
  if(typeof sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(sourceId))throw Error('Invalid source');
  const checked=async()=>{
   const s=await deadline(()=>loadAuthorizedSource(sourceId),timeoutMs);
   const asOf=new Date(now()).toISOString().slice(0,10);
   if(s?.sourceId!==sourceId||s.importAllowed!==true||s.retrievalAllowed!==true||!day(s.permissionThrough)||s.permissionThrough<asOf||typeof s.permissionReference!=='string'||!s.permissionReference)throw Error('Source not authorized');
   const url=feedURL(s);
   if(await deadline(()=>verifyPermission({sourceId,origin:s.origin,feedUrl:s.feedUrl,permissionReference:s.permissionReference,permissionThrough:s.permissionThrough,asOf}),timeoutMs)!==true)throw Error('Feed permission unconfirmed');
   return {s,url,asOf};
  };
  const initial=await checked();
  const addresses=await deadline(()=>resolveHost(initial.url.hostname),timeoutMs);
  if(!Array.isArray(addresses)||addresses.length<1||addresses.length>32||!addresses.every(publicFeedIPv4))throw Error('Feed DNS rejected');
  // Server-owned guard runs after DNS, immediately before outbound transport.
  if(await deadline(()=>beforeTransport(Object.freeze({...initial.s})),timeoutMs)!==true)throw Error('Feed transport authorization unconfirmed');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  let raw;try{raw=await deadline(()=>transport({url:initial.url,ip:addresses[0],signal:controller.signal}),timeoutMs);}finally{clearTimeout(timer);controller.abort();}
  if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>maxBytes)throw Error('Invalid feed body');
  const payload=JSON.parse(raw);
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||!Array.isArray(payload.vacancies)||payload.vacancies.length>200)throw Error('Invalid feed schema');
  const final=await checked();
  if(['feedUrl','origin','permissionReference','permissionThrough'].some(k=>initial.s[k]!==final.s[k]))throw Error('Source changed during retrieval');
  const rows=payload.vacancies.map(r=>r&&typeof r==='object'&&!Array.isArray(r)?{sourceId,externalId:r.externalId,sourceUrl:r.sourceUrl,title:r.title,company:r.company,location:r.location,closingDate:r.closingDate}:null);
  const sources=new Map([[sourceId,{origins:[final.s.origin],permissionThrough:final.s.permissionThrough,importAllowed:true}]]);
  const plan=planVacancyImport({rows,sources,asOf:final.asOf});
  // No persistence here. Future batch writer must revalidate full history
  // and permission atomically; feed-local duplicate checks are not enough.
  return {sourceId,rows,evidence:{sourceId,origin:final.s.origin,feedUrl:final.s.feedUrl,permissionReference:final.s.permissionReference,permissionThrough:final.s.permissionThrough},results:plan.map(({index,status,reason})=>({index,status,reason})),persisted:false,publicationEnabled:false,scope:'feed-local-review'};
 };
}
