// Exact accepted native browser harness, with a C17-only scenario. No hosted requests.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
const path='tests/ai-candidate-native-browser.mjs';
const reference='9ae7a04d6aabd4ab3829135739ec1f26d8613220';
const scenario=String.raw`
window.addEventListener('load',async()=>{
 const el=id=>document.getElementById(id);
 const report=__REPORT__,first=__FIRST__,second=__SECOND__;
 let stage='boot';
 const send=ok=>fetch(report,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,ok}),credentials:'omit',signal:AbortSignal.timeout(5000)});
 const check=value=>{if(!value)throw Error('C17 assertion failed');};
 const until=async predicate=>{for(let i=0;i<160;i++){if(predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error('C17 timeout');};
 const ids=['candidateNotifyEmail','candidateNotifyPush','candidateNotifyInApp'];
 const panel=el('candidateNotificationPreferences'),load=el('candidateNotificationPrefsLoad'),save=el('candidateNotificationPrefsSave');
 const state=()=>ids.map(id=>el(id).checked).join(',');
 const set=values=>ids.forEach((id,i)=>{if(el(id).checked!==values[i])el(id).click();});
 const expected=values=>check(state()===values.join(','));
 const clear=()=>{check(panel.disabled);expected([false,false,false]);};
 const doLoad=async()=>{load.click();await until(()=>!load.disabled&&!panel.disabled);};
 const doSave=async expectedSuccess=>{save.click();await until(()=>!save.disabled&&panel.disabled!==expectedSuccess);};
 const login=async a=>{
  const dialog=el('pkaiTools');if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;
  window.__pkaaNativeFixtureCaptcha();el('cloudEmail').value=a.email;el('cloudPassword').value=a.password;el('cloudLogin').click();
  await until(()=>!el('cloudLogin').disabled&&currentUser?.id===a.id&&currentUser.rolesVerified===true);
  check(canApplyAsCandidate()&&!el('candidateDashboard').hidden);el('candidateDashboard').open=true;clear();
 };
 const logout=async()=>{el('cloudLogout').click();await until(()=>!currentUser&&!el('cloudLogout').disabled);clear();check(el('candidateDashboard').hidden);};
 // Real independent session to emulate another device modifying the same row.
 const concurrentChange=async()=>{
  const key=el('cloudKey').value,base='http://127.0.0.1:54321';
  const response=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:first.email,password:first.password}),redirect:'error'});
  check(response.ok);const session=await response.json();check(session.user.id===first.id);
  const headers={apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=representation'};
  try{
   const res=await fetch(base+'/rest/v1/notification_preferences?user_id=eq.'+first.id,{method:'PATCH',headers,body:JSON.stringify({in_app_enabled:true}),redirect:'error'});
   check(res.ok);const rows=await res.json();check(rows.length===1&&rows[0].user_id===first.id&&rows[0].in_app_enabled===true);
  }finally{const res=await fetch(base+'/auth/v1/logout?scope=local',{method:'POST',headers,redirect:'error'});check(res.ok);}
 };
 try{
  await until(()=>typeof window.__pkaaNativeFixtureCaptcha==='function');check(!currentUser);clear();
  stage='first login';await login(first);
  stage='persist opt-outs';await doLoad();expected([true,false,true]);set([false,false,false]);await doSave(true);expected([false,false,false]);
  stage='verify no-op';const original=window.fetch,calls=[];window.fetch=(url,init)=>{if(String(url).includes('/rest/v1/notification_preferences?'))calls.push(init?.method||'GET');return original(url,init);};
  try{await doSave(true);check(calls.join(',')==='GET');}finally{window.fetch=original;}
  stage='stale save';await concurrentChange();set([true,false,false]);await doSave(false);clear();await doLoad();expected([false,false,true]);
  stage='reconcile opt-outs';set([false,false,false]);await doSave(true);await logout();
  stage='second login';await login(second);await doLoad();expected([true,true,false]);await logout();
  stage='first relogin';await login(first);await doLoad();expected([false,false,false]);await logout();
  stage='complete';await send(true);
 }catch{await send(false);}
});
`;

export function buildC17Browser(source){
 const start=' const scenario=String.raw`',end='\n const script=scenario.replace(';
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert.ok(a>=0&&b>a&&source.indexOf(start,a+1)===-1);
 const stages="const stages=['boot','guest guidance','first login','first guidance','first logout','second login','second guidance','native refresh','second logout','complete'];";
 assert.equal(source.split(stages).length,2);
 const result=source.slice(0,a)+' const scenario=String.raw'+String.fromCharCode(96)+scenario+String.fromCharCode(96)+';'+source.slice(b);
 return result.replace(stages,"const stages=['boot','first login','persist opt-outs','verify no-op','stale save','reconcile opt-outs','second login','first relogin','complete'];")
  .replace('PASS native full-page candidate login, account switch, actual refresh handler, fresh consent and logout','PASS C17 native browser persisted opt-outs, no-op verification, stale save recovery, account switch and relogin');
}

export async function runC17Browser(args){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PK_C17_AUTH_OPT_IN,'disposable-c17-preferences-only');
 const source=readFileSync(new URL(path,root),'utf8');
 assert.equal(source,execFileSync('git',['show',reference+':'+path],{cwd:root,encoding:'utf8'}));
 const generated=buildC17Browser(source);
 const file=fileURLToPath(new URL('./.c17-preferences-'+randomUUID()+'.mjs',import.meta.url));
 try{
  writeFileSync(file,generated,{flag:'wx',mode:0o600});
  execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
  // The accepted harness separately requires its existing disposable opt-in.
  const {runNativeCandidateBrowser}=await import(new URL('file://'+file).href);
  await runNativeCandidateBrowser(args);
 }finally{rmSync(file,{force:true});}
}
