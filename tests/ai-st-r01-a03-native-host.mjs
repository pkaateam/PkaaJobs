// A03 CI-only native host adapter acceptance using the accepted CAN-R07 review SQL.
// No production release flag, application source, hosted service or migration is changed.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildCrossModuleFixture} from './ai-cross-module-auth-runner.mjs';
const root=new URL('../',import.meta.url);
const accepted='403983ab0e7defa67589ebfd1825f884ab4cae26',can='99ea332650d89ef05599be8d2aaa50d5cabb5ebe';
const read=p=>readFileSync(new URL(p,root),'utf8');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
const pinned=p=>{const source=read(p);assert.equal(source,git('show',accepted+':'+p));return source;};
const once=(source,anchor,replacement)=>{assert.equal(source.split(anchor).length,2,'Unexpected accepted fixture anchor');return source.replace(anchor,()=>replacement);};
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
assert.equal(process.env.PK_AI_CROSS_MODULE_OPT_IN,'disposable-cross-module-only');
const [statusPath,container]=process.argv.slice(2);
assert.ok(statusPath);assert.match(container,/^[a-f0-9]{12}$/);
for(const {path,blob} of [
  {
    "path": "database/review/smart-job-alerts.sql",
    "blob": "73523a426e0b9fdd22fd1133cdd75f014d73875e"
  },
  {
    "path": "database/review/smart-job-alerts-lifecycle.sql",
    "blob": "5b59650376c469376d76ccd249259107246000ec"
  }
]){
 const source=Buffer.from(git('show',can+':'+path));
 assert.equal(createHash('sha1').update('blob '+source.length+'\0').update(source).digest('hex'),blob);
}
let browser=pinned('tests/ai-cross-module-native-browser.mjs');
for(const [anchor,replacement] of [
  [
    "'ai-employer-preparation.mjs']",
    "'ai-employer-preparation.mjs','candidate-alert-workspace.mjs','candidate-alert-cloud-client.mjs']"
  ],
  [
    " const bridge=",
    " page=once(page,'const candidateCloudAlertsReleased=false;',\"const candidateCloudAlertsReleased=location.protocol==='http:'&&location.hostname==='127.0.0.1';\");\n const bridge="
  ],
  [
    "PASS native same-browser cross-module switching, separate consent, real candidate/employer refresh, role isolation, privacy and logout",
    "PASS native host adapter, persisted alert creation and duplicate prevention, three locales, actual refresh and account boundaries"
  ],
  [
    "stage='candidate switching';await switchPair();denied();",
    "stage='candidate switching';await switchPair();denied();\\n await until(()=>el('candidateCloudAlertRoot'));\\n const alertRoot=el('candidateCloudAlertRoot'),dashboard=el('candidateDashboard');\\n check(dashboard.contains(alertRoot));\\n const openAlerts=async()=>{if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;dashboard.open=true;await until(()=>!alertRoot.hidden&&alertRoot.querySelector('button'));};\\n const reloadAlerts=async()=>{alertRoot.querySelector('button').click();await until(()=>alertRoot.querySelector('input'));};\\n const clickAlert=label=>{const control=[...alertRoot.querySelectorAll('button')].find(b=>b.textContent===label);check(control&&!control.disabled);control.click();};\\n const createAlert=async keyword=>{const field=alertRoot.querySelector('input');check(field);field.value=keyword;clickAlert('Create paused alert');clickAlert('Confirm change');await until(()=>!alertRoot.querySelector('input')&&alertRoot.querySelector('button')&&!alertRoot.querySelector('button').disabled);await reloadAlerts();};\\n const phraseBefore=at(P,'Result').textContent;check(phraseBefore.length>0&&at(P,'Consent').checked);\\n await openAlerts();await reloadAlerts();check(alertRoot.querySelectorAll('article').length===0);\\n await createAlert('Synthetic native first');\\n check(alertRoot.querySelectorAll('article').length===1&&alertRoot.querySelector('article h3').textContent==='Synthetic native first');\\n await createAlert('Synthetic native first');check(alertRoot.querySelectorAll('article').length===1);\\n check(at(P,'Result').textContent===phraseBefore&&at(P,'Consent').checked);\\n for(const language of ['km','zh-Hans','en']){setLocale(language);await openAlerts();await reloadAlerts();check(alertRoot.querySelector('section').getAttribute('lang')===language&&alertRoot.querySelector('article h3').textContent==='Synthetic native first');}\\n check(!at(P,'Consent').checked);"
  ],
  [
    "stage='candidate refresh';await refresh(first);await tab('smartCV');generate(C);",
    "stage='candidate refresh';await refresh(first);await openAlerts();await reloadAlerts();check(alertRoot.querySelector('article h3').textContent==='Synthetic native first');await tab('smartCV');generate(C);"
  ],
  [
    "stage='candidate logout';await logout();await tab('smartTranslate');generate(P);",
    "stage='candidate logout';await logout();await until(()=>alertRoot.hidden&&!alertRoot.textContent);await tab('smartTranslate');generate(P);"
  ],
  [
    "stage='employer login';await login(second,'employer');check(!vacancies.hidden&&!at(E).hidden);",
    "stage='employer login';await login(second,'employer');check(!vacancies.hidden&&!at(E).hidden);check(alertRoot.hidden&&!alertRoot.textContent);"
  ],
  [
    "stage='second candidate switching';await switchPair();denied();",
    "stage='second candidate switching';await switchPair();denied();await openAlerts();await reloadAlerts();check(alertRoot.querySelectorAll('article').length===0&&!alertRoot.textContent.includes('Synthetic native first'));await createAlert('Synthetic native second');check(alertRoot.querySelectorAll('article').length===1&&alertRoot.querySelector('article h3').textContent==='Synthetic native second');"
  ],
  [
    "stage='second candidate logout';await logout();",
    "stage='second candidate logout';await logout();await until(()=>alertRoot.hidden&&!alertRoot.textContent);"
  ]
])browser=once(browser,anchor,replacement);
const suffix=randomUUID();
const browserName='.ai-st-a03-browser-'+suffix+'.mjs';
const browserFile=fileURLToPath(new URL('./'+browserName,import.meta.url));
const authFile=fileURLToPath(new URL('./.ai-st-a03-auth-'+suffix+'.mjs',import.meta.url));
let auth=once(buildCrossModuleFixture(pinned('tests/ai-local-auth-acceptance.mjs')),"from './ai-cross-module-native-browser.mjs'","from './"+browserName+"'");
auth=once(auth," await runNativeCrossModuleBrowser({key:status.ANON_KEY,first:candidate,second:employerFirst,candidate:second});"," phase='A03 reviewed disposable alert schema setup';\n assert.equal(sql(\"select to_regclass('public.candidate_job_alerts') is null and to_regprocedure('private.candidate_alert_lock_active_session()') is null\"),'t');\n try{\n  for(const path of [\"database/review/smart-job-alerts.sql\",\"database/review/smart-job-alerts-lifecycle.sql\"]){\n   const source=execFileSync('git',['show','99ea332650d89ef05599be8d2aaa50d5cabb5ebe:'+path],{cwd:new URL('../',import.meta.url),encoding:'utf8'});\n   const guard=\"current_database() <> 'pkaa_foundation_fixture'\";\n   assert.equal(source.split(guard).length,2);\n   sql(source.replace(guard,\"current_database() <> 'postgres'\"));\n  }\n  sql(\"notify pgrst,'reload schema';\");\n  phase='A03 alert schema readiness';\n  const alertControl=await login(candidate);\n  try{\n   let ready=false;\n   for(let i=0;i<30;i++){\n    const r=await request('/rest/v1/candidate_job_alerts?select=id&limit=1',{token:alertControl.access_token});\n    if(r.status===200){assert.deepEqual(r.data,[]);ready=true;break;}\n    await new Promise(resolve=>setTimeout(resolve,200));\n   }\n   assert.equal(ready,true,'Disposable alert schema unavailable');\n  }finally{\n   const r=await request('/auth/v1/logout?scope=global',{method:'POST',token:alertControl.access_token});assert.ok([200,204].includes(r.status));\n  }\n  phase='A03 actual native host and persistent alert browser';\n await runNativeCrossModuleBrowser({key:status.ANON_KEY,first:candidate,second:employerFirst,candidate:second});\n  phase='A03 persisted alert evidence';\n  assert.equal(sql(\"select count(*) from public.candidate_job_alerts where user_id=\"+literal(candidate.id)+\"::uuid and keyword='Synthetic native first' and paused\"),'1');\n  assert.equal(sql(\"select count(*) from public.candidate_job_alerts where user_id=\"+literal(second.id)+\"::uuid and keyword='Synthetic native second' and paused\"),'1');\n  assert.equal(sql(\"select count(*) from public.candidate_job_alerts\"),'2');\n  console.log('PASS two account-owned native alerts persisted with no duplicate');\n }finally{\n  if(sql(\"select to_regclass('public.candidate_job_alerts') is not null\")==='t'){\n   sql(\"delete from public.candidate_job_alerts where user_id in (\"+literal(candidate.id)+\"::uuid,\"+literal(second.id)+\"::uuid);\");\n   assert.equal(sql(\"select count(*) from public.candidate_job_alerts\"),'0');\n   sql(\"drop table public.candidate_job_alerts;\");\n  }\n  sql(\"drop function if exists private.candidate_alert_lock_active_session();drop function if exists public.assign_candidate_job_alert_slot();notify pgrst,'reload schema';\");\n  assert.equal(sql(\"select to_regclass('public.candidate_job_alerts') is null and to_regprocedure('private.candidate_alert_lock_active_session()') is null and to_regprocedure('public.assign_candidate_job_alert_slot()') is null\"),'t');\n  console.log('PASS disposable alert rows, table and helper cleanup');\n }");
try{
 writeFileSync(browserFile,browser,{flag:'wx',mode:0o600});
 writeFileSync(authFile,auth,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,['--check',browserFile],{stdio:'inherit'});
 execFileSync(process.execPath,['--check',authFile],{stdio:'inherit'});
 execFileSync(process.execPath,[authFile,statusPath,container],{stdio:'inherit'});
}finally{rmSync(authFile,{force:true});rmSync(browserFile,{force:true});}
