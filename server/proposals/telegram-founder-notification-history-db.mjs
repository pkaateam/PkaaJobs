// Review-only database adapter. The dedicated history connection must have
// separately accepted founder-only SELECT permissions; never reuse delivery credentials.
// No runtime grants, migrations, or hosted activation are performed here.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {projectFounderNotificationHistory} from './telegram-founder-notification-history.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createFounderNotificationHistoryDatabaseReader({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted notification history configuration required');
 return async function read(credential,filter={}){
  if(enabled!==true||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Notification history unavailable');
  projectFounderNotificationHistory([],filter);
  const {limit=25,cursor=null,outcome=null,kind=null}=filter;
  const scope={limit,cursor:cursor?{receiptId:cursor.receiptId,createdAt:cursor.createdAt}:null,outcome,kind};
  const claims=await verifyCredential(credential);
  if(claims?.sub!==founderId||claims.role!=='authenticated'||claims.is_anonymous!==false||!id(claims.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp<=now()/1000)throw Error('Notification history unavailable');
  // Bind the entire page read to the initially verified session. A verifier
  // returning a different session for the same founder must not authorize it.
  const sessionId=claims.session_id;
  const verifyBound=async value=>{
   const fresh=await verifyCredential(value),stamp=now();
   if(fresh?.sub!==founderId||fresh.session_id!==sessionId||fresh.role!=='authenticated'||fresh.is_anonymous!==false||!Number.isSafeInteger(stamp)||stamp<0||!Number.isSafeInteger(fresh.exp)||fresh.exp<=stamp/1000)throw Error('Notification history unavailable');
   return fresh;
  };
  const transaction=createVerifiedTransaction({verifyCredential:verifyBound,now,requireLiveSession:true});
  const db=await connect();let committed=false;
  try{
   const page=await transaction(db,credential,founderId,async client=>{
    const response=await client.query("select r.receipt_id::text as receipt_id,r.event_id::text as event_id,r.bot_role,q.kind,r.outcome,to_char(r.created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at,to_char(r.authorized_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as authorized_at from private.telegram_delivery_receipts r join private.telegram_notification_queue q on q.bot_role=r.bot_role and q.event_id=r.event_id where r.bot_role='founder' and q.user_id is null and ($1::text is null or r.outcome=$1) and ($2::text is null or q.kind=$2) and ($3::timestamptz is null or (r.created_at,r.receipt_id)<($3,$4::uuid)) order by r.created_at desc,r.receipt_id desc limit $5",[scope.outcome,scope.kind,scope.cursor?.createdAt??null,scope.cursor?.receiptId??null,scope.limit+1]);
    if(!Array.isArray(response?.rows)||response.rows.length>scope.limit+1)throw Error('History query unconfirmed');
    return projectFounderNotificationHistory(response.rows.map(r=>({receiptId:r.receipt_id,eventId:r.event_id,botRole:r.bot_role,kind:r.kind,outcome:r.outcome,createdAt:r.created_at,authorizedAt:r.authorized_at})),scope);
   });
   committed=true;
   await verifyBound(credential);
   return page;
  }finally{await db.release(!committed||isTransactionConnectionPoisoned(db));}
 };
}
