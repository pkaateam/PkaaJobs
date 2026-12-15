// Disposable real Auth transitions drive exact employer component and native mount hook.
// Browser receives only synthetic aliases and verified role labels, never credentials.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {Script} from 'node:vm';
import {randomUUID} from 'node:crypto';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const patch=JSON.parse(read('docs/ai-r04-b-index-extension.json'));
assert.equal(read('index.html').split(patch.addition+patch.anchor).length,2);
const modules=new Map(['ai-employer-preparation.mjs','ai-employer-workspace.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const stages=['first-login','first-logout','second-login','second-refresh','second-logout','candidate-login','candidate-logout'];
const reports=['mount',...stages,'privacy'];
export async function runEmployerAuthBrowser(advance){
 assert.equal(typeof advance,'function');
 const route='/employer-auth-fixture/'+randomUUID();
 const generated="\nconst el=id=>document.getElementById(id);\nlet locale='en',account=null,currentUser=null;\nconst canPostAsEmployer=()=>currentUser?.rolesVerified===true&&currentUser.verifiedRoles.includes('employer');\n__WIRING__\nconst originalFetch=window.fetch.bind(window),originalOpen=XMLHttpRequest.prototype.open;\nconst check=v=>{if(!v)throw Error('Employer Auth component assertion');};\nlet stage='mount';\n(async()=>{\n for(let i=0;i<100&&!el('localEmployerPreparation');i++)await new Promise(r=>setTimeout(r,25));\n const root=el('localEmployerPreparation'),goal=el('localEmployerPreparationGoal'),consent=el('localEmployerPreparationConsent'),run=el('localEmployerPreparationRun'),out=el('localEmployerPreparationResult');\n check(root&&goal&&consent&&run&&out);\n const reset=()=>check(!goal.value&&!consent.checked&&run.disabled&&!out.textContent);\n const snapshot=()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie,el('privateApplicant').value,el('privateVacancy').value]);\n const before=snapshot();let requests=0,submissions=0;\n window.fetch=()=>{requests++;throw Error('Unexpected guidance request');};\n XMLHttpRequest.prototype.open=function(){requests++;throw Error('Unexpected guidance XHR');};\n document.addEventListener('submit',e=>{e.preventDefault();submissions++;});\n const transition=async(name,expectedOwner,expectedRole)=>{\n  stage=name;\n  const res=await originalFetch('__ROUTE__/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});\n  check(res.ok);const data=await res.json();\n  check(Object.keys(data).sort().join(',')==='identity,role'&&data.identity===expectedOwner&&data.role===expectedRole);\n  account=data.identity?{user:{id:data.identity}}:null;\n  currentUser=data.identity?{id:data.identity,rolesVerified:true,verifiedRoles:[data.role]}:null;\n  window.dispatchEvent(new Event(name==='second-refresh'?'pkaa-local-preparation-session-refresh':'pkaa-business-auth-change'));\n  reset();check(root.hidden===(expectedRole!=='employer'));\n };\n const generate=()=>{\n  goal.value='conditions';goal.dispatchEvent(new Event('change',{bubbles:true}));check(run.disabled&&!consent.checked);\n  consent.click();check(!run.disabled);run.click();check(Boolean(out.textContent));\n };\n try{\n  check(root.hidden);reset();\n  await transition('first-login','first','employer');generate();\n  await transition('first-logout',null,null);\n  await transition('second-login','second','employer');generate();\n  await transition('second-refresh','second','employer');generate();\n  await transition('second-logout',null,null);\n  await transition('candidate-login','candidate','candidate');\n  await transition('candidate-logout',null,null);\n  stage='privacy';check(snapshot()===before&&requests===0&&submissions===0);\n  await originalFetch('__ROUTE__/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok:true}),credentials:'omit'});\n }finally{window.fetch=originalFetch;XMLHttpRequest.prototype.open=originalOpen;}\n})().catch(async()=>{await originalFetch('__ROUTE__/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok:false,stage}),credentials:'omit'});});\n".replaceAll('__ROUTE__',route).replace('__WIRING__',()=>patch.addition);
 new Script(generated,{filename:'employer-auth-component-scenario.js'});
 console.log('PASS generated employer Auth scenario syntax');
 let index=0,busy=false;
 const dir=mkdtempSync(join(tmpdir(),'pkaa-employer-auth-'));
 let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host){res.statusCode=403;res.end();return;}
  if(req.method==='GET'&&req.url==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
   res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>fieldset{min-width:0;overflow-wrap:anywhere}select,button{max-width:100%}</style><form><details id="employerVacancies" open><summary>Employer vacancies</summary><textarea id="privateApplicant" hidden>SYNTHETIC_PRIVATE_APPLICANT</textarea><textarea id="privateVacancy" hidden>SYNTHETIC_PRIVATE_VACANCY</textarea></details></form><script type="module" src="/scenario.js"></script></html>');return;
  }
  if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(generated);return;}
  if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
  if(req.method!=='POST'||!req.url.startsWith(route+'/')||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'){res.statusCode=403;res.end();return;}
  try{
   let body='';for await(const chunk of req){body+=chunk;if(body.length>256)throw Error('Oversized fixture report');}
   const data=JSON.parse(body),label=req.url.slice(route.length+1);
   if(label==='result'){
    res.end('ok');
    if(data.ok===true&&index===stages.length&&!busy)resolveResult();else{console.error('FAIL employer browser stage: '+(reports.includes(data.stage)?data.stage:'unknown'));rejectResult(Error('Employer Auth browser assertion failed'));}
    return;
   }
   assert.ok(!busy&&label===stages[index]&&Object.keys(data).length===0);
   busy=true;
   try{
    const state=await advance(label);
    assert.deepEqual(Object.keys(state).sort(),['identity','role']);
    assert.ok([null,'first','second','candidate'].includes(state.identity)&&[null,'employer','candidate'].includes(state.role));
    index++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(state));
   }finally{busy=false;}
  }catch{if(!res.headersSent)res.statusCode=500;res.end();console.error('FAIL employer Auth fixture transition '+(stages[index]??'complete'));rejectResult(Error('Employer Auth fixture rejected'));}
 });
 let chrome,timer,closed;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=390,844','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  closed=new Promise(resolve=>chrome.once('close',resolve));chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
  timer=setTimeout(()=>rejectResult(Error('Employer Auth browser timeout; completed transitions '+index)),90000);
  await result;console.log('PASS same-browser real employer Auth transitions, candidate denial, fresh consent, private-field isolation and no guidance requests or storage');
 }finally{
  clearTimeout(timer);if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
