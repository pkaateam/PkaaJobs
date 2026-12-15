// Read-only hosted preview acceptance. Uses a separately trusted build manifest.
import assert from 'node:assert/strict';
import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkHostBoundaries,observePreviewHeaders,previewHeadersPassed} from './check-host-boundaries.mjs';
const types={'index.html':['text/html'],'manifest.webmanifest':['application/manifest+json','application/json'],'apple-touch-icon.png':['image/png'],'pkaajobs-app-icon.svg':['image/svg+xml'],'pkaajobs-maskable-icon.svg':['image/svg+xml']};
const max=20*1024*1024;
function validateManifest(manifest){
 if(manifest?.scope!=='development-preview-only'||!Array.isArray(manifest.files)||manifest.files.length!==Object.keys(types).length)throw Error('Invalid trusted manifest');
 const names=new Set();
 for(const entry of manifest.files){
  if(!entry||!Object.hasOwn(types,entry.name)||Object.hasOwn(entry,'route')||names.has(entry.name)||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||entry.bytes>max||typeof entry.sha256!=='string'||! /^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid manifest entry');
  names.add(entry.name);
 }
 return manifest.files;
}
export async function verifyHostedPreview(origin,manifest,fetchImpl=fetch){
 const base=new URL(origin);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('Explicit HTTPS site origin required');
 validateManifest(manifest);
 const verified=[],observations=[],htmlHeaders=[];
 const verificationStarted=performance.now();
 // The root route must serve the exact same trusted HTML as /index.html.
 const rootEntry=manifest.files.find(x=>x.name==='index.html');
 let rootVerified=false;
 for(const {entry,route} of [...manifest.files.map(entry=>({entry,route:'/'+entry.name})),{entry:rootEntry,route:'/'}]){
  const url=new URL(route,base);
  const started=performance.now();
  const response=await fetchImpl(url.href,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
  const responseHeaderMs=Math.max(0,Math.round(performance.now()-started));
  const target=route;
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(response.status!==200||response.redirected||!response.body||response.url&&response.url!==url.href||!types[entry.name].includes(mime)){
   await response.body?.cancel();
   throw Error('Unexpected asset response or MIME: '+target);
  }
  // Observe the headers on the exact HTML response whose bytes are hashed.
  if(entry.name==='index.html')htmlHeaders.push({route,headers:observePreviewHeaders(response.headers)});
  const hash=createHash('sha256'),reader=response.body.getReader();let bytes=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>entry.bytes){await reader.cancel();throw Error('Asset size exceeded: '+entry.name);}hash.update(value);}
  }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
  if(bytes!==entry.bytes||hash.digest('hex')!==entry.sha256)throw Error('Asset integrity mismatch: '+target);
  const verifiedElapsedMs=Math.max(responseHeaderMs,Math.round(performance.now()-started));
  observations.push({route,decodedBytes:bytes,responseHeaderMs,verifiedElapsedMs});
  if(route==='/')rootVerified=true;else verified.push({name:entry.name,bytes,mime});
 }
 return {origin:base.origin,scope:manifest.scope,verified,rootVerified,productionApproved:false,
  htmlHeaders,htmlHeaderBaselinePassed:htmlHeaders.length===2&&htmlHeaders.every(x=>previewHeadersPassed(x.headers)),
  performance:{scope:'single-sequential-read-only-integrity-check',requests:observations.length,
   decodedBytes:observations.reduce((n,x)=>n+x.decodedBytes,0),
   elapsedMs:Math.max(0,Math.round(performance.now()-verificationStarted)),
   routes:observations,
   limitations:'Includes decoded response bytes (HTML counted twice), transfer, hashing and local processing; not network wire bytes, browser load time, uptime or a production SLA.'},
  limitations:'Exact public asset bytes and restricted HTML header observations; no private paths, hosted authentication, full security policy, hosting rollback or production approval verified.'};
}
// Read-only post-rollback observation: both manifests must be independently
// trusted. This never initiates a rollback or verifies database compatibility.
function distinctSnapshots(prior,current){
 const oldFiles=validateManifest(prior),newFiles=validateManifest(current);
 const changedAssets=oldFiles.filter(old=>{
  const next=newFiles.find(x=>x.name===old.name);
  return old.sha256!==next.sha256||old.bytes!==next.bytes;
 }).map(x=>x.name).sort();
 if(!changedAssets.length)throw Error('Snapshots are indistinguishable; rollback cannot be assessed');
 return changedAssets;
}
export async function verifyRestoredPreview(origin,prior,current,fetchImpl=fetch){
 const changedAssets=distinctSnapshots(prior,current);
 const report=await verifyHostedPreview(origin,prior,fetchImpl);
 return {...report,changedAssets,priorSnapshotVerified:true,rollbackPerformed:false,
  limitations:'Observed prior public asset bytes only. No rollback action, deployment history, private paths, database compatibility, security-header policy or production approval verified.'};
}
// Combined read-only operational observation against one explicitly authorized
// HTTPS origin. Asset manifest is validated before any network requests.
export async function observePreviewHealth(origin,manifest,fetchImpl=fetch){
 validateManifest(manifest);
 const base=new URL(origin);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('Explicit HTTPS site origin required');
 let integrity=null,boundaries=null;
 try{integrity=await verifyHostedPreview(base.origin,manifest,fetchImpl);}catch{}
 try{boundaries=await checkHostBoundaries(base.origin,fetchImpl);}catch{}
 const checks={assetIntegrity:integrity?'passed':'failed-or-unknown',
  hostingBoundary:boundaries?(boundaries.boundaryPassed?'passed':'failed'):'failed-or-unknown',
  securityHeaders:integrity&&boundaries?(integrity.htmlHeaderBaselinePassed&&boundaries.previewHeaderBaselinePassed?'passed':'failed'):'failed-or-unknown'};
 return {origin:base.origin,scope:'one-shot-combined-preview-health',status:Object.values(checks).every(x=>x==='passed')?'baseline-passed':'attention-required',
  checks,integrity,boundaries,productionApproved:false,continuousMonitoring:false,
  limitations:'Separate sequential observations, not an atomic snapshot, hosted authentication test, capacity forecast or production approval. Raw exceptions and response contents are not reported.'};
}
// Strict opt-in hosted check: require the independently verified manifest
// for the chosen revision. A revision label is not a signed Git attestation.
function validateRevisionManifest(manifest,revision){
 if(typeof revision!=='string'||! /^[a-f0-9]{40}$/.test(revision))throw Error('Full lowercase commit SHA required');
 validateManifest(manifest);
 if(manifest.revision!==revision||manifest.revisionScope!=='five-public-assets-match-commit-tree'||manifest.productionApproved!==false)throw Error('Invalid revision-bound manifest identity');
 const host=manifest.hostConfiguration;
 if(host?.name!=='_headers'||host.scope!=='committed-host-configuration-not-public-asset'||!Number.isSafeInteger(host.bytes)||host.bytes<1||host.bytes>65536||typeof host.sha256!=='string'||! /^[a-f0-9]{64}$/.test(host.sha256)||host.reviewedBaselinePassed!==true||host.hostedEnforcementVerified!==false)throw Error('Invalid reviewed host configuration evidence');
 return host;
}
export async function observeRevisionPreviewHealth(origin,manifest,revision,fetchImpl=fetch){
 const host=validateRevisionManifest(manifest,revision);
 const report=await observePreviewHealth(origin,manifest,fetchImpl);
 return {...report,scope:'one-shot-revision-bound-preview-health',revision,
  revisionManifestMatched:true,committedHostConfigurationSha256:host.sha256,
  limitations:'Requires an independently trusted and Git-verified manifest; matches hosted bytes and observed headers against the restricted preview baseline, not Git provenance, provider configuration identity, hosted Auth, atomic state or production approval.'};
}
// Combine prior snapshot evidence with the restricted hosting baseline.
export async function observeRecoveryHealth(origin,prior,current,fetchImpl=fetch){
 const changedAssets=distinctSnapshots(prior,current);
 const report=await observePreviewHealth(origin,prior,fetchImpl);
 return {...report,scope:'one-shot-post-recovery-preview-health',changedAssets,
  priorSnapshotVerified:report.checks.assetIntegrity==='passed',
  recoveryBaselinePassed:report.status==='baseline-passed',rollbackPerformed:false,
  limitations:'Separate sequential observations of prior public asset bytes and hosting boundaries; no rollback action, deployment history, database compatibility, hosted authentication, continuous monitoring or production approval verified.'};
}
// Both independently trusted revision manifests must be validated before
// probing the host. Distinct revisions alone do not demonstrate recovery.
export async function observeRevisionRecoveryHealth(origin,prior,current,priorRevision,currentRevision,fetchImpl=fetch){
 const priorHost=validateRevisionManifest(prior,priorRevision),currentHost=validateRevisionManifest(current,currentRevision);
 if(priorRevision===currentRevision)throw Error('Recovery requires distinct revisions');
 const changedAssets=distinctSnapshots(prior,current);
 const report=await observeRevisionPreviewHealth(origin,prior,priorRevision,fetchImpl);
 return {...report,scope:'one-shot-revision-bound-post-recovery-health',priorRevision,currentRevision,changedAssets,
  hostConfigurationChanged:priorHost.sha256!==currentHost.sha256,
  priorSnapshotVerified:report.checks.assetIntegrity==='passed',
  recoveryBaselinePassed:report.status==='baseline-passed',rollbackPerformed:false,
  limitations:'Independently trusted prior and current revision manifests required. Observes prior public bytes and restricted hosting headers, not rollback execution, actual provider configuration identity, database compatibility, hosted Auth or production approval.'};
}
async function selfTest(){
 const assets=Object.fromEntries(Object.keys(types).map(name=>[name,Buffer.from('fixture:'+name)]));
 const manifest={scope:'development-preview-only',files:Object.entries(assets).map(([name,b])=>({name,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}))};
 let mode='normal',calls=0;
 const mock=async(url,options)=>{
  calls++;assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
  const pathname=new URL(url).pathname,name=pathname==='/'?'index.html':pathname.slice(1),bytes=assets[name];
  return new Response(mode==='tampered'||(mode==='root-stale'&&pathname==='/')?Buffer.alloc(bytes.length):mode==='oversize'?Buffer.concat([bytes,bytes]):bytes,{status:mode==='missing'||(mode==='root-missing'&&pathname==='/')?404:200,headers:{'content-type':mode==='mime'||(mode==='root-mime'&&pathname==='/')?'text/plain':types[name][0]}});
 };
 const origin='https://preview.example.invalid';
 const result=await verifyHostedPreview(origin,manifest,mock);assert.equal(result.verified.length,5);assert.equal(result.rootVerified,true);assert.equal(calls,6);assert.equal(result.productionApproved,false);
 assert.equal(result.performance.requests,6);
 assert.equal(result.performance.decodedBytes,manifest.files.reduce((n,x)=>n+x.bytes,0)+assets['index.html'].length);
 assert.equal(result.performance.scope,'single-sequential-read-only-integrity-check');
 assert.deepEqual(result.performance.routes.map(x=>x.route).sort(),['/',...Object.keys(assets).map(x=>'/'+x)].sort());
 assert.ok(Number.isFinite(result.performance.elapsedMs)&&result.performance.elapsedMs>=0);
 for(const observation of result.performance.routes){
  assert.ok(Number.isFinite(observation.responseHeaderMs)&&observation.responseHeaderMs>=0);
  assert.ok(Number.isFinite(observation.verifiedElapsedMs)&&observation.verifiedElapsedMs>=observation.responseHeaderMs);
 }
 for(const failure of ['tampered','oversize','missing','mime','root-stale','root-missing','root-mime']){mode=failure;await assert.rejects(()=>verifyHostedPreview(origin,manifest,mock));}
 mode='normal';const before=calls;
 for(const bad of ['http://preview.example.invalid','https://user@preview.example.invalid','https://preview.example.invalid/private','https://preview.example.invalid/?x=1'])await assert.rejects(()=>verifyHostedPreview(bad,manifest,mock));
 await assert.rejects(()=>verifyHostedPreview(origin,{...manifest,files:manifest.files.map((x,i)=>i===0?{...x,name:'../private.sql'}:x)},mock));await assert.rejects(()=>verifyHostedPreview(origin,{...manifest,files:manifest.files.map((x,i)=>i===0?{...x,route:'https://other.example.invalid/'}:x)},mock));assert.equal(calls,before);
 let cancelled=false;
 await assert.rejects(()=>verifyHostedPreview(origin,manifest,async()=>new Response(new ReadableStream({pull(){},cancel(){cancelled=true;}}),{status:403})));assert.equal(cancelled,true);
 // Two independently supplied synthetic snapshots, including mixed revisions.
 const replacement=Buffer.from('next snapshot: index.html');
 const next={...manifest,files:manifest.files.map(x=>x.name==='index.html'?{...x,bytes:replacement.length,sha256:createHash('sha256').update(replacement).digest('hex')}:x)};
 const oldReport=await verifyRestoredPreview(origin,manifest,next,mock);
 assert.equal(oldReport.priorSnapshotVerified,true);assert.equal(oldReport.rollbackPerformed,false);
 assert.deepEqual(oldReport.changedAssets,['index.html']);assert.equal(oldReport.productionApproved,false);
 const healthMock=async(url,options)=>{
  const path=new URL(url).pathname;
  if(path!=='/'&&!Object.hasOwn(assets,path.slice(1)))return new Response(null,{status:404});
  const response=await mock(url,options);
  const headers=new Headers(response.headers);
  for(const [key,value] of Object.entries({'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','cache-control':'no-store','x-robots-tag':'noindex','permissions-policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()'}))headers.set(key,value);
  return new Response(response.body,{status:response.status,headers});
 };
 const healthy=await observePreviewHealth(origin,manifest,healthMock);
 assert.equal(healthy.status,'baseline-passed');assert.equal(healthy.productionApproved,false);
 const revision='a'.repeat(40);
 const bound={...manifest,revision,revisionScope:'five-public-assets-match-commit-tree',productionApproved:false,hostConfiguration:{name:'_headers',bytes:565,sha256:'b'.repeat(64),scope:'committed-host-configuration-not-public-asset',reviewedBaselinePassed:true,hostedEnforcementVerified:false}};
 const boundHealth=await observeRevisionPreviewHealth(origin,bound,revision,healthMock);
 assert.equal(boundHealth.status,'baseline-passed');assert.equal(boundHealth.revision,revision);
 assert.equal(boundHealth.revisionManifestMatched,true);assert.equal(boundHealth.productionApproved,false);
 assert.equal(boundHealth.committedHostConfigurationSha256,'b'.repeat(64));
 const beforeBound=calls;
 for(const bad of [manifest,{...bound,revision:'c'.repeat(40)},{...bound,productionApproved:true},{...bound,hostConfiguration:null},{...bound,hostConfiguration:{...bound.hostConfiguration,reviewedBaselinePassed:false}},{...bound,hostConfiguration:{...bound.hostConfiguration,hostedEnforcementVerified:true}},{...bound,hostConfiguration:{...bound.hostConfiguration,sha256:'invalid'}}]){
  await assert.rejects(()=>observeRevisionPreviewHealth(origin,bad,revision,healthMock));
 }
 await assert.rejects(()=>observeRevisionPreviewHealth(origin,bound,'main',healthMock));
 assert.equal(calls,beforeBound);
 const boundStale=await observeRevisionPreviewHealth(origin,bound,revision,async(url,opts)=>new URL(url).pathname==='/index.html'?new Response('stale',{headers:{'content-type':'text/html'}}):healthMock(url,opts));
 assert.equal(boundStale.status,'attention-required');assert.equal(boundStale.productionApproved,false);
 const currentRevision='c'.repeat(40);
 const currentBound={...bound,revision:currentRevision,files:next.files,hostConfiguration:{...bound.hostConfiguration,sha256:'d'.repeat(64)}};
 const boundRecovered=await observeRevisionRecoveryHealth(origin,bound,currentBound,revision,currentRevision,healthMock);
 assert.equal(boundRecovered.recoveryBaselinePassed,true);assert.equal(boundRecovered.priorSnapshotVerified,true);
 assert.equal(boundRecovered.priorRevision,revision);assert.equal(boundRecovered.currentRevision,currentRevision);
 assert.equal(boundRecovered.hostConfigurationChanged,true);assert.deepEqual(boundRecovered.changedAssets,['index.html']);
 assert.equal(boundRecovered.rollbackPerformed,false);assert.equal(boundRecovered.productionApproved,false);
 const beforeBoundRecovery=calls;
 await assert.rejects(()=>observeRevisionRecoveryHealth(origin,bound,currentBound,revision,revision,healthMock),/Invalid revision-bound/);
 await assert.rejects(()=>observeRevisionRecoveryHealth(origin,bound,{...currentBound,revision},revision,revision,healthMock),/distinct revisions/);
 await assert.rejects(()=>observeRevisionRecoveryHealth(origin,bound,{...currentBound,files:bound.files},revision,currentRevision,healthMock),/indistinguishable/);
 await assert.rejects(()=>observeRevisionRecoveryHealth(origin,bound,{...currentBound,hostConfiguration:null},revision,currentRevision,healthMock),/Invalid reviewed host/);
 assert.equal(calls,beforeBoundRecovery);
 const wrongBoundRecovery=await observeRevisionRecoveryHealth(origin,bound,currentBound,revision,currentRevision,async(url,opts)=>new URL(url).pathname==='/index.html'?new Response(replacement,{headers:{'content-type':'text/html'}}):healthMock(url,opts));
 assert.equal(wrongBoundRecovery.recoveryBaselinePassed,false);assert.equal(wrongBoundRecovery.priorSnapshotVerified,false);
 // A later safe header probe must not mask an unsafe integrity response.
 let rootReads=0;
 const inconsistent=await observePreviewHealth(origin,manifest,async(url,opts)=>{
  const response=await healthMock(url,opts);
  if(new URL(url).pathname!=='/'||++rootReads!==1)return response;
  const headers=new Headers(response.headers);headers.set('cache-control','public, max-age=60');
  return new Response(response.body,{status:response.status,headers});
 });
 assert.equal(inconsistent.checks.assetIntegrity,'passed');
 assert.equal(inconsistent.boundaries.previewHeaderBaselinePassed,true);
 assert.equal(inconsistent.integrity.htmlHeaderBaselinePassed,false);
 assert.equal(inconsistent.checks.securityHeaders,'failed');
 assert.equal(inconsistent.status,'attention-required');
 const exposed=await observePreviewHealth(origin,manifest,async(url,opts)=>new URL(url).pathname==='/.env'?new Response(null,{status:200}):healthMock(url,opts));
 assert.equal(exposed.status,'attention-required');assert.equal(exposed.checks.hostingBoundary,'failed');assert.equal(exposed.checks.assetIntegrity,'passed');
 const stale=await observePreviewHealth(origin,manifest,async(url,opts)=>new URL(url).pathname==='/apple-touch-icon.png'?new Response('stale',{headers:{'content-type':'image/png'}}):healthMock(url,opts));
 assert.equal(stale.checks.assetIntegrity,'failed-or-unknown');assert.equal(stale.checks.hostingBoundary,'passed');
 const unavailable=await observePreviewHealth(origin,manifest,async()=>{throw Error('private fixture diagnostic');});
 assert.equal(unavailable.status,'attention-required');assert.equal(unavailable.boundaries,null);assert.ok(!JSON.stringify(unavailable).includes('private fixture diagnostic'));
 const beforeInvalidHealth=calls;
 await assert.rejects(()=>observePreviewHealth(origin,{...manifest,files:[]},healthMock));
 assert.equal(calls,beforeInvalidHealth);
 const recovered=await observeRecoveryHealth(origin,manifest,next,healthMock);
 assert.equal(recovered.recoveryBaselinePassed,true);assert.equal(recovered.priorSnapshotVerified,true);
 assert.equal(recovered.rollbackPerformed,false);assert.equal(recovered.productionApproved,false);
 assert.deepEqual(recovered.changedAssets,['index.html']);
 const unsafeRecovery=await observeRecoveryHealth(origin,manifest,next,async(url,opts)=>{
  const response=await healthMock(url,opts);
  if(new URL(url).pathname!=='/')return response;
  const headers=new Headers(response.headers);headers.set('cache-control','public, max-age=60');
  return new Response(response.body,{status:response.status,headers});
 });
 assert.equal(unsafeRecovery.priorSnapshotVerified,true);assert.equal(unsafeRecovery.recoveryBaselinePassed,false);
 assert.equal(unsafeRecovery.checks.securityHeaders,'failed');
 const wrongRecovery=await observeRecoveryHealth(origin,manifest,next,async(url,opts)=>new URL(url).pathname==='/index.html'?new Response(replacement,{headers:{'content-type':'text/html'}}):healthMock(url,opts));
 assert.equal(wrongRecovery.priorSnapshotVerified,false);assert.equal(wrongRecovery.recoveryBaselinePassed,false);
 const beforeRecovery=calls;
 await assert.rejects(()=>observeRecoveryHealth(origin,manifest,manifest,healthMock),/indistinguishable/);
 await assert.rejects(()=>observeRecoveryHealth(origin,manifest,{...next,files:[]},healthMock),/Invalid trusted manifest/);
 assert.equal(calls,beforeRecovery);
 const beforeRollback=calls;
 await assert.rejects(()=>verifyRestoredPreview(origin,manifest,manifest,mock),/indistinguishable/);
 await assert.rejects(()=>verifyRestoredPreview(origin,manifest,{...next,files:[]},mock),/Invalid trusted manifest/);
 assert.equal(calls,beforeRollback);
 for(const stalePath of ['/','/index.html']){
  await assert.rejects(()=>verifyRestoredPreview(origin,manifest,next,async(url,opts)=>
   new URL(url).pathname===stalePath?new Response(replacement,{headers:{'content-type':'text/html'}}):mock(url,opts)));
 }
 console.log('PASS hosted preview verifier: trusted asset hashes, MIME, bounded reads, HTTPS origin, no redirects or credentials, invalid path rejection prior snapshot observation and bounded-scope response performance metrics');
}
function loadTrustedManifest(file){
 const info=lstatSync(file);
 if(!info.isFile()||info.isSymbolicLink()||info.size>65536)throw Error('Invalid trusted manifest file');
 return JSON.parse(readFileSync(file,'utf8'));
}
if(process.argv[2]==='--self-test'&&process.argv.length===3)await selfTest();
else if(process.argv[2]==='--health-revision'&&process.argv.length===6){
 try{const report=await observeRevisionPreviewHealth(process.argv[4],loadTrustedManifest(process.argv[5]),process.argv[3]);console.log(JSON.stringify(report,null,2));if(report.status!=='baseline-passed')process.exitCode=1;}
 catch{console.error('Revision-bound preview health verification failed');process.exitCode=1;}
}
else if(process.argv[2]==='--health'&&process.argv.length===5){
 try{const report=await observePreviewHealth(process.argv[3],loadTrustedManifest(process.argv[4]));console.log(JSON.stringify(report,null,2));if(report.status!=='baseline-passed')process.exitCode=1;}
 catch{console.error('Combined preview health verification failed');process.exitCode=1;}
}
else if(process.argv[2]==='--health-restored-revisions'&&process.argv.length===8){
 try{const report=await observeRevisionRecoveryHealth(process.argv[5],loadTrustedManifest(process.argv[6]),loadTrustedManifest(process.argv[7]),process.argv[3],process.argv[4]);console.log(JSON.stringify(report,null,2));if(!report.recoveryBaselinePassed)process.exitCode=1;}
 catch{console.error('Revision-bound recovery health verification failed');process.exitCode=1;}
}
else if(process.argv[2]==='--health-restored'&&process.argv.length===6){
 try{const report=await observeRecoveryHealth(process.argv[3],loadTrustedManifest(process.argv[4]),loadTrustedManifest(process.argv[5]));console.log(JSON.stringify(report,null,2));if(!report.recoveryBaselinePassed)process.exitCode=1;}
 catch{console.error('Combined recovery health verification failed');process.exitCode=1;}
}
else if(process.argv[2]==='--check-restored'&&process.argv.length===6){
 try{console.log(JSON.stringify(await verifyRestoredPreview(process.argv[3],loadTrustedManifest(process.argv[4]),loadTrustedManifest(process.argv[5])),null,2));}
 catch{console.error('Prior snapshot verification failed');process.exitCode=1;}
}
else if(process.argv[2]==='--check'&&process.argv.length===5){
 try{console.log(JSON.stringify(await verifyHostedPreview(process.argv[3],loadTrustedManifest(process.argv[4])),null,2));}catch(e){console.error('Hosted preview verification failed: '+e.message);process.exitCode=1;}
}else throw Error('Usage: node scripts/verify-hosted-preview.mjs --self-test | --health-revision <full-commit-sha> <https-origin> <trusted-manifest> | --health <https-origin> <trusted-manifest> | --check <https-origin> <trusted-manifest> | --check-restored <https-origin> <trusted-prior-manifest> <trusted-current-manifest> | --health-restored <https-origin> <trusted-prior-manifest> <trusted-current-manifest> | --health-restored-revisions <prior-sha> <current-sha> <https-origin> <trusted-prior-manifest> <trusted-current-manifest>');
