// Chromium fixture: real DOM and review clients, synthetic transport and identities.
import {mountApplicationInboxDashboard} from '/client/proposals/application-inbox-dashboard.mjs';
import {createApplicationModerationClient,startApplicationModerationDashboard} from '/client/proposals/application-moderation-dashboard.mjs';
const root=document.getElementById('fixture'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const candidate=id(1),employer=id(2),admin=id(3),app=id(4),messageId=id(5),reportId=id(6),eventId=id(7),created_at='2026-12-03T00:00:00.123456Z';
const origin='https://review.example.invalid',credential='synthetic.fixture.token',title='Synthetic vacancy',incoming='<img src=x onerror=alert(1)> synthetic message';
let session=null,locale='en',unread=1,blocked=false,reported=false,decision=null,calls=[],stage='boot',messages=[];
const getSession=()=>session,ensureSession=async()=>{},getLocale=()=>locale;
const check=(value,label)=>{stage=label;if(!value)throw Error(label);};
const until=async(fn,label)=>{stage=label;for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error(label);};
const btn=label=>[...root.querySelectorAll('button')].find(b=>b.textContent===label);
const click=label=>{const b=btn(label);check(b&&!b.disabled,'action '+label);b.click();};
const change=(node,value)=>{check(node,'input exists');node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));};
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
const flags={suspensionEnabled:false,accountChanged:false,messageDeleted:false};
const fetchImpl=async(url,opts)=>{
 const path=new URL(url).pathname,b=JSON.parse(opts.body);calls.push(path);
 if(!session||opts.headers.Authorization!=='Bearer '+credential)throw Error('invalid fixture session');
 const other=session.role==='candidate'?employer:candidate;
 if(path.startsWith('/communication-admin/')&&session.role!=='admin')throw Error('fixture role denial');
 if(path.startsWith('/communication/')&&session.role==='admin')throw Error('fixture role denial');
 if(path.endsWith('/application-inbox'))return json({status:'ok',rows:[{application_id:app,last_message_id:messages.at(-1).id,last_message_at:created_at,unread_count:unread}],hasMore:false,nextCursor:null});
 if(path.endsWith('/application-thread'))return json({status:'ok',applicationId:app,participantId:other,messages,hasEarlier:false,nextCursor:null});
 if(path.endsWith('/application-read')){if(b.applicationId!==app||b.messageIds.some(x=>x!==messageId))throw Error('invalid marker');unread=0;return json({status:'recorded',applicationId:app,marked:1});}
 if(path.endsWith('/application-safety')){
  if(b.action==='block')blocked=true;if(b.action==='unblock')blocked=false;
  if(b.action==='report'){if(b.messageId!==messageId||!b.reason.trim())throw Error('invalid report');reported=true;return json({status:'recorded',applicationId:app,messageId,reportId});}
  return json({status:'ok',applicationId:app,ownBlocked:blocked});
 }
 if(path.endsWith('/application-messages')){
  if(blocked)throw Error('blocked');const message={id:id(8),application_id:app,sender_id:session.owner,body:b.body,created_at};messages.push(message);
  return json({status:'recorded',requestId:b.requestId,message,deliveryConfirmed:false,readConfirmed:false});
 }
 if(path.endsWith('/reports'))return json({...flags,status:'ok',rows:[{id:reportId,message_id:messageId,category:'spam',status:decision||'pending',created_at}],hasMore:false,nextCursor:null});
 if(path.endsWith('/evidence'))return json({...flags,status:'ok',reportId,message:{message_id:messageId,sender_id:employer,body:incoming,created_at}});
 const event={id:eventId,report_id:reportId,reviewer_id:admin,decision:decision||b.decision,created_at};
 if(path.endsWith('/decisions')){if(b.confirmation!==true||!b.reason.trim())throw Error('missing confirmation');decision=b.decision;return json({...flags,status:'recorded',reportId,event});}
 if(path.endsWith('/audit'))return json({...flags,status:'ok',reportId,event});
 throw Error('unexpected route');
};
const config={enabled:true,document,root,origin,getSession,ensureSession,getLocale,fetchImpl};
const layout=()=>{check(document.documentElement.scrollWidth<=innerWidth+1,'fixture horizontal overflow');check(!root.querySelector('img'),'hostile message rendered literally');};
try{
 for(const role of ['candidate','employer']){
  const owner=role==='candidate'?candidate:employer,other=role==='candidate'?employer:candidate;
  let applicationStatus='submitted';
  session={owner,generation:role==='candidate'?1:2,role,verified:true,accessToken:credential};unread=1;blocked=false;reported=false;messages=[{id:messageId,application_id:app,sender_id:other,body:incoming,created_at}];
  const view=mountApplicationInboxDashboard({...config,loadDirectory:async s=>{check(s.owner===owner&&s.role===role&&s.ids.length===1&&s.ids[0]===app,'directory scope');return [{id:app,title,status:applicationStatus}];}});
  check(view.sync(),'participant mount');click('Load conversations');await until(()=>btn(title),'inbox loaded');click(title);await until(()=>btn('Check block status'),'conversation loaded');
  check(root.textContent.includes(incoming),'literal message');layout();click('Check block status');await until(()=>root.querySelector('textarea[aria-label="Write a message"]'),'composer enabled');
  const draft=root.querySelector('textarea[aria-label="Write a message"]');change(draft,'Synthetic unsent draft');view.sync();check(root.contains(draft)&&draft.value==='Synthetic unsent draft','draft retained');
  click('Mark displayed messages as read');await until(()=>root.textContent.includes('Unread on this page: 0'),'unread refreshed');check(root.contains(draft)&&draft.value==='Synthetic unsent draft','draft retained after read');
  click('Record message');await until(()=>root.textContent.includes('Synthetic unsent draft')&&!root.querySelector('textarea[aria-label="Write a message"]'),'message recorded');
  click('Check block status');await until(()=>btn('Block conversation'),'block available');click('Block conversation');await until(()=>btn('Unblock conversation'),'block confirmed');check(!root.querySelector('textarea[aria-label="Write a message"]'),'blocked composer absent');click('Unblock conversation');await until(()=>root.querySelector('textarea[aria-label="Write a message"]'),'unblocked composer');
  change(root.querySelector('textarea[aria-label="Report reason"]'),'Synthetic report');click('Report message');await until(()=>reported&&root.textContent.includes('Operation confirmed'),'report confirmed');
  for(const lang of ['km','zh','en']){locale=lang;view.sync();check(root.querySelector('[lang="'+(lang==='zh'?'zh-Hans':lang)+'"]'),'localized workspace');layout();}
  // Terminal application history stays readable but cannot reopen a composer.
  applicationStatus='withdrawn';const sendsBeforeTerminal=calls.filter(p=>p.endsWith('/application-messages')).length;
  click('Load conversations');await until(()=>btn(title)&&!btn(title).disabled,'terminal directory refreshed');click(title);
  await until(()=>btn('Check block status'),'terminal conversation loaded');click('Check block status');await until(()=>btn('Block conversation'),'terminal safety status loaded');
  check(root.textContent.includes(incoming),'terminal conversation history readable');
  check(!root.querySelector('textarea[aria-label="Write a message"]')&&!btn('Record message'),'terminal composer denied');
  view.sync();check(!btn('Record message')&&calls.filter(p=>p.endsWith('/application-messages')).length===sendsBeforeTerminal,'terminal refresh cannot send');
  session=null;view.sync();check(root.childElementCount===0,'participant logout cleanup');view.destroy();
 }
 session={owner:admin,generation:3,role:'admin',verifiedAdmin:true,accessToken:credential};
 const request=createApplicationModerationClient(config),moderation=startApplicationModerationDashboard({...config,request});
 click('Search');await until(()=>btn('View reported message'),'moderation queue loaded');click('View reported message');await until(()=>root.querySelector('textarea[aria-label="Review reason"]'),'reported evidence loaded');layout();
 const review=root.querySelector('textarea[aria-label="Review reason"]'),confirm=root.querySelector('input[type=checkbox]');change(review,'Synthetic decision');check(btn('Record decision').disabled,'confirmation required');confirm.click();click('Record decision');await until(()=>decision==='resolved'&&root.textContent.includes('Review recorded.'),'moderation decision recorded');
 click('Search');await until(()=>btn('Review history'),'audit queue loaded');click('Review history');await until(()=>root.textContent.includes(eventId),'audit event displayed');
 check(![...root.querySelectorAll('button')].some(b=>/suspend|delete/i.test(b.textContent)),'protected actions absent');
 session=null;moderation.sync();check(root.childElementCount===0,'administrator logout cleanup');moderation.destroy();
 location.replace('/recovery');
}catch{await window.reportFixture({ok:false,stage});}
