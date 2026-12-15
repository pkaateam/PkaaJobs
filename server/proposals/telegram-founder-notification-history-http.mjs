// Founder-only read-only notification audit endpoint. No deployment or new privileges.
import {createFounderNotificationHistoryReader,projectFounderNotificationHistory} from './telegram-founder-notification-history.mjs';
import {createFounderNotificationHistoryDatabaseReader} from './telegram-founder-notification-history-db.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'}});
async function readFilter(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const filter=JSON.parse(raw);
 // Reuse the history engine's exact filter validator without querying storage.
 projectFounderNotificationHistory([],filter);
 return filter;
}
export function createFounderNotificationHistoryHandler({enabled=false,origin,founderId,authorizeRequest,authorizeFounder,loadPage,historyConnect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted founder notification configuration required');
 // Dedicated database connection is explicit; never fall back to a delivery pool.
 const read=typeof historyConnect==='function'?createFounderNotificationHistoryDatabaseReader({enabled,founderId,connect:historyConnect,verifyCredential,now}):createFounderNotificationHistoryReader({enabled,founderId,authorizeFounder,loadPage});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/notification-history')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let filter;try{filter=await readFilter(request);}catch{return reply(400,{status:'invalid_request'});}
  try{return reply(200,{status:'ok',page:await read(token,filter)});}catch{return reply(503,{status:'unavailable'});}
 };
}
