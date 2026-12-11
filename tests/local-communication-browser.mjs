// Disposable real-provider communication browser bridge. Uses existing
// provider-verified synthetic sessions, actual review clients and real handler.
// Does not enable production website gates or simulate a browser login.
import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const uuid=/^[0-9a-f-]{36}$/i;
const routes=new Set(['/communication/application-inbox','/communication/application-thread','/communication/application-safety','/communication/application-read','/communication/application-messages','/communication/application-receipt','/communication-admin/reports','/communication-admin/evidence','/communication-admin/decisions','/communication-admin/audit']);
const labels=new Set(['boot','candidate-inbox','candidate-thread','candidate-logout','employer-inbox','employer-thread','employer-logout','admin-list','admin-evidence','admin-logout','layout','participant-terminal-write-denial','participant-cross-role-denial','participant-read-confirmation','administrator-cross-role-denial','anonymous-denial','active-employer-send','active-employer-receipt','active-recovery-reload','active-recovery-confirmation','active-candidate-read','active-candidate-block','active-candidate-unblock','active-logout','active-candidate-report','active-admin-review','active-admin-audit','complete']);
const script=String.raw`
import {mountApplicationCommunication} from '/client/proposals/application-communication-mount.mjs';
import {mountApplicationInboxDashboard} from '/client/proposals/application-inbox-dashboard.mjs';
import {createApplicationModerationClient,startApplicationModerationDashboard} from '/client/proposals/application-moderation-dashboard.mjs';
const fixture=window.fixture;delete window.fixture;
const root=document.getElementById('fixture'),origin='https://review.example.invalid';
let session=null,stage='boot',readReceipt=null,sendReceipt=null,reportReceipt=null,decisionReceipt=null,recoveryReceipt=null,sendAttempts=0;
const getSession=()=>session,ensureSession=async()=>{if(!session)throw Error('session absent');};
const config={enabled:true,origin,document,root,getSession,ensureSession,getLocale:()=> 'en',fetchImpl:async(url,opts)=>{
 const u=new URL(url);if(u.origin!==origin||u.search||u.hash||opts.method!=='POST')throw Error('Invalid bridge request');
 const response=await fetch(u.pathname,{...opts,credentials:'omit',redirect:'error',cache:'no-store'});
 if(u.pathname==='/communication/application-read'&&response.status===200)readReceipt=await response.clone().json();
 if(u.pathname==='/communication/application-messages'){
  sendAttempts++;
  if(response.status===201){
   sendReceipt=await response.clone().json();
   // The real handler has committed; simulate loss before the client sees
   // the response. No fabricated success, resend, or database mutation.
   await response.body?.cancel();throw Error('Synthetic interrupted response');
  }
 }
 if(u.pathname==='/communication/application-receipt'&&response.status===200)recoveryReceipt=await response.clone().json();
 if(u.pathname==='/communication/application-safety'&&JSON.parse(opts.body).action==='report'&&response.status===200)reportReceipt=await response.clone().json();
 if(u.pathname==='/communication-admin/decisions'&&response.status===200)decisionReceipt=await response.clone().json();
 return response;
}};
const btn=t=>[...root.querySelectorAll('button')].find(b=>b.textContent===t);
const click=t=>{const b=btn(t);if(!b||b.disabled)throw Error('control unavailable');b.click();};
const until=async(fn)=>{for(let i=0;i<240;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('condition unconfirmed');};
const check=x=>{if(!x)throw Error('assertion failed');};
const deny=async(path,input,token)=>{
 const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},credentials:'omit',redirect:'error',cache:'no-store',body:JSON.stringify(input)});
 check(response.status===403);await response.body?.cancel();
};
try{
 if(fixture.interactive){
  const configFor=identity=>({...config,applicationId:fixture.applicationId,safetyEnabled:true,recoveryStorage:sessionStorage});
  const recoveryKey='pkaa:message-receipt:v1:'+fixture.employer.id+':employer:'+fixture.applicationId;
  if(!fixture.resume){
  stage='active-employer-send';
  session={owner:fixture.employer.id,accessToken:fixture.employer.token,role:'employer',verified:true,generation:1};
  const employerView=mountApplicationCommunication(configFor(fixture.employer));
  check(await employerView.show());
  click('Check block status');await until(()=>root.querySelector('textarea[aria-label="Write a message"]'));
  const draft=root.querySelector('textarea[aria-label="Write a message"]');
  draft.value=fixture.sendBody;draft.dispatchEvent(new Event('input',{bubbles:true}));
  click('Record message');
  await until(()=>btn('Verify message receipt')&&!btn('Verify message receipt').disabled);
  check(sendAttempts===1&&sendReceipt?.status==='recorded');
  check(sessionStorage.getItem(recoveryKey)===sendReceipt.requestId);
  check(!root.querySelector('textarea[aria-label="Write a message"]'));
   stage='active-recovery-reload';
   employerView.destroy();check(root.childElementCount===0);
   location.reload();
  }else{
   stage='active-recovery-reload';
   check(performance.getEntriesByType('navigation')[0]?.type==='reload');
   check(sessionStorage.getItem(recoveryKey)===fixture.resume.requestId);
   check(sendAttempts===0);
   // The fresh document has no send-response object or old controller.
   session={owner:fixture.employer.id,accessToken:fixture.employer.token,role:'employer',verified:true,generation:4};
   const recoveredView=mountApplicationCommunication(configFor(fixture.employer));
   check(await recoveredView.show());
   check(!root.querySelector('textarea[aria-label="Write a message"]'));
   stage='active-recovery-confirmation';
   click('Verify message receipt');
   await until(()=>recoveryReceipt?.status==='recorded'&&root.textContent.includes(fixture.sendBody)&&btn('Check block status')&&!btn('Check block status').disabled);
   check(recoveryReceipt.messageId===fixture.resume.messageId&&sessionStorage.getItem(recoveryKey)===null&&sendAttempts===0);
  stage='active-employer-receipt';
  const receiptResponse=await config.fetchImpl(origin+'/communication/application-receipt',{method:'POST',headers:{authorization:'Bearer '+fixture.employer.token,'content-type':'application/json'},body:JSON.stringify({applicationId:fixture.applicationId,requestId:fixture.resume.requestId})});
  check(receiptResponse.status===200);
  const reconciled=await receiptResponse.json();
  check(reconciled.status==='recorded'&&reconciled.applicationId===fixture.applicationId&&reconciled.requestId===fixture.resume.requestId&&reconciled.messageId===fixture.resume.messageId&&reconciled.deliveryConfirmed===false&&reconciled.readConfirmed===false);
  await deny('/communication/application-receipt',{applicationId:fixture.applicationId,requestId:fixture.resume.requestId},fixture.candidate.token);
  session=null;recoveredView.sync();check(root.childElementCount===0);recoveredView.destroy();
  stage='active-candidate-read';
  session={owner:fixture.candidate.id,accessToken:fixture.candidate.token,role:'candidate',verified:true,generation:2};
  const candidateView=mountApplicationCommunication(configFor(fixture.candidate));
  check(await candidateView.show());check(root.textContent.includes(fixture.sendBody));
  readReceipt=null;click('Mark displayed messages as read');
  await until(()=>readReceipt?.status==='recorded'&&btn('Check block status')&&!btn('Check block status').disabled);
  check(readReceipt.marked===1);
  stage='active-candidate-block';
  click('Check block status');await until(()=>btn('Block conversation')&&!btn('Block conversation').disabled);
  click('Block conversation');await until(()=>btn('Unblock conversation')&&!btn('Unblock conversation').disabled);
  check(!root.querySelector('textarea[aria-label="Write a message"]'));
  stage='active-candidate-unblock';
  click('Unblock conversation');await until(()=>root.querySelector('textarea[aria-label="Write a message"]'));
  stage='layout';check(document.documentElement.scrollWidth<=innerWidth+1);
  stage='active-candidate-report';
  const incoming=root.querySelector('select[aria-label="Incoming message"]');
  const target=[...incoming.options].find(o=>o.textContent===fixture.sendBody);check(target);incoming.value=target.value;
  const reason=root.querySelector('textarea[aria-label="Report reason"]');reason.value='Synthetic browser report';reason.dispatchEvent(new Event('input',{bubbles:true}));
  click('Report message');await until(()=>reportReceipt?.status==='recorded'&&root.textContent.includes('Operation confirmed'));
  check(reportReceipt.messageId===target.value);
  stage='active-logout';session=null;candidateView.sync();check(root.childElementCount===0);candidateView.destroy();
  stage='active-admin-review';
  session={owner:fixture.admin.id,accessToken:fixture.admin.token,role:'admin',verifiedAdmin:true,generation:3};
  const request=createApplicationModerationClient(config),review=startApplicationModerationDashboard({...config,request});
  click('Search');
  const card=()=>[...root.querySelectorAll('section')].find(n=>n.textContent.includes(reportReceipt.reportId));
  await until(()=>card()?.querySelector('button'));
  card().querySelector('button').click();
  await until(()=>root.querySelector('textarea[aria-label="Review reason"]')&&root.textContent.includes(fixture.sendBody));
  const decisionReason=root.querySelector('textarea[aria-label="Review reason"]');
  decisionReason.value='Synthetic browser review';decisionReason.dispatchEvent(new Event('input',{bubbles:true}));
  check(btn('Record decision').disabled);root.querySelector('input[type=checkbox]').click();check(!btn('Record decision').disabled);
  click('Record decision');await until(()=>decisionReceipt?.status==='recorded'&&root.textContent.includes('Review recorded.'));
  check(decisionReceipt.reportId===reportReceipt.reportId&&decisionReceipt.event.decision==='resolved'&&decisionReceipt.event.reviewer_id===fixture.admin.id);
  stage='active-admin-audit';click('Search');await until(()=>[...card()?.querySelectorAll('button')??[]].some(b=>b.textContent==='Review history'));
  [...card().querySelectorAll('button')].find(b=>b.textContent==='Review history').click();
  await until(()=>root.textContent.includes(decisionReceipt.event.id));
  check(![...root.querySelectorAll('button')].some(b=>/suspend|delete/i.test(b.textContent)));
  session=null;review.sync();check(root.childElementCount===0);review.destroy();
  }

 }else{
 for(const role of ['candidate','employer']){
  const identity=fixture[role];session={owner:identity.id,accessToken:identity.token,role,verified:true,generation:role==='candidate'?1:2};
  const view=mountApplicationInboxDashboard({...config,loadDirectory:async scope=>{
   check(scope.owner===identity.id&&scope.role===role&&scope.ids.length===1&&scope.ids[0]===fixture.applicationId);
   return [{id:fixture.applicationId,title:'Synthetic release vacancy',status:'withdrawn'}];
  }});
  stage=role+'-inbox';check(view.sync());click('Load conversations');await until(()=>btn('Synthetic release vacancy'));
  stage=role+'-thread';click('Synthetic release vacancy');await until(()=>fixture.bodies.every(b=>root.textContent.includes(b)));
  stage='layout';check(document.documentElement.scrollWidth<=innerWidth+1);
  stage='participant-read-confirmation';
  const initialUnread=fixture.width===1440?1:0;
  check(root.textContent.includes('Unread on this page: '+initialUnread));
  readReceipt=null;click('Mark displayed messages as read');
  await until(()=>readReceipt?.status==='recorded'&&root.textContent.includes('Unread on this page: 0')&&btn('Mark displayed messages as read')&&!btn('Mark displayed messages as read').disabled);
  check(readReceipt.applicationId===fixture.applicationId&&readReceipt.marked===initialUnread);
  check(fixture.bodies.every(b=>root.textContent.includes(b)));
  stage='participant-terminal-write-denial';
  click('Check block status');
  await until(()=>root.textContent.includes('Operation confirmed')&&(btn('Block conversation')||btn('Unblock conversation')));
  check(!root.querySelector('textarea[aria-label="Write a message"]'));
  check(!btn('Record message'));
  stage='participant-cross-role-denial';await deny('/communication-admin/reports',{status:null,category:null,before:null,limit:25},identity.token);
  stage=role+'-logout';session=null;view.sync();check(root.childElementCount===0);view.destroy();
 }
 session={owner:fixture.admin.id,accessToken:fixture.admin.token,role:'admin',verifiedAdmin:true,generation:3};
 const request=createApplicationModerationClient(config),view=startApplicationModerationDashboard({...config,request});
 stage='admin-list';click('Search');await until(()=>btn('View reported message'));
 stage='admin-evidence';click('View reported message');await until(()=>root.textContent.includes(fixture.reportBody));
 stage='layout';check(document.documentElement.scrollWidth<=innerWidth+1);
 stage='administrator-cross-role-denial';await deny('/communication/application-inbox',{before:null,limit:25},fixture.admin.token);
 stage='admin-logout';session=null;view.sync();check(root.childElementCount===0);view.destroy();stage='anonymous-denial';await deny('/communication/application-thread',{applicationId:fixture.applicationId,before:null,limit:25},null);}
 if(fixture.interactive&&!fixture.resume){/* navigation pending; no completion report */}else{
 stage='complete';
 await fetch(fixture.report,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ok:true,stage})});
 }
}catch{await fetch(fixture.report,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ok:false,stage})});}
`;
export async function verifyLocalCommunicationBrowser({candidate,employer,admin,applicationId,bodies,reportBody,communication,width,interactive=false}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.ok((['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env)),'Unapproved disposable CI branch');
 assert.ok([1440,390].includes(width));assert.match(applicationId,uuid);
 assert.equal(typeof interactive,'boolean');
 assert.ok(Array.isArray(bodies)&&bodies.length===(interactive?1:2)&&bodies.every(x=>typeof x==='string'&&x.startsWith('Synthetic ')));
 if(!interactive)assert.ok(bodies.includes(reportBody));
 const sendBody='Synthetic browser message '+width;
 const identities=[candidate,employer,admin];for(const x of identities){assert.match(x.id,uuid);assert.match(x.token,/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);}
 assert.equal(new Set(identities.map(x=>x.id)).size,3);
 assert.equal(typeof communication,'function');
 const dir=mkdtempSync(join(tmpdir(),'pkaa-live-comm-')),report='/result/'+randomUUID();
 let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const makeFixture=resume=>{
 const config=JSON.stringify({candidate,employer,admin,applicationId,bodies,reportBody,report,width,interactive,sendBody,resume}).replaceAll('<','\\u003c');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'self\'; frame-src \'self\'; form-action \'none\'; base-uri \'none\'"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}main{max-width:100%;overflow-wrap:anywhere}button,select,textarea{max-width:100%;min-height:44px;margin:4px}textarea{width:100%}button{white-space:normal}</style></head><body><main id="fixture"></main><script>window.fixture='+config+'</script><script type="module" src="/scenario.mjs"></script></body></html>';
 };
 let recordedRequest=null,sendRequests=0,reloadDocuments=0,confirmedRecoveryRequests=0;
 let scopedReportId=null,scopedMessageId=null;
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  try{
   const host='127.0.0.1:'+server.address().port;
   if(req.headers.host!==host){res.statusCode=403;res.end();return;}
   if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><body style="margin:0"><iframe title="Local communication" src="/fixture" style="border:0;width:'+width+'px;height:844px"></iframe></body></html>');return;}
   if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');const resume=interactive&&recordedRequest&&scopedMessageId?{requestId:recordedRequest,messageId:scopedMessageId}:null;if(resume)reloadDocuments++;res.end(makeFixture(resume));return;}
   if(req.method==='GET'&&req.url==='/scenario.mjs'){res.setHeader('Content-Type','text/javascript');res.end(script);return;}
   if(req.method==='GET'&&/^\/client\/proposals\/[a-z0-9-]+\.mjs$/.test(req.url)){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;}
   if(req.method!=='POST'||(req.url!==report&&!routes.has(req.url))){res.statusCode=404;res.end();return;}
   // Never synthesize a trusted review Origin for a cross-origin request.
   if(req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
   if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')){res.statusCode=400;res.end();return;}
   let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>8192)throw Error('Request too large');}
   if(req.url===report){
    const r=JSON.parse(raw);res.end('ok');if(r.ok===true&&r.stage==='complete'&&(!interactive||sendRequests===1&&reloadDocuments===1&&confirmedRecoveryRequests>=1))resolveResult();else rejectResult(Error('Local communication browser stage '+(labels.has(r.stage)?r.stage:'unknown')));return;
   }
   const auth=req.headers.authorization;if(!identities.some(x=>auth==='Bearer '+x.token)){res.statusCode=403;res.end();return;}
   const input=JSON.parse(raw);
   if(req.url==='/communication/application-safety'&&(!['status',...(interactive?['block','unblock','report']:[])].includes(input.action)||input.applicationId!==applicationId)){res.statusCode=403;res.end();return;}
   if(req.url==='/communication/application-messages')sendRequests++;
   if(req.url==='/communication/application-messages'&&(!interactive||recordedRequest!==null||auth!=='Bearer '+employer.token||input.applicationId!==applicationId||input.body!==sendBody)){res.statusCode=403;res.end();return;}
   if(req.url==='/communication/application-receipt'&&(!interactive||auth!=='Bearer '+employer.token||input.applicationId!==applicationId||recordedRequest===null||input.requestId!==recordedRequest)){res.statusCode=403;res.end();return;}
   if(req.url==='/communication/application-safety'&&input.action==='report'&&(!interactive||auth!=='Bearer '+candidate.token||!scopedMessageId||input.messageId!==scopedMessageId||input.category!=='spam'||input.reason!=='Synthetic browser report')){res.statusCode=403;res.end();return;}
   if(['/communication-admin/decisions','/communication-admin/audit'].includes(req.url)&&(!interactive||auth!=='Bearer '+admin.token||!scopedReportId||input.reportId!==scopedReportId||req.url.endsWith('/decisions')&&(input.decision!=='resolved'||input.confirmation!==true||input.reason!=='Synthetic browser review'))){res.statusCode=403;res.end();return;}
   if(req.url==='/communication/application-read'&&JSON.parse(raw).applicationId!==applicationId){res.statusCode=403;res.end();return;}
   const response=await communication(new Request('https://review.example.invalid'+req.url,{method:'POST',headers:{origin:'https://review.example.invalid',authorization:auth,'content-type':'application/json'},body:raw}));
   if(req.url==='/communication/application-messages'&&response.status===201){assert.match(input.requestId,uuid);recordedRequest=input.requestId;}
   const payload=await response.text();
   if(req.url==='/communication/application-messages'&&response.status===201)scopedMessageId=JSON.parse(payload).message.id;
   if(req.url==='/communication/application-safety'&&input.action==='report'&&response.status===200)scopedReportId=JSON.parse(payload).reportId;
   if(req.url==='/communication/application-receipt'&&response.status===200&&JSON.parse(payload).status==='recorded')confirmedRecoveryRequests++;
   res.statusCode=response.status;res.setHeader('Content-Type','application/json');res.end(payload);
  }catch{if(!res.headersSent)res.statusCode=503;res.end();}
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  // Prove the fixture origin boundary before loading any synthetic credentials.
  const localOrigin='http://127.0.0.1:'+server.address().port;
  for(const headers of [{origin:'https://foreign.example.invalid','content-type':'application/json'},{'content-type':'application/json'}]){
   const rejected=await fetch(localOrigin+report,{method:'POST',headers,body:JSON.stringify({ok:true,stage:'complete'}),redirect:'error'});
   assert.equal(rejected.status,403);await rejected.body?.cancel();
  }
  const wrongType=await fetch(localOrigin+report,{method:'POST',headers:{origin:localOrigin,'content-type':'text/plain'},body:'{}',redirect:'error'});
  assert.equal(wrongType.status,400);await wrongType.body?.cancel();
  console.log('PASS disposable communication fixture origin boundary and malformed content-type refusal');

  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited before report')));
  timer=setTimeout(()=>rejectResult(Error('Local communication browser timed out')),90000);
  await result;console.log('PASS real provider-issued credentials through communication browser bridge '+width+(interactive?'; active employer message with actual reload after interrupted response, candidate read/block/unblock/report, administrator review/audit and logout DOM cleanup':'; participant inbox/thread, explicit read confirmation, moderator evidence, logout DOM cleanup'));
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
