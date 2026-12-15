// Inactive read-only market intelligence API. No forecasts or publication.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVacancyTrendReport} from './vacancy-trend-report.mjs';
import {createVacancyFreshnessReport} from './vacancy-freshness-report.mjs';
import {provinceCatalog} from './vacancy-location-coverage.mjs';
import {occupationCatalog} from './vacancy-classification.mjs';
const states=['expired','permission-blocked','review-rejected','duplicate-or-conflict','closing-soon','open-date'];
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const count=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid count');return v;};
const sum=values=>count(values.reduce((a,b)=>a+count(b),0));
const buckets=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,count(obj?.[k])]));
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function body(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid content type');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
export function projectMarketReports(trend,fresh,input){
 const {from,through}=input;
 if(trend?.scope!=='private-new-import-candidates-by-review-date'||fresh?.scope!=='private-nonrejected-import-rows'||[trend,fresh].some(r=>r.publicationEnabled!==false||r.mutated!==false||r.from!==from||r.through!==through)||fresh.sourceId!==null||!day(fresh.asOf)||fresh.asOf<through||fresh.closingSoonDays!==7)throw Error('Unconfirmed reports');
 const total=count(trend.total),unknownOccupation=count(trend.unknownOccupation),unknownLocation=count(trend.unknownLocation);
 const occupations=buckets(trend.occupations,occupationCatalog),provinces=buckets(trend.provinces,provinceCatalog),freshness=buckets(fresh.counts,states);
 const length=(Date.parse(through)-Date.parse(from))/86400000+1;
 if(!Array.isArray(trend.series)||trend.series.length!==length||length<1||length>366)throw Error('Invalid series');
 const series=trend.series.map((row,i)=>{
  const date=new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10);
  if(row?.date!==date)throw Error('Invalid series date');
  return {date,records:count(row.records)};
 });
 if(sum(series.map(r=>r.records))!==total||sum([...Object.values(occupations),unknownOccupation])!==total||sum([...Object.values(provinces),unknownLocation])!==total||sum(Object.values(freshness))!==count(fresh.total))throw Error('Inconsistent counts');
 return {from,through,trend:{total,series,occupations,provinces,unknownOccupation,unknownLocation,scope:trend.scope},freshness:{asOf:fresh.asOf,closingSoonDays:7,total:fresh.total,counts:freshness,scope:fresh.scope},snapshot:'separate-verified-read-transactions',availability:{forecast:false,industry:false,skillsDemand:false,salary:false,employment:false},publicationEnabled:false};
}
export function createVacancyMarketHandler({enabled=false,origin,authorizeRequest,trendReport,freshnessReport,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,trendReport,freshnessReport,now].some(f=>typeof f!=='function'))throw Error('Trusted configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search)return reply(400,{status:'invalid_request'});
  if(url.pathname!=='/vacancy-import/market-intelligence')return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let auth;try{auth=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(auth?.actorId)||typeof auth.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!auth.allowed)return reply(429,{status:'rate_limited'});
  let input;try{input=await body(request);if(!input||Array.isArray(input)||Object.keys(input).sort().join(',')!=='from,through'||!day(input.from)||!day(input.through)||input.from>input.through||(Date.parse(input.through)-Date.parse(input.from))/86400000>=366||input.through>new Date(now()).toISOString().slice(0,10))throw Error('Invalid dates');}catch{return reply(400,{status:'invalid_request'});}
  try{
   const trend=await trendReport(token,auth.actorId,input);
   const freshness=await freshnessReport(token,auth.actorId,input);
   return reply(200,{status:'ok',report:projectMarketReports(trend,freshness,input)});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedVacancyMarket({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,connect,verifyCredential,now};
 return createVacancyMarketHandler({enabled,origin,now,authorizeRequest:createAdministratorRequestAuthorizer(deps),trendReport:createVacancyTrendReport(deps),freshnessReport:createVacancyFreshnessReport(deps)});
}
