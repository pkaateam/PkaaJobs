// CI-only derivative: preserves the accepted AI fixture and tests real loopback Auth.
// No alert DB table is provisioned here; native CRUD remains a separate gate.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildCrossModuleFixture} from './ai-cross-module-auth-runner.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
assert.equal(process.env.PK_AI_CROSS_MODULE_OPT_IN,'disposable-cross-module-only');
assert.equal(process.env.PK_CAN_NATIVE_AUTH_OPT_IN,'disposable-can-native-auth-only');
const [statusPath,container]=process.argv.slice(2);
assert.ok(statusPath);assert.match(container,/^[a-f0-9]{12}$/);
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
const pinned=(p,revision)=>{const bytes=read(p);assert.equal(bytes,execFileSync('git',['show',revision+':'+p],{cwd:root,encoding:'utf8'}),'Historical fixture changed: '+p);return bytes;};
const once=(s,a,b)=>{assert.equal(s.split(a).length,2,'Expected exact fixture anchor');return s.replace(a,()=>b);};
const base='8d9449ed3d5899b818ffc02c6ab625502cdad995';
pinned('tests/ai-cross-module-auth-runner.mjs',base);
let native=pinned('tests/ai-cross-module-native-browser.mjs',base);
let fixture=buildCrossModuleFixture(pinned('tests/ai-local-auth-acceptance.mjs','3288cd458cb54891327ff62a830b118be6407708'));
native=once(native,"'ai-multilingual-workspace.mjs'","'candidate-alert-workspace.mjs','candidate-alert-cloud-client.mjs','ai-multilingual-workspace.mjs'");
native=once(native," let page=read('index.html');"," let page=read('index.html');\n page=once(page,'const candidateCloudAlertsReleased=false;','const candidateCloudAlertsReleased=true;');");
const scenario="\nwindow.addEventListener('load',async()=>{\n const el=id=>document.getElementById(id);\n const report=__REPORT__,first=__FIRST__,second=__SECOND__,candidate=__CANDIDATE__;\n let stage='boot',alertCalls=0;\n const originalFetch=window.fetch;\n window.fetch=(...args)=>{if(String(args[0]?.url??args[0]).includes('/candidate_job_alerts'))alertCalls++;return originalFetch.apply(window,args);};\n const send=ok=>originalFetch(report,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,ok}),credentials:'omit',signal:AbortSignal.timeout(5000)});\n const check=v=>{if(!v)throw Error('Native alert assertion');};\n const until=async predicate=>{for(let i=0;i<160;i++){if(predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error('Native alert timeout');};\n const dialog=el('pkaiTools'),settings=el('cloudSettings'),panel=el('candidateDashboard');\n const root=()=>el('candidateCloudAlertRoot');\n const hidden=()=>root()?.hidden===true&&root().childElementCount===0;\n const open=()=>{if(!dialog.open)dialog.showModal();settings.open=true;panel.open=true;};\n const login=async(a,role)=>{\n  open();window.__pkaaNativeFixtureCaptcha();el('cloudEmail').value=a.email;el('cloudPassword').value=a.password;el('cloudLogin').click();\n  await until(()=>!el('cloudLogin').disabled&&currentUser?.id===a.id&&currentUser.rolesVerified===true);\n  check(currentUser.verifiedRoles.length===1&&currentUser.verifiedRoles[0]===role&&el('cloudPassword').value==='');\n  open();\n };\n const logout=async()=>{el('cloudLogout').click();await until(()=>!currentUser&&!el('cloudLogout').disabled&&hidden());check(!sessionStorage.getItem('pkaaAuthSession'));};\n const candidateView=async()=>{await until(()=>root()&&!root().hidden&&root().querySelector('button'));check(canApplyAsCandidate());check(root().querySelectorAll('input,select').length===0);};\n try{\n  await until(()=>root()&&typeof window.__pkaaNativeFixtureRefresh==='function');\n  open();check(!currentUser&&hidden());\n  stage='candidate login';await login(first,'candidate');await candidateView();\n  stage='candidate refresh';await window.__pkaaNativeFixtureRefresh();check(currentUser?.id===first.id);await candidateView();\n  stage='locale switching';for(const lang of ['en','km','zh-Hans']){setLocale(lang);await until(()=>root().querySelector('section')?.lang===lang);await candidateView();}\n  stage='dialog close';dialog.close();await until(hidden);open();await candidateView();\n  stage='candidate logout';await logout();\n  stage='employer login';await login(second,'employer');check(!canApplyAsCandidate());await until(hidden);\n  stage='employer logout';await logout();\n  stage='second candidate login';await login(candidate,'candidate');await candidateView();\n  stage='second candidate logout';await logout();check(alertCalls===0);\n  stage='complete';await send(true);\n }catch{await send(false);}finally{window.fetch=originalFetch;}\n});\n";
const start=native.indexOf(' const scenario='),end=native.indexOf('\n const script=scenario.replace',start);
assert.ok(start>=0&&end>start);
native=native.slice(0,start)+' const scenario='+JSON.stringify(scenario)+';'+native.slice(end);
native=once(native,"const stages=['boot','guest switching','candidate login','candidate switching','candidate refresh','candidate logout','employer login','employer consent independence','employer refresh','employer logout','second candidate login','second candidate switching','second candidate logout','guest return','complete'];","const stages=['boot','candidate login','candidate refresh','locale switching','dialog close','candidate logout','employer login','employer logout','second candidate login','second candidate logout','complete'];");
native=once(native,'PASS native same-browser cross-module switching, separate consent, real candidate/employer refresh, role isolation, privacy and logout','PASS native CAN-R07 authenticated host access, role isolation, refresh, locale, closure and logout');
const suffix=randomUUID();
const nativeName='./.can-native-'+suffix+'.mjs',fixtureName='./.can-auth-'+suffix+'.mjs';
const nativePath=fileURLToPath(new URL(nativeName,import.meta.url)),fixturePath=fileURLToPath(new URL(fixtureName,import.meta.url));
const importAnchor="import {runNativeCrossModuleBrowser} from './ai-cross-module-native-browser.mjs';\n";
fixture=once(fixture,importAnchor,importAnchor+"import {runNativeCrossModuleBrowser as runNativeAlerts} from '"+nativeName+"';\n");
const callAnchor=" console.log('PASS native cross-module sessions removed and actual administrator quota unchanged');\n";
fixture=once(fixture,callAnchor,callAnchor+" phase='CAN-R07 native real Auth boundary';\n await runNativeAlerts({key:status.ANON_KEY,first:candidate,second:employerFirst,candidate:second});\n for(const a of [candidate,employerFirst,second])assert.equal(sql(\"select count(*) from auth.sessions where user_id=\"+literal(a.id)+\"::uuid\"),'0');\n assert.equal(used(),3);\n console.log('PASS CAN-R07 exact synthetic sessions removed and administrator quota unchanged');\n");
try{
 writeFileSync(nativePath,native,{flag:'wx',mode:0o600});writeFileSync(fixturePath,fixture,{flag:'wx',mode:0o600});
 for(const file of [nativePath,fixturePath])execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
 execFileSync(process.execPath,[fixturePath,statusPath,container],{stdio:'inherit'});
}finally{rmSync(nativePath,{force:true});rmSync(fixturePath,{force:true});}
