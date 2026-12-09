// Founder-only historical notification analytics endpoint. Read only, default off.
import {notificationAnalyticsWindow} from './telegram-founder-notification-analytics.mjs';
import {createFounderNotificationAnalyticsDatabaseReader} from './telegram-founder-notification-analytics-db.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'}});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const v=JSON.parse(raw),keys=['startDate','endDate','period'];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==3||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid filter');
 notificationAnalyticsWindow(v);return v;
}
export function createFounderNotificationAnalyticsHandler({enabled=false,origin,founderId,authorizeRequest,historyConnect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted notification analytics configuration required');
 const read=createFounderNotificationAnalyticsDatabaseReader({enabled,founderId,connect:historyConnect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/notification-analytics')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let filter;try{filter=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{return reply(200,{status:'ok',report:await read(token,filter)});}catch{return reply(503,{status:'unavailable'});}
 };
}
