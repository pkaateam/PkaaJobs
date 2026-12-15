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
const modules=new Map(['ai-employer-workspace.mjs','ai-employer-preparation.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const stages=['boot','guest denial','first login','first guidance','first logout','second login','second guidance','native refresh','second logout','candidate login','candidate logout','complete'];
export async function runNativeEmployerBrowser({key,first,second,candidate}){
 assert.equal(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role,'anon');
 for(const a of [first,second,candidate]){
  assert.match(a.id,/^[0-9a-f-]{36}$/i);assert.match(a.email,/^pkaa-ai-(?:employer-first|employer-second|candidate)-[0-9a-f-]{36}@example\.invalid$/);assert.ok(a.password.length>=32);
 }
 assert.equal(new Set([first.id,second.id,candidate.id]).size,3);
 console.log('PASS native browser synthetic identity preflight');
 const route='/native-employer-result/'+randomUUID();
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
 const scenario="\nwindow.addEventListener('load',async()=>{\n const el=id=>document.getElementById(id);\n let stage='boot';\n const report=__REPORT__,first=__FIRST__,second=__SECOND__,candidate=__CANDIDATE__;\n const send=ok=>fetch(report,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,ok}),credentials:'omit',signal:AbortSignal.timeout(5000)});\n const check=value=>{if(!value)throw Error('Native employer assertion');};\n const until=async predicate=>{for(let i=0;i<160;i++){if(predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error('Native employer timeout');};\n const tick=()=>new Promise(r=>setTimeout(r,100));\n const at=s=>el('localEmployerPreparation'+s);\n const panel=el('employerVacancies'),dialog=el('pkaiTools');\n const reset=()=>check(!at('Goal').value&&!at('Consent').checked&&at('Run').disabled&&!at('Result').textContent);\n const denied=()=>{check(panel.hidden&&at('').hidden);reset();};\n const open=async()=>{if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;panel.open=true;await tick();check(!panel.hidden&&!at('').hidden&&panel.open);};\n const generate=()=>{\n  const goal=at('Goal'),consent=at('Consent'),run=at('Run'),out=at('Result');\n  el('companyDescription').value='SYNTHETIC_PRIVATE_COMPANY';\n  el('smartResume').value='SYNTHETIC_PRIVATE_CV';\n  const snapshot=()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie,el('companyDescription').value,el('smartResume').value]);\n  const before=snapshot(),original=window.fetch,originalOpen=XMLHttpRequest.prototype.open;let requests=0,submits=0;\n  const onSubmit=e=>{e.preventDefault();submits++;};\n  document.addEventListener('submit',onSubmit);\n  window.fetch=()=>{requests++;throw Error('Unexpected guidance request');};\n  XMLHttpRequest.prototype.open=function(){requests++;throw Error('Unexpected guidance XHR');};\n  try{\n   goal.value='conditions';goal.dispatchEvent(new Event('change',{bubbles:true}));\n   check(run.disabled&&!consent.checked&&!out.textContent);\n   consent.click();check(!run.disabled);run.click();\n   check(Boolean(out.textContent)&&!out.textContent.includes('SYNTHETIC_PRIVATE')&&run.type==='button');\n   check(requests===0&&submits===0&&snapshot()===before);\n  }finally{window.fetch=original;XMLHttpRequest.prototype.open=originalOpen;document.removeEventListener('submit',onSubmit);}\n };\n const login=async(a,role)=>{\n  if(!dialog.open)dialog.showModal();el('cloudSettings').open=true;\n  window.__pkaaNativeFixtureCaptcha();el('cloudEmail').value=a.email;el('cloudPassword').value=a.password;el('cloudLogin').click();\n  await until(()=>!el('cloudLogin').disabled&&currentUser?.id===a.id&&currentUser.rolesVerified===true);\n  check(currentUser.verifiedRoles.length===1&&currentUser.verifiedRoles[0]===role&&el('cloudPassword').value==='');\n  check(canPostAsEmployer()===(role==='employer'));reset();\n  if(role==='employer')await open();else denied();\n };\n const logout=async()=>{el('cloudLogout').click();await until(()=>!currentUser&&!el('cloudLogout').disabled);denied();check(!sessionStorage.getItem('pkaaAuthSession'));};\n try{\n  await until(()=>at('')&&typeof window.__pkaaNativeFixtureRefresh==='function');\n  stage='guest denial';check(!currentUser);denied();\n  stage='first login';await login(first,'employer');stage='first guidance';generate();\n  stage='first logout';await logout();\n  stage='second login';await login(second,'employer');stage='second guidance';generate();\n  stage='native refresh';await window.__pkaaNativeFixtureRefresh();check(currentUser?.id===second.id&&canPostAsEmployer());reset();generate();\n  stage='second logout';await logout();\n  stage='candidate login';await login(candidate,'candidate');denied();\n  stage='candidate logout';await logout();\n  stage='complete';await send(true);\n }catch{await send(false);}\n});\n";
 const script=scenario.replace('__REPORT__',()=>literal(route)).replace('__FIRST__',()=>literal(first)).replace('__SECOND__',()=>literal(second)).replace('__CANDIDATE__',()=>literal(candidate));
 new Script(script,{filename:'native-employer-scenario.js'});
 console.log('PASS native browser generated scenario syntax');
 assert.match(page,/<\/body>\s*<\/html>\s*$/i);
 page=page.replace(/<\/body>\s*<\/html>\s*$/i,m=>'<script>'+script+'</script>'+m);
 const dir=mkdtempSync(join(tmpdir(),'pkaa-native-employer-'));
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host){res.statusCode=403;res.end();return;}
  if(req.method==='GET'&&req.url==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:54321; base-uri 'none'; form-action 'none'");
   console.log('TRACE native employer fixture page served');res.end(page);return;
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
  timer=setTimeout(()=>rejectResult(Error('Native employer browser timeout')),90000);
  await result;
  console.log('PASS native full-page employer login, account switch, actual refresh handler, fresh consent, candidate denial and logout');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
