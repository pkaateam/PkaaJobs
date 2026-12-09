import assert from 'node:assert/strict';
import {createVacancySync} from '../server/proposals/vacancy-sync.mjs';
const actor='94000000-0000-4000-8000-000000000001',batchId='94000000-0000-4000-8000-000000000002',sourceId='fixture';
const input={batchId,sourceId,confirmation:true};
const evidence={sourceId,origin:'https://jobs.example',feedUrl:'https://jobs.example/feed.json',permissionReference:'fixture',permissionThrough:'2026-12-31'};
const row={sourceId,title:'Engineer'};
let feed={sourceId,evidence,rows:[row,row],persisted:false,publicationEnabled:false},reads=0,writes=0,fail=false;
const deps={readFeed:async(t,a,s)=>{assert.equal(a,actor);assert.equal(s,sourceId);reads++;return feed;},saveBatch:async(t,a,v)=>{writes++;assert.equal(a,actor);assert.deepEqual(v,{batchId,rows:feed.rows,feedEvidence:evidence});if(fail)throw Error('revoked');return {batchId,persisted:true,publicationEnabled:false,results:v.rows.map((_,index)=>({index,status:'duplicate'}))};}};
await assert.rejects(createVacancySync(deps)('token',actor,input));
const sync=createVacancySync({...deps,enabled:true});
await assert.rejects(sync('token',actor,{...input,feedUrl:'https://evil.example'}));assert.equal(reads,0);
const result=await sync('token',actor,input);assert.equal(result.counts.duplicate,2);assert.equal(result.publicationEnabled,false);assert.ok(!JSON.stringify(result).includes('feedUrl'));
feed={...feed,rows:[]};assert.equal((await sync('token',actor,input)).status,'empty');assert.equal(writes,1);
feed={...feed,rows:[{...row,sourceId:'other'}]};await assert.rejects(sync('token',actor,input));assert.equal(writes,1);
feed={...feed,rows:[row]};fail=true;await assert.rejects(sync('token',actor,input));assert.equal(writes,2);
console.log('PASS manual sync composition: disabled boundary, source binding, historical outcomes, empty feed and storage failure');

