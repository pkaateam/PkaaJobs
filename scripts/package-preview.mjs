// Development preview packaging only. No network, credentials, deployment or release activation.
import {readFileSync,writeFileSync,mkdirSync,lstatSync,readdirSync,realpathSync,rmSync,mkdtempSync,symlinkSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {gzipSync,brotliCompressSync,constants as zlibConstants} from 'node:zlib';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {observePreviewHeaders,previewHeadersPassed} from './check-host-boundaries.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const publicFiles=Object.freeze(['index.html','manifest.webmanifest','apple-touch-icon.png','pkaajobs-app-icon.svg','pkaajobs-maskable-icon.svg']);
const protectedFlags=Object.freeze(["adminAdvisoryAuditReleased","candidateCloudAlertsReleased","businessAdministrationReleased","businessPerformanceReleased","sponsorshipPeriodsReleased","sharedVacancyImportReleased","applicationMessagingReleased","privacyAdministrationReleased","userPrivacyReleased","founderPricingReleased","founderRetentionReleased","founderGovernanceReleased","founderNoticeHistoryReleased","founderNoticeAnalyticsReleased","executiveFinancialReleased","founderPublicationReleased","founderSubscriptionReleased","founderEntitlementReleased","employerCommercialReleased","integratedCommunicationReleased","integratedInboxDashboardReleased","sharedNotificationCenterReleased","recruitmentAdministrationReleased","recruitmentCsvIntakeReleased","recruitmentFeedMutationReleased","recruitmentImportReviewReleased","recruitmentRecoveryReleased","recruitmentSourceMutationReleased","integratedMessageRecoveryReleased","recruitmentRenewalReleased","recruitmentRenewalAuditReleased","recruitmentHealthExportReleased","recruitmentRenewalExportReleased","recruitmentScheduleDirectoryReleased","recruitmentScheduleChangeReleased","recruitmentScheduleReceiptReleased","recruitmentScheduledExecutionsReleased","recruitmentScheduledRecoveryReleased","recruitmentSchedulerHistoryReleased","recruitmentReconciliationReviewReleased","recruitmentReconciliationReceiptReleased"]);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
// Targeted literal scan of public text assets, not a comprehensive secret scanner.
// Never include matched values, surrounding source or decoded claims in diagnostics.
function assertPublicCredentialBoundary(name,bytes){
 if(name==='apple-touch-icon.png')return; // Binary metadata and embedded payloads require separate review.
 let source;
 try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Invalid public text encoding: '+name);}
 const patterns=[
  ['private-key',/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['supabase-secret',/sb_secret_[A-Za-z0-9_-]{15,}/],
  ['github-token',/(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/]
 ];
 for(const [category,pattern] of patterns)if(pattern.test(source))throw Error('Public credential boundary: '+name+' ('+category+')');
 for(const match of source.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)){
  let claims;
  try{claims=JSON.parse(Buffer.from(match[1],'base64url').toString('utf8'));}catch{continue;}
  if(['service_role','supabase_admin','postgres'].includes(claims?.role))throw Error('Public credential boundary: '+name+' (privileged-jwt)');
 }
}
// Report deterministic build-side size estimates, not hosted transfer or timing.
// These provisional budgets are regression signals, not a production SLA.
const budgets=Object.freeze({htmlRawBytes:2*1024*1024,htmlGzipBytes:512*1024,totalRawBytes:4*1024*1024});
// Read PNG header metadata only; no decoding, rewriting or claim of visual equivalence.
function inspectAppleIcon(bytes,totalRawBytes){
 if(!bytes||bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
    bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR')throw Error('Invalid Apple touch icon PNG header');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 if(!width||!height||width>2147483647||height>2147483647)throw Error('Invalid Apple touch icon dimensions');
 return {width,height,rawBytes:bytes.length,packageShare:bytes.length/totalRawBytes,
  proposedWidth:180,proposedHeight:180,
  dimensionReviewRecommended:width!==180||height!==180,
  scope:'PNG-header-observation-only'};
}
export function measurePreviewAssets(assets){
 const files=[...assets].map(([name,bytes])=>({name,rawBytes:bytes.length,gzipBytes:gzipSync(bytes,{level:6}).length,brotliBytes:brotliCompressSync(bytes,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:4}}).length}));
 const totals=Object.fromEntries(['rawBytes','gzipBytes','brotliBytes'].map(key=>[key,files.reduce((n,f)=>n+f[key],0)]));
 const html=files.find(f=>f.name==='index.html');assert.ok(html,'Missing HTML performance baseline');
 const exceeded=Object.entries({htmlRawBytes:html.rawBytes,htmlGzipBytes:html.gzipBytes,totalRawBytes:totals.rawBytes}).filter(([key,value])=>value>budgets[key]).map(([key])=>key);
 const appleTouchIcon=assets.has('apple-touch-icon.png')?inspectAppleIcon(assets.get('apple-touch-icon.png'),totals.rawBytes):null;
 return {files,totals,budgets,exceeded,withinProposedBudgets:exceeded.length===0,scope:'offline-compression-estimates-not-hosted-transfer',appleTouchIcon};
}
// Manifest must come from a separately trusted build record; hashes alone do not
// authenticate a manifest supplied by the same untrusted hosting location.
export function verifyPreview(directory,manifest,{measureBudget=false,expectedAssets=null}={}){
 const dirInfo=lstatSync(directory);
 if(!dirInfo.isDirectory()||dirInfo.isSymbolicLink())throw Error('Invalid preview directory');
 if(manifest?.scope!=='development-preview-only'||!Array.isArray(manifest.files)||manifest.files.length!==publicFiles.length)throw Error('Invalid preview manifest');
 assert.deepEqual(readdirSync(directory).sort(),[...publicFiles].sort());
 const names=new Set(),assets=new Map();
 for(const entry of manifest.files){
  if(!entry||!publicFiles.includes(entry.name)||names.has(entry.name)||!Number.isSafeInteger(entry.bytes)||entry.bytes<=0||entry.bytes>20*1024*1024||typeof entry.sha256!=='string'||! /^[0-9a-f]{64}$/.test(entry.sha256))throw Error('Invalid manifest entry');
  names.add(entry.name);
  const file=join(directory,entry.name),info=lstatSync(file);
  if(!info.isFile()||info.isSymbolicLink()||info.size!==entry.bytes)throw Error('Preview asset mismatch: '+entry.name);
  const bytes=readFileSync(file);
  assert.equal(bytes.length,entry.bytes,'Preview byte count mismatch: '+entry.name);
  assert.equal(digest(bytes),entry.sha256,'Preview checksum mismatch: '+entry.name);
  assertPublicCredentialBoundary(entry.name,bytes);
  if(expectedAssets&&(!expectedAssets.has(entry.name)||!bytes.equals(expectedAssets.get(entry.name))))throw Error('Public asset differs from requested revision: '+entry.name);
  if(measureBudget)assets.set(entry.name,bytes);
 }
 return {scope:manifest.scope,verifiedFiles:names.size,...(measureBudget?{performance:measurePreviewAssets(assets)}:{})};
}
// Bind the five public assets to a reviewed commit without staging, modifying
// or publishing anything. This verifies public bytes, not the whole worktree.
function revisionAssets(source,revision){
 if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Full lowercase commit SHA required');
 const git=(...args)=>execFileSync('git',args,{cwd:source,maxBuffer:21*1024*1024,stdio:['ignore','pipe','pipe']});
 const head=git('rev-parse','--verify','HEAD').toString('ascii').trim();
 if(head!==revision||git('rev-parse','--verify',revision+'^{commit}').toString('ascii').trim()!==revision)throw Error('Checkout does not match requested revision');
 return new Map([...publicFiles,'_headers'].map(name=>{
  const entry=git('ls-tree',revision,'--',name).toString('ascii').trim();
  if(!new RegExp('^100644 blob [a-f0-9]{40}\\t'+name.replaceAll('.','\\.')+'$').test(entry))throw Error('Unexpected revision asset type: '+name);
  return [name,git('show',revision+':'+name)];
 }));
}
// Manifest revision labels alone are not proof. Independently compare every
// packaged byte to the requested checked-out Git commit, with no network access.
// Host configuration is reviewed separately from the five public assets.
// Record its committed identity without copying it into the public package.
// Deliberately accept only the reviewed static-host route/header convention.
// Provider-specific merging and actual response enforcement still require live acceptance.
function verifyHostConfiguration(bytes){
 const expected=new Map([
  ['/*',['x-content-type-options','x-frame-options','referrer-policy','permissions-policy','x-robots-tag']],
  ['/',['cache-control']],
  ['/index.html',['cache-control']],
  ['/manifest.webmanifest',['content-type','cache-control']]
 ]);
 const routes=new Map();let route=null;
 for(const line of new TextDecoder('utf-8',{fatal:true}).decode(bytes).split(/\r?\n/)){
  if(!line.trim()||line.startsWith('#'))continue;
  if(expected.has(line)){
   if(routes.has(line))throw Error('Duplicate host configuration route');
   route=line;routes.set(route,new Headers());continue;
  }
  const match=line.match(/^  ([A-Za-z][A-Za-z0-9-]*): ([^\r\n]+)$/);
  if(!route||!match)throw Error('Unreviewed host configuration syntax or route');
  const key=match[1].toLowerCase(),headers=routes.get(route);
  if(!expected.get(route).includes(key)||headers.has(key))throw Error('Unreviewed or duplicate host configuration header');
  headers.set(key,match[2]);
 }
 for(const [path,keys] of expected){
  const headers=routes.get(path);
  if(!headers||keys.some(key=>!headers.has(key)))throw Error('Incomplete host configuration baseline');
 }
 for(const path of ['/','/index.html']){
  const headers=new Headers(routes.get('/*'));
  for(const [key,value] of routes.get(path))headers.set(key,value);
  if(!previewHeadersPassed(observePreviewHeaders(headers)))throw Error('Unsafe host configuration baseline');
 }
 const manifest=routes.get('/manifest.webmanifest');
 if(manifest.get('content-type')!=='application/manifest+json'||manifest.get('cache-control')!=='no-cache')throw Error('Unsafe manifest host configuration');
 return true;
}
function hostConfigurationEvidence(source,expectedAssets){
 const committed=expectedAssets.get('_headers'),file=join(source,'_headers');
 const info=lstatSync(file);
 if(!committed||!committed.length||committed.length>65536||!info.isFile()||info.isSymbolicLink()||info.size!==committed.length||!readFileSync(file).equals(committed))throw Error('Host configuration differs from requested revision');
 assertPublicCredentialBoundary('_headers',committed);
 const reviewedBaselinePassed=verifyHostConfiguration(committed);
 return {name:'_headers',bytes:committed.length,sha256:digest(committed),scope:'committed-host-configuration-not-public-asset',reviewedBaselinePassed,hostedEnforcementVerified:false};
}
export function verifyRevisionPreview(source,directory,manifest,revision){
 if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Full lowercase commit SHA required');
 if(manifest?.revision!==revision||manifest.revisionScope!=='five-public-assets-match-commit-tree'||manifest.productionApproved!==false)throw Error('Invalid revision-bound manifest identity');
 const expectedAssets=revisionAssets(source,revision);
 const hostConfiguration=hostConfigurationEvidence(source,expectedAssets);
 assert.deepEqual(manifest.hostConfiguration,hostConfiguration,'Host configuration evidence mismatch');
 return {...verifyPreview(directory,manifest,{expectedAssets}),revision,revisionScope:'five-public-assets-match-commit-tree',hostConfiguration,productionApproved:false};
}
export function packageRevisionPreview(source,destination,revision){
 const expectedAssets=revisionAssets(source,revision);
 const hostConfiguration=hostConfigurationEvidence(source,expectedAssets);
 return {...packagePreview(source,destination,{expectedAssets}),revision,revisionScope:'five-public-assets-match-commit-tree',hostConfiguration,productionApproved:false};
}
export function packagePreview(source,destination,{expectedAssets=null}={}){
 source=realpathSync(source);
 destination=resolve(destination);
 const parent=realpathSync(dirname(destination));
 destination=join(parent,basename(destination));
 const rel=relative(source,destination);
 if(rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))throw Error('Package destination must be outside source checkout');
 const assets=new Map(publicFiles.map(name=>{
  const file=join(source,name),info=lstatSync(file);
  if(!info.isFile()||info.isSymbolicLink()||info.size===0||info.size>20*1024*1024)throw Error('Invalid public asset: '+name);
  const bytes=readFileSync(file);
  assertPublicCredentialBoundary(name,bytes);
  if(expectedAssets&&(!expectedAssets.has(name)||!bytes.equals(expectedAssets.get(name))))throw Error('Public asset differs from requested revision: '+name);
  return [name,bytes];
 }));
 const html=assets.get('index.html').toString('utf8');
 assert.match(html,/<meta name="robots" content="noindex">/);
 // Check the current single-file declaration convention; not a JS parser or
 // proof of runtime authorization. Reject missing, active or duplicate declarations.
 for(const flag of protectedFlags){
  const matches=[...html.matchAll(new RegExp('^[\\t ]*(?:const|let|var)[\\t ]+'+flag+'[\\t ]*=([^;\\r\\n]+);','gm'))];
  assert.equal(matches.length,1,'Expected one protected release declaration: '+flag);
  assert.equal(matches[0][1].trim(),'false','Protected release flag must remain inactive: '+flag);
 }
 // Every conventional release flag must be inventoried, even when false.
 const discovered=[...html.matchAll(/^[\t ]*(?:const|let|var)[\t ]+([A-Za-z_$][\w$]*Released)[\t ]*=/gm)].map(x=>x[1]);
 assert.deepEqual(discovered.sort(),[...protectedFlags].sort(),'Unclassified protected release flag inventory');
 const manifest=JSON.parse(assets.get('manifest.webmanifest'));
 assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
 assert.deepEqual(manifest.icons.map(x=>x.src).sort(),['./pkaajobs-app-icon.svg','./pkaajobs-maskable-icon.svg']);
 const performance=measurePreviewAssets(assets);
 const entries=[...assets].map(([name,bytes])=>({name,bytes:bytes.length,sha256:digest(bytes)}));
 // Non-recursive mkdir rejects existing destinations; no stale files or overwrites.
 mkdirSync(destination,{mode:0o700});
 try{
  for(const [name,bytes] of assets)writeFileSync(join(destination,name),bytes,{flag:'wx'});
  verifyPreview(destination,{scope:'development-preview-only',files:entries});
 }catch(error){rmSync(destination,{recursive:true,force:true});throw error;}
 return {scope:'development-preview-only',files:entries,performance};
}
if(process.argv[2]==='--self-test'){
 const temp=mkdtempSync(join(tmpdir(),'pkaa-preview-'));
 try{
  const target=join(temp,'public');const result=packagePreview(root,target);
  assert.equal(result.files.length,5);
  assert.equal(result.performance.files.length,5);
  assert.equal(result.performance.totals.rawBytes,result.files.reduce((n,f)=>n+f.bytes,0));
  assert.ok(result.performance.files.every(f=>f.gzipBytes>0&&f.brotliBytes>0));
  assert.equal(result.performance.scope,'offline-compression-estimates-not-hosted-transfer');
  const oversized=measurePreviewAssets(new Map([['index.html',Buffer.alloc(budgets.htmlRawBytes+1,65)]]));
  assert.equal(oversized.withinProposedBudgets,false);assert.ok(oversized.exceeded.includes('htmlRawBytes'));
  assert.equal(measurePreviewAssets(new Map([['index.html',Buffer.from('test')]])).withinProposedBudgets,true);
  const icon=result.performance.appleTouchIcon;
  assert.ok(icon.width>0&&icon.height>0&&icon.packageShare>0&&icon.packageShare<=1);
  assert.equal(icon.rawBytes,result.files.find(x=>x.name==='apple-touch-icon.png').bytes);
  const header=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(header);
  header.writeUInt32BE(13,8);header.write('IHDR',12);header.writeUInt32BE(180,16);header.writeUInt32BE(180,20);
  assert.equal(inspectAppleIcon(header,100).dimensionReviewRecommended,false);
  header.writeUInt32BE(512,16);assert.equal(inspectAppleIcon(header,100).dimensionReviewRecommended,true);
  header.writeUInt32BE(0,16);assert.throws(()=>inspectAppleIcon(header,100),/dimensions/);
  assert.throws(()=>inspectAppleIcon(Buffer.from('not PNG'),100),/PNG header/);
  console.log('Preview asset performance observations '+JSON.stringify(result.performance));
  assert.throws(()=>packagePreview(root,target));
  assert.throws(()=>packagePreview(root,join(root,'unexpected-preview')));
  const synthetic=join(temp,'source');mkdirSync(synthetic);
  for(const name of publicFiles)writeFileSync(join(synthetic,name),readFileSync(join(root,name)));
  mkdirSync(join(synthetic,'database'));writeFileSync(join(synthetic,'database','private.sql'),'PRIVATE');
  const isolated=join(temp,'isolated');packagePreview(synthetic,isolated);
  const expectedAssets=new Map(publicFiles.map(name=>[name,readFileSync(join(root,name))]));
  const bound=packagePreview(synthetic,join(temp,'bound'),{expectedAssets});
  assert.deepEqual(bound.files,result.files);
  const wrongAssets=new Map(expectedAssets);wrongAssets.set('index.html',Buffer.from('different revision'));
  assert.throws(()=>packagePreview(synthetic,join(temp,'wrong-revision'),{expectedAssets:wrongAssets}),/differs from requested revision/);
  assert.ok(!readdirSync(temp).includes('wrong-revision'));
  assert.throws(()=>revisionAssets(root,'main'),/Full lowercase commit SHA/);
  assert.throws(()=>revisionAssets(root,'0'.repeat(40)),/Checkout does not match/);
  // CI checkout is a real Git revision; compare every public asset with its blob.
  const head=execFileSync('git',['rev-parse','--verify','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const boundResult=packageRevisionPreview(root,join(temp,'commit-bound'),head);
  assert.equal(boundResult.revision,head);
  assert.equal(boundResult.productionApproved,false);
  assert.deepEqual(boundResult.files,result.files);
  const boundDir=join(temp,'commit-bound');
  const boundVerification=verifyRevisionPreview(root,boundDir,boundResult,head);
  assert.equal(boundVerification.verifiedFiles,5);
  const headerBytes=readFileSync(join(root,'_headers'));
  assert.deepEqual(boundVerification.hostConfiguration,{name:'_headers',bytes:headerBytes.length,sha256:digest(headerBytes),scope:'committed-host-configuration-not-public-asset',reviewedBaselinePassed:true,hostedEnforcementVerified:false});
  assert.deepEqual(boundVerification.hostConfiguration,boundResult.hostConfiguration);
  const headerText=headerBytes.toString('utf8');
  assert.equal(verifyHostConfiguration(headerBytes),true);
  for(const [from,to] of [
   ['X-Frame-Options: DENY','X-Frame-Options: SAMEORIGIN'],
   ['Cache-Control: no-store','Cache-Control: public, max-age=60'],
   ['X-Robots-Tag: noindex','X-Robots-Tag: index'],
   ['camera=()','camera=*'],
   ['Content-Type: application/manifest+json','Content-Type: text/html'],
   ['Cache-Control: no-cache','Cache-Control: public'],
   ['  Referrer-Policy: no-referrer',''],
   ['  X-Frame-Options: DENY','  X-Frame-Options: DENY\n  X-Frame-Options: DENY'],
   ['/index.html','/unexpected-route']
  ]){
   assert.ok(headerText.includes(from),'Expected configuration fixture anchor');
   assert.throws(()=>verifyHostConfiguration(Buffer.from(headerText.replace(from,to))),/host configuration/i);
  }
  assert.throws(()=>verifyHostConfiguration(Buffer.from(headerText+'\n/*\n  Set-Cookie: synthetic=fixture\n')),/host configuration/i);
  assert.throws(()=>verifyHostConfiguration(Buffer.from(headerText+'\n  Strict-Transport-Security: max-age=3600\n')),/host configuration/i);
  assert.ok(!readdirSync(boundDir).includes('_headers'));
  for(const hostConfiguration of [undefined,{...boundResult.hostConfiguration,sha256:'0'.repeat(64)},{...boundResult.hostConfiguration,hostedEnforcementVerified:true}]){
   assert.throws(()=>verifyRevisionPreview(root,boundDir,{...boundResult,hostConfiguration},head),/Host configuration evidence mismatch/);
  }
  const headerFixture=join(temp,'host-config-fixture');mkdirSync(headerFixture);
  writeFileSync(join(headerFixture,'_headers'),Buffer.from('different fixture'));
  assert.throws(()=>hostConfigurationEvidence(headerFixture,revisionAssets(root,head)),/Host configuration differs/);
  rmSync(join(headerFixture,'_headers'));symlinkSync(join(root,'_headers'),join(headerFixture,'_headers'));
  assert.throws(()=>hostConfigurationEvidence(headerFixture,revisionAssets(root,head)),/Host configuration differs/);
  for(const forged of [{...boundResult,revision:'0'.repeat(40)},{...boundResult,productionApproved:true},{...boundResult,revisionScope:'production'},result]){
   assert.throws(()=>verifyRevisionPreview(root,boundDir,forged,head),/Invalid revision-bound manifest identity/);
  }
  const boundOriginal=readFileSync(join(boundDir,'index.html'));
  const replaced=Buffer.concat([boundOriginal,Buffer.from('\n<!-- different revision fixture -->')]);
  writeFileSync(join(boundDir,'index.html'),replaced);
  const relabelled={...boundResult,files:boundResult.files.map(x=>x.name==='index.html'?{...x,bytes:replaced.length,sha256:digest(replaced)}:x)};
  assert.equal(verifyPreview(boundDir,relabelled).verifiedFiles,5);
  assert.throws(()=>verifyRevisionPreview(root,boundDir,relabelled,head),/differs from requested revision/);
  writeFileSync(join(boundDir,'index.html'),boundOriginal);
  assert.deepEqual(readdirSync(isolated).sort(),[...publicFiles].sort());
  const html=readFileSync(join(synthetic,'index.html'),'utf8');
  // Deliberately invalid synthetic credentials only; never use real keys in fixtures.
  const token=role=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({role})).toString('base64url'),'synthetic-invalid-signature'].join('.');
  const forbidden=[
   ['private-key','-----BEGIN '+'RSA PRIVATE KEY-----'],
   ['supabase-secret','sb_'+'secret_'+'x'.repeat(24)],
   ['github-token','gh'+'p_'+'x'.repeat(36)],
   ['aws-access-key','AK'+'IA'+'X'.repeat(16)],
   ['privileged-jwt',token('service_role')]
  ];
  for(const [category,fixture] of forbidden){
   for(const name of publicFiles.filter(x=>x!=='apple-touch-icon.png')){
    const original=readFileSync(join(synthetic,name));
    writeFileSync(join(synthetic,name),Buffer.concat([original,Buffer.from('\n'+fixture)]));
    assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe-credential')),error=>error.message.includes(category)&&error.message.includes(name)&&!error.message.includes(fixture));
    writeFileSync(join(synthetic,name),original);
   }
  }
  assertPublicCredentialBoundary('index.html',Buffer.from('sb_'+'publishable_'+'x'.repeat(24)+' '+token('anon')));
  assert.throws(()=>assertPublicCredentialBoundary('index.html',Buffer.from([255])),/Invalid public text encoding/);
  // Even a self-consistent manifest cannot override the targeted boundary.
  const fixture=Buffer.from(html+'\n'+forbidden[1][1]);
  writeFileSync(join(target,'index.html'),fixture);
  const forged={...result,files:result.files.map(x=>x.name==='index.html'?{...x,bytes:fixture.length,sha256:digest(fixture)}:x)};
  assert.throws(()=>verifyPreview(target,forged),/Public credential boundary/);
  writeFileSync(join(target,'index.html'),html);
  for(const flag of protectedFlags){
   const declaration='const '+flag+'=false;';
   assert.ok(html.includes(declaration),'Fixture declaration missing: '+flag);
   writeFileSync(join(synthetic,'index.html'),html.replace(declaration,'const '+flag+'=true;'));
   assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe')),/must remain inactive/);
   writeFileSync(join(synthetic,'index.html'),html.replace(declaration,'// '+declaration));
   assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe')),/Expected one protected release declaration/);
   writeFileSync(join(synthetic,'index.html'),html.replace(declaration,declaration+'\n'+declaration));
   assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe')),/Expected one protected release declaration/);
  }
  for(const value of ['false','true']){
   writeFileSync(join(synthetic,'index.html'),html.replace('const businessAdministrationReleased=false;','const businessAdministrationReleased=false;\nconst futureFeatureReleased='+value+';'));
   assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe')),/Unclassified protected release flag inventory/);
  }
  writeFileSync(join(synthetic,'index.html'),html.replace('<meta name="robots" content="noindex">',''));
  assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe-index')));
  assert.equal(verifyPreview(target,result).verifiedFiles,5);
  // Recompute from checksum-verified bytes, never trust reported budget fields.
  const recomputed=verifyPreview(target,{...result,performance:{withinProposedBudgets:true,totals:{rawBytes:0}}},{measureBudget:true});
  assert.deepEqual(recomputed.performance,result.performance);
  const original=readFileSync(join(target,'index.html'));
  writeFileSync(join(target,'index.html'),Buffer.concat([original,Buffer.from('tampered')]));
  assert.throws(()=>verifyPreview(target,result));
  writeFileSync(join(target,'index.html'),original);
  writeFileSync(join(target,'unexpected.txt'),'unexpected');
  assert.throws(()=>verifyPreview(target,result));rmSync(join(target,'unexpected.txt'));
  rmSync(join(target,'index.html'));symlinkSync(join(root,'index.html'),join(target,'index.html'));
  assert.throws(()=>verifyPreview(target,result));rmSync(join(target,'index.html'));writeFileSync(join(target,'index.html'),original);
  assert.throws(()=>verifyPreview(target,{...result,files:result.files.map((x,i)=>i===0?{...x,name:'../index.html'}:x)}));
  assert.throws(()=>verifyPreview(target,{...result,files:[result.files[0],...result.files.slice(0,4)]}));
  // Two independently built snapshots; verify the prior package before rollback.
  writeFileSync(join(synthetic,'index.html'),html+'\n<!-- synthetic next revision -->\n');
  const next=join(temp,'next');const nextManifest=packagePreview(synthetic,next);
  assert.equal(verifyPreview(next,nextManifest).verifiedFiles,5);
  assert.throws(()=>verifyPreview(next,result));
  assert.equal(verifyPreview(target,result).verifiedFiles,5);
  writeFileSync(join(synthetic,'index.html'),html+'\n<!--'+ 'x'.repeat(budgets.htmlRawBytes)+'-->');
  const large=join(temp,'oversized');const largeManifest=packagePreview(synthetic,large);
  const checked=verifyPreview(large,{...largeManifest,performance:{withinProposedBudgets:true}},{measureBudget:true});
  assert.equal(checked.performance.withinProposedBudgets,false);
  assert.ok(checked.performance.exceeded.includes('htmlRawBytes'));
  console.log('PASS preview package allowlist, integrity, release gates, tamper and symlink rejection, and prior snapshot verification');
 }finally{rmSync(temp,{recursive:true,force:true});}
}else if(process.argv[2]==='--output-revision'&&process.argv.length===5){
 console.log(JSON.stringify(packageRevisionPreview(root,process.argv[4],process.argv[3]),null,2));
}else if(process.argv[2]==='--output'&&process.argv.length===4){
 console.log(JSON.stringify(packagePreview(root,process.argv[3]),null,2));
}else if(process.argv[2]==='--verify-revision'&&process.argv.length===6){
 const manifestPath=process.argv[5],info=lstatSync(manifestPath);
 if(!info.isFile()||info.isSymbolicLink()||info.size>65536)throw Error('Invalid trusted manifest file');
 console.log(JSON.stringify(verifyRevisionPreview(root,process.argv[4],JSON.parse(readFileSync(manifestPath,'utf8')),process.argv[3]),null,2));
}else if(['--verify','--check-budget'].includes(process.argv[2])&&process.argv.length===5){
 const manifestPath=process.argv[4],info=lstatSync(manifestPath);
 if(!info.isFile()||info.isSymbolicLink()||info.size>65536)throw Error('Invalid trusted manifest file');
 const measureBudget=process.argv[2]==='--check-budget';
 const report=verifyPreview(process.argv[3],JSON.parse(readFileSync(manifestPath,'utf8')),{measureBudget});
 console.log(JSON.stringify(report,null,2));
 // Explicit opt-in budget gate; normal preview packaging and CI remain unchanged.
 if(measureBudget&&!report.performance.withinProposedBudgets)process.exitCode=1;
}else{throw Error('Usage: node scripts/package-preview.mjs --self-test | --output-revision <full-commit-sha> <new-directory-outside-checkout> | --output <new-directory-outside-checkout> | --verify <directory> <trusted-manifest> | --verify-revision <full-commit-sha> <directory> <trusted-manifest> | --check-budget <directory> <trusted-manifest>');}
