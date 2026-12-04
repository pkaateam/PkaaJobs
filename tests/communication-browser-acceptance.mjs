// Offline communication browser acceptance. No hosted requests or real accounts.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
const scenario=readFileSync(new URL('./communication-browser-scenario.mjs',import.meta.url),'utf8');
const recovery=readFileSync(new URL('./communication-browser-recovery.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
for(const gate of ['integratedCommunicationReleased','integratedInboxDashboardReleased','applicationMessagingReleased','integratedMessageRecoveryReleased'])assert.ok(html.includes('const '+gate+'=false;'));
async function verify(width){
 const dir=mkdtempSync(join(tmpdir(),'pkaa-comm-browser-')),route='/result/'+randomUUID();
 let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const fixture='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'self\'; img-src \'none\'; form-action \'none\'; base-uri \'none\'"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}#fixture{max-width:100%;overflow-wrap:anywhere}button,select,textarea{max-width:100%;min-height:44px;margin:4px}textarea{width:100%}section,li{max-width:100%}button{white-space:normal}label{display:block}</style></head><body><main id="fixture"></main><script>window.reportFixture=r=>fetch('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(r)});</script><script type="module" src="/scenario.mjs"></script></body></html>';
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),owner=id(21),other=id(22),applicationId=id(23),created_at='2026-12-03T00:00:00.123456Z';
 let stored=null,sends=0,receipts=0;
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><body style="margin:0"><iframe title="Communication fixture" src="/fixture" style="display:block;border:0;width:'+width+'px;height:844px"></iframe></body></html>');return;}
  if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture);return;}
  if(req.method==='GET'&&req.url==='/recovery'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture.replace('/scenario.mjs','/recovery.mjs'));return;}
  if(req.method==='GET'&&req.url==='/recovery.mjs'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(recovery);return;}
  if(req.method==='POST'&&req.url==='/recovery-api'){
   let raw='';req.on('data',d=>{raw+=d;if(raw.length>8192)req.destroy();});req.on('end',()=>{
    const reply=(status,body)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));};
    try{
     const x=JSON.parse(raw),b=x.input;
     if(![owner,other].includes(x.owner))return reply(403,{status:'denied'});
     if(x.path==='/counts'&&x.owner===owner)return reply(200,{sends,receipts});
     if(b.applicationId!==applicationId)return reply(400,{status:'invalid'});
     if(x.path==='/communication/application-thread')return reply(200,{status:'ok',applicationId,participantId:x.owner===owner?other:owner,messages:stored?[stored.message]:[],hasEarlier:false,nextCursor:null});
     if(x.path==='/communication/application-safety'&&b.action==='status')return reply(200,{status:'ok',applicationId,ownBlocked:false});
     if(x.path==='/communication/application-messages'&&x.owner===owner){
      sends++;if(stored||!b.body||!/^[0-9a-f-]{36}$/.test(b.requestId))return reply(409,{status:'conflict'});
      stored={requestId:b.requestId,message:{id:id(24),application_id:applicationId,sender_id:owner,body:b.body,created_at}};
      return reply(201,{status:'recorded',...stored,deliveryConfirmed:false,readConfirmed:false});
     }
     if(x.path==='/communication/application-receipt'&&x.owner===owner){
      receipts++;const confirmed=receipts>1&&stored?.requestId===b.requestId;
      return reply(200,{status:confirmed?'recorded':'unconfirmed',applicationId,requestId:b.requestId,messageId:confirmed?stored.message.id:null,deliveryConfirmed:false,readConfirmed:false});
     }
     return reply(404,{status:'not_found'});
    }catch{return reply(400,{status:'invalid'});}
   });return;
  }
  if(req.method==='GET'&&req.url==='/scenario.mjs'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(scenario);return;}
  if(req.method==='GET'&&/^\/client\/proposals\/[a-z0-9-]+\.mjs$/.test(req.url)){
   try{const body=readFileSync(new URL('..'+req.url,import.meta.url),'utf8');res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(body);}catch{res.statusCode=404;res.end();}return;
  }
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',d=>{body+=d;if(body.length>1024)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);if(r.ok===true)resolveResult();else rejectResult(Error('Communication assertion: '+String(r.stage||'unknown').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,100)));}catch{rejectResult(Error('Invalid fixture report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited before report')));
  timer=setTimeout(()=>rejectResult(Error('Communication fixture timed out')),45000);
  await result;console.log('PASS offline communication Chromium fixture '+width+'x844; candidate, employer and moderator interactions plus actual reload recovery');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
for(const width of [1440,390,320])await verify(width);
