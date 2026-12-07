// Disposable CI only; exact component source, synthetic sessions and responses.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
assert.equal(process.env.GITHUB_ACTIONS,'true');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf('function validateAdminAdvisorySummary(data)');
const end=html.indexOf('function administratorReportAdvice(d)',start);
assert.ok(start>=0&&end>start);
const source=html.slice(start,end);
assert.equal(source.split('const adminAdvisoryAuditReleased=false;').length,2);
const scenario=String.raw`
(async()=>{
 let stage='initial';
 const check=(v,name)=>{stage=name;if(!v)throw Error(name);};
 const root=document.querySelector('main');
 const scopes=['overview','company','vacancy','security'];
 let allowed=true,localeIndex=0,calls=[],refresh=async()=>{},response=true;
 const tr=(...labels)=>labels[localeIndex];
 const same=()=>allowed;
 const ensureSession=()=>refresh();
 const api=async(...args)=>{calls.push(args);return typeof response==='function'?response():response;};
 const make=new Function('document','tr','api','ensureSession',__SOURCE__+';return {ack:appendAdminAdvisoryAcknowledgment,report:appendAdminAdvisoryAuditReport,disclosure:appendAdministratorAdvisoryDisclosure};');
 const disabled=make(document,tr,api,ensureSession);
 for(let i=0;i<3;i++){
  localeIndex=i;document.documentElement.lang=['en','km','zh'][i];root.replaceChildren();
  for(const scope of scopes){check(disabled.disclosure(root,same,scope),'disclosure');check(disabled.ack(root,same,scope),'ack render');}
  check(disabled.report(root,same),'report render');
  check(root.querySelectorAll('[data-admin-human-review="required-not-confirmed"]').length===4,'oversight');
  for(const b of root.querySelectorAll('button')){
   check(b.disabled&&b.type==='button'&&b.textContent.length>0,'disabled named button');
   b.click();b.disabled=false;await b.onclick();b.disabled=true;
  }
  check(calls.length===0,'disabled no RPC');
  check(root.querySelectorAll('[role="status"]').length===5,'status regions');
  check(document.documentElement.scrollWidth<=innerWidth,'component overflow');
 }
 localeIndex=0;root.replaceChildren();
 const enabledSource=__SOURCE__.replace('const adminAdvisoryAuditReleased=false;','const adminAdvisoryAuditReleased=true;');
 const enabled=new Function('document','tr','api','ensureSession',enabledSource+';return {ack:appendAdminAdvisoryAcknowledgment,report:appendAdminAdvisoryAuditReport};')(document,tr,api,ensureSession);
 check(enabled.ack(root,same,'overview'),'enabled fixture');
 let button=root.querySelector('button');button.focus();check(document.activeElement===button,'keyboard focus target');
 let resume;refresh=()=>new Promise(r=>{resume=r;});button.click();check(button.disabled,'busy button');allowed=false;resume();await new Promise(r=>setTimeout(r,0));check(calls.length===0,'refresh revocation blocks RPC');
 allowed=true;refresh=async()=>{};root.replaceChildren();enabled.ack(root,same,'company');button=root.querySelector('button');
 await button.onclick();check(calls.length===1&&JSON.stringify(calls[0][2])==='{"p_scope":"company"}','scope-only payload');
 check(root.textContent.includes('human review is not confirmed'),'ack caveat');
 root.replaceChildren();enabled.report(root,same);button=root.querySelector('button');
 response={window_start:'2026-12-02',window_end:'2026-12-08',counts:{overview:2,company:0,vacancy:1,security:0}};
 await button.onclick();check(root.textContent.includes('Overview: 2')&&root.textContent.includes('not proof of human review'),'aggregate render');
 response={...response,actor_id:'PRIVATE-FIXTURE'};await button.onclick();
 check(root.textContent.includes('summary unavailable')&&!root.textContent.includes('PRIVATE-FIXTURE'),'malformed privacy rejection');
 let complete;response=()=>new Promise(r=>{complete=r;});const pending=button.onclick();await new Promise(r=>setTimeout(r,0));
 root.replaceChildren();complete({});await pending;check(root.childElementCount===0,'detached result discarded');
 await fetch('/result',{method:'POST',body:JSON.stringify({ok:true,width:innerWidth})});
})().catch(async()=>{await fetch('/result',{method:'POST',body:JSON.stringify({ok:false})});});
`;
const expected=new Set([1440,390,320]),seen=new Set();
const dir=mkdtempSync(join(tmpdir(),'pkaa-advisory-browser-'));
let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
const server=createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&req.url==='/'){
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><body style="margin:0">'+[...expected].map(w=>'<iframe title="Advisory component" src="/fixture" style="display:block;border:0;width:'+w+'px;height:844px"></iframe>').join(''));return;
 }
 if(req.method==='GET'&&req.url==='/fixture'){
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}main{max-width:100%;overflow-wrap:anywhere}button{max-width:100%;min-height:44px;white-space:normal}button:focus-visible{outline:2px solid}</style><main></main><script src="/scenario.js"></script></html>');return;
 }
 if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(scenario.replaceAll('__SOURCE__',()=>JSON.stringify(source)));return;}
 if(req.method==='POST'&&req.url==='/result'){
  let body='';req.on('data',d=>{body+=d;if(body.length>256)req.destroy();});req.on('end',()=>{
   res.end('ok');try{const x=JSON.parse(body);if(x.ok!==true||!expected.has(x.width))throw Error('fixture failed');seen.add(x.width);if(seen.size===expected.size)resolveResult();}catch{rejectResult(Error('Advisory component assertion failed'));}});return;
 }
 res.statusCode=404;res.end();
});
let chrome,timer;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1500,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
 chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
 timer=setTimeout(()=>rejectResult(Error('Advisory browser timeout')),45000);
 await result;console.log('PASS isolated advisory Chromium components at 1440, 390, 320 pixels; synthetic auth, three locales, disabled gate and privacy checks');
}finally{
 clearTimeout(timer);
 if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
 server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
}
