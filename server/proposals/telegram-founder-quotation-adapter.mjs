// Trusted server-only adapter. No stored credential, service-role bypass or Telegram delivery.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {quotationTrendWindow,summarizeQuotationTrends} from './business-quotation-trends.mjs';
import {founderQuotationFilters} from './telegram-founder-quotation-summary.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const same=(a,b)=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===3&&['startDate','endDate','period'].every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
export function createFounderQuotationSnapshotReader({enabled=false,founderId,connect,verifyCredential,getCredential,now=Date.now}={}){
 if(enabled!==true)return async()=>Object.freeze({complete:false});
 if(!uuid(founderId)||[connect,verifyCredential,getCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder reporting dependencies required');
 const authorize=createAdministratorRequestAuthorizer({connect,verifyCredential,now});
 const transaction=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async filters=>{
  try{
   const expected=founderQuotationFilters(filters?.current?.period,now());
   if(!filters||Object.keys(filters).length!==2||!same(filters.current,expected.current)||!same(filters.previous,expected.previous))throw Error('Unexpected founder reporting scope');
   const current=quotationTrendWindow(expected.current),previous=quotationTrendWindow(expected.previous);
   const credential=await getCredential();
   if(typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))throw Error('Founder credential unavailable');
   const claims=await verifyCredential(credential);
   if(claims?.sub!==founderId)throw Error('Founder identity denied');
   const admission=await authorize(credential);
   if(admission?.actorId!==founderId||admission.allowed!==true)throw Error('Founder admission denied');
   const client=await connect();let committed=false;
   try{
    const snapshot=await transaction(client,credential,founderId,async db=>{
     // Both cohorts read within one statement snapshot, each independently bounded.
     const result=await db.query("select * from (select 'current' as cohort,id,company_id,plan_id,status,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_service_requests where created_at >= $1::timestamptz and created_at < $2::timestamptz order by created_at,id limit 10001) c union all select * from (select 'previous' as cohort,id,company_id,plan_id,status,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_service_requests where created_at >= $3::timestamptz and created_at < $4::timestamptz order by created_at,id limit 10001) p",[current.startUtc,current.endUtc,previous.startUtc,previous.endUtc]);
     if(!Array.isArray(result?.rows)||result.rows.length>20000)throw Error('Incomplete founder population');
     const populations={current:[],previous:[]},seen=new Set();
     for(const r of result.rows){
      if(!r||!Object.hasOwn(populations,r.cohort)||!uuid(r.id)||seen.has(r.id))throw Error('Invalid founder quotation row');
      seen.add(r.id);
      const group=populations[r.cohort];group.push({requestId:r.id,companyId:r.company_id,planId:r.plan_id,status:r.status,createdAt:r.created_at});
      if(group.length>10000)throw Error('Incomplete founder cohort');
     }
     return Object.freeze({complete:true,current:summarizeQuotationTrends({...current,quotes:populations.current,complete:true}),previous:summarizeQuotationTrends({...previous,quotes:populations.previous,complete:true})});
    });
    committed=true;return snapshot;
   }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
  }catch{return Object.freeze({complete:false});}
 };
}
