// Review-only evidence adapter. No session issuance, password handling or database grants.
// Both readers must be trusted server dependencies. The proof reader must return
// persisted evidence of actual provider reauthentication, not token iat or refresh time.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const deny=()=>Error('Telegram reauthentication evidence unavailable');
export function createTelegramReauthenticationEvidence({enabled=false,readLiveSession,readVerifiedProof,now=Date.now}={}){
 return async scope=>{
  if(enabled!==true||[readLiveSession,readVerifiedProof,now].some(f=>typeof f!=='function'))throw deny();
  try{
   if(!scope||!uuid(scope.ownerId)||!uuid(scope.sessionId)||!['candidate','employer'].includes(scope.role)||typeof scope.credential!=='string'||scope.credential.length>8192||!scope.credential)throw deny();
   const bound={ownerId:scope.ownerId,sessionId:scope.sessionId,role:scope.role};
   const matches=x=>x&&x.ownerId===bound.ownerId&&x.sessionId===bound.sessionId&&x.role===bound.role;
   const first=await readLiveSession({...bound,credential:scope.credential});
   if(!matches(first)||first.active!==true||first.anonymous!==false||first.accountAllowed!==true)throw deny();
   const proof=await readVerifiedProof(bound);
   const stamp=now();
   if(!matches(proof)||proof.verified!==true||proof.revoked!==false||proof.purpose!=='telegram-account'||proof.source!=='provider-reauthentication'||!uuid(proof.proofId)||!Number.isSafeInteger(stamp)||!Number.isSafeInteger(proof.reauthenticatedAt)||proof.reauthenticatedAt<0||proof.reauthenticatedAt>stamp||stamp-proof.reauthenticatedAt>300000)throw deny();
   const last=await readLiveSession({...bound,credential:scope.credential});
   const again=await readVerifiedProof(bound);
   const finish=now();
   if(!matches(last)||last.active!==true||last.anonymous!==false||last.accountAllowed!==true||!matches(again)||again.verified!==true||again.revoked!==false||again.purpose!==proof.purpose||again.source!==proof.source||again.proofId!==proof.proofId||again.reauthenticatedAt!==proof.reauthenticatedAt||!Number.isSafeInteger(finish)||finish<stamp||finish-proof.reauthenticatedAt>300000)throw deny();
   return Object.freeze({...bound,active:true,reauthenticationVerified:true,reauthenticatedAt:proof.reauthenticatedAt});
  }catch{throw deny();}
 };
}
// Proof issuance, atomic consumption, provider integration and transaction-time
// revocation checks remain separate release gates. No live reader is supplied.
