// Review-only durable admission. A separate confirmed transaction consumes
// quota before a handler proceeds; no refund, retry or in-memory fallback.
import {guardCommunicationConnection} from './communication-connection-guard.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const participant=new Set(['application-thread-read','application-inbox-read','application-receipt-read','application-safety-status','application-message-submit','application-read-mark','application-safety-block','application-safety-unblock','application-safety-report']);
const moderation=new Set(['application-moderation-list','application-moderation-evidence','application-moderation-audit','application-moderation-resolve']);
export function createCommunicationAdmission({enabled=false,connectParticipant,connectModerator,verifyCredential,verifySession,now=Date.now}={}){
 if(typeof enabled!=='boolean'||[verifyCredential,verifySession,now].some(f=>typeof f!=='function'))throw Error('Trusted admission dependencies required');
 if(connectParticipant&&connectParticipant===connectModerator)throw Error('Separate admission capabilities required');
 const p=connectParticipant?guardCommunicationConnection(connectParticipant,'participant'):null;
 const m=connectModerator?guardCommunicationConnection(connectModerator,'moderator'):null;
 return async ({credential,ownerId,sessionId,operation}={})=>{
  if(!enabled||!id(ownerId)||!id(sessionId)||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return false;
  const isParticipant=participant.has(operation),isModerator=moderation.has(operation);
  if(!isParticipant&&!isModerator)return false;
  const connect=isParticipant?p:m;if(!connect)return false;
  let client,started=false,committed=false;
  const sessionValid=s=>s?.ownerId===ownerId&&s.sessionId===sessionId&&s.verified===true&&s.anonymous===false&&(isParticipant?['candidate','employer'].includes(s.role):s.role==='admin');
  const claimValid=c=>c?.sub===ownerId&&c.session_id===sessionId&&c.role==='authenticated'&&c.is_anonymous===false&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
  try{
   const s=await verifySession(credential);
   if(!sessionValid(s)||!claimValid(await verifyCredential(credential)))return false;
   client=await connect();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   const result=isParticipant?await client.query('select private.communication_admit_participant($1::uuid,$2::text,$3::text) as admitted',[sessionId,s.role,operation]):await client.query('select private.communication_admit_moderator($1::uuid,$2::text) as admitted',[sessionId,operation]);
   if(result?.rows?.length!==1||typeof result.rows[0].admitted!=='boolean')throw Error('Admission result unconfirmed');
   const fresh=await verifySession(credential);
   if(!sessionValid(fresh)||fresh.role!==s.role||!claimValid(await verifyCredential(credential)))throw Error('Admission authorization changed');
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Admission commit unconfirmed');
   started=false;committed=true;return result.rows[0].admitted;
  }catch{
   if(started)try{await client.query('rollback');}catch{}
   // Backend/auth failures are not quota exhaustion. The HTTP handler
   // returns unavailable/denied; only a confirmed false is a rate limit.
   throw Error('Communication admission unavailable');
  }finally{
   if(client)await client.release(!committed);
  }
 };
}
