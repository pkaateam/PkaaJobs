// Inactive same-origin administrator client. No publication capability.
const routes={list:'/vacancy-import/history',decision:'/vacancy-import/decisions',batch:'/vacancy-import/batches',receipt:'/vacancy-import/batch-receipt',sources:'/vacancy-import/sources',sourceMutation:'/vacancy-import/source-mutations',feedConfig:'/vacancy-import/feed-configuration',feedSync:'/vacancy-import/synchronize',feedReceipt:'/vacancy-import/sync-receipt',feedHistory:'/vacancy-import/sync-history',feedAttempts:'/vacancy-import/sync-attempts',feedRecovery:'/vacancy-import/sync-recovery',sourceHealth:'/vacancy-import/source-health',sourceRenewal:'/vacancy-import/source-renewal',renewalAudit:'/vacancy-import/renewal-audit',scheduleChange:'/vacancy-import/schedule-change',scheduleDirectory:'/vacancy-import/schedules',scheduleReceipt:'/vacancy-import/schedule-receipt',scheduleHistory:'/vacancy-import/schedule-history',scheduledExecutions:'/vacancy-import/scheduled-executions',scheduledRecovery:'/vacancy-import/scheduled-recovery',schedulerHistory:'/vacancy-import/scheduler-history',schedulerReconciliationReview:'/vacancy-import/scheduler-reconciliation-review',schedulerReconciliationReceipt:'/vacancy-import/scheduler-reconciliation-receipt'};
const active=s=>typeof s?.owner==='string'&&s.owner.length>0&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function createVacancyImportAdminClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted configuration required');
 return async (kind,input,signal)=>{
  if(enabled!==true||!Object.hasOwn(routes,kind))throw Error('Import administration unavailable');
  const start=getSession();if(!active(start))throw Error('Administrator required');
  const {owner,generation}=start;
  const guard=()=>{const s=getSession();if(signal?.aborted||!active(s)||s.owner!==owner||s.generation!==generation)throw Error('Session changed');return s;};
  const body=JSON.stringify(input);if(typeof body!=='string'||new TextEncoder().encode(body).length>(kind==='batch'?65536:['sourceMutation','feedConfig'].includes(kind)?4096:2048))throw Error('Invalid request');
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+routes[kind],{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();if(!(['list','receipt','sources','feedReceipt','feedHistory','feedAttempts','feedRecovery','sourceHealth','sourceRenewal','renewalAudit','scheduleChange','scheduleDirectory','scheduleReceipt','scheduleHistory','scheduledExecutions','scheduledRecovery','schedulerHistory','schedulerReconciliationReview','schedulerReconciliationReceipt'].includes(kind)?[200]:['decision','sourceMutation','feedConfig','feedSync'].includes(kind)?[200,201]:[201]).includes(response.status)||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Import request failed');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>262144)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const r=JSON.parse(raw);guard();
  if(kind==='list'){if(r?.status!=='ok'||r.page?.publicationEnabled!==false||r.page.statisticsScope!=='private-import-rows-date-range'||!Array.isArray(r.page.records)||r.page.records.length>(input.limit??25))throw Error('Unconfirmed directory');return r.page;}
  if(['schedulerReconciliationReview','schedulerReconciliationReceipt'].includes(kind)){
   const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
   const flags=['reconciliationAuthorized','admissionReleaseAuthorized','executionAuthorized','retryAuthorized','publicationEnabled'];
   if(!r||['invocationId','startedAt','reviewId'].some(k=>r[k]!==input[k])||!id(r.invocationId)||!id(r.reviewId)||!stamp(r.startedAt)||flags.some(k=>r[k]!==false))throw Error('Unconfirmed reconciliation response');
   const base={invocationId:r.invocationId,startedAt:r.startedAt,reviewId:r.reviewId,status:r.status,...Object.fromEntries(flags.map(k=>[k,false]))};
   if(kind==='schedulerReconciliationReview'){
    if(input.confirmation!==true||r.status!=='review-recorded'||r.admissionHeld!==true||r.workerTerminationVerified!==true)throw Error('Unconfirmed review');
    return {...base,admissionHeld:true,workerTerminationVerified:true};
   }
   if(r.historicalOnly!==true||!['review-recorded','not-observed'].includes(r.status)||r.workerTerminationVerified!==(r.status==='review-recorded'))throw Error('Unconfirmed historical receipt');
   if(r.status==='not-observed')return {...base,historicalOnly:true,workerTerminationVerified:false};
   if(!stamp(r.reviewedAt)||!stamp(r.terminatedAt)||!stamp(r.observedAt)||r.terminatedAt<r.startedAt||r.observedAt<r.terminatedAt||r.reviewedAt<r.observedAt||Date.parse(r.reviewedAt)-Date.parse(r.observedAt)>60000||typeof r.evidenceDigest!=='string'||!/^[0-9a-f]{64}$/.test(r.evidenceDigest)||![r.recordedCount,r.emptyCount].every(n=>Number.isInteger(n)&&n>=0&&n<=5)||r.recordedCount+r.emptyCount<1||r.recordedCount+r.emptyCount>5)throw Error('Invalid historical audit evidence');
   return {...base,historicalOnly:true,workerTerminationVerified:true,reviewedAt:r.reviewedAt,terminatedAt:r.terminatedAt,observedAt:r.observedAt,evidenceDigest:r.evidenceDigest,recordedCount:r.recordedCount,emptyCount:r.emptyCount};
  }
  if(kind==='schedulerHistory'){
   const p=r?.page,states=['running','unconfirmed','completed','stopped'],id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
   const state=input.state??'all',limit=input.limit??25;let prev=input.cursor??null;
   if(r?.status!=='ok'||p?.scope!=='private-durable-scheduler-invocations'||['executionAuthorized','recoveryAuthorized','retryAuthorized','publicationEnabled'].some(k=>p[k]!==false)||p.from!==input.from||p.through!==input.through||p.state!==state||!day(input.from)||!day(input.through)||input.from>input.through||(Date.parse(input.through)-Date.parse(input.from))/86400000>365||!['all','unresolved',...states].includes(state)||!Number.isInteger(limit)||limit<1||limit>50||!Array.isArray(p.records)||p.records.length>limit||typeof p.globalAdmissionHeld!=='boolean'||p.globalAdmissionHeld!==(p.blocker!==null))throw Error('Unconfirmed scheduler history');
   const project=v=>{
    if(!id(v?.invocationId)||!states.includes(v.state)||!stamp(v.startedAt)||!Number.isInteger(v.maxSources)||v.maxSources<1||v.maxSources>5||(v.state==='running'?v.finishedAt!==null:!stamp(v.finishedAt)||v.finishedAt<v.startedAt))throw Error('Invalid invocation');
    const held=['running','unconfirmed'].includes(v.state);if(v.admissionHeld!==held)throw Error('Invalid admission state');
    let counts=null;
    if(v.counts===null){if(!held)throw Error('Missing outcome counts');}
    else{if(v.state==='running'||!v.counts||Object.keys(v.counts).sort().join(',')!=='empty,recorded,unconfirmed'||Object.values(v.counts).some(n=>!Number.isInteger(n)||n<0)||Object.values(v.counts).reduce((a,b)=>a+b,0)>v.maxSources||v.counts.unconfirmed!==(v.state==='unconfirmed'?1:0))throw Error('Invalid invocation counts');counts={recorded:v.counts.recorded,empty:v.counts.empty,unconfirmed:v.counts.unconfirmed};}
    return {invocationId:v.invocationId,state:v.state,startedAt:v.startedAt,finishedAt:v.finishedAt,maxSources:v.maxSources,counts,admissionHeld:held};
   };
   const blocker=p.blocker===null?null:project(p.blocker);if(blocker&&!blocker.admissionHeld)throw Error('Invalid blocker');
   const seen=new Set(),pageCounts=Object.fromEntries(states.map(k=>[k,0]));
   const records=p.records.map(v=>{const x=project(v),d=x.startedAt.slice(0,10);
    if(d<input.from||d>input.through||state==='unresolved'&&!x.admissionHeld||!['all','unresolved'].includes(state)&&x.state!==state||seen.has(x.invocationId)||x.invocationId===input.cursor?.invocationId||prev&&(x.startedAt>prev.startedAt||x.startedAt===prev.startedAt&&x.invocationId>=prev.invocationId)||(x.admissionHeld||blocker?.invocationId===x.invocationId)&&JSON.stringify(x)!==JSON.stringify(blocker))throw Error('Inconsistent invocation history');
    seen.add(x.invocationId);prev=x;pageCounts[x.state]++;return x;
   });
   if(states.some(k=>p.pageCounts?.[k]!==pageCounts[k])||p.nextCursor!==null&&(records.length!==limit||p.nextCursor?.startedAt!==prev?.startedAt||p.nextCursor?.invocationId!==prev?.invocationId))throw Error('Invalid history pagination');
   return {from:input.from,through:input.through,state,records,pageCounts,globalAdmissionHeld:blocker!==null,blocker,nextCursor:p.nextCursor===null?null:{startedAt:prev.startedAt,invocationId:prev.invocationId},scope:p.scope,executionAuthorized:false,recoveryAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }
  if(kind==='scheduledRecovery'){
   const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
   if(!r||r.batchId!==input.batchId||r.sourceId!==input.sourceId||r.scheduleRevision!==input.scheduleRevision||r.slotDate!==input.slotDate||!id(r.batchId)||!id(r.scheduleRevision)||!day(r.slotDate)||typeof r.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(r.sourceId)||!['recorded','empty','not-observed','unresolved'].includes(r.status)||r.dailySlotConsumed!==(r.status==='not-observed'?null:true)||r.reservationResolved!==['recorded','empty'].includes(r.status)||['executionAuthorized','retryAuthorized','publicationEnabled'].some(k=>r[k]!==false))throw Error('Unconfirmed scheduled recovery');
   const safe={batchId:r.batchId,sourceId:r.sourceId,scheduleRevision:r.scheduleRevision,slotDate:r.slotDate,status:r.status,dailySlotConsumed:r.dailySlotConsumed,reservationResolved:r.reservationResolved,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
   if(r.status==='recorded'){
    const keys=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
    safe.counts=Object.fromEntries(keys.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid recovery count');return [k,n];}));
    const n=Object.values(safe.counts).reduce((a,b)=>a+b,0);if(n<1||n>200)throw Error('Invalid recovery total');
   }
   return safe;
  }
  if(kind==='scheduledExecutions'){
   const p=r?.page,states=['reserved','uncertain','recorded','empty'],source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v),id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
   const sourceId=input.sourceId??null,state=input.state??'all',limit=input.limit??25;let prev=input.cursor??null;
   if(r?.status!=='ok'||p?.scope!=='private-scheduled-execution-history'||['executionAuthorized','recoveryAuthorized','retryAuthorized','publicationEnabled'].some(k=>p[k]!==false)||p.sourceId!==sourceId||p.from!==input.from||p.through!==input.through||p.state!==state||sourceId!==null&&!source(sourceId)||!day(input.from)||!day(input.through)||input.from>input.through||(Date.parse(input.through)-Date.parse(input.from))/86400000>365||!['all','unresolved',...states].includes(state)||!Number.isInteger(limit)||limit<1||limit>50||!Array.isArray(p.records)||p.records.length>limit)throw Error('Unconfirmed execution history');
   const pageCounts=Object.fromEntries(states.map(k=>[k,0]));
   const records=p.records.map(v=>{
    if(!source(v?.sourceId)||sourceId!==null&&v.sourceId!==sourceId||!day(v.slotDate)||v.slotDate<input.from||v.slotDate>input.through||!id(v.batchId)||!id(v.scheduleRevision)||!states.includes(v.state)||!instant(v.startedAt)||v.startedAt.slice(0,10)!==v.slotDate||prev&&(v.slotDate>prev.slotDate||v.slotDate===prev.slotDate&&v.sourceId<=prev.sourceId))throw Error('Invalid execution record');
    const held=['reserved','uncertain'].includes(v.state);
    if(state==='unresolved'&&!held||!['all','unresolved'].includes(state)&&v.state!==state||v.reservationHeld!==held||v.dailySlotConsumed!==true||v.retryAuthorized!==false||(held?v.finishedAt!==null:!instant(v.finishedAt)||v.finishedAt<v.startedAt))throw Error('Invalid execution outcome');
    prev={slotDate:v.slotDate,sourceId:v.sourceId};pageCounts[v.state]++;
    return {sourceId:v.sourceId,slotDate:v.slotDate,batchId:v.batchId,scheduleRevision:v.scheduleRevision,state:v.state,startedAt:v.startedAt,finishedAt:v.finishedAt,reservationHeld:held,dailySlotConsumed:true,retryAuthorized:false};
   });
   if(states.some(k=>p.pageCounts?.[k]!==pageCounts[k])||p.nextCursor!==null&&(records.length!==limit||p.nextCursor?.slotDate!==prev?.slotDate||p.nextCursor?.sourceId!==prev?.sourceId))throw Error('Invalid execution pagination');
   return {sourceId,from:input.from,through:input.through,state,records,pageCounts,nextCursor:p.nextCursor===null?null:{slotDate:prev.slotDate,sourceId:prev.sourceId},scope:p.scope,executionAuthorized:false,recoveryAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }
  if(kind==='scheduleDirectory'){
   const p=r?.page,source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v),id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
   const limit=input.limit??25;let prev=input.cursor??null;
   if(r?.status!=='ok'||p?.scope!=='private-schedule-configuration'||p.executionAuthorized!==false||p.retryAuthorized!==false||p.publicationEnabled!==false||!day(p.asOf)||!Number.isInteger(limit)||limit<1||limit>50||prev!==null&&!source(prev)||!Array.isArray(p.records)||p.records.length>limit)throw Error('Unconfirmed schedule directory');
   const records=p.records.map(v=>{
    if(!source(v?.sourceId)||prev!==null&&v.sourceId<=prev||!day(v.permissionThrough)||['importAllowed','retrievalConfigured','reservationHeld'].some(k=>typeof v[k]!=='boolean')||v.executionAuthorized!==false||v.permissionIndependentlyVerified!==false)throw Error('Invalid schedule record');
    const configured=v.revision!==null;
    if(configured?(!id(v.revision)||typeof v.enabled!=='boolean'||!Number.isInteger(v.utcMinute)||v.utcMinute<0||v.utcMinute>=1440):(v.enabled!==null||v.utcMinute!==null))throw Error('Invalid schedule configuration');
    const status=!configured?'not-configured':!v.enabled?'schedule-disabled':v.permissionThrough<p.asOf?'permission-expired':!v.importAllowed||!v.retrievalConfigured?'source-disabled':v.reservationHeld?'unresolved-attempt':'verification-required';
    if(v.status!==status)throw Error('Invalid schedule status');
    prev=v.sourceId;return {sourceId:v.sourceId,revision:v.revision,enabled:v.enabled,utcMinute:v.utcMinute,permissionThrough:v.permissionThrough,importAllowed:v.importAllowed,retrievalConfigured:v.retrievalConfigured,reservationHeld:v.reservationHeld,status,executionAuthorized:false,permissionIndependentlyVerified:false};
   });
   if(p.nextCursor!==null&&(records.length!==limit||p.nextCursor!==prev))throw Error('Invalid schedule cursor');
   return {asOf:p.asOf,scope:'private-schedule-configuration',records,nextCursor:p.nextCursor,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }
  if(kind==='scheduleHistory'){
   const p=r?.page,source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v),id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),minute=v=>Number.isInteger(v)&&v>=0&&v<1440,instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
   const limit=input.limit??25,sourceId=input.sourceId??null;let prev=input.cursor??null;
   if(r?.status!=='ok'||p?.scope!=='own-schedule-configuration-history'||p.historicalOnly!==true||p.executionAuthorized!==false||p.retryAuthorized!==false||p.publicationEnabled!==false||p.sourceId!==sourceId||!Number.isInteger(limit)||limit<1||limit>50||!Array.isArray(p.records)||p.records.length>limit)throw Error('Unconfirmed history');
   const records=p.records.map(v=>{
    if(!source(v?.sourceId)||sourceId!==null&&v.sourceId!==sourceId||!id(v.eventId)||!(v.expectedRevision===null||id(v.expectedRevision))||v.eventId===v.expectedRevision||typeof v.enabled!=='boolean'||!minute(v.utcMinute)||!instant(v.createdAt)||prev&&(v.createdAt>prev.createdAt||v.createdAt===prev.createdAt&&v.eventId>=prev.eventId))throw Error('Invalid event');
    if(v.expectedRevision===null?(v.enabled||v.priorEnabled!==null||v.priorUtcMinute!==null):(typeof v.priorEnabled!=='boolean'||!minute(v.priorUtcMinute)||v.priorEnabled===v.enabled&&v.priorUtcMinute===v.utcMinute))throw Error('Invalid prior configuration');
    prev={createdAt:v.createdAt,eventId:v.eventId};
    return {sourceId:v.sourceId,eventId:v.eventId,expectedRevision:v.expectedRevision,enabled:v.enabled,utcMinute:v.utcMinute,priorEnabled:v.priorEnabled,priorUtcMinute:v.priorUtcMinute,createdAt:v.createdAt};
   });
   if(p.nextCursor!==null&&(records.length!==limit||p.nextCursor?.createdAt!==prev?.createdAt||p.nextCursor?.eventId!==prev?.eventId))throw Error('Invalid cursor');
   return {sourceId,records,nextCursor:p.nextCursor===null?null:prev};
  }
  if(kind==='scheduleReceipt'){
   const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
   if(r?.scope!=='own-schedule-change-receipt'||r.historicalOnly!==true||r.executionAuthorized!==false||r.retryAuthorized!==false||r.publicationEnabled!==false||!['recorded','not-observed'].includes(r.status)||['sourceId','eventId','expectedRevision','enabled','utcMinute'].some(k=>r[k]!==input[k])||!id(r.eventId)||!(r.expectedRevision===null||id(r.expectedRevision))||r.eventId===r.expectedRevision||typeof r.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(r.sourceId)||typeof r.enabled!=='boolean'||r.expectedRevision===null&&r.enabled||!Number.isInteger(r.utcMinute)||r.utcMinute<0||r.utcMinute>=1440)throw Error('Unconfirmed schedule receipt');
   const ref={sourceId:r.sourceId,eventId:r.eventId,expectedRevision:r.expectedRevision,enabled:r.enabled,utcMinute:r.utcMinute,status:r.status};
   if(r.status==='recorded'){if(!instant(r.createdAt))throw Error('Invalid receipt timestamp');return {...ref,createdAt:r.createdAt};}
   return ref;
  }
  if(kind==='scheduleChange'){
   const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
   if(r?.status!=='recorded'||typeof r.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(r.sourceId)||r.sourceId!==input.sourceId||!id(r.revision)||r.revision!==input.eventId||typeof r.enabled!=='boolean'||r.enabled!==input.enabled||!Number.isInteger(r.utcMinute)||r.utcMinute<0||r.utcMinute>=1440||r.utcMinute!==input.utcMinute||r.executionAuthorized!==false||r.retryAuthorized!==false||r.publicationEnabled!==false)throw Error('Unconfirmed schedule configuration');
   return {sourceId:r.sourceId,revision:r.revision,enabled:r.enabled,utcMinute:r.utcMinute,status:'recorded',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }
  if(kind==='renewalAudit'){
   const p=r?.audit,day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
   const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
   const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
   if(r?.status!=='ok'||p?.scope!=='own-source-renewal-audit'||p.historicalOnly!==true||p.publicationEnabled!==false||p.retryAuthorized!==false||p.activationAuthorized!==false||p.mode!==input.mode)throw Error('Unconfirmed renewal audit');
   if(input.mode==='history'){
    const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v),limit=input.limit??25,sourceId=input.sourceId??null;
    if(p.sourceId!==sourceId||p.from!==input.from||p.through!==input.through||(input.from!==undefined||input.through!==undefined)&&(!day(input.from)||!day(input.through)||input.from>input.through||(Date.parse(input.through)-Date.parse(input.from))/86400000>365)||!Number.isInteger(limit)||limit<1||limit>50||!Array.isArray(p.records)||p.records.length>limit)throw Error('Invalid history');
    let prev=input.cursor??null;
    const records=p.records.map(v=>{
     if(!id(v?.eventId)||!source(v.sourceId)||sourceId!==null&&v.sourceId!==sourceId||!day(v.expectedThrough)||!day(v.permissionThrough)||v.permissionThrough<=v.expectedThrough||!instant(v.createdAt)||input.from&&(v.createdAt.slice(0,10)<input.from||v.createdAt.slice(0,10)>input.through)||prev&&(v.createdAt>prev.createdAt||v.createdAt===prev.createdAt&&v.eventId>=prev.eventId))throw Error('Invalid history record');
     prev={createdAt:v.createdAt,eventId:v.eventId};
     return {sourceId:v.sourceId,eventId:v.eventId,expectedThrough:v.expectedThrough,permissionThrough:v.permissionThrough,createdAt:v.createdAt};
    });
    if(p.nextCursor!==null&&(records.length!==limit||p.nextCursor?.createdAt!==prev?.createdAt||p.nextCursor?.eventId!==prev?.eventId))throw Error('Invalid history cursor');
    return {sourceId,...(input.from?{from:input.from,through:input.through}:{}),records,nextCursor:p.nextCursor===null?null:prev};
   }
   if(p.mode!=='receipt'||input.mode!=='receipt'||['sourceId','eventId','expectedThrough','permissionThrough'].some(k=>p[k]!==input[k])||!id(p.eventId)||!day(p.expectedThrough)||!day(p.permissionThrough)||p.permissionThrough<=p.expectedThrough||!['recorded','not-observed'].includes(p.status))throw Error('Unconfirmed renewal receipt');
   const result={sourceId:p.sourceId,eventId:p.eventId,expectedThrough:p.expectedThrough,permissionThrough:p.permissionThrough,status:p.status};
   if(p.status==='recorded'){if(!instant(p.createdAt))throw Error('Invalid audit timestamp');return {...result,createdAt:p.createdAt};}
   return result;
  }
  if(kind==='sourceRenewal'){
   if(r?.status!=='recorded'||['sourceId','eventId','permissionThrough'].some(k=>r[k]!==input[k])||r.importAllowed!==false||r.retrievalConfigured!==false||r.publicationEnabled!==false||r.retryAuthorized!==false)throw Error('Unconfirmed renewal');
   return {sourceId:r.sourceId,eventId:r.eventId,permissionThrough:r.permissionThrough,status:'recorded'};
  }
  if(kind==='sourceHealth'){
   if(r?.status!=='ok'||r.report?.scope!=='own-sync-attempts-and-committed-feed-rows'||r.report.publicationEnabled!==false||r.report.retryAuthorized!==false||r.report.mutated!==false||r.report.permissionIndependentlyVerified!==false||['sourceId','from','through'].some(k=>r.report[k]!==input[k]))throw Error('Unconfirmed source health');
   return r.report;
  }
  if(kind==='feedAttempts'){
   if(r?.status!=='ok'||r.page?.scope!=='own-durable-sync-attempts'||r.page.publicationEnabled!==false||r.page.retryAuthorized!==false||!Array.isArray(r.page.records)||r.page.records.length>(input.limit??25))throw Error('Unconfirmed attempts');
   return r.page;
  }
  if(kind==='feedRecovery'){
   if(r?.batchId!==input.batchId||r.sourceId!==input.sourceId||r.publicationEnabled!==false||r.retryAuthorized!==false||!['recorded','empty','unresolved','not-observed'].includes(r.status)||r.reservationResolved!==['recorded','empty'].includes(r.status))throw Error('Unconfirmed recovery');
   const base={batchId:r.batchId,sourceId:r.sourceId,status:r.status,reservationResolved:r.reservationResolved};
   if(r.status!=='recorded')return base;
   const counts=Object.fromEntries(['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'].map(k=>{const n=r.counts?.[k];if(!Number.isInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
   const total=Object.values(counts).reduce((a,b)=>a+b,0);if(total<1||total>200)throw Error('Invalid total');
   return {...base,counts};
  }
  if(kind==='feedHistory'){if(r?.status!=='ok'||r.page?.scope!=='committed-private-feed-batches'||r.page.publicationEnabled!==false||r.page.retryAuthorized!==false||r.page.attemptHistoryAvailable!==false||!Array.isArray(r.page.records)||r.page.records.length>(input.limit??25))throw Error('Unconfirmed history');return r.page;}
  if(kind==='sources'){if(r?.status!=='ok'||r.page?.scope!=='private-source-configuration'||r.page.publicationEnabled!==false||!Array.isArray(r.page.records)||r.page.records.length>(input.limit??25))throw Error('Unconfirmed sources');return r.page;}
  if(kind==='sourceMutation'){if(r?.status!=='recorded'||['sourceId','eventId','action'].some(k=>r[k]!==input[k])||r.importAllowed!==(input.action==='enable')||r.publicationEnabled!==false||r.retrievalEnabled!==false||r.retryAuthorized!==false)throw Error('Unconfirmed source change');return {sourceId:r.sourceId,eventId:r.eventId,action:r.action,importAllowed:r.importAllowed};}
  if(['feedConfig','feedSync','feedReceipt'].includes(kind)){
   if(r?.sourceId!==input.sourceId||r.publicationEnabled!==false||r.retryAuthorized!==false)throw Error('Unconfirmed feed response');
   if(kind==='feedConfig'){
    if(r.status!=='recorded'||r.eventId!==input.eventId||r.action!==input.action||r.retrievalConfigured!==(input.action==='enable')||r.fetched!==false)throw Error('Unconfirmed feed configuration');
    return {sourceId:r.sourceId,eventId:r.eventId,action:r.action,retrievalConfigured:r.retrievalConfigured};
   }
   if(r.batchId!==input.batchId)throw Error('Unconfirmed feed batch');
   const base={sourceId:r.sourceId,batchId:r.batchId,status:r.status};
   if(kind==='feedSync'&&r.status==='empty'&&r.persisted===false&&r.counts&&Object.keys(r.counts).length===0)return {...base,persisted:false};
   if(kind==='feedReceipt'&&r.status==='not-observed'&&r.persisted===false)return {...base,persisted:false};
   if(r.status!=='recorded'||r.persisted!==true)throw Error('Unconfirmed feed batch');
   const keys=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
   const counts=Object.fromEntries(keys.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
   const total=Object.values(counts).reduce((a,b)=>a+b,0);if(total<1||total>200)throw Error('Invalid total');
   return {...base,persisted:true,counts};
  }
  if(kind==='receipt'){
   if(r?.batchId!==input.batchId||r.publicationEnabled!==false||r.retryAuthorized!==false)throw Error('Unconfirmed recovery');
   if(r.status==='not-observed'&&r.persisted===false)return {batchId:r.batchId,status:r.status,persisted:false};
   if(r.status!=='recorded'||r.persisted!==true)throw Error('Invalid recovery');
   const keys=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
   const counts=Object.fromEntries(keys.map(k=>{const n=r.counts?.[k];if(!Number.isSafeInteger(n)||n<0||n>200)throw Error('Invalid count');return [k,n];}));
   const total=Object.values(counts).reduce((a,b)=>a+b,0);if(total<1||total>200)throw Error('Invalid total');
   return {batchId:r.batchId,status:r.status,persisted:true,counts};
  }
  if(r?.status!=='recorded'||r.publicationEnabled!==false||r.batchId!==input.batchId)throw Error('Unconfirmed receipt');
  if(kind==='decision'&&['rowIndex','eventId','decision'].some(k=>r[k]!==input[k]))throw Error('Unconfirmed decision');
  if(kind==='batch'&&(r.persisted!==true||!Array.isArray(r.results)||r.results.length!==input.rows.length))throw Error('Unconfirmed batch');
  return r;
 };
}
