// Disabled-by-default import administration API. No publication route.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyImportDirectory} from './vacancy-import-directory.mjs';
import {createVacancyImportDecisionStore,allowedImportDecision} from './vacancy-import-decision-store.mjs';
import {createVacancyImportStore} from './vacancy-import-store.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const index=v=>Number.isInteger(v)&&v>=0&&v<200;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request,max){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
function validate(kind,v){
 if(kind==='list'){
  if(!object(v)||Object.keys(v).some(k=>!['outcome','unreviewed','cursor','limit','from','through'].includes(k))||v.outcome!=null&&!outcomes.includes(v.outcome)||Object.hasOwn(v,'unreviewed')&&typeof v.unreviewed!=='boolean'||Object.hasOwn(v,'limit')&&(!Number.isInteger(v.limit)||v.limit<1||v.limit>50)||v.cursor!=null&&(!exact(v.cursor,['batchId','rowIndex'])||!id(v.cursor.batchId)||!index(v.cursor.rowIndex))||v.from!=null&&!day(v.from)||v.through!=null&&!day(v.through)||v.from&&v.through&&v.from>v.through)throw Error('Invalid filter');
 }else if(kind==='decision'){
  if(!exact(v,['batchId','rowIndex','eventId','expectedOutcome','decision','confirmation'])||!id(v.batchId)||!id(v.eventId)||!index(v.rowIndex)||v.confirmation!==true||!allowedImportDecision(v.expectedOutcome,v.decision))throw Error('Invalid decision');
 }else if(!exact(v,['batchId','rows'])||!id(v.batchId)||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>200)throw Error('Invalid batch');
 return v;
}
const routes={'/vacancy-import/history':'list','/vacancy-import/decisions':'decision','/vacancy-import/batches':'batch'};
export function createVacancyImportAdminHandler({enabled=false,origin,authorizeRequest,list,decision,batch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,list,decision,batch].some(f=>typeof f!=='function'))throw Error('Trusted configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search)return reply(400,{status:'invalid_request'});
  if(!Object.hasOwn(routes,url.pathname))return reply(404,{status:'not_found'});
  const kind=routes[url.pathname],token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(a?.actorId)||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=validate(kind,await read(request,kind==='batch'?65536:2048));}catch{return reply(400,{status:'invalid_request'});}
  try{
   if(kind==='list'){
    const page=await list(token,a.actorId,input);
    if(page?.publicationEnabled!==false||page.statisticsScope!=='private-import-rows-date-range'||!Array.isArray(page.records)||page.records.length>(input.limit??25))throw Error('Unconfirmed directory');
    // Only directory adapter's explicit safe fields; never serialize raw DB records.
    const records=page.records.map(({batchId,rowIndex,outcome,reason,title,company,location,closingDate,reviewDate,decision,availableDecisions})=>({batchId,rowIndex,outcome,reason,title,company,location,closingDate,reviewDate,decision,availableDecisions}));
    const totals=Object.fromEntries(outcomes.map(k=>{const v=page.totals?.[k];if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid count');return [k,v];}));
    if(!Number.isSafeInteger(page.awaitingReview)||page.awaitingReview<0||page.nextCursor!==null&&(!id(page.nextCursor?.batchId)||!index(page.nextCursor?.rowIndex)))throw Error('Invalid page');
    return reply(200,{status:'ok',page:{records,totals,awaitingReview:page.awaitingReview,nextCursor:page.nextCursor===null?null:{batchId:page.nextCursor.batchId,rowIndex:page.nextCursor.rowIndex},statisticsScope:page.statisticsScope,publicationEnabled:false}});
   }
   if(kind==='decision'){
    const r=await decision(token,a.actorId,input);
    if(!['created','existing'].includes(r?.outcome)||r.publicationEnabled!==false||['batchId','rowIndex','eventId','decision'].some(k=>r[k]!==input[k]))throw Error('Unconfirmed decision');
    return reply(r.outcome==='created'?201:200,{status:'recorded',batchId:r.batchId,rowIndex:r.rowIndex,eventId:r.eventId,decision:r.decision,publicationEnabled:false});
   }
   const r=await batch(token,a.actorId,input);
   if(r?.batchId!==input.batchId||r.persisted!==true||r.publicationEnabled!==false||!Array.isArray(r.results)||r.results.length!==input.rows.length||r.results.some((v,i)=>v.index!==i||!outcomes.includes(v.status)||typeof v.reason!=='string'))throw Error('Unconfirmed batch');
   return reply(201,{status:'recorded',batchId:r.batchId,results:r.results.map(({index,status,reason})=>({index,status,reason})),persisted:true,publicationEnabled:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyImportAdmin({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyImportAdminHandler({enabled,origin,authorizeRequest:createAdministratorRequestAuthorizer(deps),list:createVacancyImportDirectory(deps),decision:createVacancyImportDecisionStore(deps),batch:createVacancyImportStore(deps)});
}
