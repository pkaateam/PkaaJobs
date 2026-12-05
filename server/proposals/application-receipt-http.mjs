// Review-only, read-only recovery. Absence is not permission to resend.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=s=>s?.verified===true&&s.anonymous===false&&id(s.ownerId)&&id(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createApplicationReceiptHandler({enabled=false,origin,verifySession,admit,lookupReceipt}={}){
 return async request=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[verifySession,admit,lookupReceipt].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/communication/application-receipt')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  try{
   const s=await verifySession(credential);if(!valid(s))return reply(403,{status:'denied'});
   const {ownerId,sessionId,role}=s;
   let input;
   try{
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
    catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
    input=JSON.parse(raw);
    if(!input||Object.keys(input).sort().join(',')!=='applicationId,requestId'||!id(input.applicationId)||!id(input.requestId))throw Error('Invalid receipt');
   }catch{return reply(400,{status:'invalid_request'});}
   if(await admit({ownerId,sessionId,operation:'application-receipt-read'})!==true)return reply(429,{status:'rate_limited'});
   const current=async()=>{const v=await verifySession(credential);return valid(v)&&v.ownerId===ownerId&&v.sessionId===sessionId&&v.role===role;};
   if(!await current())return reply(403,{status:'denied'});
   const {applicationId,requestId}=input;
   const r=await lookupReceipt({credential,ownerId,sessionId,role,applicationId,requestId});
   if(!await current())return reply(403,{status:'denied'});
   if(r?.ownerId!==ownerId||r.applicationId!==applicationId||r.requestId!==requestId||!['recorded','unconfirmed'].includes(r.status)||(r.status==='recorded'?!id(r.messageId):r.messageId!==null)||r.deliveryConfirmed!==false||r.readConfirmed!==false)throw Error('Invalid receipt result');
   return reply(200,{status:r.status,applicationId,requestId,messageId:r.messageId,deliveryConfirmed:false,readConfirmed:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
