import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {administratorAdvice} from '../server/admin-advisor.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('index.html'),sql=read('database/review/admin-advisory-audit.sql'),record=read('database/review/admin-advisory-final-acceptance.md');
test('integrated advisory boundary retains rule-based advice and no decision evidence',()=>{
 const result=administratorAdvice({identity:{rolesVerified:true,roles:['admin']},overview:{pending_verifications:1,vacancy_health:{pending:2}},incidents:{open:1,active_critical:0}});
 assert.equal(result.mode,'rule-based-advisory');assert.equal(result.humanReviewRequired,true);
 assert.deepEqual(Object.keys(result).sort(),['humanReviewRequired','mode','recommendations']);
 assert.ok(result.recommendations.every(x=>Object.keys(x).sort().join(',')==='code,count,priority'));
 assert.match(html,/data-admin-human-review','required-not-confirmed'/);
 assert.match(html,/Counts are acknowledgment requests, not proof of human review/);
});
test('integrated review package stays inactive and scoped',()=>{
 assert.match(html,/const adminAdvisoryAuditReleased=false;/);
 assert.match(sql,/\nrollback;\s*$/);
 const endpoints=[...sql.matchAll(/create function public\.(\w+)\(/g)].map(x=>x[1]).sort();
 assert.deepEqual(endpoints,['admin_advisory_acknowledgment_summary','record_admin_advisory_acknowledgment']);
 assert.doesNotMatch(sql,/cron\.schedule|create function public\.purge_|grant execute on function private\.purge_/i);
 assert.match(record,/actual hosted roles and sessions unverified/);
 assert.match(record,/full MDM certification remains open/);
 assert.match(record,/No release authorization/);
});

test('I05-B reconciled evidence preserves historical and production boundaries',()=>{
 const section=record.split('## ADM-R06-I03/I04-E — Founder-approved baseline reconciliation');
 assert.equal(section.length,2);
 const match=section[1].match(/\x60\x60\x60json\n([\s\S]*?)\n\x60\x60\x60/);
 assert.ok(match);
 assert.deepEqual(JSON.parse(match[1]),{"historicalRevision":"1446830dd4db37ca1f0872979a531b23dc808eca","historicalStatus":"unaccepted","acceptedRevision":"139007d55fa74c0c6a110640fadc066f099cf3e6","workflowId":443736819,"runId":48699639257,"jobs":{"advisor":149695685940,"postgres":149695686825,"localAuth":149695685524},"scope":"local-development-only","productionApproved":false,"hostedRecoveryApproved":false,"mdmCertified":false});
 assert.match(section[1],/each requires its own exact-revision CI/);
 assert.match(section[1],/Acknowledgment is not proof of human review/);
 assert.match(section[1],/No hosted recovery authorization/);
});

test('I05-C advisory lifecycle remains a non-operational draft',()=>{
 const p=JSON.parse(read('database/review/admin-advisory-lifecycle-readiness.json'));
 assert.deepEqual(p,{"status":"draft","retentionApproved":false,"deletionEnabled":false,"hostedRecoveryApproved":false,"proposedRetentionDays":30,"proposedBatchLimit":500,"accountErasure":"manual-review-only","holdReviewRequired":true,"backupErasureVerified":false,"founderApprovalRef":null,"legalReviewRef":null});
 const g=JSON.parse(read('docs/privacy-retention-governance.json'));
 assert.equal(g.retentionApproved,false);
 assert.equal(g.deletionEnabled,false);
 const governance=read('database/review/admin-advisory-audit-governance.md');
 assert.match(governance,/Do not claim complete erasure from active-row removal/);
 assert.match(governance,/No operator is appointed, no deletion is enabled/);
});

 test('I05-E01 environment readiness does not authorize hosted operation',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-environment-readiness.json'));
 assert.deepEqual(e,{"status":"draft","scope":"local-development-only","acceptedRevision":"7c8cda822a4205d44b4222f486143aa70f1a9226","runId":48975273500,"localEvidence":"passed","hostedCompatibility":"unverified","nonProductionEnvironmentApproved":false,"productionApproved":false,"hostedRecoveryApproved":false,"mdmCertified":false,"requiredReview":["environment ownership and isolation","schema and role contract","session lifecycle compatibility","privacy and recovery policy","founder authorization"]});
 assert.match(record,/48972719589/);
 assert.match(record,/150626998265/);
 assert.match(record,/150626998008/);
 assert.match(record,/150626998367/);
 assert.match(record,/not full-page accessibility certification/);
 assert.match(html,/const adminAdvisoryAuditReleased=false;/);
 });

 test('I05-E02 local environment evidence distinguishes version selectors from hosted compatibility',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-environment-evidence.json'));
 assert.deepEqual(e,{"revision":"5df248205b1c0296a0ef7244f16ea914375a94c5","runId":48975595553,"jobs":{"advisor":150636199240,"postgres":150636198928,"localAuth":150636198521},"local":{"nodeMajor":22,"postgresMajor":16,"supabaseCliSelector":"v2.stable","exactCliVersionRecordedInManifest":false,"scope":"disposable-only"},"hosted":{"status":"unverified","approved":false},"productionApproved":false});
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.match(workflow,/node-version: '22\.23\.5'/);
 assert.match(workflow,/image: postgres:16@sha256:[a-f0-9]{64}/);
 assert.match(workflow,/version: '2\.122\.1'/);
 assert.equal(JSON.parse(read('database/review/admin-advisory-environment-readiness.json')).hostedCompatibility,'unverified');
 });

 test('I05-E03 pins the disposable CLI to its previously accepted resolved version',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-environment-resolved-versions.json'));
 assert.deepEqual(e,{"revision":"efb38f32383cf9ec5ede65e86f2c069eaf033dc7","runId":48979573541,"jobId":150648946066,"component":"supabase-cli","selector":"v2.stable","resolvedVersion":"2.122.1","scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 assert.match(read('.github/workflows/admin-advisor-regression.yml'),/version: '2\.122\.1'/);
 });

 test('I05-E04 pins both local Node jobs to the accepted observed version',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-node-version-evidence.json'));
 assert.deepEqual(e,{"revision":"b2b9b7fea4ad7b07e790bd0c87645650be8864af","runId":48980177377,"jobs":[150650934994,150650934940],"component":"node","previousSelector":"22","resolvedVersion":"22.23.5","scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.equal([...workflow.matchAll(/node-version: '22\.23\.5'/g)].length,3);
 });

 test('I05-E05 pins the standalone PostgreSQL service to the accepted image digest',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-postgres-image-evidence.json'));
 assert.deepEqual(e,{"revision":"2512a620edbed6294dc9301fd39422a2c1ce3033","runId":48981064817,"jobId":150653800232,"component":"standalone-postgres-service","previousSelector":"postgres:16","resolvedDigest":"sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a","scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 assert.ok(read('.github/workflows/admin-advisor-regression.yml').includes('image: postgres:16@'+e.resolvedDigest+'\n'));
 });

 test('I05-E06 verifies installed runtime versions before disposable execution',()=>{
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.equal(workflow.split('run: test "$(node --version)" = v22.23.5').length-1,3);
 assert.equal(workflow.split('run: test "$(supabase --version)" = 2.122.1').length-1,1);
 assert.ok(workflow.indexOf('Verify installed disposable CLI version')<workflow.indexOf('Start disposable loopback-only Auth stack'));
 });

 test('I05-E07 verifies actual standalone PostgreSQL major version before runtime acceptance',()=>{
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.ok(workflow.includes("SHOW server_version_num"));
 assert.ok(workflow.includes('test "$((version / 10000))" -eq 16'));
 assert.ok(workflow.indexOf('Verify standalone PostgreSQL server major version')<workflow.indexOf('Isolated PostgreSQL authorization and privacy acceptance'));
 });

 test('I05-E08 binds standalone PostgreSQL runtime to accepted exact server version',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-postgres-runtime-evidence.json'));
 assert.deepEqual(e,{"revision":"744c906c5059908780e28219695ad01a05c56450","runId":48986363880,"jobId":150670652364,"component":"standalone-postgres-service","serverVersionNum":160016,"serverVersion":"16.16","scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.ok(workflow.includes('test "$version" = '+e.serverVersionNum));
 assert.ok(workflow.indexOf('test "$version" = '+e.serverVersionNum)<workflow.indexOf('Isolated PostgreSQL authorization and privacy acceptance'));
 });

 test('I05-E09 consolidates accepted disposable environment evidence without hosted approval',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-accepted-environment.json'));
 assert.deepEqual(e,{"revision":"1ac9e22852639279704f205b3f3cbd2f3a2f2151","runId":48986996892,"jobs":{"advisor":150672657907,"postgres":150672658161,"localAuth":150672658139},"regressionTests":80,"node":"22.23.5","supabaseCli":"2.122.1","standalonePostgres":{"versionNum":160016,"imageDigest":"sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a"},"scope":"disposable-local-only","integratedPostgresVersion":"unverified","hostedCompatibility":"unverified","productionApproved":false});
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 assert.equal(workflow.split("node-version: '"+e.node+"'").length-1,3);
 assert.ok(workflow.includes("version: '"+e.supabaseCli+"'"));
 assert.ok(workflow.includes('image: postgres:16@'+e.standalonePostgres.imageDigest));
 assert.ok(workflow.includes('test "$version" = '+e.standalonePostgres.versionNum));
 });

 test('I05-E11 enforces separately accepted integrated PostgreSQL runtime version',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-integrated-postgres-evidence.json'));
 assert.deepEqual(e,{"revision":"b3e7a18ea2d06c2aaa8fa1aacbf4545e43ea4f38","runId":48989068592,"jobId":150679158589,"integratedServerVersionNum":170011,"standaloneServerVersionNum":160016,"scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 assert.ok(read('tests/admin-advisory-local-auth.mjs').includes("integratedServerVersion!=='"+e.integratedServerVersionNum+"'"));
 assert.notEqual(e.integratedServerVersionNum,e.standaloneServerVersionNum);
 });

 test('I05-E12 consolidates both accepted database environments without release authorization',()=>{
 const e=JSON.parse(read('database/review/admin-advisory-environment-consolidation.json'));
 assert.deepEqual(e,{"revision":"2cacc9744ea85b68615867f54815a675dd5ff0cb","runId":48989621177,"jobs":{"advisor":150680919337,"postgres":150680919697,"localAuth":150680919638},"regressionTests":82,"scope":"disposable-local-only","node":"22.23.5","supabaseCli":"2.122.1","standalonePostgres":{"versionNum":160016,"imageDigest":"sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a"},"integratedPostgres":{"versionNum":170011,"imageDigestPinned":false},"hostedCompatibility":"unverified","productionApproved":false,"hostedRecoveryApproved":false,"mdmCertified":false});
 const standalone=JSON.parse(read('database/review/admin-advisory-accepted-environment.json'));
 const integrated=JSON.parse(read('database/review/admin-advisory-integrated-postgres-evidence.json'));
 assert.deepEqual(e.standalonePostgres,standalone.standalonePostgres);
 assert.equal(e.integratedPostgres.versionNum,integrated.integratedServerVersionNum);
 assert.equal(e.node,standalone.node);
 assert.equal(e.supabaseCli,standalone.supabaseCli);
 assert.match(read('database/review/admin-advisory-final-acceptance.md'),/I05-E12 — Scoped environment readiness consolidation/);
 });

test('I05-E13 exact integrated version preflight rejects malformed and mismatched versions',async()=>{
 const {requireIntegratedPostgresVersion}=await import('./admin-advisory-environment-preflight.mjs');
 assert.equal(requireIntegratedPostgresVersion('170011'),'170011');
 for(const bad of ['160016','170010','170012','180000','170011\n',' 170011','170011x','',null,170011]){
  assert.throws(()=>requireIntegratedPostgresVersion(bad),/disposable PostgreSQL server version number/);
 }
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.ok(source.indexOf('const preflightVersion=requireIntegratedPostgresVersion(')>0);
 assert.ok(source.indexOf('const preflightVersion=requireIntegratedPostgresVersion(')<source.indexOf('const marker=randomUUID()'));
 assert.match(source,/if\(integratedServerVersion!=='170011'\)/);
});
test('I05-E13 observed image identity is validated but never represented as pinned',async()=>{
 const {normalizeIntegratedImageEvidence}=await import('./admin-advisory-environment-preflight.mjs');
 const id='sha256:'+'a'.repeat(64),digest='example.invalid/postgres@sha256:'+'b'.repeat(64);
 assert.deepEqual(normalizeIntegratedImageEvidence(id,[digest,digest]),{imageId:id,repoDigests:[digest],imageDigestPinned:false});
 assert.deepEqual(normalizeIntegratedImageEvidence(id,null),{imageId:id,repoDigests:[],imageDigestPinned:false});
 assert.throws(()=>normalizeIntegratedImageEvidence('postgres:17',[]));
 assert.throws(()=>normalizeIntegratedImageEvidence(id,['postgres:17']));
 assert.throws(()=>normalizeIntegratedImageEvidence(id,{}));
 assert.throws(()=>normalizeIntegratedImageEvidence(id,[digest+'\n']));
});

test('I05-E14 accepted disposable image evidence rejects image identity drift before fixtures',async()=>{
 const {requireAcceptedIntegratedImage}=await import('./admin-advisory-environment-preflight.mjs');
 const e=JSON.parse(read('database/review/admin-advisory-integrated-image-evidence.json'));
 assert.deepEqual(e,{"revision":"dff840755e8bbc50d47402e4d4c93f84d2c6de00","runId":48995688970,"jobId":150700205961,"regressionTests":85,"serverVersionNum":170011,"imageId":"sha256:c141fd17ac6a76c4323e90b3aee8ff1a23d2e89e547c2b963cfadc309c079cc2","repoDigest":"public.ecr.aws/supabase/postgres@sha256:c141fd17ac6a76c4323e90b3aee8ff1a23d2e89e547c2b963cfadc309c079cc2","imageDigestPinned":false,"scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 assert.deepEqual(requireAcceptedIntegratedImage(e.imageId,[e.repoDigest],e),{imageId:e.imageId,repoDigests:[e.repoDigest],imageDigestPinned:false});
 const different='sha256:'+'d'.repeat(64);
 for(const [id,digests] of [[different,[e.repoDigest]],[e.imageId,[]],[e.imageId,null],[e.imageId,['public.ecr.aws/supabase/postgres@'+different]],[e.imageId,['example.invalid/postgres@'+e.imageId]]]){
  assert.throws(()=>requireAcceptedIntegratedImage(id,digests,e),/Unexpected disposable PostgreSQL image identity/);
 }
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.ok(source.indexOf('const imageEvidence=requireAcceptedIntegratedImage(')>0);
 assert.ok(source.indexOf('const imageEvidence=requireAcceptedIntegratedImage(')<source.indexOf('const marker=randomUUID()'));
 assert.match(source,/OBSERVED integrated disposable PostgreSQL image identity \(not pinned\)/);
});

test('I05-E15 validates accepted image evidence schema, provenance and development-only scope',async()=>{
 const {validateIntegratedImageEvidenceRecord}=await import('./admin-advisory-environment-preflight.mjs');
 const e=JSON.parse(read('database/review/admin-advisory-integrated-image-evidence.json'));
 const verified=validateIntegratedImageEvidenceRecord(e);
 assert.deepEqual(verified,e);
 assert.ok(Object.isFrozen(verified));
 const {jobId,...missing}=e;
 for(const bad of [null,[],missing,{...e,extra:true},{...e,revision:'invalid'},{...e,runId:0},{...e,jobId:'1'},{...e,regressionTests:0},{...e,serverVersionNum:160016},{...e,scope:'hosted'},{...e,hostedCompatibility:'verified'},{...e,productionApproved:true},{...e,imageDigestPinned:true},{...e,imageId:'invalid'},{...e,repoDigest:'example.invalid/postgres@'+e.imageId}]){
  assert.throws(()=>validateIntegratedImageEvidenceRecord(bad),/Invalid disposable/);
 }
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.ok(source.indexOf('const acceptedImage=validateIntegratedImageEvidenceRecord(')>0);
 assert.ok(source.indexOf('const acceptedImage=validateIntegratedImageEvidenceRecord(')<source.indexOf('const imageEvidence=requireAcceptedIntegratedImage('));
});

test('I05-E16 measured standalone version is passed to the integrated mismatch assertion before audit fixtures',async()=>{
 const workflow=read('.github/workflows/admin-advisor-regression.yml');
 const standalone=workflow.split('  advisory-audit-postgres:')[1].split('  advisory-local-auth:')[0];
 const command='node tests/admin-advisory-physical-version-mismatch.mjs "$version"';
 assert.ok(standalone.indexOf("SHOW server_version_num")<standalone.indexOf(command));
 assert.ok(standalone.indexOf('test "$version" = 160016')<standalone.indexOf(command));
 assert.ok(standalone.indexOf(command)>0&&standalone.indexOf(command)<standalone.indexOf('Isolated PostgreSQL authorization and privacy acceptance'));
 assert.match(standalone,/node-version: '22\.23\.5'/);
 const {spawnSync}=await import('node:child_process');
 const path=new URL('./admin-advisory-physical-version-mismatch.mjs',import.meta.url);
 const {fileURLToPath}=await import('node:url');
 const execute=value=>spawnSync(process.execPath,[fileURLToPath(path),value],{encoding:'utf8',timeout:5000});
 const expected=execute('160016');
 assert.equal(expected.status,0);
 assert.match(expected.stdout,/PASS standalone PostgreSQL server version rejected by integrated PostgreSQL version guard: 160016/);
 const unexpected=execute('170011');
 assert.ok(Number.isInteger(unexpected.status)&&unexpected.status!==0&&!unexpected.error&&!unexpected.signal);
});

test('I05-E17 requires accepted integrated environment continuity during recovery and after cleanup',async()=>{
 const {requireIntegratedEnvironmentContinuity}=await import('./admin-advisory-environment-preflight.mjs');
 const accepted=JSON.parse(read('database/review/admin-advisory-integrated-image-evidence.json'));
 const baseline={version:'170011',imageId:accepted.imageId,repoDigests:[accepted.repoDigest]};
 assert.deepEqual(requireIntegratedEnvironmentContinuity(baseline,baseline,accepted),{...baseline,imageDigestPinned:false});
 assert.deepEqual(requireIntegratedEnvironmentContinuity(baseline,{...baseline,repoDigests:[accepted.repoDigest,accepted.repoDigest]},accepted),{...baseline,imageDigestPinned:false});
 for(const current of [null,{...baseline,version:'160016'},{...baseline,imageId:'sha256:'+'d'.repeat(64)},{...baseline,repoDigests:[]},{...baseline,repoDigests:[accepted.repoDigest,'example.invalid/postgres@'+accepted.imageId]}]){
  assert.throws(()=>requireIntegratedEnvironmentContinuity(baseline,current,accepted),/disposable|Disposable/);
 }
 const source=read('tests/admin-advisory-local-auth.mjs');
 const before="verifyEnvironmentContinuity(integratedServerVersion,'before physical archive recovery')";
 const after="verifyEnvironmentContinuity(query('postgres','SHOW server_version_num'),'after exact synthetic cleanup')";
 assert.ok(source.indexOf(before)>0&&source.indexOf(before)<source.indexOf("const archive=dock("));
 assert.ok(source.indexOf(after)>source.indexOf("PASS exact synthetic identities, sessions, roles, access state and advisory rows removed"));
});

test('I05-E18 verifies measured archive tool compatibility before physical backup',async()=>{
 const {requireArchiveToolCompatibility}=await import('./admin-advisory-environment-preflight.mjs');
 const versions={pg_dump:'pg_dump (PostgreSQL) 17.11',pg_restore:'pg_restore (PostgreSQL) 17.11 (Debian 17.11-1)'};
 assert.deepEqual(requireArchiveToolCompatibility('170011',versions),{serverMajor:17,pg_dump:'17.11',pg_restore:'17.11',clientVersionPinned:false});
 for(const bad of [null,{}, {...versions,extra:'x'}, {...versions,pg_dump:'pg_dump (PostgreSQL) 16.16'}, {...versions,pg_restore:'pg_restore (PostgreSQL) 17.10'}, {...versions,pg_dump:'pg_restore (PostgreSQL) 17.11'}, {...versions,pg_dump:versions.pg_dump+'\n'}, {...versions,pg_dump:'17.11'}]){
  assert.throws(()=>requireArchiveToolCompatibility('170011',bad),/disposable|Disposable/);
 }
 assert.throws(()=>requireArchiveToolCompatibility('160016',versions),/Unexpected disposable PostgreSQL server version/);
 const source=read('tests/admin-advisory-local-auth.mjs');
 const check=source.indexOf('const archiveToolEvidence=requireArchiveToolCompatibility(');
 assert.ok(check>0&&check<source.indexOf("const archive=dock("));
 assert.ok(source.includes("dock(['pg_dump','--version'])"));
 assert.ok(source.includes("dock(['pg_restore','--version'])"));
});

test('I05-E19 enforces exact previously observed disposable archive tool versions before backup',async()=>{
 const {requireArchiveToolCompatibility,requireAcceptedArchiveToolEvidence}=await import('./admin-advisory-environment-preflight.mjs');
 const accepted=JSON.parse(read('database/review/admin-advisory-archive-tool-evidence.json'));
 assert.deepEqual(accepted,{"revision":"46658edb78940ea7b16a820399f370ed7de5ca73","runId":48999753939,"jobId":150713391489,"regressionTests":90,"serverVersionNum":170011,"pg_dump":"17.11","pg_restore":"17.11","clientVersionPinned":false,"scope":"disposable-local-only","hostedCompatibility":"unverified","productionApproved":false});
 const observed=version=>requireArchiveToolCompatibility('170011',{pg_dump:'pg_dump (PostgreSQL) '+version,pg_restore:'pg_restore (PostgreSQL) '+version});
 assert.deepEqual(requireAcceptedArchiveToolEvidence(observed('17.11'),accepted),accepted);
 for(const version of ['17.10','17.12'])assert.throws(()=>requireAcceptedArchiveToolEvidence(observed(version),accepted),/Unexpected disposable archive tool version/);
 for(const bad of [null,{...accepted,extra:true},{...accepted,runId:0},{...accepted,pg_dump:'17.10'},{...accepted,serverVersionNum:160016},{...accepted,clientVersionPinned:true},{...accepted,scope:'hosted'},{...accepted,hostedCompatibility:'verified'},{...accepted,productionApproved:true}]){
  assert.throws(()=>requireAcceptedArchiveToolEvidence(observed('17.11'),bad),/Invalid disposable archive evidence/);
 }
 const source=read('tests/admin-advisory-local-auth.mjs');
 const gate=source.indexOf('requireAcceptedArchiveToolEvidence(archiveToolEvidence,acceptedArchive)');
 assert.ok(gate>source.indexOf('const archiveToolEvidence=requireArchiveToolCompatibility(')&&gate<source.indexOf('const archive=dock('));
});

test('I05-E20 validates disposable archive byte integrity and recovery tool continuity',async()=>{
 const {captureDisposableArchiveIntegrity,requireDisposableArchiveIntegrity}=await import('./admin-advisory-environment-preflight.mjs');
 const original=Buffer.from('synthetic archive bytes');
 const baseline=captureDisposableArchiveIntegrity(original);
 assert.ok(Object.isFrozen(baseline));
 assert.equal(baseline.bytes,original.length);
 assert.match(baseline.sha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(requireDisposableArchiveIntegrity(Buffer.from(original),baseline),baseline);
 const changed=Buffer.from(original);changed[0]^=1;
 for(const value of [changed,original.subarray(1),Buffer.concat([original,Buffer.from('x')])])assert.throws(()=>requireDisposableArchiveIntegrity(value,baseline),/Disposable archive bytes changed/);
 for(const invalid of [null,'bytes',Buffer.alloc(0),Buffer.alloc(4*1024*1024)])assert.throws(()=>captureDisposableArchiveIntegrity(invalid),/Invalid disposable archive bytes/);
 assert.throws(()=>requireDisposableArchiveIntegrity(original,{bytes:original.length,sha256:'invalid'}),/Invalid disposable archive integrity baseline/);
 const source=read('tests/admin-advisory-local-auth.mjs');
 const before="verifyArchiveIntegrityAndTools('after malformed archive rejection, before valid restore')";
 const after="verifyArchiveIntegrityAndTools('after valid restore')";
 const cleanup="verifyArchiveIntegrityAndTools('after exact synthetic cleanup')";
 assert.ok(source.indexOf(before)>source.indexOf('PASS malformed advisory archive rejected'));
 assert.ok(source.indexOf(before)<source.indexOf(' dock(restoreArgs,archive);'));
 assert.ok(source.indexOf(after)>source.indexOf(' dock(restoreArgs,archive);'));
 assert.ok(source.indexOf(cleanup)>source.indexOf('PASS exact synthetic identities, sessions, roles, access state and advisory rows removed'));
});

test('I05-E21 compares disposable source schema and FORCE RLS continuity at recovery checkpoints',async()=>{
 const {requireDisposableRecoverySchemaContinuity}=await import('./admin-advisory-environment-preflight.mjs');
 const baseline={rls:true,forceRls:true,owner:'postgres',acl:[],constraints:['PRIMARY KEY (id)'],indexes:['synthetic index']};
 assert.doesNotThrow(()=>requireDisposableRecoverySchemaContinuity(baseline,structuredClone(baseline)));
 for(const changed of [{...baseline,rls:false},{...baseline,forceRls:false},{...baseline,owner:'other'},{...baseline,acl:[['synthetic']]},{...baseline,constraints:[]},{...baseline,indexes:[]}])assert.throws(()=>requireDisposableRecoverySchemaContinuity(baseline,changed),/Disposable recovery schema changed/);
 const {forceRls,...missing}=baseline;
 for(const invalid of [null,missing,{...baseline,forceRls:'true'},{...baseline,extra:true},{...baseline,indexes:null}])assert.throws(()=>requireDisposableRecoverySchemaContinuity(baseline,invalid),/Invalid disposable recovery schema observation/);
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.ok(source.includes("'forceRls',c.relforcerowsecurity"));
 const checkpoints=["verifySourceSchemaContinuity('before backup')","verifySourceSchemaContinuity('after malformed archive rejection')","verifySourceSchemaContinuity('after valid restore')","verifySourceSchemaContinuity('after exact synthetic cleanup')"];
 assert.ok(checkpoints.every(checkpoint=>source.indexOf(checkpoint)>0));
 assert.ok(source.indexOf(checkpoints[0])<source.indexOf('const archive=dock('));
 assert.ok(source.indexOf(checkpoints[1])>source.indexOf('const rejected=spawnSync(')&&source.indexOf(checkpoints[1])<source.indexOf(' dock(restoreArgs,archive);'));
 assert.ok(source.indexOf(checkpoints[2])>source.indexOf(' dock(restoreArgs,archive);'));
 assert.ok(source.indexOf(checkpoints[3])>source.indexOf('PASS exact synthetic identities, sessions, roles, access state and advisory rows removed'));
});

test('I05-E22 compares physical source and restored column metadata without changing the schema',async()=>{
 const {requireDisposableRecoveryColumnContinuity}=await import('./admin-advisory-environment-preflight.mjs');
 const first={position:1,name:'synthetic_id',type:'uuid',notNull:true,identity:'',generated:'',defaultExpression:null};
 const second={position:2,name:'synthetic_note',type:'text',notNull:false,identity:'',generated:'',defaultExpression:"'fixture'::text"};
 const baseline=[first,second];
 assert.doesNotThrow(()=>requireDisposableRecoveryColumnContinuity(baseline,structuredClone(baseline)));
 for(const changed of [{...first,name:'other'},{...first,type:'text'},{...first,notNull:false},{...first,identity:'a'},{...first,generated:'s'},{...first,defaultExpression:'gen_random_uuid()'}])assert.throws(()=>requireDisposableRecoveryColumnContinuity(baseline,[changed,second]),/Disposable recovery column metadata changed/);
 assert.throws(()=>requireDisposableRecoveryColumnContinuity(baseline,[first]),/Disposable recovery column metadata changed/);
 for(const invalid of [null,[],[second,first],[first,{...second,name:first.name}],[{...first,extra:true}],[{...first,notNull:'true'}],[{...first,defaultExpression:3}]])assert.throws(()=>requireDisposableRecoveryColumnContinuity(baseline,invalid),/Invalid disposable recovery column observation/);
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.ok(source.includes('from pg_attribute a left join pg_attrdef d'));
 assert.ok(source.includes('pg_get_expr(d.adbin,d.adrelid)'));
 assert.ok(source.indexOf("const originalColumnObservation=JSON.parse(columns('postgres'))")<source.indexOf('const archive=dock('));
 assert.ok(source.includes("requireDisposableRecoveryColumnContinuity(originalColumnObservation,JSON.parse(columns('postgres')))"));
 assert.ok(source.indexOf('requireDisposableRecoveryColumnContinuity(originalColumnObservation,JSON.parse(columns(recoveryDb)))')>source.indexOf(' dock(restoreArgs,archive);'));
});

test('I05-E23 clears explicitly owned disposable archive buffers on success and failure',async()=>{
 const {clearDisposableArchiveBuffer}=await import('./admin-advisory-environment-preflight.mjs');
 const original=Buffer.from('synthetic archive bytes');
 const alias=original.subarray(1,4);
 const copy=Buffer.from(original);
 clearDisposableArchiveBuffer(copy);
 assert.ok(copy.every(byte=>byte===0));
 assert.equal(original.toString(),'synthetic archive bytes');
 clearDisposableArchiveBuffer(original);
 assert.ok(original.every(byte=>byte===0)&&alias.every(byte=>byte===0));
 assert.doesNotThrow(()=>clearDisposableArchiveBuffer(original));
 assert.doesNotThrow(()=>clearDisposableArchiveBuffer(Buffer.alloc(0)));
 for(const invalid of [null,'bytes',new Uint8Array(2)])assert.throws(()=>clearDisposableArchiveBuffer(invalid),/Invalid disposable archive buffer/);
 const failure=Buffer.from('fixture');
 assert.throws(()=>{try{throw new Error('synthetic failure');}finally{clearDisposableArchiveBuffer(failure);}},/synthetic failure/);
 assert.ok(failure.every(byte=>byte===0));
 const source=read('tests/admin-advisory-local-auth.mjs');
 assert.match(source,/finally\s*\{\s*clearDisposableArchiveBuffer\(invalid\);\s*\}/);
 assert.match(source,/finally\s*\{\s*clearDisposableArchiveBuffer\(archive\);\s*\}/);
 assert.ok(source.indexOf('clearDisposableArchiveBuffer(invalid)')<source.indexOf("verifyArchiveIntegrityAndTools('after malformed archive rejection, before valid restore')"));
 assert.ok(source.indexOf('clearDisposableArchiveBuffer(archive)')>source.indexOf("verifySourceSchemaContinuity('after exact synthetic cleanup')"));
});

test('I05-E24 consolidates accepted disposable local evidence without conferring release authority',async()=>{
 const {validateDisposableLocalReadinessEvidence}=await import('./admin-advisory-environment-preflight.mjs');
 const evidence=JSON.parse(read('database/review/admin-advisory-local-readiness-evidence.json'));
 assert.deepEqual(evidence,{"revision":"d1bacfa513e680d14885271fd1e3619cedc2e120","runId":49012603372,"jobs":{"advisor":150755208003,"postgres":150755208228,"localAuth":150755208299},"regressionTests":95,"scope":"disposable-local-only","environment":{"node":"22.23.5","supabaseCli":"2.122.1","standaloneServerVersionNum":160016,"integratedServerVersionNum":170011,"integratedImageDigestPinned":false,"pg_dump":"17.11","pg_restore":"17.11","clientVersionPinned":false},"checks":{"physicalRestore":true,"archiveIntegrity":true,"sourceSchemaContinuity":true,"sourceColumnContinuity":true,"restoredColumnEquivalence":true,"ownedArchiveBuffersCleared":true,"exceptionalCleanupRegression":true,"localAuthPrivacy":true,"exactSyntheticCleanup":true,"disposableStackRemoved":true},"releaseGates":{"hostedCompatibility":"unverified","hostedRecoveryApproved":false,"retentionApproved":false,"backupErasureVerified":false,"mdmCertified":false,"productionApproved":false}});
 const validated=validateDisposableLocalReadinessEvidence(evidence);
 assert.deepEqual(validated,evidence);
 assert.ok([validated,validated.jobs,validated.environment,validated.checks,validated.releaseGates].every(Object.isFrozen));
 for(const bad of [null,{...evidence,scope:'production'},{...evidence,runId:0},{...evidence,regressionTests:0},{...evidence,jobs:{...evidence.jobs,localAuth:evidence.jobs.advisor}},{...evidence,environment:{...evidence.environment,integratedImageDigestPinned:true}},{...evidence,checks:{...evidence.checks,physicalRestore:false}},{...evidence,checks:{...evidence.checks,extra:true}}]){
  assert.throws(()=>validateDisposableLocalReadinessEvidence(bad),/disposable local readiness/);
 }
 for(const gate of Object.keys(evidence.releaseGates)){
  const value=gate==='hostedCompatibility'?'verified':true;
  assert.throws(()=>validateDisposableLocalReadinessEvidence({...evidence,releaseGates:{...evidence.releaseGates,[gate]:value}}),/Invalid disposable local readiness release gates/);
 }
 assert.match(html,/const adminAdvisoryAuditReleased=false;/);
 assert.match(sql,/\nrollback;\s*$/);
});

 test('I05-FINAL-R02-F01 records scoped E24 closure without release authority',()=>{
 const record=read('database/review/admin-advisory-final-acceptance.md').split('## ADM-R06-I05-FINAL-R02-F01 — Scoped local closure')[1];
 assert.ok(record);
 const evidence=JSON.parse(record.split('\x60\x60\x60json\n')[1].split('\x60\x60\x60')[0]);
 assert.deepEqual(evidence,{"revision":"38630cc3c224f0846d276720d9ba513c2f27818d","runId":49014017003,"jobs":{"advisor":150759754446,"postgres":150759754461,"localAuth":150759754424},"regressionTests":96,"scope":"disposable-local-only","mdmCertification":"unverified","productionApproved":false,"hostedRecoveryApproved":false,"retentionApproved":false});
 assert.match(record,/Authoritative MDM certification remains unverified/);
 assert.match(record,/No production activation is authorized/);
 assert.match(record,/requires its own exact-revision CI/);
 assert.equal(JSON.parse(read('database/review/admin-advisory-local-readiness-evidence.json')).regressionTests,95);
 });