import {createIntegratedScheduledVacancySync} from '../server/proposals/vacancy-sync.mjs';
const session='94000000-0000-4000-8000-000000000003',revision='94000000-0000-4000-8000-000000000004',utc='2026-12-04T10:05:00.000Z';
for(const scenario of ['recorded','empty','changed-during-dns','changed-during-fetch','changed-before-storage','permission-changed-during-dns','permission-changed-during-fetch','window-closed-during-dns','window-closed-during-fetch','empty-revision-changed','empty-permission-changed','empty-window-closed','empty-journal-role-loss','empty-journal-update-failure','empty-journal-revision-change','empty-journal-source-disabled','empty-journal-feed-disabled','empty-journal-receipt-missing','transport-failure','replay']){
 let attempt=null,slot=null,batch=null,rowsSaved=0,fetches=0,revisionNow=revision,checks=0,clock=Date.parse(utc);
 const source={source_id:sourceId,origin:evidence.origin,permission_reference:evidence.permissionReference,permission_through:evidence.permissionThrough,import_allowed:true,feed_url:evidence.feedUrl,retrieval_allowed:true};
 const connect=async()=>{let draft=null,locks=[],emptyAuthorized=false;return {release:async()=>{},query:async(q,p)=>{
  if(q==='begin'){draft={attempt,slot,batch,rowsSaved};return {command:'BEGIN'};}
  if(q==='commit'){({attempt,slot,batch,rowsSaved}=draft);return {command:'COMMIT'};}
  if(q==='rollback')return {command:'ROLLBACK'};
  if(q.startsWith('select set_config'))return {rows:[]};
  if(q.startsWith('lock table')){locks.push(q);return {rows:[]};}
  if(q.includes('from auth.users'))return {rows:[{id:actor}]};
  if(q.includes('from auth.sessions'))return {rows:[{id:session}]};
  if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:!(scenario==='empty-journal-role-loss'&&emptyAuthorized&&draft.attempt==='empty')}]};
  if(q.startsWith('select s.source_id'))return {rows:[{...source,revision:revisionNow,enabled:true,utc_minute:600}]};
  if(q.startsWith('select exists'))return {rows:[{unresolved:attempt!==null&&!['empty','recorded'].includes(attempt),last_started_at:attempt===null?null:utc}]};
  if(q.startsWith('insert into private.vacancy_sync_attempts')){assert.equal(draft.attempt,null);draft.attempt='reserved';return {rows:[{batch_id:batchId,source_id:sourceId,state:'reserved'}]};}
  if(q.startsWith('insert into private.vacancy_sync_daily_slots')){draft.slot=true;return {rows:[{source_id:sourceId,batch_id:batchId,schedule_revision:revision,slot_date:'2026-12-04'}]};}
  if(q.startsWith('select d.source_id')){
   assert.equal(draft.slot,true);checks++;
   if(['changed-before-storage','empty-journal-revision-change'].includes(scenario)&&checks===3)revisionNow=session;
   if(checks===3&&scenario==='empty-journal-source-disabled')source.import_allowed=false;
   if(checks===3&&scenario==='empty-journal-feed-disabled')source.retrieval_allowed=false;
   if(checks===3){const empty=scenario==='empty'||scenario.startsWith('empty-');assert.ok(locks.includes('lock table private.vacancy_import_batches in '+(empty?'share':'share row exclusive')+' mode'));if(empty){assert.ok(locks.includes('lock table private.vacancy_sync_attempts in share row exclusive mode'));emptyAuthorized=true;}}
   return {rows:[{...source,batch_id:batchId,schedule_revision:revision,slot_date:'2026-12-04',actor_id:actor,state:draft.attempt,started_at:utc,revision:revisionNow,enabled:true,utc_minute:600,batch_exists:draft.batch!==null}]};
  }
  if(q.startsWith('select s.origin'))return {rows:[source]};
  if(q.startsWith('select source_id,origin'))return {rows:[source]};
  if(q.startsWith('select source_id,external_id'))return {rows:[]};
  if(q.startsWith('insert into private.vacancy_import_batches')){draft.batch=batchId;return {rows:[{batch_id:batchId}]};}
  if(q.startsWith('insert into private.vacancy_import_review_rows')){draft.rowsSaved++;return {rows:[{row_index:p[1]}]};}
  if(q.startsWith('select batch_id,actor_id,feed_source_id'))return {rows:draft.batch?[{batch_id:batchId,actor_id:actor,feed_source_id:sourceId}]:[]};
  if(q.startsWith('update private.vacancy_sync_attempts')){if(p[3]==='empty'){assert.equal(emptyAuthorized,true,'Empty update must share authorization transaction');if(scenario==='empty-journal-update-failure')throw Error('Synthetic update failure');if(scenario==='empty-journal-receipt-missing'){draft.attempt='empty';return {rows:[]};}}draft.attempt=p[3];return {rows:[{batch_id:batchId,source_id:sourceId,state:p[3]}]};}
  throw Error('Unexpected integrated SQL: '+q);
 }};};
 const run=createIntegratedScheduledVacancySync({enabled:true,schedulerActorId:actor,connect,now:()=>clock,
  verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:Date.parse('2026-12-04T11:00:00Z')/1000}),
  verifyPermission:async()=>true,resolveHost:async()=>{if(scenario==='changed-during-dns')revisionNow=session;if(scenario==='permission-changed-during-dns')source.permission_reference='changed';if(scenario==='window-closed-during-dns')clock=Date.parse('2026-12-04T10:15:00Z');return ['8.8.8.8'];},
  transport:async()=>{fetches++;if(scenario==='transport-failure')throw Error('Transport failed');if(['changed-during-fetch','empty-revision-changed'].includes(scenario))revisionNow=session;if(['permission-changed-during-fetch','empty-permission-changed'].includes(scenario))source.permission_reference='changed';if(['window-closed-during-fetch','empty-window-closed'].includes(scenario))clock=Date.parse('2026-12-04T10:15:00Z');return JSON.stringify({vacancies:scenario==='empty'||scenario.startsWith('empty-')?[]:[{externalId:'one',sourceUrl:evidence.origin+'/one',title:'Engineer',company:'Fixture company',location:'Phnom Penh',closingDate:'2026-12-31'}]});}
 });
 const request={...input,scheduleRevision:revision};
 if(['recorded','empty','replay'].includes(scenario)){
  const result=await run('token',actor,request);assert.equal(result.status,scenario==='empty'?'empty':'recorded');assert.equal(result.publicationEnabled,false);
  assert.equal(rowsSaved,scenario==='empty'?0:1);assert.equal(fetches,1);assert.equal(checks,3);assert.equal(attempt,scenario==='empty'?'empty':'recorded');
  if(scenario==='replay'){await assert.rejects(run('token',actor,request));assert.equal(fetches,1);}
 }else{
  await assert.rejects(run('token',actor,request));assert.equal(attempt,'uncertain');assert.equal(batch,null);assert.equal(rowsSaved,0);assert.equal(fetches,scenario.endsWith('-during-dns')?0:1);
 }
 // Changed source permission is rejected by the feed reader's own post-transport
 // snapshot comparison before the empty journal transaction is reached.
 if(scenario==='empty-permission-changed'){assert.equal(checks,2);assert.equal(attempt,'uncertain');assert.equal(batch,null);}
 else // The feed reader rejects changed permission evidence before the empty
 // journal is reached. All other empty-finalization failures must reach
 // the locked revalidation; every failure above retains the uncertain slot.
 if(scenario.startsWith('empty-'))assert.equal(checks,scenario==='empty-permission-changed'?2:3,'Empty retrieval must fail at the appropriate authorization boundary');
 assert.equal(slot,true);
}
console.log('PASS integrated scheduled synchronization: transport denial, locked persistence authorization, empty/recorded results and replay suppression');
