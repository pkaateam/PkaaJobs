// Founder-only current decision and immutable publication history.
// A selected revision is not evidence of public availability or payment activation.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const after=(a,b)=>b.created_at<a.created_at||(b.created_at===a.created_at&&b.event_id<a.event_id);
export function createFounderPublicationDirectory({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function list(credential,actorId,filter){
  if(enabled!==true||actorId!==founderId)throw Error('Founder publication history unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['planId','eventId','cursor','limit'].includes(k)))throw Error('Invalid publication filter');
  const {planId,eventId=null,cursor=null,limit=25}=filter;
  if(!plans.has(planId)||eventId!==null&&!id(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!id(cursor.event_id)||!stamp(cursor.created_at))||eventId!==null&&cursor!==null)throw Error('Invalid publication filter');
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Serialize with publication decisions for a coherent head/history snapshot.
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+planId]);
    const projection="e.event_id,e.plan_id,e.revision,e.previous_event_id,e.decision,to_char(e.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at,p.amount::text,p.currency";
    const head=await db.query("select "+projection+" from private.business_price_publication_heads h join private.business_price_publication_events e on e.plan_id=h.plan_id and e.event_id=h.event_id join private.business_service_prices p on p.plan_id=e.plan_id and p.revision=e.revision where h.plan_id=$1",[planId]);
    const history=await db.query("select "+projection+" from private.business_price_publication_events e join private.business_service_prices p on p.plan_id=e.plan_id and p.revision=e.revision where e.plan_id=$1 and ($2::uuid is null or e.event_id=$2) and ($3::timestamptz is null or (e.created_at,e.event_id)<($3,$4::uuid)) order by e.created_at desc,e.event_id desc limit $5",[planId,eventId,cursor?.created_at??null,cursor?.event_id??null,limit+1]);
    const validate=r=>{
     if(r?.plan_id!==planId||!id(r.event_id)||r.previous_event_id!==null&&!id(r.previous_event_id)||r.previous_event_id===r.event_id||!['publish','withdraw'].includes(r.decision)||r.decision==='withdraw'&&r.previous_event_id===null||!stamp(r.created_at))throw Error('Publication row unconfirmed');
     buildEmployerServiceCatalog({approvedPrices:[{planId,revision:r.revision,amount:r.amount,currency:r.currency}]});
    };
    const rows=history?.rows;
    if(!Array.isArray(head?.rows)||head.rows.length>1||!Array.isArray(rows)||rows.length>limit+1||eventId!==null&&rows.length>1||!head.rows.length&&rows.length)throw Error('Publication snapshot unconfirmed');
    const current=head.rows[0]??null;if(current)validate(current);
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
     const r=rows[i];validate(r);
     if(seen.has(r.event_id)||eventId!==null&&r.event_id!==eventId||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Publication history invalid');
     seen.add(r.event_id);
    }
    // A returned event that matches the current pointer must agree in every field.
    // Do not assume timestamps determine the head: the explicit pointer is authoritative.
    if(current){
     const match=rows.find(r=>r.event_id===current.event_id);
     if(match&&['plan_id','event_id','revision','previous_event_id','decision','created_at','amount','currency'].some(k=>match[k]!==current[k]))throw Error('Publication head/history mismatch');
     if(eventId===current.event_id&&!match||eventId===null&&cursor===null&&!rows.length)throw Error('Publication head missing from history');
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==founderId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Founder authorization changed');
    const project=r=>({eventId:r.event_id,planId:r.plan_id,revision:r.revision,previousEventId:r.previous_event_id,decision:r.decision,amount:r.amount,currency:r.currency,createdAt:r.created_at});
    const page=rows.slice(0,limit),last=page.at(-1);
    return {current:current?{...project(current),selectedForQuotation:current.decision==='publish'}:null,records:page.map(project),nextCursor:rows.length>limit?{event_id:last.event_id,created_at:last.created_at}:null,paymentActionsEnabled:false,publicLaunchEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
