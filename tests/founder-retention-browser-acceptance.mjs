// Isolated CI-only Chromium acceptance; no production requests or accounts.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {assessRetentionGovernance} from '../server/proposals/privacy-retention-governance.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
assert.ok(read('../index.html').includes('const founderRetentionReleased=false;'));
const scenario=read('./founder-retention-browser-scenario.mjs');
const report={assessment:assessRetentionGovernance(JSON.parse(read('../docs/privacy-retention-governance.json'))),inventory:{scope:'privacy-review-metadata-only',retentionApproved:false,deletionEnabled:false,pendingRequests:7,underReviewRequests:2,closedRequests:1,reviewEvents:4,previousIntakeBuckets:3,previousReadBuckets:2,private:'PRIVATE-FIXTURE'}};
const modules=new Map(['/client/proposals/founder-retention-view.mjs','/client/proposals/founder-retention-client.mjs'].map(path=>[path,read('..'+path)]));
async function verify(width){
 const dir=mkdtempSync(join(tmpdir(),'pkaa-retention-browser-')),route='/result/'+randomUUID();
 let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const fixture='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'self\'; form-action \'none\'; base-uri \'none\'"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}main{max-width:100%;overflow-wrap:anywhere}button{max-width:100%;min-height:44px;white-space:normal}</style></head><body><main id="fixture"></main><script>window.retentionFixture='+JSON.stringify(report)+';window.reportFixture=r=>fetch('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(r)});</script><script type="module" src="/scenario.mjs"></script></body></html>';
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><body style="margin:0"><iframe title="Founder retention fixture" src="/fixture" style="display:block;border:0;width:'+width+'px;height:844px"></iframe></body></html>');return;}
  if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture);return;}
  if(req.method==='GET'&&(req.url==='/scenario.mjs'||modules.has(req.url))){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(req.url==='/scenario.mjs'?scenario:modules.get(req.url));return;}
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',d=>{body+=d;if(body.length>1024)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);if(r.ok===true)resolveResult();else rejectResult(Error('Retention assertion: '+String(r.stage||'unknown').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,100)));}catch{rejectResult(Error('Invalid fixture report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited before report')));
  timer=setTimeout(()=>rejectResult(Error('Retention fixture timed out')),30000);
  await result;console.log('PASS offline founder retention Chromium fixture '+width+'x844: read-only controls, locale, owner isolation and logout');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
for(const width of [1440,390,320])await verify(width);
