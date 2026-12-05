// Review-only price administration. No published prices or entitlements are changed.
// Existing quote revisions are immutable through this adapter. Trusted deployment
// must provide independently verified credentials and a dedicated database client.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
export function createFounderPriceStore({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted pricing dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 return async function recordPrice(credential,actorId,request){
  if(enabled!==true)throw Error('Price administration unavailable');
  if(!id(actorId)||!request||!revision(request.revision))throw Error('Invalid price request');
  const price={planId:request.planId,revision:request.revision,amount:request.amount,currency:request.currency};
  buildEmployerServiceCatalog({approvedPrices:[price]});
  const client=await connect();
  let committed=false;
  try{
   const result=await transaction(client,credential,actorId,async db=>{
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['pkaajobs:business-price:'+price.planId]);
    const inserted=await db.query('insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values($1,$2,$3,$4::numeric,$5::uuid) returning plan_id,revision,currency,amount::text,approved_by',[price.planId,price.revision,price.currency,price.amount,actorId]);
    const row=inserted?.rows?.[0];
    if(inserted?.rows?.length!==1||row.plan_id!==price.planId||row.revision!==price.revision||row.currency!==price.currency||row.amount!==price.amount||row.approved_by!==actorId)throw Error('Price record unconfirmed');
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    return {planId:price.planId,revision:price.revision,currency:price.currency,amount:price.amount,recorded:true,published:false,checkoutEnabled:false,entitlementGranted:false};
   });
   committed=true;return result;
  }finally{
   await client.release(!committed||isTransactionConnectionPoisoned(client));
  }
 };
}
