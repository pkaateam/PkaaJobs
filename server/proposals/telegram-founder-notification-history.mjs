// Review-only projection of existing founder notification receipts.
// No new database grants, writes, delivery, retry, or automatic recovery.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const kinds=['ci_result','security_alert','infrastructure_alert','daily_report'];
const outcomes=['claimed','delivered','not_sent','uncertain'];
const before=(row,cursor)=>row.createdAt<cursor.createdAt||row.createdAt===cursor.createdAt&&row.receiptId<cursor.receiptId;
function validateFilter(filter){
 if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['limit','cursor','outcome','kind'].includes(k)))throw Error('Invalid notification history filter');
 const {limit=25,cursor=null,outcome=null,kind=null}=filter;
 if(!Number.isInteger(limit)||limit<1||limit>50||outcome!==null&&!outcomes.includes(outcome)||kind!==null&&!kinds.includes(kind)||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!Object.hasOwn(cursor,'receiptId')||!Object.hasOwn(cursor,'createdAt')||!uuid(cursor.receiptId)||!timestamp(cursor.createdAt)))throw Error('Invalid notification history filter');
 return {limit,cursor:cursor?Object.freeze({receiptId:cursor.receiptId,createdAt:cursor.createdAt}):null,outcome,kind};
}
export function projectFounderNotificationHistory(rows,filter={}){
 const {limit,cursor,outcome,kind}=validateFilter(filter);
 if(!Array.isArray(rows)||rows.length>limit+1)throw Error('History page unavailable');
 const seenReceipts=new Set(),seenEvents=new Set(),records=[];
 for(const row of rows){
  if(row?.botRole!=='founder'||!uuid(row.receiptId)||!uuid(row.eventId)||seenReceipts.has(row.receiptId)||seenEvents.has(row.eventId)||!kinds.includes(row.kind)||!outcomes.includes(row.outcome)||!timestamp(row.createdAt)||row.authorizedAt!==null&&(!timestamp(row.authorizedAt)||row.authorizedAt<row.createdAt)||['delivered','uncertain'].includes(row.outcome)&&row.authorizedAt===null||outcome!==null&&row.outcome!==outcome||kind!==null&&row.kind!==kind||cursor&&!before(row,cursor)||records.length&&!before(row,records.at(-1)))throw Error('Invalid founder receipt history');
  seenReceipts.add(row.receiptId);seenEvents.add(row.eventId);
  records.push(Object.freeze({receiptId:row.receiptId,eventId:row.eventId,kind:row.kind,outcome:row.outcome,createdAt:row.createdAt,authorizedAt:row.authorizedAt,manualReviewRequired:row.outcome==='claimed'||row.outcome==='uncertain'}));
 }
 const page=records.slice(0,limit),last=page.at(-1);
 return Object.freeze({records:Object.freeze(page),nextCursor:records.length>limit?Object.freeze({receiptId:last.receiptId,createdAt:last.createdAt}):null,scope:'Recorded receipt outcomes only; not proof of message reading or delivery recovery.',deliveryEnabled:false,retryEnabled:false,mutationEnabled:false});
}
export function createFounderNotificationHistoryReader({enabled=false,founderId,authorizeFounder,loadPage}={}){
 if(!uuid(founderId)||typeof authorizeFounder!=='function'||typeof loadPage!=='function')throw Error('Trusted founder history dependencies required');
 return async function read(credential,filter={}){
  if(enabled!==true)throw Error('Notification history unavailable');
  const input=validateFilter(filter);
  const check=async()=>{const actor=await authorizeFounder(credential);if(actor?.id!==founderId||actor.verified!==true||actor.active!==true||actor.role!=='admin')throw Error('Notification history unavailable');};
  try{
   await check();
   // Trusted adapter must read a consistent founder-only page with limit+1 rows,
   // ordered by receipt creation time and receipt UUID descending.
   const rows=await loadPage(Object.freeze({botRole:'founder',...input,limit:input.limit+1}));
   const projected=projectFounderNotificationHistory(rows,input);
   await check();
   return projected;
  }catch{throw Error('Notification history unavailable');}
 };
}
