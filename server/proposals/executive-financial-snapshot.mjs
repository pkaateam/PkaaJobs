// Single-statement snapshot of existing business review tables. No provider mapping,
// bank reference, reason text or payment mutation. Hosted grants remain unproven.
export const executiveSnapshotSql="select to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as captured_at, (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (select id as \"requestId\",company_id as \"companyId\",plan_id as \"planId\",status from private.business_service_requests order by id limit 10001) q) as quotes, (select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from (select e.request_id as \"requestId\",e.company_id as \"companyId\",e.plan_id as \"planId\",e.decision from private.business_subscription_review_events e where not exists(select 1 from private.business_subscription_review_events n where n.request_id=e.request_id and n.previous_event_id=e.event_id) order by e.request_id,e.event_id limit 10001) h) as review_heads, (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from (select id,amount::text as amount,currency,status from public.sponsor_payments order by id limit 10001) p) as payments, (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from (select request_id as \"requestId\",payment_id as \"paymentId\",decision,disposition from private.business_financial_review_events order by request_id limit 10001) a) as audit_events";
export async function readExecutiveFinancialScope(db){
 if(typeof db?.query!=='function')throw Error('Trusted database required');
 const result=await db.query(executiveSnapshotSql);
 if(result?.rows?.length!==1)throw Error('Executive snapshot unavailable');
 const r=result.rows[0];
 if(!['quotes','review_heads','payments','audit_events'].every(k=>Array.isArray(r[k])&&r[k].length<=10000))throw Error('Complete executive snapshot unavailable');
 return {complete:true,capturedAt:r.captured_at,quotes:r.quotes,reviewHeads:r.review_heads,payments:r.payments,auditEvents:r.audit_events,statements:null};
}
