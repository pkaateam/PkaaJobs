// AI-R03-D: real Auth transitions drive the exact candidate component lifecycle in a disposable browser shell.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {Script} from 'node:vm';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
import {randomUUID} from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html=read('index.html');
const start=html.indexOf('<fieldset id="smartLocalPreparation"'),end=html.indexOf('</fieldset>',start)+11;
assert.ok(start>=0&&end>start);
const panel=html.slice(start,end);
const wiringStart=html.indexOf(' let localPreparation=null;'),wiringEnd=html.indexOf(' buttons.forEach(b=>b.onclick=()=>choose(b.dataset.tool));',wiringStart);
assert.ok(wiringStart>=0&&wiringEnd>wiringStart);
const wiring=html.slice(wiringStart,wiringEnd)+' buttons.forEach(b=>b.onclick=()=>choose(b.dataset.tool));';
const localeLine="document.querySelectorAll('[data-profile-en]').forEach(label=>{label.textContent=tr(label.dataset.profileEn,label.dataset.profileKm,label.dataset.profileZh);});";
assert.ok(html.includes(localeLine));
const modules=new Map(['ai-candidate-preparation.mjs','ai-candidate-workspace.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));

export async function runCandidateAuthBrowser(advance){
 assert.equal(typeof advance,'function');
 const route='/candidate-fixture/'+randomUUID();
 const generated="\nconst el=id=>document.getElementById(id);\nlet locale='en';\nconst buttons=[...el('smartOptions').querySelectorAll('button')];\n__WIRING__\nconst root=el('smartLocalPreparation'),dialog=el('pkaiTools'),goal=el('smartLocalPreparationGoal'),consent=el('smartLocalPreparationConsent'),run=el('smartLocalPreparationRun'),out=el('smartLocalPreparationResult');\nconst check=(condition)=>{if(!condition)throw Error('Assertion');};\nconst resetCheck=()=>check(!goal.value&&!consent.checked&&run.disabled&&!out.textContent);\nconst originalFetch=window.fetch.bind(window);\nlet unexpected=0;\nwindow.fetch=()=>{unexpected++;throw Error('Unexpected component request');};\nXMLHttpRequest.prototype.open=function(){unexpected++;throw Error('Unexpected component XHR');};\nconst transition=async label=>{\n const res=await originalFetch('__ROUTE__/'+label,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'omit',cache:'no-store',redirect:'error'});\n check(res.ok);const data=await res.json();check(data.ok===true&&Object.keys(data).length===1);\n window.dispatchEvent(new Event('pkaa-business-reset'));resetCheck();\n};\nconst generate=value=>{\n goal.value=value;goal.dispatchEvent(new Event('change',{bubbles:true}));check(run.disabled&&!consent.checked&&!out.textContent);\n consent.click();check(!run.disabled);run.click();check(Boolean(out.textContent));\n};\nlet stage='mount';\n(async()=>{\n for(let i=0;i<100&&root.hidden;i++)await new Promise(r=>setTimeout(r,25));\n check(!root.hidden);dialog.showModal();buttons[0].click();resetCheck();\n const before=JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie]);\n stage='first login';await transition('first-login');generate('evidence');\n stage='first logout';await transition('first-logout');check(!out.textContent);\n stage='second login';await transition('second-login');generate('practice');\n stage='second refresh';await transition('second-refresh');generate('requirements');\n stage='second logout';await transition('second-logout');\n stage='privacy';check(unexpected===0&&before===JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie]));check(el('smartResume').value==='SYNTHETIC_PRIVATE_CV'&&el('smartDraft').value==='SYNTHETIC_PRIVATE_DRAFT');\n await originalFetch('__ROUTE__/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok:true}),credentials:'omit'});\n})().catch(async()=>{await originalFetch('__ROUTE__/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ok:false,stage}),credentials:'omit'});});\n".replaceAll('__ROUTE__',route).replace('__WIRING__',()=>wiring);
 new Script(generated,{filename:'candidate-auth-scenario.js'});
 const stages=['first-login','first-logout','second-login','second-refresh','second-logout'];
 const reports=['mount','first login','first logout','second login','second refresh','second logout','privacy'];
 let index=0,busy=false;
 const dir=mkdtempSync(join(tmpdir(),'pkaa-candidate-auth-browser-'));
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host){res.statusCode=403;res.end();return;}
  if(req.method==='GET'&&req.url==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
   res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><dialog id="pkaiTools"><nav id="smartOptions"><button type="button" data-tool="smartCV">Candidate</button></nav><section id="smartCV"><select id="smartJob"><option>Fixture vacancy</option></select><textarea id="smartResume" hidden>SYNTHETIC_PRIVATE_CV</textarea><textarea id="smartDraft" hidden>SYNTHETIC_PRIVATE_DRAFT</textarea>'+panel+'</section></dialog><script type="module" src="/scenario.js"></script></html>');return;
  }
  if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(generated);return;}
  if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
  if(req.method!=='POST'||!req.url.startsWith(route+'/')){res.statusCode=404;res.end();return;}
  if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'){res.statusCode=403;res.end();return;}
  if(busy){res.statusCode=409;res.end();return;}
  busy=true;
  try{
   let body='';for await(const chunk of req){body+=chunk;if(body.length>256)throw Error('Oversized fixture report');}
   const data=JSON.parse(body),stage=req.url.slice(route.length+1);
   if(stage==='result'){
    if(data.ok!==true||index!==stages.length)throw Error('Browser assertion at '+(reports.includes(data.stage)?data.stage:'unclassified'));
    res.end('ok');resolveResult();return;
   }
   if(body!=='{}'||stage!==stages[index])throw Error('Unexpected fixture transition');
   await advance(stage);index++;
   console.log('PASS actual candidate Auth transition '+stage);
   res.setHeader('Content-Type','application/json');res.end('{"ok":true}');
  }catch{res.statusCode=500;res.end();rejectResult(Error('Candidate Auth browser failed at confirmed transition count '+index));}
  finally{busy=false;}
 });
 let chrome,timer,closed;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=390,844','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME}});
  closed=new Promise(resolve=>chrome.once('close',resolve));
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
  timer=setTimeout(()=>rejectResult(Error('Candidate Auth browser timeout; completed transitions '+index)),45000);
  await result;
  console.log('PASS same-browser real candidate Auth transitions, fresh consent, private-field isolation and no local guidance requests or storage');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
