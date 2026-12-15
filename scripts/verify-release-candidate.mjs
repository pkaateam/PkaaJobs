// Read-only technical release evidence. Never deploys or approves production.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const repo='pkaateam/PkaaJobs',branch='develop/build-006-authentication';
const specs=[
 ['auth-verification.yml','Authentication verification',{
 'auth-static':["Static authentication checks","Authentication behavior checks","Offline browser smoke checks","Vacancy submission retry identity checks","Account access orchestration prototype checks","Account access release barrier","Administrator and Storage HTTP harness self-tests","Sponsorship reporting foundation checks","Employer service catalog checks","Payment reconciliation checks","Application messaging review presentation checks","Application thread retrieval review checks","Application message submission review checks","Verified communication transaction review checks","Application messaging client review checks","Application messaging dashboard controller checks","Application messaging workspace review checks","Shared notification inbox acceptance","Application inbox and read marking review checks","Application inbox client and view review checks","Application safety and reporting review checks","Administrator communication moderation review checks","Administrator communication moderation dashboard checks","Financial review audit checks","Integrated business review checks","Financial review persistence checks","Employer service persistence checks","Founder price storage checks","Service review directory checks","Financial audit directory checks","Business directory HTTP checks","Business admin client checks","Business admin controller checks","Business admin view checks","Telegram bot proposal fixture checks","Founder Telegram bot security acceptance","Founder GitHub summary acceptance","Telegram role-scoped intent acceptance","Telegram AI orchestration boundary acceptance","Telegram account authorization regression acceptance","Telegram canonical operation digest regression","Telegram account association acceptance","Telegram notification dispatch acceptance","Dual Telegram bot composition acceptance","Telegram Mini App synthetic identity checks","Telegram public vacancy reader synthetic HTTP checks","Business client and router integration checks","Telegram Mini App offline preview checks","Local multilingual search intent checks","Verified employer transaction checks","Verified candidate consent transaction checks","Integrated employer service checks","Restricted preview deployment package checks","Employer service HTTP checks","Candidate cloud alert preference client acceptance","Candidate cloud alert workspace acceptance","Exact release candidate evidence self-test","Protected employer catalog API checks","Employer subscription readiness checks","Founder subscription review decision checks","Service entitlement readiness checks","Founder entitlement transaction checks","Founder entitlement audit directory checks","Founder subscription review directory checks","Founder subscription review API checks","Founder subscription review client checks","Founder subscription dashboard checks","Employer subscription readiness HTTP checks","Hosted preview asset verification self-test","Employer service client checks","Employer service view checks","Employer service history checks","Employer service history HTTP checks","Owner-scoped profile export proposal checks","Hosted boundary monitoring self-test","Employer service cancellation checks","Privacy request intake proposal checks","Offline account erasure dependency inventory","Employer service cancellation HTTP checks","Owner-scoped privacy request status checks","Privacy administrator review transaction checks","Administrator cancellation directory checks","Privacy administrator directory checks","Privacy administrator HTTP checks","Private price revision directory checks","Privacy administrator dashboard checks","Founder pricing API checks","Founder pricing client checks","Founder pricing dashboard checks","Founder publication decision checks","Founder publication directory checks","User privacy client checks","Founder publication API checks","User privacy center interface checks","Founder publication client checks","Founder publication dashboard checks","User privacy persistence checks","Integrated privacy routing checks","Composed privacy workflow checks","Privacy retention governance checks","Founder retention dashboard checks","Founder retention API integration checks","Founder governance overview checks","Shared notification interface acceptance","Communication router integration checks","Communication participant safety controls checks","Communication participant database adapter checks","Communication moderation database adapter checks","Integrated communication runtime contract checks","Communication main website mount checks","Communication participant inbox dashboard checks","Shared notification dashboard acceptance","Shared notification main application acceptance","Sponsorship period analytics client checks","Sponsorship period analytics dashboard checks","Business quotation pipeline analytics checks","Executive business performance client checks","Executive financial consolidation checks","Executive financial dashboard checks","Executive financial backend integration checks","Executive intelligence evidence checks","Founder entitlement browser client checks","Founder entitlement dashboard checks","Employer entitlement review privacy and ownership checks","Employer entitlement HTTP security checks","Founder entitlement history HTTP checks","Cambodia quotation trend checks","Executive business performance dashboard checks","Founder executive alert preparation checks","Founder notification receipt history acceptance","Founder notification historical analytics checks","Founder notification analytics browser checks","Founder notification analytics dashboard checks","Founder security incident intelligence acceptance","Service lifecycle review and expiration checks","Founder notification history browser client checks","Founder notification history dashboard checks"],
 'account-access-isolated-db':['Synthetic PostgreSQL account access acceptance','Concurrent administrator database acceptance'],
 'foundation-schema-isolated-db':['Compile recovered Foundation schema in disposable PostgreSQL','Communication multi-connection security acceptance','Private business administration proposal checks','Private vacancy import review schema checks','Private privacy review proposal checks','Smart Job Alerts owner-scoped database acceptance']}],
 ['exact-layout-acceptance.yml','Exact layout acceptance',{layout:['Exact guest CSS viewport and accessibility checks','Offline Telegram Mini App Chromium acceptance','Offline communication Chromium acceptance','Offline founder retention Chromium acceptance','Offline executive financial Chromium acceptance']}],
 ['local-acceptance-runtime.yml','Isolated Supabase runtime smoke',{runtime:['Fail early on runtime harness syntax errors','Start fresh loopback-only stack','Compile Foundation review candidate against real local provider','Verify Telegram database proposal in rolled-back local transaction','Verify restricted Telegram capability execution and forced RLS','Verify competing Telegram database transactions','Verify real local schema fingerprints','Verify RLS inventory and create disposable acceptance marker','Resolve local runtime credentials without exposing them','Verify real browser reconciliation multi-tab locking','Run real synthetic account and browser acceptance','Exercise disposable database backup and restore','Stop disposable stack']}]
];
// Check the repository's existing block-style workflow convention, not general YAML.
// Named workflow checks must be explicitly classified; summary steps are informational.
const informational={
 'auth-verification.yml':{'auth-static':['Verification summary']},
 'exact-layout-acceptance.yml':{layout:['Scope summary']},
 'local-acceptance-runtime.yml':{runtime:['Scope summary']}
};
// Deliberately enforce the repository's reviewed block-YAML convention.
// Not a general YAML parser or a substitute for inspecting action source.
function checkWorkflowCredentialBoundary(file,source,expectedCheckouts){
 const lines=source.split(/\r?\n/);
 const permissions=lines.map((line,i)=>/^\s*(?:-\s+)?permissions\s*:/.test(line)?i:-1).filter(i=>i>=0);
 assert.ok(permissions.length===1&&lines[permissions[0]]==='permissions:'&&lines[permissions[0]+1]==='  contents: read'&& !/^\s+[^#\s]/.test(lines[permissions[0]+2]||''),'Read-only workflow permissions required: '+file);
 const checkouts=lines.map((line,i)=>/^\s*-\s+uses:\s*actions\/checkout@/.test(line)?i:-1).filter(i=>i>=0);
 assert.equal(checkouts.length,expectedCheckouts,'Unexpected checkout count: '+file);
 for(const i of checkouts)assert.ok(lines[i]==='      - uses: actions/checkout@v4'&&lines[i+1]==='        with:'&&lines[i+2]==='          persist-credentials: false'&&!/^\s{10,}[^#\s]/.test(lines[i+3]||''),'Nonpersisted checkout credentials required: '+file);
}
function checkInventory(file,required,source){
 checkWorkflowCredentialBoundary(file,source,Object.keys(required).length);
 const lines=source.split(/\r?\n/),start=lines.indexOf('jobs:');
 assert.ok(start>=0,'Missing workflow jobs: '+file);
 // Mandatory release evidence must never depend on a job or step whose failure
 // is tolerated. This repository uses block-style YAML; reject any such key.
 assert.ok(!lines.slice(start+1).some(line=>/^\s+(?:-\s+)?continue-on-error\s*:/.test(line)),'Failure tolerance forbidden in release workflow: '+file);
 const jobs=new Map();let job=null;
 for(const line of lines.slice(start+1)){
  if(/^[^\s#]/.test(line))break;
  const id=line.match(/^  ([a-z][\w-]*):\s*$/);
  if(id){job=id[1];assert.ok(!jobs.has(job),'Duplicate workflow job: '+job);jobs.set(job,[]);continue;}
  const step=line.match(/^      - name: (.+)$/);
  if(step){assert.ok(job,'Named step outside job');jobs.get(job).push(step[1].trim());}
 }
 assert.deepEqual([...jobs.keys()].sort(),Object.keys(required).sort(),'Workflow job inventory changed: '+file);
 for(const [job,names] of jobs){
  const expected=[...required[job],...(informational[file]?.[job]||[])];
  assert.equal(new Set(expected).size,expected.length,'Duplicate required step: '+job);
  assert.deepEqual([...names].sort(),expected.sort(),'Workflow step inventory changed: '+file+'/'+job);
 }
}
const positive=n=>Number.isSafeInteger(n)&&n>0;
const passed=x=>x?.status==='completed'&&x.conclusion==='success';
function complete(payload,key){
 const rows=payload?.[key];
 if(!Array.isArray(rows)||rows.length!==payload.total_count||!rows.length)throw Error('Missing or incomplete '+key);
 return rows;
}
async function verify(sha,get){
 if(!/^[0-9a-f]{40}$/.test(sha))throw Error('Full lowercase SHA required');
 const head=async()=>{const r=await get('/git/ref/heads/'+branch);if(r?.ref!=='refs/heads/'+branch||r.object?.sha!==sha)throw Error('Candidate is not current development head');};
 await head();
 const evidence=[],jobIds=new Set();
 for(const [file,name,required] of specs){
  const query=new URLSearchParams({head_sha:sha,branch,event:'push',per_page:'100'});
  const runs=complete(await get('/actions/workflows/'+file+'/runs?'+query),'workflow_runs');
  const seen=new Set();
  for(const r of runs){
   if(!positive(r.id)||seen.has(r.id)||!positive(r.run_number)||!positive(r.run_attempt)||r.head_sha!==sha||r.head_branch!==branch||r.event!=='push'||r.name!==name||r.path!=='.github/workflows/'+file)throw Error('Unexpected run identity: '+file);
   seen.add(r.id);
  }
  runs.sort((a,b)=>b.run_number-a.run_number);
  const run=runs[0];
  if(!passed(run)||runs[1]?.run_number===run.run_number)throw Error('Latest exact run not verified: '+file);
  const jobs=complete(await get('/actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100'),'jobs');
  if(jobs.length!==Object.keys(required).length)throw Error('Unexpected job count: '+file);
  const names=new Set();
  for(const job of jobs){
   if(!Object.hasOwn(required,job.name)||names.has(job.name)||job.run_id!==run.id||job.run_attempt!==run.run_attempt||job.head_sha!==sha||!passed(job)||!Array.isArray(job.steps))throw Error('Unverified job: '+file);
   if(!positive(job.id)||jobIds.has(job.id))throw Error('Invalid or duplicate job ID: '+file);
   jobIds.add(job.id);
   names.add(job.name);
   // Every reported step must have a valid name, including platform-generated steps.
   const requiredNames=new Set(required[job.name]);
   if(job.steps.some(s=>typeof s?.name!=='string'||!s.name.trim()))throw Error('Invalid step identity: '+file);
   const numbers=new Set();
   for(const step of job.steps){
    if(!positive(step.number)||numbers.has(step.number))throw Error('Invalid or duplicate step number: '+file);
    numbers.add(step.number);
    if(!requiredNames.has(step.name)&&(!passed(step)&&!(step.status==='completed'&&step.conclusion==='skipped')))throw Error('Unsuccessful auxiliary step: '+step.name);
   }
   for(const step of requiredNames){
    const matches=job.steps.filter(s=>s.name===step);
    if(matches.length!==1||!passed(matches[0]))throw Error('Required step not successful: '+step);
   }
  }
  // A rerun may start while evidence is being collected. Recheck the selected run.
  const refreshed=await get('/actions/runs/'+run.id);
  if(refreshed?.id!==run.id||refreshed.run_attempt!==run.run_attempt||refreshed.run_number!==run.run_number||refreshed.name!==name||refreshed.path!=='.github/workflows/'+file||refreshed.head_sha!==sha||refreshed.head_branch!==branch||refreshed.event!=='push'||!passed(refreshed))throw Error('Run changed during verification: '+file);
  evidence.push({workflow:name,runId:run.id,runNumber:run.run_number,attempt:run.run_attempt,jobs:[...names].sort()});
 }
 // Re-query all workflow selections after the slow job checks, including earlier
 // workflows whose runs may have been superseded while later jobs were inspected.
 for (const [i,[file,name]] of specs.entries()) {
  const query=new URLSearchParams({head_sha:sha,branch,event:'push',per_page:'100'});
  const runs=complete(await get('/actions/workflows/'+file+'/runs?'+query),'workflow_runs');
  const ids=new Set();
  for(const r of runs){
   if(!positive(r.id)||ids.has(r.id)||!positive(r.run_number)||!positive(r.run_attempt)||r.head_sha!==sha||r.head_branch!==branch||r.event!=='push'||r.name!==name||r.path!=='.github/workflows/'+file)throw Error('Unexpected final run identity: '+file);
   ids.add(r.id);
  }
  runs.sort((a,b)=>b.run_number-a.run_number);
  const latest=runs[0],selected=evidence[i];
  if(!passed(latest)||runs[1]?.run_number===latest.run_number||latest.id!==selected.runId||latest.run_number!==selected.runNumber||latest.run_attempt!==selected.attempt)throw Error('Workflow selection changed during verification: '+file);
 }
 await head();
 return {revision:sha,branch,technicalCI:'passed',productionApproved:false,workflows:evidence,limitations:'Hosted security, privacy, finance, MDM, production recovery and founder approval remain separate gates.'};
}
async function selfTest(){
 const preflight='local-acceptance-preflight.yml';
 const preflightSource=readFileSync(new URL('../.github/workflows/'+preflight,import.meta.url),'utf8');
 checkWorkflowCredentialBoundary(preflight,preflightSource,1);
 for(const [file,,required] of specs){
  const source=readFileSync(new URL('../.github/workflows/'+file,import.meta.url),'utf8');
  checkInventory(file,required,source);
  assert.throws(()=>checkInventory(file,required,source.replace('  contents: read','  contents: write')),/Read-only workflow permissions/);
  assert.throws(()=>checkInventory(file,required,source.replace('  contents: read','  contents: read\n  actions: write')),/Read-only workflow permissions/);
  assert.throws(()=>checkInventory(file,required,source.replace('          persist-credentials: false','          persist-credentials: true')),/Nonpersisted checkout credentials/);
  assert.throws(()=>checkInventory(file,required,source.replace('          persist-credentials: false','          persist-credentials: false\n          token: unsafe-fixture')),/Nonpersisted checkout credentials/);
  assert.throws(()=>checkInventory(file,required,source.replace('      - uses: actions/checkout@v4','      - uses: actions/checkout@v3')),/Nonpersisted checkout credentials/);
  const first=Object.values(required)[0][0],line='      - name: '+first;
  assert.throws(()=>checkInventory(file,required,source.replace(line,line+'\n      - name: Unclassified future test')),/inventory changed/);
  assert.throws(()=>checkInventory(file,required,source.replace(line,line+'\n'+line)),/inventory changed/);
  assert.throws(()=>checkInventory(file,required,source.replace(line,'      - name: Renamed test')),/inventory changed/);
  assert.throws(()=>checkInventory(file,required,source.replace(line,line+'\n        continue-on-error: true')),/Failure tolerance forbidden/);
  const firstJob=Object.keys(required)[0];
  assert.throws(()=>checkInventory(file,required,source.replace('  '+firstJob+':','  '+firstJob+':\n    continue-on-error: true')),/Failure tolerance forbidden/);
 }
 const sha='a'.repeat(40),ok={status:'completed',conclusion:'success'};
 let mode='success',heads=0,skipStep=null;const selections=new Map();
 const get=async path=>{
  if(path.startsWith('/git/ref/'))return {ref:'refs/heads/'+branch,object:{sha:mode==='moved'&&++heads>1?'b'.repeat(40):sha}};
  if(path.includes('/workflows/')){
   const i=specs.findIndex(s=>path.includes('/'+s[0]+'/')),[file,name]=specs[i];
   const run={...ok,id:i+1,run_number:2,run_attempt:1,head_sha:mode==='wrong-sha'?'b'.repeat(40):sha,head_branch:branch,event:'push',name,path:'.github/workflows/'+file};
   const count=(selections.get(file)||0)+1;selections.set(file,count);
   if(i===0&&count>1&&mode==='late-renumbered')return {total_count:1,workflow_runs:[{...run,run_number:3}]};
   if(i===0&&count>1&&mode==='late-rerun')return {total_count:1,workflow_runs:[{...run,run_attempt:2}]};
   if(i===0&&count>1&&mode==='late-new-run')return {total_count:2,workflow_runs:[{...run,id:99,run_number:3},run]};
   if(mode==='cancelled')return {total_count:2,workflow_runs:[{...run,conclusion:'cancelled'},{...run,id:100,run_number:1}]};
   return {total_count:mode==='truncated'?2:1,workflow_runs:[run]};
  }
  if(/^\/actions\/runs\/\d+$/.test(path)){
   const id=Number(path.split('/').at(-1));
   const [file,name]=specs[id-1];
   return {...ok,id,run_number:mode==='refresh-renumbered'?3:2,name:mode==='refresh-wrong-name'?'Other workflow':name,path:mode==='refresh-wrong-path'?'.github/workflows/other.yml':'.github/workflows/'+file,run_attempt:mode==='rerun'?2:1,head_sha:sha,head_branch:branch,event:'push'};
  }
  const i=Number(path.match(/runs\/(\d+)\//)[1])-1;
  const jobs=Object.entries(specs[i][2]).map(([name,steps],jobIndex)=>({...ok,id:(i+1)*100+jobIndex+1,name,run_id:i+1,run_attempt:mode==='wrong-attempt'?2:1,head_sha:sha,steps:steps.map((name,j)=>({...ok,name,number:j+1,conclusion:name===skipStep||(mode==='skipped'&&j===0)||(mode==='mini-app-skipped'&&name==='Offline Telegram Mini App Chromium acceptance')||(mode==='telegram-skipped'&&name==='Telegram bot proposal fixture checks')||(mode==='privacy-skipped'&&name==='Composed privacy workflow checks')||(mode==='quota-skipped'&&name==='Private privacy review proposal checks')||(mode==='founder-skipped'&&name==='Founder publication dashboard checks')||(mode==='entitlement-audit-skipped'&&name==='Founder entitlement audit directory checks')||(mode==='credentials-skipped'&&name==='Resolve local runtime credentials without exposing them')?'skipped':'success'}))}));
  return {total_count:jobs.length,jobs};
 };
 // Malformed step entries must fail closed even when all required checks pass.
 const malformed=async path=>{
  const payload=await get(path);
  if(Array.isArray(payload.jobs))payload.jobs[0].steps.push({status:'completed',conclusion:'success',name:''});
  return payload;
 };
 await assert.rejects(()=>verify(sha,malformed),/Invalid step identity/);
 for(const [label,mutate,pattern] of [
  ['missing job ID',jobs=>{delete jobs[0].id;},/Invalid or duplicate job ID/],
  ['duplicate job ID',jobs=>{if(jobs.length>1)jobs[1].id=jobs[0].id;},/Invalid or duplicate job ID/],
  ['missing step number',jobs=>{delete jobs[0].steps[0].number;},/Invalid or duplicate step number/],
  ['duplicate step number',jobs=>{jobs[0].steps[1].number=jobs[0].steps[0].number;},/Invalid or duplicate step number/],
  ['failed auxiliary cleanup',jobs=>{jobs[0].steps.push({name:'Post cleanup',number:999,status:'completed',conclusion:'failure'});},/Unsuccessful auxiliary step/]
 ]){
  selections.clear();
  await assert.rejects(()=>verify(sha,async path=>{const payload=await get(path);if(Array.isArray(payload.jobs))mutate(payload.jobs);return payload;}),pattern,label);
 }
 selections.clear();
 const result=await verify(sha,get);assert.equal(result.workflows.length,3);assert.equal(result.productionApproved,false);
 for(const failure of ['wrong-sha','cancelled','truncated','wrong-attempt','skipped','moved','rerun','mini-app-skipped','telegram-skipped','privacy-skipped','quota-skipped','founder-skipped','entitlement-audit-skipped','credentials-skipped','refresh-renumbered','refresh-wrong-name','refresh-wrong-path','late-renumbered','late-rerun','late-new-run']){mode=failure;heads=0;selections.clear();await assert.rejects(()=>verify(sha,get));}
 // Every newly required check must fail closed when skipped, even if the job reports success.
 mode='success';
 for(const name of specs.flatMap(([, ,jobs])=>Object.values(jobs).flat())){skipStep=name;heads=0;selections.clear();await assert.rejects(()=>verify(sha,get),/Required step not successful/);}
 skipStep=null;
 await assert.rejects(()=>verify('main',get));
 console.log('PASS exact revision, latest run, job and step verification, attempt identity and branch movement rejection');
}
if(process.argv[2]==='--self-test'&&process.argv.length===3)await selfTest();
else if(process.argv[2]==='--check'&&process.argv.length===4){
 const token=process.env.GH_TOKEN||process.env.GITHUB_TOKEN;
 const get=async path=>{
  const res=await fetch('https://api.github.com/repos/'+repo+path,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('Evidence request failed (HTTP '+res.status+')');
  return res.json();
 };
 try{console.log(JSON.stringify(await verify(process.argv[3],get),null,2));}catch(e){console.error('Technical candidate verification did not pass: '+e.message);process.exitCode=1;}
}else throw Error('Usage: node scripts/verify-release-candidate.mjs --self-test | --check <full-commit-sha>');
