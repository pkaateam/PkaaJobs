// Server-only, disabled-by-default reporting adapter. No hosted connection is configured.
// The trusted connection must have complete read access to sponsor_payments.
// Never supply a browser credential or a client-selected query/scope to connect().
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {summarizeSponsorshipRecords,summarizeSponsorshipPeriods} from './sponsorship-reporting.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createSponsorshipSnapshotReader({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted snapshot dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function readSnapshot(credential,actorId,granularity=null){
  if(enabled!==true||!id(actorId)||granularity!==null&&!['day','month','year'].includes(granularity))throw Error('Snapshot unavailable');
  const client=await connect();
  let successful=false;
  try{
   const snapshot=await transaction(client,credential,actorId,async db=>{
    // One bounded statement; reject overflow rather than present partial totals.
    // Only reporting fields are retrieved; exact numeric values stay as strings.
    const response=await db.query(granularity===null?'select id, amount::text as amount, currency, status from public.sponsor_payments order by id limit 10001':"select id, amount::text as amount, currency, status, to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from public.sponsor_payments order by id limit 10001");
    if(!Array.isArray(response?.rows)||response.rows.length>10000)throw Error('Complete snapshot unavailable');
    const rows=response.rows.map(({id,amount,currency,status,created_at})=>({id,amount,currency,status,...(granularity===null?{}:{createdAt:created_at})}));
    if(granularity===null)summarizeSponsorshipRecords(rows,{complete:true});else summarizeSponsorshipPeriods(rows,{complete:true,granularity});
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    return {actorId,complete:true,rows};
   });
   successful=true;return snapshot;
  }finally{
   await client.release(!successful||isTransactionConnectionPoisoned(client));
  }
 };
}
