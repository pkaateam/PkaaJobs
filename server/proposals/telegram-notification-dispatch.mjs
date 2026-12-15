// Review-only notification boundary. No scheduler, credentials or live transport.
// Store and transport must be independently scoped to the configured bot role.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const templates=Object.freeze({
 user:Object.freeze({
 candidate_submission:['Your application was submitted.','ពាក្យសុំការងាររបស់អ្នកត្រូវបានដាក់ស្នើរួចហើយ។','您的申请已提交。'],
 recruitment_submission:['A recruitment update is available.','មានព័ត៌មានថ្មីអំពីការជ្រើសរើសបុគ្គលិក។','有新的招聘动态。'],
 recruitment_status:['Your application status has changed.','ស្ថានភាពពាក្យសុំការងាររបស់អ្នកបានផ្លាស់ប្តូរ។','您的申请状态已更新。'],
 vacancy_review:['A vacancy review update is available.','មានព័ត៌មានថ្មីអំពីការពិនិត្យការងារ។','有新的职位审核动态。'],
 vacancy_expiry:['A vacancy expiration update is available.','មានព័ត៌មានអំពីការងារផុតកំណត់។','有新的职位到期动态。']
 }),
 founder:Object.freeze({
 ci_result:['Development verification update.','មានព័ត៌មានថ្មីអំពីការផ្ទៀងផ្ទាត់ការអភិវឌ្ឍ។','有新的开发验证动态。'],
 security_alert:['Security review required.','ត្រូវការពិនិត្យសុវត្ថិភាព។','需要进行安全审核。'],
 infrastructure_alert:['Infrastructure review required.','ត្រូវការពិនិត្យហេដ្ឋារចនាសម្ព័ន្ធ។','需要进行基础设施审核。'],
 daily_report:['A founder report is available.','មានរបាយការណ៍ស្ថាបនិកថ្មី។','有新的创始人报告。']
 })
});
export function createTelegramNotificationDispatch({enabled=false,role,founderId,store,deliver}={}){
 return async (request={})=>{
  if(!request||typeof request!=='object'||Array.isArray(request))return {status:'unavailable'};
  const {eventId}=request;
  if(enabled!==true||typeof role!=='string'||!Object.hasOwn(templates,role)||!uuid.test(typeof eventId==='string'?eventId:'')||typeof store?.claimAtomic!=='function'||typeof store?.completeAtomic!=='function'||typeof store?.authorizeDeliveryAtomic!=='function'||typeof deliver!=='function')return {status:'unavailable'};
  if(role==='founder'&&(!Number.isSafeInteger(founderId)||founderId<=0))return {status:'unavailable'};
  let claim;
  try{
   // Must atomically check source ownership, active link, opt-in, quota, and unique event/role receipt.
   // No recipient or notification text supplied by external callers.
   claim=await store.claimAtomic({eventId,role});
  }catch{return {status:'unavailable'};}
  // A lost claim commit may have durably reserved this event. Do not
  // misreport uncertainty as a confirmed duplicate or eligibility denial.
  if(claim?.status==='uncertain')return {status:'uncertain'};
  if(!claim||claim.status!=='claimed')return {status:'skipped'};
  if(typeof claim!=='object'||Array.isArray(claim)||typeof claim.receiptId!=='string'||!uuid.test(claim.receiptId)||claim.role!==role||claim.eventId!==eventId||claim.authorized!==true||!Number.isSafeInteger(claim.chatId)||claim.chatId<=0||typeof claim.kind!=='string'||!Object.hasOwn(templates[role],claim.kind)||!['en','km','zh'].includes(claim.locale)||(role==='founder'&&claim.chatId!==founderId))return {status:'uncertain'};
  // Snapshot only validated primitive fields before an asynchronous boundary.
  claim=Object.freeze({receiptId:claim.receiptId,eventId:claim.eventId,role:claim.role,chatId:claim.chatId,kind:claim.kind,locale:claim.locale});
  let authorization;
  try{
   // Trusted atomic adapter must recheck committed claim, source eligibility,
   // current association, consent, ban/suspension, role and configured recipient.
   // No retry after ambiguous authorization or transport.
   authorization=await store.authorizeDeliveryAtomic({...claim});
  }catch{return {status:'uncertain'};}
  const exact=authorization&&typeof authorization==='object'&&!Array.isArray(authorization)&&authorization.receiptId===claim.receiptId&&authorization.eventId===eventId&&authorization.role===role;
  if(!exact)return {status:'uncertain'};
  // A denial is not proof that another worker has not already authorized
  // this receipt. Do not finalize it through a separate completion call.
  // A future atomic denial transition must establish its own terminal state.
  if(authorization.status==='denied')return {status:'uncertain'};
  // The reviewed decision wrapper can atomically close an expired receipt.
  // Only the exact committed terminal result is a definitive not_sent.
  if(authorization.status==='not_sent'){
   const fields=['status','receiptId','eventId','role'];
   return {status:Reflect.ownKeys(authorization).length===fields.length&&fields.every(k=>Object.hasOwn(authorization,k))?'not_sent':'uncertain'};
  }
  if(authorization.status!=='authorized'||authorization.authorized!==true||authorization.chatId!==claim.chatId||authorization.kind!==claim.kind||authorization.locale!==claim.locale)return {status:'uncertain'};
  // This recheck alone cannot eliminate the race between database commit and
  // external transmission. Keep live delivery disabled pending protocol review.
  const message=templates[role][claim.kind][claim.locale==='km'?1:claim.locale==='zh'?2:0];
  let outcome='uncertain';
  try{
   // Dedicated transport must use the configured bot only. No arbitrary text, links or parse mode.
   const result=await deliver({chatId:claim.chatId,text:message});
   if(result?.status==='delivered')outcome='delivered';
   else if(result?.status==='not_sent')outcome='not_sent';
  }catch{/* Ambiguous failures must never trigger automatic resend. */}
  try{
   const confirmed=await store.completeAtomic({receiptId:claim.receiptId,role,outcome});
   return {status:confirmed===true?outcome:'uncertain'};
  }catch{return {status:'uncertain'};}
 };
}
