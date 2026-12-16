// UX-R58 integration: actual displayApplication source in an offline reconstructed DOM.
// Synthetic fixtures only. Not native Auth, PostgreSQL, storage or historical manifest acceptance.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf(' function displayApplication(');
const end=html.indexOf('\n async function reviewUnlinkedCvAttachments()',start);
assert.ok(start>=0&&end>start,'Actual application handler must be present');
const source=html.slice(start,end);
assert.ok(html.includes("map(row=>displayApplication(row,owner,generation,scope==='received'?selectedStatus:''))"),'Mounted history must pass active filter');
const browser=await chromium.launch({headless:true});
try{
 for(const [locale,width] of [['en',1280],['km',390],['zh-Hans',320]]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  try{
   await context.route('**/*',r=>r.abort());
   const page=await context.newPage();
   await page.setContent('<main id="root"></main>');
   const result=await page.evaluate(async ({source,locale})=>{
    const check=(condition,message)=>{if(!condition)throw Error(message);};
    const user='employer',applicant='candidate',id='application';
    const stages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
    const tr=(en,km,zh)=>({en,km,'zh-Hans':zh})[locale];
    const labels={submitted:tr('Submitted','បានដាក់ពាក្យ','已提交'),reviewing:tr('Reviewing','កំពុងពិនិត្យ','审核中'),shortlisted:tr('Shortlisted','ជាប់បញ្ជីសម្រាំង','已入围'),interview:tr('Interview','សម្ភាសន៍','面试'),hired:tr('Hired','បានជ្រើសរើស','已录用'),rejected:tr('Rejected','មិនបានជ្រើសរើស','未录用'),withdrawn:tr('Withdrawn','បានដកពាក្យ','已撤回')};
    const state={generation:1,account:{user:{id:user}},currentUser:{id:user},role:true};
    const calls=[],messages=[],queue=[];
    let dashboards=0,history=0;
    const api=async(url,method='GET',body)=>{
     if(url.startsWith('/rest/v1/application_status_history?')){history++;return [];}
     calls.push({url,method,body});
     check(queue.length>0,'Unexpected application request');
     return await queue.shift()();
    };
    const factory=new Function('state','tr','locale','hiringStages','applicationStageLabel','canApplyAsCandidate','canPostAsEmployer','integratedApplicationConversation','applicationConversation','integratedCommunicationReleased','api','refreshApplicationDashboards','status',
      'return function(...args){ const account=state.account,currentUser=state.currentUser; '+source.replace('generation===sessionGeneration&&account?.user?.id===userId&&currentUser?.id===userId','generation===state.generation&&state.account?.user?.id===userId&&state.currentUser?.id===userId')+';return displayApplication(...args);};');
    // The test adapts only the surrounding session bindings to a mutable fixture;
    // the hiring handler, API response validation and controls are unchanged.
    const mount=factory(state,tr,locale,stages,v=>labels[v],()=>false,()=>state.role,()=>null,()=>null,false,api,()=>{dashboards++;},m=>messages.push(m));
    const row={id,applicant_id:applicant,status:'submitted',applied_at:'2026-12-15T00:00:00Z',jobs:{title:'Vacancy',companies:{name:'Company',owner_id:user}},application_documents:[]};
    const card=mount(row,user,1,'submitted');document.querySelector('#root').append(card);
    const stage=card.querySelector('select'),[save,refresh]=card.querySelectorAll('button');
    const notice=card.querySelector('[role=status]:not([data-received-filter-notice])'),filter=card.querySelector('[data-received-filter-notice]');
    const panel=card.querySelectorAll('details')[1];panel.ontoggle=null;panel.open=true;
    const record=status=>({id,applicant_id:applicant,status,jobs:{companies:{owner_id:user}}});
    const set=value=>{stage.value=value;stage.dispatchEvent(new Event('change'));};
    const count=method=>calls.filter(c=>c.method===method).length;
    check(stage.getAttribute('aria-label')===tr('Hiring stage for ','ដំណាក់កាលជ្រើសរើសសម្រាប់ ','招聘阶段：')+'Vacancy · Company','localized accessible label');
    check(notice&&filter.hidden&&refresh.hidden&&!save.disabled,'initial controls');
    await save.onclick();check(calls.length===0,'unchanged save must not write');
    let resolve;queue.push(()=>new Promise(r=>{resolve=r;}));set('reviewing');
    const saving=save.onclick();check(save.disabled&&stage.disabled&&notice.textContent===tr('Saving hiring stage…','កំពុងរក្សាទុកដំណាក់កាលជ្រើសរើស…','正在保存招聘阶段…'),'localized pending state');
    await save.onclick();check(count('PATCH')===1,'duplicate write blocked');
    resolve([]);await saving;
    check(row.status==='submitted'&&stage.value==='submitted'&&save.disabled&&stage.disabled&&!refresh.hidden,'uncertain response locks prior confirmed stage');
    await save.onclick();check(count('PATCH')===1,'uncertain retry blocked');
    queue.push(()=>Promise.reject(Error('synthetic unavailable')));await refresh.onclick();
    check(save.disabled&&stage.disabled&&!refresh.hidden&&!refresh.disabled,'failed refresh stays blocked');
    queue.push(()=>Promise.resolve([{...record('reviewing'),id:'other'}]));await refresh.onclick();
    check(row.status==='submitted'&&save.disabled,'wrong record stays blocked');
    queue.push(()=>Promise.resolve([{...record('reviewing'),jobs:{companies:{owner_id:'other'}}}]));await refresh.onclick();
    check(row.status==='submitted'&&save.disabled,'nonmatching record stays blocked');
    queue.push(()=>Promise.resolve([record('reviewing')]));await refresh.onclick();
    check(row.status==='reviewing'&&stage.value==='reviewing'&&!save.disabled&&refresh.hidden&&!filter.hidden,'authoritative refresh synchronizes stage and filter');
    check(dashboards===1&&history===1,'authoritative refresh synchronizes history and dashboard');
    check(count('PATCH')===1,'refresh never writes');
    set('shortlisted');queue.push(()=>Promise.resolve([{id,status:'shortlisted'}]));await save.onclick();
    check(row.status==='shortlisted'&&dashboards===2&&history===2,'human retry confirms and synchronizes');
    check(calls.filter(c=>c.method==='PATCH').at(-1).url.includes('status=eq.reviewing'),'retry uses confirmed stage');
    set('interview');queue.push(()=>Promise.reject(Error('synthetic uncertain write')));await save.onclick();
    queue.push(()=>Promise.resolve([record('withdrawn')]));await refresh.onclick();
    check(row.status==='withdrawn'&&stage.value==='withdrawn'&&save.disabled&&stage.disabled&&refresh.hidden,'terminal authoritative stage remains read-only');
    const second={...row,status:'submitted'};const card2=mount(second,user,1,'submitted');document.querySelector('#root').append(card2);
    const stage2=card2.querySelector('select'),save2=card2.querySelector('button'),notice2=card2.querySelector('[role=status]');
    stage2.value='reviewing';let complete;queue.push(()=>new Promise(r=>{complete=r;}));const pending=save2.onclick();
    const before=messages.length;state.generation=2;state.account={user:{id:'different'}};state.currentUser={id:'different'};complete([{id,status:'reviewing'}]);await pending;
    check(second.status==='submitted'&&messages.length===before&&save2.disabled&&stage2.disabled&&notice2.textContent==='','stale session response cannot update old card or new account');
    check(queue.length===0,'all synthetic replies consumed');
    return {locale,requests:calls.length,patches:count('PATCH'),history,dashboards};
   },{source,locale});
   console.log('PASS UX-R58 reconstructed hiring controls '+JSON.stringify(result));
  }finally{await context.close();}
 }
}finally{await browser.close();}
