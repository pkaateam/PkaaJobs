import assert from 'node:assert/strict';
import {acceptanceOrigin,acceptanceURL} from './acceptance-origin.mjs';
import {previewFromBackend} from '../server/founder-backend-preview.mjs';
const stages=Object.freeze({'/auth/v1/user':'identity','/rest/v1/user_roles':'roles','/rest/v1/rpc/founder_active_session':'session','/rest/v1/rpc/admin_control_overview':'overview','/rest/v1/rpc/admin_security_incident_summary':'incidents'});
export function founderDiagnostic(path,status){
 if(!Object.hasOwn(stages,path))return 'Founder runtime unknown-stage';
 return 'Founder runtime '+stages[path]+' '+(Number.isInteger(status)&&status>=100&&status<=599?'HTTP '+status:'transport-failure');
}
export async function verifyFounderRuntime(env,fixtures,lifecycle,revocationOnly=false){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 const config={PKAA_FOUNDER_PREVIEW:'true',PKAA_FOUNDER_USER_ID:fixtures.admin.id,PKAA_SUPABASE_URL:'https://synthetic.supabase.co',PKAA_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_local_test'};
 const fetchImpl=async(url,opts)=>{
  const target=new URL(url);
  assert.equal(target.origin,config.PKAA_SUPABASE_URL);
  assert.ok(['/auth/v1/user','/rest/v1/user_roles','/rest/v1/rpc/founder_active_session','/rest/v1/rpc/admin_control_overview','/rest/v1/rpc/admin_security_incident_summary'].includes(target.pathname));
  let response;
  try{response=await fetch(acceptanceURL(origin,target.pathname+target.search),{...opts,headers:{...opts.headers,apikey:env.PK_TEST_PUBLISHABLE_KEY},redirect:'error'});}
  catch{console.log(founderDiagnostic(target.pathname,null));throw Error('Founder runtime transport failure');}
  console.log(founderDiagnostic(target.pathname,response.status));
  if(response.ok&&target.pathname==='/rest/v1/rpc/founder_active_session'){
   const value=await response.clone().json().catch(()=>null);
   console.log('Founder runtime session result '+(value===true?'active':value===false?'inactive':'invalid-shape'));
  }
  return response;
 };
 const preview=(sessionToken,patch={})=>previewFromBackend({env:{...config,...patch},sessionToken,fetchImpl});
 if(revocationOnly){
  const token=fixtures.admin.token;
  assert.equal((await preview(token)).status,'preview');
  await lifecycle.revokeFounderSession();
  await assert.rejects(preview(token),/authorization required/);
  console.log('PASS real founder logout and revoked access token rejection');
  return;
 }
 // Wait only for disposable REST schema discovery; never retry authorization denial.
 const endpoint=config.PKAA_SUPABASE_URL+'/rest/v1/rpc/founder_active_session';
 let ready=false;
 for(let attempt=0;attempt<20;attempt++){
  const response=await fetchImpl(endpoint,{method:'POST',headers:{Authorization:'Bearer '+fixtures.admin.token,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(3000)});
  if(response.ok){assert.equal(await response.json(),true,'Founder session must be active');ready=true;break;}
  assert.equal(response.status,404,'Founder session discovery rejected');
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.ok(ready,'Founder session RPC schema discovery timed out');
 console.log('PASS disposable founder RPC discovery and active session');
 const result=await preview(fixtures.admin.token);
 assert.equal(result.status,'preview');
 assert.deepEqual(Object.keys(result.metrics).sort(),['pending_companies','pending_vacancies','security_incidents']);
 assert.ok(Object.values(result.metrics).every(v=>Number.isSafeInteger(v)&&v>=0));
 for(const kind of ['candidate','employer','storage-other'])await assert.rejects(preview(fixtures[kind].token),/authorization required/);
 await assert.rejects(preview(fixtures.candidate.token,{PKAA_FOUNDER_USER_ID:fixtures.candidate.id}),/authorization required/);
 await assert.rejects(preview(fixtures.admin.token,{PKAA_FOUNDER_USER_ID:fixtures.candidate.id}),/authorization required/);
 await assert.rejects(preview('invalid.synthetic.token'),/authorization required/);
 assert.deepEqual(await preview(fixtures.admin.token,{PKAA_FOUNDER_PREVIEW:'false'}),{status:'disabled'});
 console.log('PASS real local founder aggregate preview, identity and role rejection, invalid token and disabled preview');
}
