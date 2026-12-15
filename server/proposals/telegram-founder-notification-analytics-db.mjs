// Review-only reporting adapter; use a separately accepted read connection.
// No new grants, notification actions or hosted deployment.
import {notificationAnalyticsWindow,summarizeFounderNotificationAnalytics} from './telegram-founder-notification-analytics.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createFounderNotificationAnalyticsDatabaseReader({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted notification analytics configuration required');
 return async function read(credential,filter={}){
  if(enabled!==true||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Notification analytics unavailable');
  const window=notificationAnalyticsWindow(filter);
  const valid=c=>{const t=now();return c?.sub===founderId&&c.role==='authenticated'&&c.is_anonymous===false&&id(c.session_id)&&Number.isSafeInteger(t)&&t>=0&&Number.isSafeInteger(c.exp)&&c.exp>t/1000;};
  const claims=await verifyCredential(credential);if(!valid(claims))throw Error('Notification analytics unavailable');
  const sessionId=claims.session_id;
  const verifyBound=async token=>{const fresh=await verifyCredential(token);if(!valid(fresh)||fresh.session_id!==sessionId)throw Error('Notification analytics unavailable');return fresh;};
  const transaction=createVerifiedTransaction({verifyCredential:verifyBound,now,requireLiveSession:true});
  const db=await connect();let committed=false;
  try{
   const report=await transaction(db,credential,founderId,async client=>{
    const response=await client.query("select r.receipt_id::text as receipt_id,r.event_id::text as event_id,r.bot_role,q.kind,r.outcome,to_char(r.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at,to_char(r.authorized_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as authorized_at from private.telegram_delivery_receipts r join private.telegram_notification_queue q on q.bot_role=r.bot_role and q.event_id=r.event_id where r.bot_role='founder' and q.user_id is null and r.created_at >= $1::timestamptz and r.created_at < $2::timestamptz order by r.created_at,r.receipt_id limit 10001",[window.startUtc,window.endUtc]);
    if(!Array.isArray(response?.rows)||response.rows.length>10000)throw Error('Complete receipt population unavailable');
    return summarizeFounderNotificationAnalytics({...window,complete:true,rows:response.rows.map(r=>({receiptId:r.receipt_id,eventId:r.event_id,botRole:r.bot_role,kind:r.kind,outcome:r.outcome,createdAt:r.created_at,authorizedAt:r.authorized_at}))});
   });
   committed=true;await verifyBound(credential);return report;
  }finally{await db.release(!committed||isTransactionConnectionPoisoned(db));}
 };
}
