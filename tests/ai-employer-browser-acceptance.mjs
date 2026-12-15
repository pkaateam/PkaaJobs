// AI-R04-C: actual committed employer component and index hook in a disposable browser shell.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {Script} from 'node:vm';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_EMPLOYER_BROWSER_OPT_IN,'disposable-employer-component-only');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('index.html'),patch=JSON.parse(read('docs/ai-r04-b-index-extension.json'));
assert.equal(html.split(patch.addition+patch.anchor).length,2);
const modules=new Map(['ai-employer-preparation.mjs','ai-employer-workspace.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const generated="\nconst el=id=>document.getElementById(id);\nlet locale='en',account=null,currentUser=null;\nconst canPostAsEmployer=()=>currentUser?.rolesVerified===true&&currentUser.verifiedRoles.includes('employer');\n__WIRING__\nconst panel=el('employerVacancies');\nconst originalFetch=window.fetch.bind(window),originalOpen=XMLHttpRequest.prototype.open;\nconst check=(v)=>{if(!v)throw Error('Employer browser assertion');};\nconst tick=()=>new Promise(r=>setTimeout(r,60));\nlet stage='mount';\n(async()=>{\n for(let i=0;i<100&&!el('localEmployerPreparation');i++)await new Promise(r=>setTimeout(r,25));\n const root=el('localEmployerPreparation'),goal=el('localEmployerPreparationGoal'),consent=el('localEmployerPreparationConsent'),run=el('localEmployerPreparationRun'),clear=el('localEmployerPreparationClear'),out=el('localEmployerPreparationResult');\n check(root&&goal&&consent&&run&&clear&&out);\n const reset=()=>check(!goal.value&&!consent.checked&&run.disabled&&!out.textContent);\n const role=(owner,role,verified,accountOwner=owner)=>{\n  currentUser=owner?{id:owner,rolesVerified:verified,verifiedRoles:[role]}:null;\n  account=accountOwner?{user:{id:accountOwner}}:null;\n  window.dispatchEvent(new Event('pkaa-business-auth-change'));\n };\n const language=value=>{locale=value;document.documentElement.lang=value;window.dispatchEvent(new Event('pkaa-auth-locale'));};\n const choose=value=>{goal.value=value;goal.dispatchEvent(new Event('change',{bubbles:true}));};\n const generate=()=>{choose('duties');consent.click();check(!run.disabled);run.click();check(Boolean(out.textContent));};\n const snapshot=()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie,el('privateApplicant').value,el('privateVacancy').value]);\n const before=snapshot();let requests=0,submissions=0;\n window.fetch=()=>{requests++;throw Error('Unexpected request');};\n XMLHttpRequest.prototype.open=function(){requests++;throw Error('Unexpected XHR');};\n document.addEventListener('submit',e=>{e.preventDefault();submissions++;});\n try{\n  stage='role gating';reset();check(root.hidden);\n  for(const tuple of [['candidate-a','candidate',true],['admin-a','admin',true],['employer-a','employer',false],['employer-a','employer',true,'other']]){\n   role(...tuple);check(root.hidden);reset();\n  }\n  role('employer-a','employer',true);check(!root.hidden);reset();\n  stage='three locales and goals';\n  for(const lang of ['en','km','zh-Hans']){\n   language(lang);reset();const outputs=[];\n   for(const value of ['duties','conditions','inclusive-wording']){\n    choose(value);check(run.disabled&&!consent.checked);run.click();check(!out.textContent);\n    consent.click();check(!run.disabled);run.focus();check(document.activeElement===run);\n    run.click();check(Boolean(out.textContent));outputs.push(out.textContent);\n    check(run.type==='button'&&clear.type==='button'&&out.getAttribute('role')==='status'&&out.getAttribute('aria-live')==='polite');\n   }\n   check(new Set(outputs).size===3);\n   check(lang==='en'?/main duties/.test(outputs[0]):lang==='km'?/\\p{Script=Khmer}/u.test(outputs[0]):/\\p{Script=Han}/u.test(outputs[0]));\n   check(panel.scrollWidth<=panel.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1);\n  }\n  stage='consent';language('en');generate();consent.click();check(!out.textContent&&!consent.checked&&run.disabled);\n  generate();clear.click();reset();generate();choose('conditions');check(!out.textContent&&!consent.checked&&run.disabled);\n  stage='lifecycle';\n  for(const event of ['pkaa-business-reset','pkaa-local-preparation-session-refresh','pagehide','pkaa-auth-locale']){\n   generate();window.dispatchEvent(new Event(event));reset();\n  }\n  generate();role('employer-b','employer',true);reset();\n  generate();role('employer-b','candidate',true);reset();check(root.hidden);\n  role('employer-b','employer',true);generate();panel.open=false;await tick();reset();\n  panel.open=true;await tick();reset();generate();\n  stage='privacy';check(!out.textContent.includes('SYNTHETIC_PRIVATE')&&requests===0&&submissions===0&&snapshot()===before);\n  await originalFetch('/result',{method:'POST',body:JSON.stringify({ok:true,width:innerWidth,cases:9}),credentials:'omit'});\n }finally{window.fetch=originalFetch;XMLHttpRequest.prototype.open=originalOpen;}\n})().catch(async()=>{await originalFetch('/result',{method:'POST',body:JSON.stringify({ok:false,width:innerWidth,stage}),credentials:'omit'});});\n".replace('__WIRING__',()=>patch.addition);
new Script(generated,{filename:'employer-component-scenario.js'});
console.log('PASS generated employer browser scenario syntax');
const expected=new Set([1440,390,320]),seen=new Set();
const dir=mkdtempSync(join(tmpdir(),'pkaa-employer-browser-'));
let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
const stages=['mount','role gating','three locales and goals','consent','lifecycle','privacy'];
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 const host='127.0.0.1:'+server.address().port;
 if(req.headers.host!==host){res.statusCode=403;res.end();return;}
 if(req.method==='GET'&&req.url==='/'){
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><body style="margin:0">'+[...expected].map(w=>'<iframe title="Employer component" src="/fixture" style="display:block;border:0;width:'+w+'px;height:844px"></iframe>').join(''));return;
 }
 if(req.method==='GET'&&req.url==='/fixture'){
  res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}details{width:100%;max-width:720px;padding:8px;overflow-wrap:anywhere}fieldset{min-width:0;max-width:100%}select,button,textarea{max-width:100%}button{min-height:44px;white-space:normal}button:focus-visible{outline:2px solid}</style><form><details id="employerVacancies" open><summary>Employer vacancies</summary><textarea id="privateApplicant" hidden>SYNTHETIC_PRIVATE_APPLICANT</textarea><textarea id="privateVacancy" hidden>SYNTHETIC_PRIVATE_VACANCY</textarea></details></form><script type="module" src="/scenario.js"></script></html>');return;
 }
 if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(generated);return;}
 if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
 if(req.method!=='POST'||req.url!=='/result'){res.statusCode=404;res.end();return;}
 if(req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 try{
  let body='';for await(const chunk of req){body+=chunk;if(body.length>256)throw Error('Oversized report');}
  const data=JSON.parse(body);res.end('ok');
  if(data.ok!==true||data.cases!==9||!expected.has(data.width)||seen.has(data.width)){const stage=stages.includes(data.stage)?data.stage:'unclassified';throw Error('Employer component assertion failed: '+stage);}
  seen.add(data.width);console.log('PASS employer browser viewport '+data.width+' px: nine goal-language cases');
  if(seen.size===expected.size)resolveResult();
 }catch(e){if(!res.headersSent)res.statusCode=500;res.end();rejectResult(Error(stages.some(s=>e.message==='Employer component assertion failed: '+s)?e.message:'Employer component report rejected'));}
});
let chrome,timer,closed;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1500,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME}});
 closed=new Promise(resolve=>chrome.once('close',resolve));chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
 timer=setTimeout(()=>rejectResult(Error('Employer browser timeout; completed viewports '+seen.size)),45000);
 await result;
 console.log('PASS employer Chromium 27 goal-language combinations, role gating, consent, actual hook lifecycle, privacy and no submission or storage');
}finally{
 clearTimeout(timer);
 if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
 server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
}
