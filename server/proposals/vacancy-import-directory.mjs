// Private administrator import directory and import-only statistics proposal.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {allowedImportDecision} from './vacancy-import-decision-store.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const decisions=['retain-for-draft','reject','confirm-duplicate'];
const index=v=>Number.isInteger(v)&&v>=0&&v<200;
const cursor=v=>v&&id(v.batchId)&&index(v.rowIndex);
const key=r=>r.batchId+':'+String(r.rowIndex).padStart(3,'0');
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const count=v=>{const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid count');return n;};
export function createVacancyImportDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,filter={})=>{
  if(enabled!==true)throw Error('Directory unavailable');
  if(!id(actorId)||!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['outcome','unreviewed','cursor','limit','from','through'].includes(k)))throw Error('Invalid directory filter');
  const {outcome=null,unreviewed=false,cursor:after=null,limit=25,from=null,through=null}=filter;
  if(outcome!==null&&!outcomes.includes(outcome)||typeof unreviewed!=='boolean'||!Number.isInteger(limit)||limit<1||limit>50||after!==null&&!cursor(after)||from!==null&&!day(from)||through!==null&&!day(through)||from&&through&&from>through)throw Error('Invalid directory filter');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Single stable statement for statistics; directory pages are live, not a frozen snapshot.
    const stats=await db.query("select r.outcome,count(*) as total,count(*) filter (where e.event_id is null and r.outcome in ('pending-review','conflict-review','possible-duplicate-review','duplicate')) as awaiting_review from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_review_events e using(batch_id,row_index) where ($1::date is null or b.review_date >= $1) and ($2::date is null or b.review_date <= $2) group by r.outcome",[from,through]);
    if(!Array.isArray(stats?.rows)||stats.rows.length>5)throw Error('Invalid statistics');
    const totals=Object.fromEntries(outcomes.map(x=>[x,0]));let awaitingReview=0;const seen=new Set();
    for(const r of stats.rows){if(!outcomes.includes(r.outcome)||seen.has(r.outcome))throw Error('Invalid statistics');seen.add(r.outcome);const n=count(r.total),a=count(r.awaiting_review);if(a>n||r.outcome==='rejected'&&a!==0)throw Error('Invalid statistics');totals[r.outcome]=n;awaitingReview+=a;}
    const list=await db.query("select r.batch_id,r.row_index,r.outcome,r.reason,r.title,r.company,r.location,r.closing_date::text,b.review_date::text,e.decision from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_review_events e using(batch_id,row_index) where ($1::text is null or r.outcome=$1) and (not $2::boolean or (e.event_id is null and r.outcome<>'rejected')) and ($3::uuid is null or (r.batch_id,r.row_index)>($3,$4::integer)) and ($5::date is null or b.review_date >= $5) and ($6::date is null or b.review_date <= $6) order by r.batch_id,r.row_index limit $7",[outcome,unreviewed,after?.batchId??null,after?.rowIndex??null,from,through,limit+1]);
    if(!Array.isArray(list?.rows)||list.rows.length>limit+1)throw Error('Invalid directory');
    let last=after?key(after):'';
    const records=list.rows.map(r=>{
     const item={batchId:r.batch_id,rowIndex:r.row_index,outcome:r.outcome,reason:r.reason,title:r.title,company:r.company,location:r.location,closingDate:r.closing_date,reviewDate:r.review_date,decision:r.decision};
     if(!cursor(item)||key(item)<=last||!outcomes.includes(item.outcome)||outcome!==null&&item.outcome!==outcome||typeof item.reason!=='string'||!day(item.reviewDate)||from&&item.reviewDate<from||through&&item.reviewDate>through||item.decision!==null&&(!decisions.includes(item.decision)||!allowedImportDecision(item.outcome,item.decision))||unreviewed&&(item.decision!==null||item.outcome==='rejected'))throw Error('Invalid directory record');
     if(item.outcome==='rejected'){if([item.title,item.company,item.location,item.closingDate].some(v=>v!==null))throw Error('Rejected data present');}
     else if(![item.title,item.company,item.location].every(v=>typeof v==='string'&&v.length>0&&v.length<=400)||!day(item.closingDate))throw Error('Invalid vacancy data');
     last=key(item);return {...item,availableDecisions:item.decision===null?decisions.filter(d=>allowedImportDecision(item.outcome,d)):[]};
    });
    const page=records.slice(0,limit),end=page.at(-1);
    return {records:page,nextCursor:records.length>limit?{batchId:end.batchId,rowIndex:end.rowIndex}:null,totals,awaitingReview,statisticsScope:'private-import-rows-date-range',publicationEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
