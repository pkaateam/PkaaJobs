// Explicit opt-in live acceptance test. Never use real candidate accounts.
import assert from 'node:assert/strict';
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
if(process.argv.includes('--self-test')){console.log('PASS synthetic PDF generation; no network requests');process.exit(0);}
assert.equal(process.env.PK_STORAGE_TEST_OPT_IN,'dedicated-test-accounts-only','Explicit test opt-in required');
const origin=new URL(process.env.PK_TEST_SUPABASE_URL||'');
assert.equal(origin.protocol,'https:');
assert.match(origin.hostname,/^[a-z0-9]+\.supabase\.co$/);
assert.equal(origin.href,origin.origin+'/','Use project origin only');
const key=process.env.PK_TEST_PUBLISHABLE_KEY||'',a=process.env.PK_TEST_OWNER_TOKEN||'',b=process.env.PK_TEST_OTHER_TOKEN||'';
assert.ok(key&&a&&b&&a!==b,'Publishable key and two dedicated test access tokens required');
assert.ok(key.startsWith('sb_publishable_')||(()=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon';}catch{return false;}})(),'Never use a privileged key');
async function request(path,token,method='GET',body,extra={}){
  const headers={apikey:key,...extra};if(token)headers.Authorization='Bearer '+token;
  return fetch(origin.origin+path,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(20000)});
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
const prefix=owner+'/acceptance-'+randomUUID(),path=prefix+'.pdf',foreignPath=prefix+'-foreign.pdf';
const bucket='/storage/v1/object/candidate-cvs',download='/storage/v1/object/authenticated/candidate-cvs/';
const binary={'Content-Type':'application/pdf','x-upsert':'false'};
const denied=(res,label)=>assert.ok([400,401,403,404].includes(res.status),label+' (HTTP '+res.status+')');
async function verifyBytes(token,expected){
  const res=await request(download+path,token);
  assert.equal(res.status,200,'Owner download must succeed');
  assert.equal(res.headers.get('content-type')?.split(';')[0].toLowerCase(),'application/pdf');
  assert.equal(sha(Buffer.from(await res.arrayBuffer())),sha(expected),'PDF bytes changed');
}
let failure,cleanupNeeded=false;
try{
  denied(await request(download+path,a),'Random test object must not exist');
  cleanupNeeded=true;
  assert.ok((await request(bucket+'/'+path,a,'POST',first,binary)).ok,'Owner upload failed');
  await verifyBytes(a,first);
  denied(await request(download+path,b),'Unrelated account read must fail');
  denied(await request('/storage/v1/object/public/candidate-cvs/'+path,null),'Public read must fail');
  denied(await request(bucket+'/'+foreignPath,b,'POST',second,binary),'Unrelated account upload must fail');
  denied(await request(bucket+'/'+path,b,'POST',second,{'Content-Type':'application/pdf','x-upsert':'true'}),'Unrelated account overwrite must fail');
  await verifyBytes(a,first);
  assert.ok((await request(bucket+'/'+path,a,'POST',second,{'Content-Type':'application/pdf','x-upsert':'true'})).ok,'Owner replacement failed');
  await verifyBytes(a,second);
  const foreignDelete=await request(bucket,b,'DELETE',JSON.stringify({prefixes:[path]}),{'Content-Type':'application/json'});
  // Some RLS-filtered DELETE requests return success with an empty result.
  assert.ok(foreignDelete.ok||[400,401,403,404].includes(foreignDelete.status),'Unexpected foreign delete response');
  await verifyBytes(a,second);
  console.log('PASS authenticated synthetic PDF upload, download, replacement and cross-account denial');
}catch(error){failure=error;}
finally{
  if(cleanupNeeded)try{
    const cleanup=await request(bucket,a,'DELETE',JSON.stringify({prefixes:[path,foreignPath]}),{'Content-Type':'application/json'});
    assert.ok(cleanup.ok,'Fixture cleanup failed');
    denied(await request(download+path,a),'Fixture must be removed');
    denied(await request(download+foreignPath,a),'Foreign-write fixture must be removed');
    console.log('PASS fixture cleanup');
  }catch{console.error('Cleanup unconfirmed; inspect only synthetic object paths '+path+' and '+foreignPath);process.exitCode=1;}
}
if(failure){console.error('Storage acceptance failed: '+failure.message);process.exitCode=1;}
