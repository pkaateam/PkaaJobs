// Dependency-free Auth transport for disposable CI only.
import assert from 'node:assert/strict';
import {acceptanceOrigin,acceptanceURL,assertPublishableKey} from './acceptance-origin.mjs';
export function nativeAuthClient(env){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only');
 const publicKey=env.PK_TEST_PUBLISHABLE_KEY,secret=env.PK_LOCAL_SERVICE_ROLE_KEY;
 assertPublishableKey(publicKey);
 assert.equal(JSON.parse(Buffer.from(secret.split('.')[1],'base64url')).role,'service_role');
 return (url,key)=>{
  assert.equal(url,origin.origin);
  assert.ok(key===publicKey||key===secret);
  let session=null;
  async function request(path,method='GET',body,token=key){
   const target=acceptanceURL(origin,path);
   const res=await fetch(target,{method,headers:{apikey:key,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
   // Only the explicitly supplied synthetic bearer credential is used.
   // Do not retain provider error bodies or accept redirected Auth responses.
   if(res.redirected||(res.url&&res.url!==String(target))){
    await res.body?.cancel();
    throw Error('Unexpected local Auth response origin');
   }
   if(!res.ok){await res.body?.cancel();return {error:{status:res.status}};}
   return {data:res.status===204?{}:await res.json()};
  }
  const user=async(...args)=>{const r=await request(...args);return r.error?r:{data:{user:r.data.user??r.data}};};
  const auth={
   async signInWithPassword(body){
    assert.equal(key,publicKey);
    // One negative credential check per disposable candidate; never exercise hosted Auth.
    if(/^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example\.invalid$/.test(body?.email||'')){
     assert.ok(typeof body.password==='string'&&body.password.length>32);
     const invalid=await request('/auth/v1/token?grant_type=password','POST',{email:body.email,password:body.password+'Wrong1!'});
     assert.ok([400,401].includes(invalid.error?.status),'Invalid synthetic password admitted or unexpected provider failure');
     assert.equal(session,null,'Invalid credentials must not establish a session');
     console.log('PASS real local Auth invalid candidate password rejected before valid sign-in');
    }
    const r=await request('/auth/v1/token?grant_type=password','POST',body);if(r.error)return r;session=r.data;return {data:{session}};
   },
   async getUser(token){assert.equal(key,publicKey);return user('/auth/v1/user','GET',undefined,token);},
   async signOut(){
    assert.equal(key,publicKey);assert.ok(session?.access_token&&session?.refresh_token);
    try{
     const result=await request('/auth/v1/logout?scope=global','POST',undefined,session.access_token);
     if(result.error)return result;
     // A revoked refresh token must not issue a new session. Existing access JWTs
     // may remain valid until expiry; this assertion does not imply instant JWT revocation.
     const revoked=await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh_token});
     assert.ok([400,401,403].includes(revoked.error?.status),'Revoked synthetic refresh token accepted or unexpected provider failure');
     console.log('PASS revoked synthetic refresh token rejected after global logout');
     return result;
    }finally{session=null;}
   }
  };
  if(key===secret)auth.admin={
   createUser:body=>user('/auth/v1/admin/users','POST',body),
   getUserById:id=>user('/auth/v1/admin/users/'+id),
   deleteUser:id=>request('/auth/v1/admin/users/'+id,'DELETE')
  };
  return {auth};
 };
}
