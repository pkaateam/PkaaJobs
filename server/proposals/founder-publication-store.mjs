// Explicit founder decision, append-only event chain. No payment or entitlement writes.
// Publication here means selecting a quote-only price revision, not public launch.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
export function createFounderPublicationStore({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted founder configuration required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function decide(credential,actorId,input){
  if(enabled!==true||actorId!==founderId)throw Error('Founder publication unavailable');
  const keys=['planId','revision','expectedAmount','expectedCurrency','eventId','expectedPreviousEventId','decision','confirmed'];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||!keys.every(k=>Object.hasOwn(input,k))||input.confirmed!==true||!plans.has(input.planId)||!revision(input.revision)||!id(input.eventId)||input.expectedPreviousEventId!==null&&!id(input.expectedPreviousEventId)||input.eventId===input.expectedPreviousEventId||!['publish','withdraw'].includes(input.decision))throw Error('Invalid publication decision');
  const {planId,revision:rev,expectedAmount,expectedCurrency,eventId,expectedPreviousEventId,decision}=input;
  buildEmployerServiceCatalog({approvedPrices:[{planId,revision:rev,amount:expectedAmount,currency:expectedCurrency}]});
  const client=await connect();let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    // Same per-plan lock as private price revision recording.
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+planId]);
    const price=await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[planId,rev]);
    const selected=price?.rows?.[0];
    if(price?.rows?.length!==1||selected.plan_id!==planId||selected.revision!==rev||selected.amount!==expectedAmount||selected.currency!==expectedCurrency)throw Error('Selected price changed');
    const heads=await db.query('select h.event_id,e.revision,e.decision from private.business_price_publication_heads h join private.business_price_publication_events e on e.plan_id=h.plan_id and e.event_id=h.event_id where h.plan_id=$1 for update of h',[planId]);
    if(!Array.isArray(heads?.rows)||heads.rows.length>1)throw Error('Publication head unconfirmed');
    const previous=heads.rows[0]??null;
    if(previous&&(!id(previous.event_id)||!revision(previous.revision)||!['publish','withdraw'].includes(previous.decision)))throw Error('Publication head invalid');
    if((previous?.event_id??null)!==expectedPreviousEventId)throw Error('Publication decision changed');
    if(decision==='withdraw'&&(previous?.decision!=='publish'||previous.revision!==rev))throw Error('Active revision unavailable');
    if(decision==='publish'&&previous?.decision==='publish'&&previous.revision===rev)throw Error('Revision already selected');
    const inserted=await db.query('insert into private.business_price_publication_events(event_id,plan_id,revision,previous_event_id,actor_id,decision) values($1::uuid,$2,$3,$4::uuid,$5::uuid,$6) returning event_id,plan_id,revision,previous_event_id,actor_id,decision',[eventId,planId,rev,expectedPreviousEventId,actorId,decision]);
    const e=inserted?.rows?.[0];
    if(inserted?.rows?.length!==1||e.event_id!==eventId||e.plan_id!==planId||e.revision!==rev||e.previous_event_id!==expectedPreviousEventId||e.actor_id!==actorId||e.decision!==decision)throw Error('Publication audit unconfirmed');
    const changed=previous?await db.query('update private.business_price_publication_heads set event_id=$2::uuid where plan_id=$1 and event_id=$3::uuid returning plan_id,event_id',[planId,eventId,expectedPreviousEventId]):await db.query('insert into private.business_price_publication_heads(plan_id,event_id) values($1,$2::uuid) returning plan_id,event_id',[planId,eventId]);
    if(changed?.rows?.length!==1||changed.rows[0].plan_id!==planId||changed.rows[0].event_id!==eventId)throw Error('Publication pointer unconfirmed');
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==founderId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Founder authorization changed');
    return {eventId,planId,revision:rev,decision,previousEventId:expectedPreviousEventId,selectedForQuotation:decision==='publish',recorded:true,paymentActionsEnabled:false,entitlementGranted:false,publicLaunchEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
