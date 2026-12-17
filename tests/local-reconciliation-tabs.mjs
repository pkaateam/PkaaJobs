// Disposable loopback Chromium fixture: real Web Locks and shared localStorage, mock review transport only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'].includes(process.env.GITHUB_REF) || (
   process.env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs' &&
   process.env.GITHUB_EVENT_NAME==='push' &&
   [ 'refs/heads/develop/ux-r58-int-r01-authoritative-recovery', 'refs/heads/develop/riwa-r01-e01-a02-runtime-optimization' ].includes(process.env.GITHUB_REF) &&
   process.env.GITHUB_WORKFLOW_REF==='pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@'+process.env.GITHUB_REF &&
   process.env.GITHUB_JOB==='runtime'
 ),'Unapproved disposable runtime branch');
const route='/result/'+randomUUID();
const actor=randomUUID(),invocation=randomUUID(),reviewA=randomUUID(),reviewB=randomUUID();
const config=JSON.stringify({route,actor,invocation,reviewA,reviewB});
const modules=new Set(['/client/proposals/vacancy-scheduler-reconciliation-view.mjs','/client/proposals/vacancy-import-admin-client.mjs']);
const tabPage=`<!doctype html><meta charset="utf-8"><main id="root"></main><script type="module">
import {startVacancySchedulerReconciliation} from '/client/proposals/vacancy-scheduler-reconciliation-view.mjs';
const cfg=${config},root=document.querySelector('main'),isA=location.pathname==='/a',reviewId=isA?cfg.reviewA:cfg.reviewB;
const startedAt='2026-12-04T10:05:00.000Z';
let view,calls=0,receiptCalls=0,release=null;
const flags={reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
const find=text=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});
function mount(){
 view?.destroy();
 view=startVacancySchedulerReconciliation({enabled:true,allowReview:true,allowReceipt:true,reviewerId:cfg.actor,origin:'https://fixture.invalid',document,root,getSession:()=>({owner:cfg.actor,generation:1,verifiedAdmin:true,accessToken:'a.b.c'}),ensureSession:async()=>{},makeId:()=>reviewId,fetchImpl:async(url,o)=>{
  const ref=JSON.parse(o.body);
  if(url.endsWith('/scheduler-reconciliation-review')){
   if(ref.reviewId!==reviewId||ref.invocationId!==cfg.invocation||ref.startedAt!==startedAt||ref.confirmation!==true)throw Error('Invalid fixture request');
   calls++;await new Promise(r=>{release=r;});
   const {confirmation,...identity}=ref;
   return response({...identity,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...flags});
  }
  if(!url.endsWith('/scheduler-reconciliation-receipt'))throw Error('Unexpected fixture transport');
  const pending=JSON.parse(localStorage.getItem('pkaajobs:scheduler-reconciliation-pending:v1:'+cfg.actor)||'null');
  if(!pending||Object.keys(ref).sort().join(',')!=='invocationId,reviewId,startedAt'||ref.invocationId!==cfg.invocation||ref.startedAt!==startedAt||ref.reviewId!==pending.reviewId||ref.invocationId!==pending.invocationId||ref.startedAt!==pending.startedAt)throw Error('Invalid recovery fixture reference');
  receiptCalls++;
  return response({...ref,status:'review-recorded',historicalOnly:true,workerTerminationVerified:true,reviewedAt:'2026-12-04T10:05:20.000Z',terminatedAt:'2026-12-04T10:05:10.000Z',observedAt:'2026-12-04T10:05:15.000Z',evidenceDigest:'a'.repeat(64),recordedCount:1,emptyCount:0,...flags});
 }});
}
function prepare(){const fields=root.querySelectorAll('input[type=text]');for(const [i,v] of [cfg.invocation,startedAt].entries()){fields[i].value=v;fields[i].dispatchEvent(new Event('input'));}root.querySelector('input[type=checkbox]').checked=true;}
mount();
window.fixture={mount,prepare,submit:()=>find('Record review').click(),lookup:()=>find('Check historical receipt').click(),calls:()=>calls,receiptCalls:()=>receiptCalls,finish:()=>release(),blocked:()=>!find('Record review'),warning:()=>!!root.querySelector('[role=alert]'),settled:()=>root.querySelector('[role=status]')?.textContent!=='Checking…',recorded:()=>root.querySelector('[role=status]')?.textContent==='Review recorded. Check the historical receipt before further reviews.',evidence:()=>[...root.querySelectorAll('dd')].some(n=>n.textContent==='a'.repeat(64)),destroy:()=>view.destroy()};
</script>`;
const stages=['boot','windows-open','tabs-mounted','lock-held','contention-denied','lock-released','single-winner','review-settled','receipt-recovered','complete'];
const mainPage=`<!doctype html><meta charset="utf-8"><script type="module">
const cfg=${config},key='pkaajobs:scheduler-reconciliation-pending:v1:'+cfg.actor;
let stage='boot';
const report=(ok)=>fetch(cfg.route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({stage,...(ok===undefined?{}:{ok})})});
async function mark(next){stage=next;await report();}
const check=(ok)=>{if(!ok)throw Error('Fixture assertion failed');};
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Fixture condition timed out');}
let a,b,release;
try{
 await mark('boot');
 check(isSecureContext&&typeof navigator.locks?.request==='function');
 a=window.open('/a','pkaa-review-a');b=window.open('/b','pkaa-review-b');
 check(a&&b&&a!==b&&a!==window&&b!==window);
 await mark('windows-open');
 await until(()=>a.fixture&&b.fixture);
 await mark('tabs-mounted');
 const A=a.fixture,B=b.fixture;
 // A third context holds the actual exclusive lock while both tabs attempt review.
 let acquired=false;
 const held=navigator.locks.request(key,{mode:'exclusive'},async()=>{acquired=true;await new Promise(r=>{release=r;});});
 await until(()=>acquired);
 await mark('lock-held');
 A.prepare();B.prepare();A.submit();B.submit();
 await until(()=>A.warning()&&B.warning());
 check(A.calls()===0&&B.calls()===0&&localStorage.getItem(key)===null);
 await mark('contention-denied');
 release();release=null;await held;
 await mark('lock-released');
 A.mount();B.mount();A.prepare();B.prepare();A.submit();B.submit();
 await until(()=>A.calls()+B.calls()===1&&A.blocked()&&B.blocked()&&localStorage.getItem(key)!==null);
 await mark('single-winner');
 const winner=A.calls()===1?A:B,loser=winner===A?B:A;
 const pending=JSON.parse(localStorage.getItem(key));
 check(pending.reviewId===(winner===A?cfg.reviewA:cfg.reviewB)&&pending.invocationId===cfg.invocation);
 winner.finish();await until(()=>winner.settled()&&loser.settled());
 check(winner.recorded()&&A.calls()+B.calls()===1&&localStorage.getItem(key)!==null);
 await mark('review-settled');
 // Reopen the losing tab against the shared reservation and recover only that exact receipt.
 loser.mount();check(loser.blocked());loser.lookup();
 await until(()=>loser.evidence()&&localStorage.getItem(key)===null);
 check(loser.receiptCalls()===1&&A.calls()+B.calls()===1);
 await mark('receipt-recovered');
 A.destroy();B.destroy();
 stage='complete';await report(true);
}catch{await report(false);}
finally{release?.();a?.close();b?.close();}
</script>`;
let settle,lastStage='not-requested';
const result=new Promise(resolve=>{settle=resolve;});
const server=createServer(async(req,res)=>{
 const host='127.0.0.1:'+server.address().port;
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.headers.host!==host){res.writeHead(403).end();return;}
 if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;}
 if(req.method==='GET'&&['/','/a','/b'].includes(req.url)){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(req.url==='/'?mainPage:tabPage);return;}
 if(req.method==='POST'&&req.url===route&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'){
  try{let body='';for await(const chunk of req){body+=chunk;if(body.length>128)throw Error('Oversized report');}const report=JSON.parse(body);assert.ok(stages.includes(report.stage));assert.ok(Object.keys(report).sort().join(',')===(report.ok===undefined?'stage':'ok,stage'));assert.ok(report.ok===undefined||typeof report.ok==='boolean');lastStage=report.stage;console.log('Multi-tab fixture stage '+lastStage);res.end('ok');if(report.ok!==undefined)settle(report.ok===true&&report.stage==='complete');}catch{res.writeHead(400).end();settle(false);}return;
 }
 res.writeHead(404).end();
});
let chrome,closed,timer,cleanupTimer,dir;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 dir=mkdtempSync(join(tmpdir(),'pkaa-reconciliation-tabs-'));
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--disable-popup-blocking','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'http://127.0.0.1:'+server.address().port+'/'],{detached:true,stdio:'ignore',env:{PATH:process.env.PATH,HOME:process.env.HOME}});
 closed=new Promise(resolve=>chrome.once('close',resolve));chrome.once('error',()=>settle(false));chrome.once('exit',()=>settle(false));
 timer=setTimeout(()=>settle(false),45000);
 assert.equal(await result,true,'Real multi-tab recovery acceptance failed at '+lastStage);
}finally{
 clearTimeout(timer);
 try{
  if(chrome?.pid>1){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}}
  if(closed)assert.equal(await Promise.race([closed.then(()=>true),new Promise(resolve=>{cleanupTimer=setTimeout(()=>resolve(false),10000);})]),true,'Browser cleanup unconfirmed');
 }finally{
  clearTimeout(cleanupTimer);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  if(dir)rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:150});
 }
}
console.log('PASS real Chromium multi-tab exclusive lock contention, single review transport and matching shared receipt recovery');
