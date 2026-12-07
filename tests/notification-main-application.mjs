import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const gate='const sharedNotificationCenterReleased=false;';
assert.equal(html.split(gate).length-1,1,'shared notification release gate must remain explicit and closed');
const blockStart=html.indexOf(gate),blockEnd=html.indexOf('\n}',blockStart);
assert.ok(blockStart>=0&&blockEnd>blockStart,'main application integration block exists');
const block=html.slice(blockStart,blockEnd+2);
assert.match(block,/if\(sharedNotificationCenterReleased===true\)/);
assert.match(block,/createElement\('div'\),employerRoot=document\.createElement\('div'\)/);
assert.match(block,/sharedCandidateNotificationRoot/);
assert.match(block,/sharedEmployerNotificationRoot/);
assert.match(block,/candidatePanel\.append\(candidateRoot\);employerPanel\.append\(employerRoot\)/);
assert.match(block,/verified:true/);
assert.match(block,/canApplyAsCandidate\(\)\?'candidate':canPostAsEmployer\(\)\?'employer':null/);
assert.match(block,/request:api/);
assert.match(block,/pkaa-business-reset/);
assert.match(block,/pkaa-business-auth-change/);
assert.match(block,/pkaa-auth-locale/);
assert.match(block,/dashboard\?\.reset\(\)/);
assert.match(block,/root\.replaceChildren\(\);root\.hidden=true/);
assert.match(block,/if\(legacy\)legacy\.hidden=session\.role==='candidate'/);
assert.match(block,/if\(legacy\)legacy\.hidden=false/);
assert.match(block,/if\(refresh\)await dashboard\.refresh\(\)/);
assert.match(block,/panel\.addEventListener\('toggle'/);
assert.match(html,/id="candidateNotificationRecords"/,'legacy candidate notification fallback remains');
assert.match(html,/function refreshCandidateNotifications\(/,'legacy candidate notification loader remains');
assert.match(html,/id="sharedNotificationShortcut"/,'notification shortcut remains present');
assert.match(html,/id="sharedNotificationHeaderBadge" class="shared-notification-header-badge" hidden aria-live="polite"/);
assert.match(html,/\.shared-notification-header-badge\[hidden\]\{display:none!important\}/);
assert.doesNotMatch(block,/await dashboard\.unreadCount\(\)/,'avoid a second request competing with preference writes');
assert.match(block,/onUnreadCount:\(total,scope\)=>\{/);
assert.match(block,/updateHeaderBadge\(total\)/);
assert.match(block,/hideHeaderBadge\(\)/,'badge is cleared on account reset');
assert.match(block,/notificationShortcut\.onclick/);
assert.match(block,/panel\.open=true;panel\.scrollIntoView/);
assert.match(block,/const wasOpen=panel\.open;/,'opening a closed panel relies on its toggle event');
assert.match(block,/if\(wasOpen\)void sync\(true\);/,'already open shortcut requests a refresh');
assert.match(block,/if\(!session\)\{showInbox\(\);return;\}/,'legacy inbox remains the unauthenticated fallback');
assert.match(html,/\.shared-notification-root\[hidden\]\{display:none!important\}/);
assert.match(html,/@media\(max-width:600px\)\{\.shared-notification-root/);
assert.doesNotMatch(html,/const sharedNotificationCenterReleased=true;/);
assert.match(block,/!Number\.isInteger\(unread\.count\)\|\|unread\.count<0\|\|unread\.count>100\|\|typeof unread\.hasMore!=='boolean'/,"badge response bounds");
assert.match(block,/if\(unread\.count===0\)\{hideHeaderBadge\(\);return;\}/,"zero unread hides badge");
assert.match(block,/if\(resetPending\|\|!owner\|\|currentUser\?\.id!==owner\)return null/,"session must be current");
assert.match(block,/syncRevision\+\+;dashboard\?\.reset\(\);hideHeaderBadge\(\)/,"reset invalidates pending work");
assert.match(block,/if\(!current\|\|current\.owner!==scope\.owner\|\|current\.generation!==scope\.generation\|\|current\.role!==scope\.role\)return;\s*updateHeaderBadge\(total\)/,"late unread response cannot cross sessions");
assert.match(block,/pkaa-business-reset',\(\)=>\{resetPending=true;reset\(\);\}/,"reset blocks session before cleanup");
assert.match(block,/headerBadge\.hidden=true;headerBadge\.textContent='';headerBadge\.removeAttribute\('aria-label'\);headerBadge\.removeAttribute\('title'\)/,"badge clears accessible metadata");
console.log('PASS main application notification integration: closed release gate, verified candidate/employer role routing, authenticated API adapter, auth/locale/reset lifecycle, legacy fallback and responsive styles');

 // Exercise exact host navigation code with a deferred application history load.
 // No network, credentials, real account data or activation of the shared gate.
 const {runInNewContext}=await import('node:vm');
 const start=html.indexOf('let noticeHistoryPending=null;'),end=html.indexOf('async function refreshCandidateNotifications()',start);
 assert.ok(start>=0&&end>start,'notice navigation source anchors');
 function fixture(){
  const state={owner:'synthetic-candidate',generation:1,allowed:true,calls:0,focus:0,scroll:0};
  const dialog={open:false,showModal(){this.open=true;}},settings={open:false};
  const output={firstElementChild:null,setAttribute(k,v){assert.equal(k,'tabindex');assert.equal(v,'-1');},focus(){state.focus++;},scrollIntoView(){state.scroll++;}};
  const queue=[];
  const ctx={account:{user:{id:state.owner}},currentUser:{id:state.owner},sessionGeneration:1,canApplyAsCandidate:()=>state.allowed,el:id=>({pkaiTools:dialog,cloudRecords:output,cloudSettings:settings})[id],openApplicationHistory:(status,scope)=>{
   assert.equal(status,'');assert.equal(scope,'mine');state.calls++;
   output.firstElementChild={};
   return new Promise((resolve,reject)=>queue.push({resolve,reject}));
  }};
  const open=runInNewContext(html.slice(start,end)+';openOwnApplicationsFromNotice',ctx);
  return {state,dialog,settings,output,queue,ctx,open};
 }
 {
  const f=fixture(),pending=f.open();assert.equal(await f.open(),false);assert.equal(f.state.calls,1);
  f.queue[0].resolve();assert.equal(await pending,true);assert.equal(f.state.focus,1);assert.equal(f.state.scroll,1);
  const retry=f.open();f.queue[1].resolve();assert.equal(await retry,true);
 }
 for(const invalidate of [f=>{f.dialog.open=false;},f=>{f.settings.open=false;},f=>{f.output.firstElementChild={};},f=>{f.state.allowed=false;},f=>{f.ctx.sessionGeneration++;},f=>{f.ctx.currentUser={id:'other'};}]){
  const f=fixture(),pending=f.open();invalidate(f);f.queue[0].resolve();assert.equal(await pending,false);assert.equal(f.state.focus,0);assert.equal(f.state.scroll,0);
 }
 {
  const f=fixture(),first=f.open();f.ctx.sessionGeneration++;f.ctx.account={user:{id:'other'}};f.ctx.currentUser={id:'other'};
  const second=f.open();f.queue[0].resolve();assert.equal(await first,false);assert.equal(await f.open(),false);
  f.queue[1].resolve();assert.equal(await second,true);assert.equal(f.state.focus,1);
 }
 {
  const f=fixture(),failed=f.open();f.queue[0].reject(Error('SYNTHETIC PRIVATE ERROR'));assert.equal(await failed,false);
  const retry=f.open();f.queue[1].resolve();assert.equal(await retry,true);
 }
 console.log('PASS notice history navigation: duplicate suppression, closed and superseded workspace denial, stale account isolation and recovery');
