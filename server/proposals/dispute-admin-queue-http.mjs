// Review-only endpoint. No live route registration or production pool.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const context="select (transaction_timestamp() = statement_timestamp()) as fresh_statement,current_user::text as role,session_user::text as login,nullif(current_setting('request.jwt.claims',true),'') as claims,nullif(current_setting('request.jwt.claim.sub',true),'') as sub,nullif(current_setting('request.jwt.claim.role',true),'') as claim_role,current_setting('statement_timeout') as s,current_setting('lock_timeout') as l,current_setting('idle_in_transaction_session_timeout') as i";
export function createDisputeAdminQueueHttp({enabled=false,origin,authClient,checkout,loginName,now=Date.now}={}){
 const configured=enabled===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)&&typeof checkout==='function'&&typeof authClient?.auth?.getClaims==='function'&&typeof authClient?.auth?.getUser==='function'&&typeof loginName==='string'&&/^pkaa_dispute_review_[a-z0-9_]+$/.test(loginName);
 async function verify(token){
  const a=await authClient.auth.getClaims(token),b=await authClient.auth.getUser(token),c=a?.data?.claims,u=b?.data?.user;
  if(a?.error||b?.error||!uuid(c?.sub)||!uuid(c?.session_id)||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000||u?.id!==c.sub||u.is_anonymous!==false)return null;
  return {sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,exp:c.exp};
 }
 return async request=>{
  if(!configured)return reply(503,{status:'unavailable'});
  const url=new URL(request.url);
  if(request.method!=='GET')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||(request.headers.has('origin')?request.headers.get('origin')!==origin:request.headers.get('sec-fetch-site')!=='same-origin')||(request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return reply(403,{status:'denied'});
  if(url.pathname!=='/administrator/disputes/queue')return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  const query=url.searchParams,limitText=query.get('limit')??'25',after=query.get('after')??'';
  if([...query.keys()].some(k=>!['limit','after'].includes(k))||query.getAll('limit').length>1||query.getAll('after').length>1||! /^(?:[1-9]|[1-4][0-9]|50)$/.test(limitText)||(query.has('after')&&!uuid(after)))return reply(400,{status:'invalid_request'});
  let client,begun=false,discard=true,baseline;
  const command=async(s,tag)=>{if((await client.query(s))?.command!==tag)throw Error('Unconfirmed transaction');};
  const clean=async()=>{const q=await client.query(context),x=q?.rows?.[0];if(q?.rows?.length!==1||x.fresh_statement!==true||x.role!=='pkaa_dispute_review'||x.login!==loginName||x.claims!==null||x.sub!==null||x.claim_role!==null)return false;const settings=[x.s,x.l,x.i];if(settings.some(v=>typeof v!=='string'))return false;if(!baseline){baseline=settings;return true;}return settings.every((v,i)=>v===baseline[i]);};
  try{
   const c=await verify(token);if(!c)return reply(403,{status:'denied'});
   client=await checkout();if(!await clean())throw Error('Unsafe checkout');
   await command('begin','BEGIN');begun=true;
   await client.query("select set_config('statement_timeout','5s',true),set_config('lock_timeout','2s',true),set_config('idle_in_transaction_session_timeout','10s',true)");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify(c),c.sub,'authenticated']);
   const q=await client.query("select private.list_recruitment_dispute_queue($1::uuid,nullif($2,'')::uuid,$3::integer) as items",[c.session_id,after,limitText]);
   const items=q?.rows?.[0]?.items,limit=Number(limitText);
   if(q?.rows?.length!==1||!Array.isArray(items)||items.length>limit+1)throw Error('Invalid page');
   let previous=after;
   const rows=items.map(x=>{if(!uuid(x?.id)||x.id<=previous||!['application_process','vacancy_terms','recruitment_outcome'].includes(x.category)||!['pending','in_review'].includes(x.status))throw Error('Invalid row');previous=x.id;return {id:x.id,category:x.category,status:x.status};});
   const current=await verify(token);if(!current||JSON.stringify(current)!==JSON.stringify(c))throw Error('Session changed');
   await command('rollback','ROLLBACK');begun=false;discard=!await clean();if(discard)throw Error('Unsafe release');
   return reply(200,{items:rows.slice(0,limit),nextCursor:rows.length>limit?rows[limit-1].id:null});
  }catch{return reply(503,{status:'unavailable'});}
  finally{if(client){if(begun)try{await command('rollback','ROLLBACK');discard=!await clean();}catch{discard=true;}try{await client.release(discard);}catch{/* pool disposal remains a production gate */}}}
 };
}
