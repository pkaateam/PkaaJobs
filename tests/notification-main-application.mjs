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

 // CAN-R06-O: exercise the exact candidate tracking helpers and card behavior.
 const pageStart=html.indexOf('function candidateApplicationPageOrdered(');
 const cardStart=html.indexOf('function displayApplication(',pageStart);
 const cardEnd=html.indexOf('async function reviewUnlinkedCvAttachments(',cardStart);
 const clockStart=html.indexOf('function vacancyPublicationKey('),clockEnd=html.indexOf('function currentVacancyExpiry(',clockStart);
 assert.ok(pageStart>=0&&cardStart>pageStart&&cardEnd>cardStart&&clockStart>=0&&clockEnd>clockStart);
 const trackingSource=html.slice(clockStart,clockEnd)+html.slice(pageStart,cardStart);
 const tracking=runInNewContext(trackingSource+';({candidateApplicationPageOrdered,candidateApplicationHistorySnapshot})',{});
 const firstId='10000000-0000-4000-8000-000000000002',secondId='10000000-0000-4000-8000-000000000001';
 const first={id:firstId,applied_at:'2026-12-07T19:31:41.123456Z'};
 const second={id:secondId,applied_at:'2026-12-08T02:31:41.123456+07:00'};
 const older={id:firstId,applied_at:'2026-12-07T19:31:41.123455Z'};
 assert.equal(tracking.candidateApplicationPageOrdered([first,second],null),true);
 assert.equal(tracking.candidateApplicationPageOrdered([second,first],null),false);
 assert.equal(tracking.candidateApplicationPageOrdered([older],second),true);
 assert.equal(tracking.candidateApplicationPageOrdered([first],second),false);
 assert.equal(tracking.candidateApplicationPageOrdered([first,older],null),false);
 assert.equal(tracking.candidateApplicationPageOrdered([{...first,applied_at:'2026-02-30T00:00:00Z'}],null),false);
 assert.equal(tracking.candidateApplicationPageOrdered([],second),true);
 const event=(status,created_at=first.applied_at)=>({application_id:firstId,new_status:status,old_status:'submitted',created_at});
 assert.equal(tracking.candidateApplicationHistorySnapshot([], 'submitted'),'unrecorded');
 assert.equal(tracking.candidateApplicationHistorySnapshot([event('reviewing')],'reviewing'),'consistent');
 assert.equal(tracking.candidateApplicationHistorySnapshot([event('reviewing')],'submitted'),'changed');
 assert.throws(()=>tracking.candidateApplicationHistorySnapshot([event('reviewing',older.applied_at),event('submitted')],'reviewing'),/Invalid candidate status history order/);
 assert.throws(()=>tracking.candidateApplicationHistorySnapshot([event('reviewing','2026-02-30T00:00:00Z')],'reviewing'));
 assert.match(html,/scope==='mine'&&!candidateApplicationPageOrdered\(rows,cursor\)/);
 assert.match(html,/displayApplication\(row,owner,generation,scope==='mine'\?\(\)=>loadPage\(page,cursor\):null,scope==='received'\?selectedStatus:''\)/,'candidate refresh callback remains mine-only and received filter is passed only to employer received cards');
 class TrackingElement{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.textContent='';this.open=false;this.disabled=false;this.isConnected=true;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.textContent='';}
  setAttribute(k,v){this.attributes[k]=v;}
 }
 const candidate='30000000-0000-4000-8000-000000000001';
 const trackingFixture=()=>{
  const state={reads:0,refreshes:0,writes:0,events:[event('reviewing')],allowed:true};
  const ctx={URLSearchParams,document:{createElement:tag=>new TrackingElement(tag)},account:{user:{id:candidate}},currentUser:{id:candidate},sessionGeneration:1,locale:'en',tr:(en)=>en,applicationStageLabel:v=>v,hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],canApplyAsCandidate:()=>state.allowed,canPostAsEmployer:()=>false,integratedCommunicationReleased:false,applicationConversation:()=>null,candidateInterviewPreparation:()=>null,confirm:()=>{state.writes++;return false;},api:async(path,method)=>{assert.match(path,/^\/rest\/v1\/application_status_history\?/);assert.equal(method,undefined);assert.equal(new URLSearchParams(path.split('?')[1]).get('application_id'),'eq.'+firstId);state.reads++;return state.events;}};
  const display=runInNewContext(trackingSource+html.slice(cardStart,cardEnd)+';displayApplication',ctx);
  const card=display({id:firstId,applicant_id:candidate,status:'submitted',applied_at:first.applied_at,application_documents:[]},candidate,1,()=>{state.refreshes++;});
  const panel=card.children.find(n=>n.tag==='details'&&n.children[0].textContent==='Status history');
  const withdraw=card.children.find(n=>n.tag==='button'&&n.textContent==='Withdraw application');
  return {state,ctx,card,panel,withdraw,content:panel.children[1]};
 };
 {
  const f=trackingFixture();f.panel.open=true;await f.panel.ontoggle();
  assert.equal(f.state.reads,1);assert.equal(f.withdraw.disabled,true);
  assert.ok(f.content.children.some(n=>n.attributes.role==='status'&&n.textContent.includes('differs')));
  const refresh=f.content.children.find(n=>n.tag==='button');assert.ok(refresh);
  await f.withdraw.onclick();assert.equal(f.state.writes,0);
  refresh.onclick();assert.equal(f.state.refreshes,1);
  f.ctx.sessionGeneration++;refresh.onclick();assert.equal(f.state.refreshes,1);
 }
 {
  const f=trackingFixture();f.state.events=[event('submitted')];f.panel.open=true;await f.panel.ontoggle();
  assert.equal(f.withdraw.disabled,false);assert.equal(f.content.children.some(n=>n.tag==='button'),false);
  f.state.events=[event('reviewing',older.applied_at),event('submitted')];await f.panel.ontoggle();
  assert.match(f.content.textContent,/Status history unavailable/);
 }
 console.log('PASS CAN-R06-O candidate tracking: strict microsecond cursor ordering, duplicate rejection, malformed timestamps, status discrepancy warning, withdrawal lock and stale-session refresh denial');
