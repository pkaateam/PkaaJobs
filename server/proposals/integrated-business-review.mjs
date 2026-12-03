// Disabled-by-default server composition, not a deployed endpoint.
// loadReviewScope must read a complete authorized reconciliation scope from the
// same transaction and supply independently verified statements and price config.
// No mapping from payment_method to a settlement provider is assumed.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createBusinessReviewHandler} from './business-review-http.mjs';
import {buildBusinessReview} from './business-review-overview.mjs';
export function createIntegratedBusinessReview({enabled=false,origin,connect,verifyCredential,loadReviewScope,now=Date.now}={}){
 if([connect,verifyCredential,loadReviewScope,now].some(fn=>typeof fn!=='function'))throw Error('Trusted business review dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now});
 const authorizeRequest=createAdministratorRequestAuthorizer({connect,verifyCredential,now});
 const readSnapshot=async(credential,actorId)=>{
  const client=await connect();
  let successful=false;
  try{
   const snapshot=await transaction(client,credential,actorId,async db=>{
    const scope=await loadReviewScope(db);
    if(scope?.complete!==true)throw Error('Review evidence unavailable');
    const input={actor:{id:actorId,verified:true,active:true,role:'admin'},records:scope.records,statements:scope.statements,configuration:scope.configuration,complete:true};
    buildBusinessReview(input);
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    return input;
   });
   successful=true;return snapshot;
  }finally{
   await client.release(!successful||isTransactionConnectionPoisoned(client));
  }
 };
 return createBusinessReviewHandler({enabled,origin,authorizeRequest,readSnapshot});
}
