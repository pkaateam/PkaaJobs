// Browser acceptance fixture ONLY. Never serve or deploy the transformed document.
// Real local Auth and REST; production CAPTCHA and hosted configuration untouched.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {acceptanceOrigin,assertPublishableKey} from './acceptance-origin.mjs';
const source=()=>readFileSync(new URL('../index.html',import.meta.url),'utf8');
function once(text,needle,replacement){
 assert.equal(text.split(needle).length,2,'Browser fixture source anchor changed');
 return text.replace(needle,()=>replacement);
}
const literal=value=>JSON.stringify(value).replaceAll('<','\\u003c');
export function fixtureHtml(html,{key,identity,report,viewport}){
 assertPublishableKey(key);
 assert.match(identity.email,/^pkaajobs-admin-test-(admin|candidate|employer)-[0-9a-f-]{36}@example\.invalid$/);
 assert.ok(['admin','candidate','employer'].includes(identity.role)&&identity.email.startsWith('pkaajobs-admin-test-'+identity.role+'-'));
 assert.match(identity.id,/^[0-9a-f-]{36}$/i);
 assert.ok(identity.password.length>=32);
 assert.match(report,/^\/result\/[0-9a-f-]{36}$/);
 html=once(html,"if(url.protocol!=='https:'||!/^[-a-z0-9]+\\.supabase\\.co$/.test(url.host))","if(url.origin!=='http://127.0.0.1:54321')");
 html=once(html,"if(!/^sb_publishable_[\\w-]+$/.test(key))","if(key!=="+literal(key)+")");
 html=once(html,"el('cloudUrl').value='https://oqpnpmlhmkrdrncczjgp.supabase.co';el('cloudKey').value='sb_publishable_2Sn2WF5avI9QO7lKWSapzQ_CRDaxjYn';","el('cloudUrl').value='http://127.0.0.1:54321';el('cloudKey').value="+literal(key)+";");
 html=once(html,'document.head.append(captchaScript);',"captchaToken='disposable-browser-fixture-only';");
 const csp='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; frame-src about: blob:; connect-src \'self\' http://127.0.0.1:54321; font-src data:; base-uri \'none\'; form-action \'none\'">';
 html=once(html,'<head>','<head>'+csp+'<script>fetch('+literal(report)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stage:"boot"})}).catch(()=>{});</script>');
 const [expectedWidth,expectedHeight]=viewport.split(',').map(Number);
 const script=`<script>window.addEventListener("load",async()=>{const fixture=${literal(identity)},report=${literal(report)};
 const el=id=>document.getElementById(id),check=(ok,label)=>{if(!ok){failedCheck=label;throw Error("Acceptance assertion failed");}};
 let failedCheck="unclassified";
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 async function until(test,label){for(let i=0;i<160;i++){if(test())return;await pause(150);}throw Error(label);}
 async function notify(stage){await fetch(report,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stage}),signal:AbortSignal.timeout(5000)});}
 async function finish(ok,stage){await fetch(report,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok,stage,...(!ok?{check:failedCheck}:{})}),signal:AbortSignal.timeout(5000)});}
 function verify(){check(currentUser?.id===fixture.id,"identity");check(currentUser?.rolesVerified===true&&currentUser.verifiedRoles.length===1&&hasVerifiedRole(fixture.role),"role");check(canApplyAsCandidate()===(fixture.role==="candidate"),"candidate capability");check(canPostAsEmployer()===(fixture.role==="employer"),"employer capability");check(el("adminMenuEntry").hidden===(fixture.role!=="admin"),"admin visibility");check(el("employerDashboard").hidden===(fixture.role!=="employer"),"employer visibility");check(el("adminAccountSuspend").matches(":disabled")&&el("adminAccountRestore").matches(":disabled"),"protected operations disabled");}
 function verifyLocaleAndAccessibility(){
 for(const [lang,key] of [["km","profileKm"],["zh-Hans","profileZh"],["en","profileEn"]]){
  setLocale(lang);check(document.documentElement.lang===lang,"document language");
  check(window.innerWidth===${expectedWidth}&&window.innerHeight===${expectedHeight},"exact CSS viewport");
  check(document.documentElement.scrollWidth<=window.innerWidth+1,"page horizontal overflow");
  const entry=el("adminMenuEntry");check(entry.dataset[key]&&entry.textContent===entry.dataset[key],"localized admin entry");
  check(currentUser?.rolesVerified===true&&hasVerifiedRole(fixture.role),"role survives locale");
 }
 for(const id of ["heroSearchKeyword","heroSearchLocation"]){
  const node=el(id);check(node.getBoundingClientRect().height>=44,"touch target");
  check(node.labels?.length>0&&[...node.labels].some(label=>label.textContent.trim()),"search accessible label");
  check(node.tabIndex>=0&&!node.disabled,"search keyboard eligibility");
  node.focus({preventScroll:true});check(document.activeElement===node,"search focus");
  check(getComputedStyle(node).outlineStyle!=="none"&&parseFloat(getComputedStyle(node).outlineWidth)>=2,"visible focus outline");
 }
 check(matchMedia("(prefers-reduced-motion: reduce)").matches,"reduced motion setting");
 check(el("jobList").getAttribute("aria-live")==="polite","result announcement");
 const nav=performance.getEntriesByType("navigation")[0];
 check(nav&&Number.isFinite(nav.domContentLoadedEventEnd)&&nav.domContentLoadedEventEnd>=0,"navigation timing available");
 }
 let stage="initial";
 try{
 await notify("loaded");setLocale("en");
 if(sessionStorage.getItem("pkaaBrowserStage")==="restore"){
 stage="restore";await notify(stage);await until(()=>currentUser?.rolesVerified===true,"restored role");verify();
 stage="logout";await notify(stage);el("cloudLogout").click();await until(()=>!currentUser&&!el("cloudLogout").disabled,"logout completion");
 check(!sessionStorage.getItem("pkaaAuthSession")&&el("cloudAccount").hidden&&el("adminMenuEntry").hidden&&!canApplyAsCandidate()&&!canPostAsEmployer(),"logout state");check(el("candidateCvPreviewPanel").hidden,"private CV hidden");
 sessionStorage.removeItem("pkaaBrowserStage");await finish(true,"complete");return;
 }
 check(!currentUser,"guest initial");stage="login";await notify(stage);el("cloudEmail").value=fixture.email;el("cloudPassword").value=fixture.password;el("cloudLogin").click();
 await until(()=>!el("cloudLogin").disabled&&currentUser?.rolesVerified===true,"login completion");verify();verifyLocaleAndAccessibility();
 check(el("cloudPassword").value===""&&sessionStorage.getItem("pkaaAuthSession"),"password clearing and session persistence");
 sessionStorage.setItem("pkaaBrowserStage","restore");location.reload();
 }catch{await finish(false,stage);}
 });</script>`;
 assert.match(html,/<\/body>\s*<\/html>\s*$/i);
 return html.replace(/<\/body>\s*<\/html>\s*$/i,m=>script+m);
}
// Use Chrome's private DevTools pipe; no debugger network listener or port file.
async function openEmulatedPage(chrome,url,viewport){
 const [width,height]=viewport.split(',').map(Number);
 const input=chrome.stdio[3],output=chrome.stdio[4];
 assert.ok(input&&output,'Local DevTools pipe unavailable');
 const pending=new Map();let next=0,buffer='';
 function close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Local DevTools closed'));}pending.clear();input.destroy();output.destroy();}
 input.on('error',close);output.on('error',close);output.on('end',close);
 output.setEncoding('utf8');
 output.on('data',chunk=>{
  buffer+=chunk;if(buffer.length>1048576){close();return;}
  for(let i;(i=buffer.indexOf('\0'))>=0;){
   const message=buffer.slice(0,i);buffer=buffer.slice(i+1);
   try{const data=JSON.parse(message),p=pending.get(data.id);if(p){pending.delete(data.id);clearTimeout(p.timer);if(data.error)p.reject(Error('Local DevTools command rejected'));else p.resolve(data.result);}}catch{}
  }
 });
 const command=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('Local DevTools command timed out'));},10000);
  pending.set(id,{resolve,reject,timer});input.write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');
 });
 let stage='target';
 try{
  const {targetInfos}=await command('Target.getTargets');
  const target=targetInfos.find(t=>t.type==='page'&&t.url==='about:blank');
  assert.ok(target,'Local blank page unavailable');
  stage='attach';const {sessionId}=await command('Target.attachToTarget',{targetId:target.targetId,flatten:true});assert.ok(sessionId);
  stage='metrics';await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=390,screenWidth:width,screenHeight:height},sessionId);
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},sessionId);
  stage='navigate';await command('Page.enable',{},sessionId);
  const nav=await command('Page.navigate',{url},sessionId);assert.ok(!nav.errorText,'Local fixture navigation failed');
  return {close};
 }catch{console.error('FAIL local DevTools stage '+stage);close();throw Error('Local browser emulation failed');}
}
export async function runAuthenticatedBrowser({env,identity,viewport}){
 assert.equal(acceptanceOrigin(env).origin,'http://127.0.0.1:54321');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/build-006-authentication');
 assert.ok(['1440,900','390,844','320,844'].includes(viewport));
 const route='/result/'+randomUUID(),page=fixtureHtml(source(),{key:env.PK_TEST_PUBLISHABLE_KEY,identity,report:route,viewport});
 const dir=mkdtempSync(join(tmpdir(),'pkaa-auth-browser-'));
 let resolveResult,rejectResult,lastStage='not-requested';
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});
 // Attach rejection observer before asynchronous browser setup to avoid an unhandled rejection on early exit.
 result.catch(()=>{});
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){lastStage='page-served';console.log('Browser fixture page served '+identity.role+' '+viewport);res.setHeader('Content-Type','text/html; charset=utf-8');res.end(page);return;}
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',b=>{body+=b;if(body.length>1024)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);const allowed=['boot','loaded','initial','login','restore','logout','complete'];assert.ok(allowed.includes(r.stage));lastStage=r.stage;console.log('Browser fixture stage '+identity.role+' '+viewport+' '+lastStage);if(r.ok===undefined)return;if(r.ok===true&&r.stage==='complete')resolveResult();else {const allowedChecks=["identity","role","candidate capability","employer capability","admin visibility","employer visibility","protected operations disabled","document language","exact CSS viewport","page horizontal overflow","localized admin entry","role survives locale","touch target","search accessible label","search keyboard eligibility","search focus","visible focus outline","reduced motion setting","result announcement","navigation timing available","logout state","private CV hidden","guest initial","password clearing and session persistence","unclassified"];console.error("FAIL browser assertion "+(allowedChecks.includes(r.check)?r.check:"unclassified"));rejectResult(Error("Browser acceptance failed at "+lastStage));}}catch{rejectResult(Error('Invalid browser acceptance report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer,devtools;
 try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-proxy-server','--no-sandbox','--no-first-run','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-pipe','--user-data-dir='+dir,'--window-size='+viewport,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe'],env:{PATH:process.env.PATH,HOME:process.env.HOME}});
 chrome.once('error',()=>rejectResult(Error('Browser unavailable')));
 chrome.once('exit',()=>rejectResult(Error('Browser exited before acceptance')));
 timer=setTimeout(()=>rejectResult(Error('Browser acceptance timed out')),90000);
 devtools=await openEmulatedPage(chrome,'http://127.0.0.1:'+server.address().port+'/',viewport);
 try{await result;}catch{console.error('FAIL real browser '+identity.role+' '+viewport+' last safe stage '+lastStage);throw Error('Browser acceptance did not complete');}
 console.log('PASS real browser '+identity.role+' '+viewport+' login, reload and logout');
 }finally{clearTimeout(timer);if(devtools)devtools.close();if(chrome&&!chrome.killed)chrome.kill('SIGKILL');server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
}
