// CI-only full native page acceptance against real disposable loopback Auth.
// Production source remains intact except for in-memory fixture configuration.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {Script} from 'node:vm';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const once=(text,needle,replacement)=>{assert.equal(text.split(needle).length,2,'Native fixture source anchor changed');return text.replace(needle,()=>replacement);};
const literal=v=>JSON.stringify(v).replaceAll('<','\\u003c');
const modules=new Map(['ai-multilingual-workspace.mjs','ai-multilingual-foundation.mjs','ai-candidate-workspace.mjs','ai-candidate-preparation.mjs','ai-employer-workspace.mjs','ai-employer-preparation.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const stages=['boot','guest switching','candidate login','candidate switching','candidate refresh','candidate logout','employer login','employer consent independence','employer refresh','employer logout','second candidate login','second candidate switching','second candidate logout','guest return','complete'];
export async function runNativeCrossModuleBrowser({key,first,second,candidate}){
 assert.equal(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role,'anon');
 for(const a of [first,second,candidate]){
  assert.match(a.id,/^[0-9a-f-]{36}$/i);assert.match(a.email,/^pkaa-ai-(?:employer-first|candidate|candidate-second)-[0-9a-f-]{36}@example\.invalid$/);assert.ok(a.password.length>=32);
 }
 assert.equal(new Set([first.id,second.id,candidate.id]).size,3);
 console.log('PASS native browser synthetic identity preflight');
 const route='/native-cross-module-result/'+randomUUID();
 let page=read('index.html');
 page=once(page,"if(url.protocol!=='https:'||!/^[-a-z0-9]+\\.supabase\\.co$/.test(url.host))","if(url.origin!=='http://127.0.0.1:54321')");
 page=once(page,"if(!/^sb_publishable_[\\w-]+$/.test(key))","if(key!=="+literal(key)+")");
 page=once(page,"el('cloudUrl').value='https://oqpnpmlhmkrdrncczjgp.supabase.co';el('cloudKey').value='sb_publishable_2Sn2WF5avI9QO7lKWSapzQ_CRDaxjYn';","el('cloudUrl').value='http://127.0.0.1:54321';el('cloudKey').value="+literal(key)+";");
 page=once(page,'document.head.append(captchaScript);',"captchaToken='disposable-browser-fixture-only';");
 // Test-only bridge: request native refresh on the already-bound disposable
 // account, not a replacement Auth handler or synthetic reset event.
 const bridge="window.__pkaaNativeFixtureRefresh=async()=>{if(!account?.user?.id||account.user.id!==currentUser?.id)throw Error('Fixture session unavailable');account.expires_at=0;await ensureSession();};window.__pkaaNativeFixtureCaptcha=()=>{captchaToken='disposable-browser-fixture-only';};";
 const actualAnchor=" document.querySelector('a[href=\"#pkaiTools\"]').onclick=e=>{";
 page=once(page,actualAnchor,bridge+'\n'+actualAnchor);
 console.log('PASS native browser fixture source anchors');
 const scenario="\nwindow.addEventListener('load',async()=>{\n const el=id=>document.getElementById(id);\n const report=__REPORT__,first=__FIRST__,second=__SECOND__,candidate=__CANDIDATE__;\n let stage='boot';\n const send=ok=>fetch(report,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,ok}),credentials:'omit',signal:AbortSignal.timeout(5000)});\n const check=v=>{if(!v)throw Error('Native cross-module assertion');};\n const until=async predicate=>{for(let i=0;i<160;i++){if(predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error('Native cross-module timeout');};\n const tick=()=>new Promise(r=>setTimeout(r,100));\n const C='smartLocalPreparation',E='localEmployerPreparation',P='localRecruitmentPhrase';\n const at=(prefix,suffix='')=>el(prefix+suffix),dialog=el('pkaiTools'),vacancies=el('employerVacancies');\n const fields=prefix=>prefix===P?['Choice','From','To']:['Goal'];\n const empty=prefix=>check(fields(prefix).every(s=>!at(prefix,s).value)&&!at(prefix,'Consent').checked&&at(prefix,'Run').disabled&&!at(prefix,'Result').textContent);\n const resetAll=()=>[C,E,P].forEach(empty);\n const denied=()=>{check(vacancies.hidden&&at(E).hidden);empty(E);};\n const tab=async id=>{if(!dialog.open)dialog.showModal();document.querySelector('#smartOptions [data-tool=\"'+id+'\"]').click();await tick();check(!el(id).hidden);};\n const snapshot=()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie,...['smartText','smartResume','smartDraft','companyDescription','smartFrom','smartTo'].map(id=>el(id).value),el('smartTranslation').textContent,el('smartOnline').getAttribute('href')]);\n const generate=prefix=>{\n  el('smartText').value='SYNTHETIC_PRIVATE_TEXT';el('smartResume').value='SYNTHETIC_PRIVATE_CV';el('companyDescription').value='SYNTHETIC_PRIVATE_COMPANY';\n  const before=snapshot(),original=window.fetch,originalOpen=XMLHttpRequest.prototype.open,originalWindowOpen=window.open;\n  let requests=0,submits=0,navigations=0;\n  const onSubmit=e=>{e.preventDefault();submits++;};document.addEventListener('submit',onSubmit);\n  window.fetch=()=>{requests++;throw Error('Unexpected guidance request');};XMLHttpRequest.prototype.open=function(){requests++;throw Error('Unexpected guidance XHR');};window.open=()=>{navigations++;return null;};\n  try{\n   const values=prefix===P?['confirm-interview','en','km']:[prefix===C?'evidence':'conditions'];\n   fields(prefix).forEach((s,i)=>{const field=at(prefix,s);field.value=values[i];field.dispatchEvent(new Event('change',{bubbles:true}));});\n   const consent=at(prefix,'Consent'),run=at(prefix,'Run'),out=at(prefix,'Result');\n   check(run.disabled&&!consent.checked&&!out.textContent);run.click();check(!out.textContent);\n   consent.click();check(!run.disabled);run.click();\n   check(out.textContent.length>0&&!out.textContent.includes('SYNTHETIC_PRIVATE')&&run.type==='button');\n   if(prefix===P)check(out.textContent.includes('Please confirm the interview date and time.')&&out.textContent.includes('សូមបញ្ជាក់កាលបរិច្ឆេទ និងម៉ោងសម្ភាសន៍។'));\n   check(requests===0&&submits===0&&navigations===0&&snapshot()===before);\n   return out.textContent;\n  }finally{window.fetch=original;XMLHttpRequest.prototype.open=originalOpen;window.open=originalWindowOpen;document.removeEventListener('submit',onSubmit);}\n };\n const login=async(a,role)=>{\n  if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;\n  window.__pkaaNativeFixtureCaptcha();el('cloudEmail').value=a.email;el('cloudPassword').value=a.password;el('cloudLogin').click();\n  await until(()=>!el('cloudLogin').disabled&&currentUser?.id===a.id&&currentUser.rolesVerified===true);\n  check(currentUser.verifiedRoles.length===1&&currentUser.verifiedRoles[0]===role&&el('cloudPassword').value==='');\n  check(canPostAsEmployer()===(role==='employer'));resetAll();if(role!=='employer')denied();\n };\n const refresh=async(a)=>{await window.__pkaaNativeFixtureRefresh();check(currentUser?.id===a.id);resetAll();};\n const logout=async()=>{el('cloudLogout').click();await until(()=>!currentUser&&!el('cloudLogout').disabled);resetAll();denied();check(!sessionStorage.getItem('pkaaAuthSession'));};\n const switchPair=async()=>{await tab('smartCV');empty(P);generate(C);await tab('smartTranslate');empty(C);empty(P);generate(P);};\n try{\n  await until(()=>at(C)&&!at(C).hidden&&at(E)&&at(P)&&typeof window.__pkaaNativeFixtureRefresh==='function');\n  check(!currentUser);resetAll();denied();\n  stage='guest switching';await switchPair();denied();\n  stage='candidate login';await login(first,'candidate');\n  stage='candidate switching';await switchPair();denied();\n  stage='candidate refresh';await refresh(first);await tab('smartCV');generate(C);\n  stage='candidate logout';await logout();await tab('smartTranslate');generate(P);\n  stage='employer login';await login(second,'employer');check(!vacancies.hidden&&!at(E).hidden);\n  stage='employer consent independence';await tab('smartTranslate');el('cloudSettings').open=true;vacancies.open=true;await tick();resetAll();\n  const employerText=generate(E);empty(P);empty(C);generate(P);\n  check(at(E,'Result').textContent===employerText&&at(E,'Consent').checked);\n  at(P,'Clear').click();empty(P);check(at(E,'Result').textContent===employerText&&at(E,'Consent').checked);generate(P);\n  stage='employer refresh';await refresh(second);check(canPostAsEmployer());await tab('smartCV');generate(C);empty(E);empty(P);\n  await tab('smartTranslate');empty(C);generate(P);\n  stage='employer logout';await logout();await tab('smartCV');generate(C);\n  stage='second candidate login';await login(candidate,'candidate');\n  stage='second candidate switching';await switchPair();denied();\n  stage='second candidate logout';await logout();\n  stage='guest return';await switchPair();at(P,'Clear').click();resetAll();denied();\n  stage='complete';await send(true);\n }catch{await send(false);}\n});\n";
 const script=scenario.replace('__REPORT__',()=>literal(route)).replace('__FIRST__',()=>literal(first)).replace('__SECOND__',()=>literal(second)).replace('__CANDIDATE__',()=>literal(candidate));
 new Script(script,{filename:'native-cross-module-scenario.js'});
 console.log('PASS native browser generated scenario syntax');
 assert.match(page,/<\/body>\s*<\/html>\s*$/i);
 page=page.replace(/<\/body>\s*<\/html>\s*$/i,m=>'<script>'+script+'</script>'+m);
 const dir=mkdtempSync(join(tmpdir(),'pkaa-native-cross-module-'));
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host){res.statusCode=403;res.end();return;}
  if(req.method==='GET'&&req.url==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:54321; base-uri 'none'; form-action 'none'");
   console.log('TRACE native cross-module fixture page served');res.end(page);return;
  }
  if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
  if(req.method!=='POST'||req.url!==route){res.statusCode=404;res.end();return;}
  if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'){res.statusCode=403;res.end();return;}
  try{
   let body='';for await(const chunk of req){body+=chunk;if(body.length>256)throw Error('Oversized fixture report');}
   const data=JSON.parse(body);res.end('ok');
   if(data.ok===true&&data.stage==='complete')resolveResult();else{const stage=stages.includes(data.stage)?data.stage:'unknown';console.error('FAIL native browser assertion stage: '+stage);rejectResult(Error('Native browser assertion failed'));}
  }catch{if(!res.headersSent)res.statusCode=500;res.end();rejectResult(Error('Native browser report rejected'));}
 });
 let chrome,timer,closed;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=390,844','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  closed=new Promise(resolve=>chrome.once('close',resolve));
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
  timer=setTimeout(()=>rejectResult(Error('Native cross-module browser timeout')),90000);
  await result;
  console.log('PASS native same-browser cross-module switching, separate consent, real candidate/employer refresh, role isolation, privacy and logout');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
