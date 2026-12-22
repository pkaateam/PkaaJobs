// Derivative of the exact accepted full-page browser fixture. The original
// host handlers, loopback server, CSP, disposable profile and teardown remain.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url),path='tests/ai-candidate-native-browser.mjs',reference='9ae7a04d6aabd4ab3829135739ec1f26d8613220';
const scenario=String.raw`
window.addEventListener('load',async()=>{
 const el=id=>document.getElementById(id);let stage='boot';
 const report=__REPORT__,first=__FIRST__,second=__SECOND__;
 const send=ok=>fetch(report,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,ok}),credentials:'omit',signal:AbortSignal.timeout(5000)});
 const check=x=>{if(!x)throw Error('Native tracker assertion');};
 const until=async f=>{for(let i=0;i<160;i++){if(f())return;await new Promise(r=>setTimeout(r,100));}throw Error('Native tracker timeout');};
 const records=()=>el('cloudRecords');
 const login=async a=>{
  const dialog=el('pkaiTools');if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;
  window.__pkaaNativeFixtureCaptcha();el('cloudEmail').value=a.email;el('cloudPassword').value=a.password;el('cloudLogin').click();
  await until(()=>!el('cloudLogin').disabled&&currentUser?.id===a.id&&currentUser.rolesVerified===true);
  check(a.role==='employer'?canPostAsEmployer():canApplyAsCandidate());
  check(currentUser.verifiedRoles.length===1&&currentUser.verifiedRoles[0]===a.role);
 };
 const inspect=async a=>{
  el('cloudHistory').click();
  await until(()=>records().textContent.includes('Page 1')||records().textContent.includes('Application history unavailable'));
  check(!records().textContent.includes('Application history unavailable'));
  const cards=[...records().querySelectorAll('article')];
  check(cards.length===(a.expectRows?1:0));
  if(a.expectRows)check(cards[0].textContent.includes(a.app)&&cards[0].textContent.includes('Synthetic C20 vacancy'));
  else check(!records().textContent.includes(a.app));
 };
 const logout=async()=>{el('cloudLogout').click();await until(()=>!currentUser&&!el('cloudLogout').disabled);check(!records().querySelector('article'));check(!sessionStorage.getItem('pkaaAuthSession'));};
 try{
  await until(()=>typeof window.__pkaaNativeFixtureCaptcha==='function');check(!currentUser);
  stage='first login';await login(first);stage='first guidance';await inspect(first);stage='first logout';await logout();
  stage='second login';await login(second);stage='second guidance';await inspect(second);
  stage='native refresh';await window.__pkaaNativeFixtureRefresh();check(currentUser?.id===second.id);await inspect(second);
  stage='second logout';await logout();stage='complete';await send(true);
 }catch{await send(false);}
});
`;
export function buildC20Native(source){
 const a=source.indexOf(' const scenario=String.raw`'),b=source.indexOf('\n const script=scenario.replace(',a);
 assert.ok(a>=0&&b>a&&source.indexOf(' const scenario=String.raw`',a+1)===-1);
 const old='PASS native full-page candidate login, account switch, actual refresh handler, fresh consent and logout';
 const next='PASS C20 native full-page participant tracking, real Auth, session refresh and logout';
 assert.equal(source.split(old).length,2);
 return (source.slice(0,a)+' const scenario=String.raw'+String.fromCharCode(96)+scenario+String.fromCharCode(96)+';'+source.slice(b)).replace(old,next);
}
export async function runC20Native(args){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/int-r03-c20-runtime-acceptance');
 assert.equal(process.env.PK_C20_RUNTIME_OPT_IN,'isolated-recruitment-recovery-only');
 assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
 const source=readFileSync(new URL(path,root),'utf8');
 assert.equal(source,execFileSync('git',['show',reference+':'+path],{cwd:root,encoding:'utf8'}));
 const name=fileURLToPath(new URL('./.c20-native-'+randomUUID()+'.mjs',import.meta.url));
 try{
  writeFileSync(name,buildC20Native(source),{mode:0o600,flag:'wx'});
  execFileSync(process.execPath,['--check',name],{stdio:'inherit'});
  const {runNativeCandidateBrowser}=await import(pathToFileURL(name).href);
  await runNativeCandidateBrowser(args);
 }finally{rmSync(name,{force:true});}
}
