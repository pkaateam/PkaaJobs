// Build 058/059: review-only employer service catalog. No payment or entitlement writes.
// Configuration must come from a separately approved, trusted server-side source.
// No approved paid prices are embedded in this module.
const plans=Object.freeze([
 Object.freeze({id:'free-employer',kind:'free',label:'Free employer',days:null}),
 Object.freeze({id:'featured-single',kind:'paid',label:'Single placement',days:null}),
 Object.freeze({id:'featured-weekly',kind:'paid',label:'Weekly featured jobs',days:7}),
 Object.freeze({id:'sponsorship-monthly',kind:'paid',label:'Monthly sponsorship',days:null})
]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const amount=/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/;
const validPrice=(price,currency)=>typeof price==='string'&&amount.test(price)&&/[1-9]/.test(price)&&['USD','KHR'].includes(currency);
export function buildEmployerServiceCatalog({approvedPrices=[],commercialEnabled=false}={}){
 if(!Array.isArray(approvedPrices)||approvedPrices.length>3)throw Error('Invalid service configuration');
 const prices=new Map();
 for(const row of approvedPrices){
  if(!row||!plans.some(p=>p.id===row.planId&&p.kind==='paid')||prices.has(row.planId)||!validPrice(row.amount,row.currency)||typeof row.revision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(row.revision))throw Error('Invalid or duplicate service price');
  prices.set(row.planId,{amount:row.amount,currency:row.currency,revision:row.revision});
 }
 return plans.map(plan=>{
  const price=prices.get(plan.id);
  return {...plan,price:plan.kind==='free'?{amount:'0.00',currency:'USD',revision:null}:price??null,
   status:plan.kind==='free'?'baseline':commercialEnabled===true&&price?'quote_review':'unavailable',
   checkoutEnabled:false,automaticActivation:false};
 });
}
export function prepareEmployerServiceQuote({planId,companyId,actorId,verifiedCompany,verifiedEmployer,configuration}={}){
 if(verifiedEmployer!==true||!uuid.test(actorId??'')||!uuid.test(companyId??'')||verifiedCompany?.id!==companyId||verifiedCompany?.ownerId!==actorId||verifiedCompany?.approved!==true)throw Error('Verified company ownership required');
 const plan=buildEmployerServiceCatalog(configuration).find(p=>p.id===planId);
 if(!plan||plan.status==='unavailable')throw Error('Service unavailable');
 return {companyId,planId:plan.id,price:plan.price,days:plan.days,status:plan.kind==='free'?'baseline_review':'quote_review',
  paymentCollected:false,entitlementGranted:false};
}
