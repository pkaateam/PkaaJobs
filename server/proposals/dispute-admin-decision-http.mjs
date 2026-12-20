// Review-only endpoint. No live route registration or production pool.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const context="select (transaction_timestamp() = statement_timestamp()) as fresh_statement,current_user::text as role,session_user::text as login,nullif(current_setting('request.jwt.claims',true),'') as claims,nullif(current_setting('request.jwt.claim.sub',true),'') as sub,nullif(current_setting('request.jwt.claim.role',true),'') as claim_role,current_setting('statement_timeout') as s,current_setting('lock_timeout') as l,current_setting('idle_in_transaction_session_timeout') as i";
export function createDisputeAdminDecisionHttp({enabled=false,origin,authClient,checkout,loginName,now=Date.now}={}){
 const configured=enabled===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)&&typeof checkout==='function'&&typeof authClient?.auth?.getClaims==='function'&&typeof authClient?.auth?.getUser==='function'&&typeof loginName==='string'&&/^pkaa_dispute_decision_[a-z0-9_]+$/.test(loginName);
 async function verify(token){
  const a=await authClient.auth.getClaims(token),b=await authClient.auth.getUser(token),c=a?.data?.claims,u=b?.data?.user;
  if(a?.error||b?.error||!uuid(c?.sub)||!uuid(c?.session_id)||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000||u?.id!==c.sub||u.is_anonymous!==false)return null;
  return {sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,exp:c.exp};
 }
 return async request=>{
  if(!configured)return reply(503,{status:'unavailable'});
  const url=new URL(request.url);
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin||(request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return reply(403,{status:'denied'});
  if(url.pathname!=='/administrator/disputes/decisions')return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  let input;
  try{
   const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
   input=JSON.parse(raw);
   if(!input||Object.keys(input).sort().join(',')!=='confirmation,disputeId,nextStatus,priorStatus,reasonCode,requestId'||!uuid(input.requestId)||!uuid(input.disputeId)||input.confirmation!==true||[input.priorStatus,input.nextStatus,input.reasonCode].some(v=>typeof v!=='string')||!['pending:in_review:review_started','in_review:resolved:review_completed','in_review:dismissed:closed_without_action'].includes([input.priorStatus,input.nextStatus,input.reasonCode].join(':')))throw Error('Invalid decision');
  }catch{return reply(400,{status:'invalid_request'});}
  let client,begun=false,committing=false,discard=true,baseline;
  const command=async(s,tag)=>{if((await client.query(s))?.command!==tag)throw Error('Unconfirmed transaction');};
  const clean=async()=>{const q=await client.query(context),x=q?.rows?.[0];if(q?.rows?.length!==1||x.fresh_statement!==true||x.role!=='pkaa_dispute_decision'||x.login!==loginName||x.claims!==null||x.sub!==null||x.claim_role!==null)return false;const settings=[x.s,x.l,x.i];if(settings.some(v=>typeof v!=='string'))return false;if(!baseline){baseline=settings;return true;}return settings.every((v,i)=>v===baseline[i]);};
  try{
   const c=await verify(token);if(!c)return reply(403,{status:'denied'});
   client=await checkout();if(!await clean())throw Error('Unsafe checkout');
   await command('begin','BEGIN');begun=true;
   await client.query("select set_config('statement_timeout','5s',true),set_config('lock_timeout','2s',true),set_config('idle_in_transaction_session_timeout','10s',true)");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify(c),c.sub,'authenticated']);
   const q=await client.query("select private.decide_recruitment_dispute($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,true) as result",[c.session_id,input.requestId,input.disputeId,input.priorStatus,input.nextStatus,input.reasonCode]);
   const x=q?.rows?.[0]?.result;
   if(q?.rows?.length!==1||!x||!(x.status==='conflict'||(x.status==='recorded'&&x.disputeId===input.disputeId&&x.requestId===input.requestId&&x.reviewStatus===input.nextStatus)))throw Error('Invalid result');
   const current=await verify(token);if(!current||JSON.stringify(current)!==JSON.stringify(c))throw Error('Session changed');
   committing=true;await command('commit','COMMIT');begun=false;
   try{discard=!await clean();}catch{discard=true;}
   return x.status==='conflict'?reply(409,{status:'conflict'}):reply(200,{status:'recorded',disputeId:x.disputeId,requestId:x.requestId,reviewStatus:x.reviewStatus});
  }catch{return reply(503,{status:committing?'outcome_unconfirmed':'unavailable'});}
  finally{if(client){if(begun&&!committing)try{await command('rollback','ROLLBACK');discard=!await clean();}catch{discard=true;}try{await client.release(discard);}catch{/* pool disposal remains a production gate */}}}
 };
}
