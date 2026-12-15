// Explicit opt-in live acceptance test. Never use real candidate accounts.
import assert from 'node:assert/strict';
import {acceptanceOrigin,assertPublishableKey,acceptanceURL,originSelfTest} from './acceptance-origin.mjs';
import {randomUUID,createHash} from 'node:crypto';
function fixturePdf(label){
  const stream='BT /F1 12 Tf 30 80 Td ('+label+') Tj ET\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 120] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
  let pdf='%PDF-1.4\n';const offsets=[0];
  for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
  const xref=Buffer.byteLength(pdf);
  pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'ascii');
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const first=fixturePdf('PkaaJobs synthetic acceptance A'),second=fixturePdf('PkaaJobs synthetic acceptance B');
assert.ok(first.subarray(0,5).equals(Buffer.from('%PDF-')));
assert.notEqual(sha(first),sha(second));

async function absent(res,label){
  if(res.status===404)return;
  if(res.status===400){
    let data;try{data=await res.json();}catch{}
    if(String(data?.statusCode)==='404'||data?.code==='NoSuchKey'||data?.error==='not_found')return;
  }
  throw Error(label+' (HTTP '+res.status+')');
}
async function runAcceptance(request,owner,a,b){
const prefix=owner+'/acceptance-'+randomUUID(),path=prefix+'.pdf',foreignPath=prefix+'-foreign.pdf';
const bucket='/storage/v1/object/candidate-cvs',download='/storage/v1/object/authenticated/candidate-cvs/';
const binary={'Content-Type':'application/pdf','x-upsert':'false'};
const denied=(res,label)=>assert.ok([400,401,403,404].includes(res.status),label+' (HTTP '+res.status+')');
async function verifyBytes(token,expected){
  const res=await request(download+path,token);
  assert.equal(res.status,200,'Owner download must succeed');
  assert.equal(res.headers.get('content-type')?.split(';')[0].toLowerCase(),'application/pdf');
  assert.ok(res.body,'Missing PDF response body');
  const reader=res.body.getReader(),hash=createHash('sha256');let bytes=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      bytes+=value.byteLength;
      assert.ok(bytes<=expected.length,'PDF response exceeded fixture byte budget');
      hash.update(value);
    }
  }catch(error){try{await reader.cancel();}catch{}throw error;}
  finally{reader.releaseLock();}
  assert.equal(bytes,expected.length,'PDF response byte count changed');
  assert.equal(hash.digest('hex'),sha(expected),'PDF bytes changed');
}
let failure,cleanupNeeded=false;
try{
  await absent(await request(download+path,a),'Random test object must not exist');
  await absent(await request(download+foreignPath,a),'Random foreign test object must not exist');
  cleanupNeeded=true;
  assert.ok((await request(bucket+'/'+path,a,'POST',first,binary)).ok,'Owner upload failed');
  await verifyBytes(a,first);
  denied(await request(download+path,b),'Unrelated account read must fail');
  denied(await request(download+path,null),'Anonymous authenticated-route read must fail');
  denied(await request('/storage/v1/object/public/candidate-cvs/'+path,null),'Public read must fail');
  denied(await request(bucket+'/'+foreignPath,b,'POST',second,binary),'Unrelated account upload must fail');
  denied(await request(bucket+'/'+path,b,'POST',second,{'Content-Type':'application/pdf','x-upsert':'true'}),'Unrelated account overwrite must fail');
  await verifyBytes(a,first);
  assert.ok((await request(bucket+'/'+path,a,'POST',second,{'Content-Type':'application/pdf','x-upsert':'true'})).ok,'Owner replacement failed');
  await verifyBytes(a,second);
  // Repeat denials after an authorized replacement/download to catch stale access or cache leakage.
  denied(await request(download+path,b),'Unrelated account replacement read must fail');
  denied(await request(download+path,null),'Anonymous replacement read must fail');
  denied(await request('/storage/v1/object/public/candidate-cvs/'+path,null),'Public replacement read must fail');
  const foreignDelete=await request(bucket,b,'DELETE',JSON.stringify({prefixes:[path]}),{'Content-Type':'application/json'});
  // Some RLS-filtered DELETE requests return success with an empty result.
  assert.ok(foreignDelete.ok||[400,401,403,404].includes(foreignDelete.status),'Unexpected foreign delete response');
  await verifyBytes(a,second);
  denied(await request(download+path,b),'Unrelated read after delete attempt must fail');
  console.log('PASS authenticated synthetic PDF upload, download, replacement and cross-account denial');
}catch(error){failure=error;}
finally{
  if(cleanupNeeded)try{
    const cleanup=await request(bucket,a,'DELETE',JSON.stringify({prefixes:[path,foreignPath]}),{'Content-Type':'application/json'});
    assert.ok(cleanup.ok,'Fixture cleanup failed');
    await absent(await request(download+path,a),'Fixture must be removed');
    await absent(await request(download+foreignPath,a),'Foreign-write fixture must be removed');
    console.log('PASS fixture cleanup');
  }catch{throw Error('Cleanup unconfirmed; inspect only synthetic object paths '+path+' and '+foreignPath,{cause:failure});}
}
if(failure)throw failure;

}
async function selfTest(){
  const owner='00000000-0000-4000-8000-000000000001',a='owner-fixture',b='other-fixture';
  const objects=new Map(),calls=[];
  const missing=()=>new Response(JSON.stringify({statusCode:'404',error:'not_found'}),{status:400});
  const response=(status=200)=>new Response(null,{status});
  let forceForeignRead=false,preflightDenied=false,forceReplacementRead=false;
  let replacements=0,oversizedOwnerRead=false,truncatedOwnerRead=false,oversizedStreamCancelled=false;
  async function mockRequest(url,token,method='GET',body,headers={}){
    calls.push({url,token,method});
    const name=url.split('/candidate-cvs/')[1];
    if(method==='GET'){
      if(token===a&&preflightDenied)return response(403);
      if(token!==a&&!forceForeignRead&&!(forceReplacementRead&&replacements>0))return response(403);
      if(objects.has(name)&&token===a&&oversizedOwnerRead){
        const bytes=objects.get(name);
        return new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(bytes.length+1));},cancel(){oversizedStreamCancelled=true;}}),{headers:{'Content-Type':'application/pdf'}});
      }
      if(objects.has(name)&&token===a&&truncatedOwnerRead)return new Response(objects.get(name).subarray(0,-1),{headers:{'Content-Type':'application/pdf'}});
      return objects.has(name)?new Response(objects.get(name),{headers:{'Content-Type':'application/pdf'}}):missing();
    }
    if(method==='POST'){
      if(token!==a)return response(403);
      if(objects.has(name)&&headers['x-upsert']!=='true')return response(409);
      if(objects.has(name))replacements++;
      objects.set(name,Buffer.from(body));return response();
    }
    if(method==='DELETE'){
      if(token===a)for(const key of JSON.parse(body).prefixes)objects.delete(key);
      return response();
    }
    throw Error('Unexpected test request');
  }
  await runAcceptance(mockRequest,owner,a,b);
  assert.equal(objects.size,0);
  assert.ok(calls.some(c=>c.method==='DELETE'&&c.token===b));
  forceForeignRead=true;
  await assert.rejects(runAcceptance(mockRequest,owner,a,b),/Unrelated account read must fail/);
  assert.equal(objects.size,0,'Failed security test must clean fixtures');
  forceForeignRead=false;forceReplacementRead=true;replacements=0;
  await assert.rejects(runAcceptance(mockRequest,owner,a,b),/Unrelated account replacement read must fail/);
  assert.equal(objects.size,0,'Replacement exposure failure must clean fixtures');
  forceReplacementRead=false;oversizedOwnerRead=true;
  await assert.rejects(runAcceptance(mockRequest,owner,a,b),/PDF response exceeded fixture byte budget/);
  assert.equal(oversizedStreamCancelled,true,'Oversized download must cancel the stream');
  assert.equal(objects.size,0,'Oversized download failure must clean fixtures');
  oversizedOwnerRead=false;truncatedOwnerRead=true;
  await assert.rejects(runAcceptance(mockRequest,owner,a,b),/PDF response byte count changed/);
  assert.equal(objects.size,0,'Truncated download failure must clean fixtures');
  truncatedOwnerRead=false;preflightDenied=true;
  const before=calls.length;
  await assert.rejects(runAcceptance(mockRequest,owner,a,b),/Random test object must not exist/);
  assert.ok(calls.slice(before).every(c=>c.method==='GET'),'Denied preflight must not write or delete');
  console.log('PASS complete mock Storage HTTP acceptance, negative-path detection and cleanup; no network requests');
}
if(process.argv.includes('--self-test')){originSelfTest();await selfTest();}
else{
assert.equal(process.env.PK_STORAGE_TEST_OPT_IN,'dedicated-test-accounts-only','Explicit test opt-in required');
const origin=acceptanceOrigin(process.env);
const key=process.env.PK_TEST_PUBLISHABLE_KEY||'',a=process.env.PK_TEST_OWNER_TOKEN||'',b=process.env.PK_TEST_OTHER_TOKEN||'';
assert.ok(key&&a&&b&&a!==b,'Publishable key and two dedicated test access tokens required');
assertPublishableKey(key);
async function request(path,token,method='GET',body,extra={}){
  const headers={apikey:key,...extra};if(token)headers.Authorization='Bearer '+token;
  return fetch(acceptanceURL(origin,path),{method,headers,body,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
}
async function fixtureUser(token,expected){
  const res=await request('/auth/v1/user',token);
  assert.equal(res.status,200,'Test token authentication failed');
  const user=await res.json();
  assert.match(user.id,/^[0-9a-f-]{36}$/);
  assert.equal(user.id,expected,'Token does not belong to designated test account');
  assert.match(user.email||'',/^pkaajobs-storage-test-[a-z0-9-]+@example\.invalid$/i,'Only designated synthetic test email addresses permitted');
  return user.id;
}
const owner=await fixtureUser(a,process.env.PK_TEST_OWNER_ID),other=await fixtureUser(b,process.env.PK_TEST_OTHER_ID);
assert.notEqual(owner,other);

await runAcceptance(request,owner,a,b);
}
