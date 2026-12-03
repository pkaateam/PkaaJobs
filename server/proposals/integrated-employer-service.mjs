// Composition root for employer service requests. No payment or activation.
// Configuration is an explicitly selected server-side price revision set,
// never inferred from the newest historical row or the browser's input.
import {createVerifiedEmployerTransaction} from './verified-employer-transaction.mjs';
import {createEmployerServiceStore} from './employer-service-store.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
export function createIntegratedEmployerService({enabled=false,connect,verifyCredential,now=Date.now,commercialEnabled=false,approvedRevisions=[]}={}){
 if(!Array.isArray(approvedRevisions)||approvedRevisions.length>3)throw Error('Invalid price selection');
 const seen=new Set(),selection=approvedRevisions.map(row=>{
  if(!plans.has(row?.planId)||seen.has(row.planId)||typeof row.revision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(row.revision))throw Error('Invalid price selection');
  seen.add(row.planId);return Object.freeze({planId:row.planId,revision:row.revision});
 });
 const runEmployerTransaction=createVerifiedEmployerTransaction({enabled,connect,verifyCredential,now});
 const loadConfiguration=async db=>{
  const approvedPrices=[];
  if(commercialEnabled===true){
   for(const selected of selection){
    const response=await db.query('select plan_id,revision,amount::text,currency from private.business_service_prices where plan_id=$1 and revision=$2 for share',[selected.planId,selected.revision]);
    const row=response?.rows?.[0];
    if(response?.rows?.length!==1||row.plan_id!==selected.planId||row.revision!==selected.revision)throw Error('Selected price unavailable');
    approvedPrices.push({planId:row.plan_id,revision:row.revision,amount:row.amount,currency:row.currency});
   }
  }
  const configuration={approvedPrices,commercialEnabled:commercialEnabled===true};
  buildEmployerServiceCatalog(configuration);return configuration;
 };
 return createEmployerServiceStore({enabled,runEmployerTransaction,loadConfiguration});
}
