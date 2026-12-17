// Exact advisory UI and Auth transport in Chromium, connected to disposable Auth/PostgREST.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
export async function verifyAuthenticatedAdvisoryBrowser(fixture){
 for(const width of [1440,390,320])await verifyViewport(fixture,width);
}
async function verifyViewport({anonKey,admin,candidate},width){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PK_ADVISORY_LOCAL_OPT_IN,'disposable-advisory-auth-only');
 assert.equal(JSON.parse(Buffer.from(anonKey.split('.')[1],'base64url')).role,'anon');
 for(const a of [admin,candidate])assert.match(a.email,/^pkaa-advisory-(admin|candidate)-[a-f0-9-]+@example\.invalid$/);
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const slice=(start,end)=>{const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return html.slice(a,b);};
 const productionRules=html.split('\n').filter(line=>line.startsWith(':root{--pkaa-ui-primary:')||line.startsWith('#adminControlCenter button{')||line.startsWith('#adminControlCenter :is(button,a,summary,input,select,textarea):focus-visible{')||line.startsWith('#adminControlCenter button[data-admin-advisory-control]:focus-visible{')||line.startsWith('@media(forced-colors:active){#adminControlCenter button[data-admin-advisory-control]:focus-visible{'));
 assert.equal(productionRules.length,5);
 const productionStyle=productionRules.join('\n');
 const components=slice('function validateAdminAdvisorySummary(data)','function administratorReportAdvice(d)')+slice('function securityRiskAdvice(d)','let adminIncidentSummaryRevision');
 assert.equal(components.split('const adminAdvisoryAuditReleased=false;').length,2);
 const transport=slice('async function ensureSession(){','const cloudAuthTranslations=')+slice("async function api(path,method='GET'","async function readPrivateCandidateCv(){");
 const role=slice('function hasVerifiedRole(role,user=currentUser)','function canPostAsEmployer');
 const input=JSON.stringify({width,anonKey,admin:{email:admin.email,password:admin.password},candidate:{email:candidate.email,password:candidate.password}});
 const script=transport+'\n'+role+'\n'+components.replace('const adminAdvisoryAuditReleased=false;',()=> 'const adminAdvisoryAuditReleased=true;')+'\n'+
 'const fixture='+input+';\n'+String.raw`
 let project='http://127.0.0.1:54321',clientKey=fixture.anonKey,account=null,currentUser=null,sessionGeneration=0,refreshPending=null;
 const root=document.querySelector('main');
 let localeIndex=0,stage='initial';
 const tr=(...labels)=>labels[localeIndex];
 const check=(v,name)=>{stage=name;if(!v)throw Error('Assertion failed');};
 function persistSession(){} // Fixture intentionally keeps credentials in memory only.
 function discardRejectedSession(generation,userId){if(generation!==sessionGeneration||account?.user?.id!==userId)return false;clear();return true;}
 function clear(){sessionGeneration++;account=null;currentUser=null;root.replaceChildren();}
 async function login(identity,roles){
  clear();const session=await api('/auth/v1/token?grant_type=password','POST',identity);
  account={...session,expires_at:session.expires_at??Date.now()/1000+session.expires_in};
  const verified=await api('/auth/v1/user');
  check(verified.id===account.user.id,'identity');
  // Roles are test fixture state; real database RPC independently enforces authorization.
  currentUser={id:verified.id,rolesVerified:true,verifiedRoles:roles};
 }
 function mount(){
  const owner=account?.user?.id,generation=sessionGeneration;
  const same=()=>Boolean(owner&&account?.user?.id===owner&&currentUser?.id===owner&&generation===sessionGeneration&&hasVerifiedRole('admin'));
  root.replaceChildren();
  if(!same())return false;
  return appendAdministratorAdvisoryDisclosure(root,same,'security')&&appendAdminAdvisoryAcknowledgment(root,same,'security')&&appendAdminAdvisoryAuditReport(root,same);
 }
 async function activate(index){
  const b=root.querySelectorAll('button')[index];check(b&&!b.disabled,'enabled control');b.focus();check(document.activeElement===b,'focus');
  // Native click, then wait for the actual handler to finish.
  b.click();
  for(let i=0;i<200&&b.disabled&&b.isConnected;i++)await new Promise(r=>setTimeout(r,50));
  check(!b.isConnected||!b.disabled,'request completion');
 }
 function checkLayout(){
  check(innerWidth===fixture.width,'exact viewport');
  check(document.documentElement.scrollWidth<=innerWidth,'no horizontal overflow');
  for(const b of root.querySelectorAll('button'))check(b.type==='button'&&b.textContent.trim().length>0&&b.getBoundingClientRect().height>=44,'accessible control');
 }
 async function keyboardCheck(forced=false){
  check(matchMedia('(forced-colors: active)').matches===forced,'forced color media state');
  const buttons=[...root.querySelectorAll('button')];
  const waitKey=async(key,shift=false)=>{
   window.keyboardRequest={key,shift};
   for(let i=0;i<200&&window.keyboardRequest;i++)await new Promise(r=>setTimeout(r,25));
   check(!window.keyboardRequest,'keyboard dispatch completion');
  };
  buttons[0].focus();
  await waitKey('Tab');check(document.activeElement===buttons[1],'Tab forward');
  const visibleFocus=button=>{
   const css=getComputedStyle(button);
   check(button.matches(':focus-visible')&&css.outlineStyle==='solid'&&parseFloat(css.outlineWidth)>=3&&parseFloat(css.outlineOffset)>=3,'production visible focus');
   const rect=button.getBoundingClientRect(),extent=parseFloat(css.outlineWidth)+parseFloat(css.outlineOffset);
   check(rect.left-extent>=0&&rect.right+extent<=innerWidth,'focus outline within horizontal viewport');
   check(rect.top-extent>=0&&rect.bottom+extent<=innerHeight,'focus outline within vertical viewport');
   const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
   check(hit===button||button.contains(hit),'focused control not obscured at center');
   // Negative control: a temporary fixture overlay must be detected by hit testing.
   const cover=document.createElement('div');
   Object.assign(cover.style,{position:'fixed',left:(rect.left+rect.width/2-3)+'px',top:(rect.top+rect.height/2-3)+'px',width:'6px',height:'6px',zIndex:'2147483647',pointerEvents:'auto'});
   document.body.append(cover);
   try{check(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)===cover,'obstruction negative control detected');}
   finally{cover.remove();}
   const restoredHit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
   check(restoredHit===button||button.contains(restoredHit),'obstruction fixture cleanup restores hit target');

   for(const y of [rect.top+2,rect.bottom-2]){
    for(const x of [rect.left+rect.width*.25,rect.left+rect.width*.5,rect.left+rect.width*.75]){
     const target=document.elementFromPoint(x,y);
     check(target===button||button.contains(target),'focused control top bottom sample not obscured');
    }
   }
   for(const x of [rect.left+2,rect.right-2]){
    for(const y of [rect.top+rect.height/2,rect.top+rect.height*.25,rect.top+rect.height*.75]){
     const target=document.elementFromPoint(x,y);
     check(target===button||button.contains(target),'focused control edge sample not obscured');
    }
   }
   if(forced){
    const probe=document.createElement('span');probe.style.color='Highlight';root.append(probe);
    const highlight=getComputedStyle(probe).color;probe.remove();
    check(css.outlineColor===highlight&&css.boxShadow==='none'&&css.forcedColorAdjust==='auto','system color focus');
   }else check(css.outlineColor==='rgb(52, 47, 128)'&&css.boxShadow.includes('rgb(255, 255, 255)'),'production dual color focus');
  };
  visibleFocus(buttons[1]);
  await waitKey('Tab',true);check(document.activeElement===buttons[0],'Shift Tab reverse');visibleFocus(buttons[0]);
  for(const [button,key] of [[buttons[0],'Enter'],[buttons[1],'Space']]){
   button.focus();const status=button.nextElementSibling;let changed=false;
   const observer=new MutationObserver(()=>{changed=true;});observer.observe(status,{childList:true,subtree:true,characterData:true});
   try{
    await waitKey(key);
    for(let i=0;i<200&&(!changed||button.disabled);i++)await new Promise(r=>setTimeout(r,25));
    check(changed&&!button.disabled,'keyboard activation completed');
    check(document.activeElement===button,'async focus recovery');
   }finally{observer.disconnect();}
  }
 }
 async function run(){
  checkLayout();
  await login(fixture.candidate,['candidate']);check(!mount()&&!root.childElementCount,'candidate UI denied');
  // Even if client-side role state were forged, actual RPC must deny it.
  currentUser.verifiedRoles=['admin'];check(mount(),'forged role fixture');await activate(0);
  check(!root.textContent.includes('Acknowledgment recorded;')&&!root.textContent.includes('already exists today'),'server denies forged role');
  await login(fixture.admin,['admin']);check(mount(),'admin mount');checkLayout();
  const oldRefresh=account.refresh_token;account.expires_at=1;
  await activate(0);check(account.refresh_token!==oldRefresh,'real token refresh');
  check(root.textContent.includes(fixture.width===1440?'Acknowledgment recorded; human review is not confirmed.':'already exists today'),'real acknowledgment or prior viewport deduplication');
  await activate(0);check(root.textContent.includes('already exists today'),'real deduplication');
  await activate(1);check(root.textContent.includes('Security: 1')&&root.textContent.includes('not proof of human review'),'real report');
  await keyboardCheck();
  for(const index of [1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'locale mount');checkLayout();await activate(1);checkLayout();
   check(root.querySelectorAll('[role="status"]').length===2&&root.textContent.includes('(UTC)'),'localized live report');
   const buttons=[...root.querySelectorAll('button')], statuses=[...root.querySelectorAll('[role="status"]')];
   const scriptPattern=index===1?/[\u1780-\u17ff]/:/[\u4e00-\u9fff]/;
   check(buttons.length===2&&buttons.every(b=>b.tabIndex===0&&scriptPattern.test(b.textContent)),'localized focusable names');
   check(statuses.every(p=>scriptPattern.test(p.textContent)),'localized status text');
   check(scriptPattern.test(root.querySelector('[data-admin-human-review]').textContent),'localized oversight disclosure');
   for(const b of buttons){b.focus();check(document.activeElement===b,'localized focus target');}
   check(document.documentElement.lang===['en','km','zh'][index],'document language');
   await keyboardCheck();

  }
  const setForced=async(active)=>{
   window.keyboardRequest={forcedColors:active};
   for(let i=0;i<200&&window.keyboardRequest;i++)await new Promise(r=>setTimeout(r,25));
   check(!window.keyboardRequest,'media emulation completion');
   for(let i=0;i<200&&matchMedia('(forced-colors: active)').matches!==active;i++)await new Promise(r=>setTimeout(r,25));
   check(matchMedia('(forced-colors: active)').matches===active,'media emulation state');
  };
  await setForced(true);
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'forced color locale');
   checkLayout();await keyboardCheck(true);
  }
  await setForced(false);
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'restored color locale');
   checkLayout();await keyboardCheck(false);
  }
  // Text enlargement regression in the isolated component fixture.
  const originalFontSize=document.documentElement.style.fontSize;
  try{
   document.documentElement.style.fontSize='200%';
   for(const index of [0,1,2]){
    localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'enlarged text locale');
    const controls=[...root.querySelectorAll('button')];
    for(const control of controls)control.style.fontSize='2em';
    checkLayout();
    for(const control of controls){
     check(control.scrollWidth<=control.clientWidth+1,'enlarged control text horizontal containment');
     check(control.scrollHeight<=control.clientHeight+1,'enlarged control text vertical containment');
    }
   }
  }finally{document.documentElement.style.fontSize=originalFontSize;}
  check(document.documentElement.style.fontSize===originalFontSize,'original root font size restored');
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'post enlargement locale');
   checkLayout();
   check([...root.querySelectorAll('button')].every(b=>b.style.fontSize===''),'temporary control font overrides removed');
   await keyboardCheck(false);
  }
  // Scoped user text spacing override, independent of text enlargement.
  const spacing=document.createElement('style');
  spacing.textContent='#adminControlCenter, #adminControlCenter * {line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important} #adminControlCenter p {margin-bottom:2em !important}';
  document.head.append(spacing);
  try{
   for(const index of [0,1,2]){
    localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'text spacing locale');
    checkLayout();
    for(const el of root.querySelectorAll('button,p')){
     check(el.scrollWidth<=el.clientWidth+1,'spaced text horizontal containment');
     check(el.scrollHeight<=el.clientHeight+1,'spaced text vertical containment');
    }
    await keyboardCheck(false);
    await activate(0);await activate(1);
    checkLayout();
    for(const el of root.querySelectorAll('button,p')){
     check(el.scrollWidth<=el.clientWidth+1,'updated spaced text horizontal containment');
     check(el.scrollHeight<=el.clientHeight+1,'updated spaced text vertical containment');
    }
   }
   await setForced(true);
   try{
    for(const index of [0,1,2]){
     localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'combined spacing and forced color locale');
     checkLayout();await keyboardCheck(true);
     for(const el of root.querySelectorAll('button,p')){
      check(el.scrollWidth<=el.clientWidth+1,'combined override horizontal containment');
      check(el.scrollHeight<=el.clientHeight+1,'combined override vertical containment');
     }
    }
    spacing.remove();
    for(const index of [0,1,2]){
     localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'continuous forced color after spacing removal');
     check(!spacing.isConnected,'spacing removed while forced colors active');
     checkLayout();await keyboardCheck(true);
    }
    document.head.append(spacing);
    for(const index of [0,1,2]){
     localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'combined preferences reapplied locale');
     check(spacing.isConnected,'spacing reattached');
     const css=getComputedStyle(root.querySelector('button'));
     check(Math.abs(parseFloat(css.letterSpacing)/parseFloat(css.fontSize)-.12)<.01,'reapplied computed letter spacing');
     checkLayout();await keyboardCheck(true);
     for(const el of root.querySelectorAll('button,p')){
      check(el.scrollWidth<=el.clientWidth+1,'reapplied spacing horizontal containment');
      check(el.scrollHeight<=el.clientHeight+1,'reapplied spacing vertical containment');
     }
    }
   }finally{await setForced(false);}
   for(const index of [0,1,2]){
    localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'spacing retained after forced color restoration');
    check(spacing.isConnected,'spacing remains active');
    const css=getComputedStyle(root.querySelector('button'));
    check(Math.abs(parseFloat(css.letterSpacing)/parseFloat(css.fontSize)-.12)<.01,'spacing computed value retained');
    checkLayout();await keyboardCheck(false);
   }
  }finally{spacing.remove();}
  check(!spacing.isConnected,'text spacing fixture removed');
  await setForced(true);
  try{
   for(const index of [0,1,2]){
    localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'forced color without spacing locale');
    check(!spacing.isConnected,'spacing remains removed');
    checkLayout();await keyboardCheck(true);
   }
  }finally{await setForced(false);}
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'post spacing locale');
   checkLayout();await keyboardCheck(false);
  }

  // Status updates must remain in the same live region without moving focus.
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'status locale');
   const buttons=[...root.querySelectorAll('button')],regions=[...root.querySelectorAll('[role="status"]')];
   check(regions.length===2,'two status regions');
   for(let i=0;i<buttons.length;i++){
    const button=buttons[i],region=regions[i];
    check(button.nextElementSibling===region&&region.tabIndex===-1,'nonfocusable adjacent status');
    await activate(i);
    check(region.isConnected&&root.querySelectorAll('[role="status"]')[i]===region,'persistent status region');
    check(region.textContent.trim().length>0&&document.activeElement!==region,'status without focus transfer');
   }
  }
  // A user who moves focus during a request must not have focus stolen.
  for(const index of [0,1,2]){
   localeIndex=index;document.documentElement.lang=['en','km','zh'][index];check(mount(),'focus isolation locale');
   const [ack,report]=root.querySelectorAll('button');
   report.focus();const pending=report.onclick();ack.focus();
   await pending;check(document.activeElement===ack,'preserve intervening user focus');
   report.focus();const detached=report.onclick();root.replaceChildren();
   await detached;check(!report.isConnected&&document.activeElement!==report&&root.childElementCount===0,'detached focus isolation');
  }
  // Exercise the actual manual priority control against real local Auth and
  // the reference-backed read-only RPC; no browser-generated incident values.
  localeIndex=0;document.documentElement.lang='en';
  const mountPriorities=()=>{
   const owner=account?.user?.id,generation=sessionGeneration;
   const same=()=>Boolean(owner&&account?.user?.id===owner&&currentUser?.id===owner&&generation===sessionGeneration&&hasVerifiedRole('admin'));
   root.replaceChildren();
   if(!same())return false;
   mountNativeAdvisor(root,same,{pending_verifications:0,vacancy_health:{pending:0}});return true;
  };
  check(mountPriorities(),'native priority mount');checkLayout();
  await activate(0);
  check(root.textContent.includes('Critical incidents · 1')&&root.textContent.includes('Review evidence independently')&&!root.textContent.includes('Synthetic advisory incident'),'native priority read and aggregate privacy');
  const priorButton=root.querySelector('button'),pendingPriority=priorButton.onclick();root.replaceChildren();await pendingPriority;
  check(root.childElementCount===0&&!priorButton.isConnected,'native priority detached response denied');
  await login(fixture.candidate,['candidate']);check(!mountPriorities(),'native priority candidate denied');
  currentUser.verifiedRoles=['admin'];check(mountPriorities(),'native priority forged client role fixture');await activate(0);
  check(root.textContent.includes('Priorities unavailable')&&!root.textContent.includes('Critical incidents · 1'),'native priority server denies forged role');
  await login(fixture.admin,['admin']);
  localeIndex=0;document.documentElement.lang='en';check(mount(),'return English');const stale=root.querySelectorAll('button')[1],token=account.access_token,refresh=account.refresh_token;
  await api('/auth/v1/logout?scope=global','POST');clear();await stale.onclick();check(root.childElementCount===0,'logout stale DOM cleared');check(document.activeElement!==stale,'logout stale focus excluded');
  let denied=false;try{await api('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:refresh});}catch{denied=true;}check(denied,'revoked refresh');
  const res=await fetch(project+'/rest/v1/rpc/admin_advisory_acknowledgment_summary',{method:'POST',headers:{apikey:clientKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
  check([401,403].includes(res.status),'revoked access denied');await res.body?.cancel();
  await login(fixture.candidate,['candidate']);check(!mount()&&!root.childElementCount,'account switch isolation');
  await api('/auth/v1/logout?scope=global','POST');clear();
 }
 run().then(()=>fetch('/result',{method:'POST',body:JSON.stringify({ok:true})})).catch(()=>fetch('/result',{method:'POST',body:JSON.stringify({ok:false,stage})}));
`;
 const dir=mkdtempSync(join(tmpdir(),'pkaa-advisory-real-browser-')),route='/'+randomUUID();
 let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url===route){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Content-Security-Policy',"default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; base-uri 'none'");
   res.end('<!doctype html><body style="margin:0"><iframe title="Authenticated advisory viewport" src="'+route+'/frame" style="display:block;border:0;width:'+width+'px;height:844px"></iframe>');return;
  }
  if(req.method==='GET'&&req.url===route+'/frame'){
   res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' http://127.0.0.1:54321; base-uri 'none'; form-action 'none'");
   res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{font:16px system-ui;margin:8px}main{max-width:100%;overflow-wrap:anywhere}'+productionStyle+'</style><main id="adminControlCenter"></main><script src="'+route+'.js"></script></html>');return;
  }
  if(req.method==='GET'&&req.url===route+'.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(script.replaceAll("fetch('/result'",()=> "fetch('"+route+"/result'"));return;}
  if(req.method==='POST'&&req.url===route+'/result'){
   let body='';req.on('data',d=>{body+=d;if(body.length>256)req.destroy();});req.on('end',()=>{res.end('ok');try{const x=JSON.parse(body);if(x.ok===true)resolveResult();else rejectResult(Error('Browser assertion: '+String(x.stage||'unknown').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,80)));}catch{rejectResult(Error('Invalid browser report'));}});return;
  }
  res.statusCode=404;res.end();
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--remote-debugging-pipe','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1500,900','http://127.0.0.1:'+server.address().port+route],{stdio:['ignore','ignore','ignore','pipe','pipe'],detached:true});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
  timer=setTimeout(()=>rejectResult(Error('Authenticated advisory browser timeout')),90000);
  const pending=new Map();let seq=0,buffer='';
  chrome.stdio[4].on('data',chunk=>{
   buffer+=chunk.toString();let end;
   while((end=buffer.indexOf('\u0000'))>=0){
    const raw=buffer.slice(0,end);buffer=buffer.slice(end+1);if(!raw)continue;
    const msg=JSON.parse(raw),p=pending.get(msg.id);if(p){pending.delete(msg.id);msg.error?p.reject(Error('Browser protocol error')):p.resolve(msg.result);}
   }
  });
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
   const id=++seq;pending.set(id,{resolve,reject});chrome.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\u0000');
  });
  let finished=false;result.finally(()=>{finished=true;}).catch(()=>{});
  const drive=async()=>{
   let session;
   while(!finished){
    if(!session){
     const targets=await send('Target.getTargets');
     const page=targets.targetInfos.find(t=>t.type==='page'&&t.url.endsWith(route));
     if(page)session=(await send('Target.attachToTarget',{targetId:page.targetId,flatten:true})).sessionId;
    }else{
     const evaluate=expression=>send('Runtime.evaluate',{expression,returnByValue:true},session);
     const reply=await evaluate("document.querySelector('iframe')?.contentWindow?.keyboardRequest");
     const request=reply.result?.value;
     if(request&&typeof request.forcedColors==='boolean'){
      await send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:request.forcedColors?'active':'none'}]},session);
      await evaluate("document.querySelector('iframe').contentWindow.keyboardRequest=null");
     }else if(request){
      const key=request.key==='Space'?' ':request.key,code=request.key==='Space'?'Space':request.key;
      const modifiers=request.shift?8:0;
      const vk=code==='Tab'?9:code==='Enter'?13:32;
      await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,modifiers,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,...(code==='Space'||code==='Enter'?{text:code==='Space'?' ':'\r'}:{})},session);
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,modifiers,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk},session);
      await evaluate("document.querySelector('iframe').contentWindow.keyboardRequest=null");
     }
    }
    await new Promise(r=>setTimeout(r,25));
   }
  };
  drive().catch(rejectResult);
  await result;console.log('PASS real local Auth + exact advisory components and transport in Chromium at '+width+'px; no production activation');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
  server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
