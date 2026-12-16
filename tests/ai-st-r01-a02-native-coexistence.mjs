// Disposable same-page AI and Smart Alerts coexistence regression.
// Existing native Auth fixture is reused unchanged; the alert transport is synthetic/read-only.
// Hosted release flags, database schemas and production source are not modified.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildCrossModuleFixture} from './ai-cross-module-auth-runner.mjs';
const root=new URL('../',import.meta.url);
const accepted='403983ab0e7defa67589ebfd1825f884ab4cae26';
const read=p=>readFileSync(new URL(p,root),'utf8');
const pinned=p=>{const source=read(p);assert.equal(source,execFileSync('git',['show',accepted+':'+p],{cwd:root,encoding:'utf8'}));return source;};
const once=(source,anchor,replacement)=>{assert.equal(source.split(anchor).length,2,'Unexpected accepted fixture anchor');return source.replace(anchor,()=>replacement);};
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
assert.equal(process.env.PK_AI_CROSS_MODULE_OPT_IN,'disposable-cross-module-only');
const [statusPath,container]=process.argv.slice(2);
assert.ok(statusPath);assert.match(container,/^[a-f0-9]{12}$/);
const edits=[
  [
    "'ai-employer-preparation.mjs']",
    "'ai-employer-preparation.mjs','candidate-alert-workspace.mjs','candidate-alert-cloud-client.mjs']"
  ],
  [
    "stage='candidate switching';await switchPair();denied();",
    "stage='candidate switching';await switchPair();denied();\\n check(!el('candidateCloudAlertRoot'));\\n const {createCandidateAlertWorkspace}=await import('/client/proposals/candidate-alert-workspace.mjs');\\n const alertRoot=document.createElement('div');dialog.append(alertRoot);\\n let alertGeneration=0,alertReads=0;\\n const getAlertSession=()=>currentUser?.rolesVerified===true&&currentUser.verifiedRoles.includes('candidate')?{owner:currentUser.id,generation:alertGeneration,role:'candidate',verified:true}:null;\\n const alertWorkspace=createCandidateAlertWorkspace({enabled:true,document,root:alertRoot,getSession:getAlertSession,newId:()=>crypto.randomUUID(),request:async(path,method)=>{\\n  check(method==='GET');check(path.startsWith('/rest/v1/candidate_job_alerts?'));\\n  const owner=getAlertSession()?.owner;check(owner===first.id||owner===candidate.id);\\n  check(new URLSearchParams(path.split('?')[1]).get('user_id')==='eq.'+owner);alertReads++;\\n  return [{id:'97000000-0000-4000-8000-000000000002',user_id:owner,keyword:owner===first.id?'Synthetic alert one':'Synthetic alert two',industry:'',location:'',experience:'',frequency:'daily',paused:true}];\\n }});\\n window.addEventListener('pkaa-business-reset',()=>{alertGeneration++;alertWorkspace.reset();});\\n const loadAlert=async(language,keyword)=>{\\n  check(alertWorkspace.sync(language));check(!alertRoot.querySelector('article'));\\n  alertRoot.querySelector('button').click();\\n  await until(()=>alertRoot.querySelector('article h3')?.textContent===keyword);\\n  check(alertRoot.querySelector('section').getAttribute('lang')===language);\\n };\\n const phraseBefore=at(P,'Result').textContent;check(phraseBefore.length>0&&at(P,'Consent').checked);\\n for(const language of ['en','km','zh-Hans'])await loadAlert(language,'Synthetic alert one');\\n check(alertReads===3&&at(P,'Result').textContent===phraseBefore&&at(P,'Consent').checked);\\n check(!el('candidateCloudAlertRoot'));"
  ],
  [
    "stage='candidate logout';await logout();await tab('smartTranslate');generate(P);",
    "stage='candidate logout';await logout();check(!alertWorkspace.sync('en')&&alertRoot.hidden&&!alertRoot.textContent);await tab('smartTranslate');generate(P);"
  ],
  [
    "stage='employer login';await login(second,'employer');check(!vacancies.hidden&&!at(E).hidden);",
    "stage='employer login';await login(second,'employer');check(!vacancies.hidden&&!at(E).hidden);check(!alertWorkspace.sync('en')&&alertRoot.hidden&&alertReads===3);"
  ],
  [
    "stage='second candidate switching';await switchPair();denied();",
    "stage='second candidate switching';await switchPair();denied();await loadAlert('en','Synthetic alert two');check(!alertRoot.textContent.includes('Synthetic alert one')&&alertReads===4);"
  ],
  [
    "stage='second candidate logout';await logout();",
    "stage='second candidate logout';await logout();check(!alertWorkspace.sync('en')&&alertRoot.hidden&&!alertRoot.textContent);alertRoot.remove();"
  ]
];
let browser=pinned('tests/ai-cross-module-native-browser.mjs');
for(const [anchor,replacement] of edits)browser=once(browser,anchor,replacement);
browser=once(browser,"PASS native same-browser cross-module switching, separate consent, real candidate/employer refresh, role isolation, privacy and logout","PASS native AI journeys and read-only synthetic alert coexistence, independent consent, three alert locales, employer denial and second-account isolation");
const suffix=randomUUID();
const browserName='.ai-st-native-browser-'+suffix+'.mjs';
const browserFile=fileURLToPath(new URL('./'+browserName,import.meta.url));
const authFile=fileURLToPath(new URL('./.ai-st-native-auth-'+suffix+'.mjs',import.meta.url));
const auth=once(buildCrossModuleFixture(pinned('tests/ai-local-auth-acceptance.mjs')),"from './ai-cross-module-native-browser.mjs'","from './"+browserName+"'");
try{
 writeFileSync(browserFile,browser,{flag:'wx',mode:0o600});
 writeFileSync(authFile,auth,{flag:'wx',mode:0o600});
 execFileSync(process.execPath,['--check',browserFile],{stdio:'inherit'});
 execFileSync(process.execPath,['--check',authFile],{stdio:'inherit'});
 execFileSync(process.execPath,[authFile,statusPath,container],{stdio:'inherit'});
}finally{rmSync(authFile,{force:true});rmSync(browserFile,{force:true});}
