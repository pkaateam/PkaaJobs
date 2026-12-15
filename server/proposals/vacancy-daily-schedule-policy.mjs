// Pure scheduling policy. No execution lease, network, database writes or scheduler.
const dayMs=86400000,windowMs=15*60000;
const sourceId=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validateDailySchedule(v){
 if(!exact(v,['sourceId','enabled','utcMinute'])||!sourceId(v.sourceId)||typeof v.enabled!=='boolean'||!Number.isInteger(v.utcMinute)||v.utcMinute<0||v.utcMinute>=1440)throw Error('Invalid schedule');
 return {sourceId:v.sourceId,enabled:v.enabled,utcMinute:v.utcMinute};
}
// Trusted snapshot only, not a browser assertion. A recorded start in the
// current UTC day is sufficient to suppress another scheduled execution.
// A future or ambiguous snapshot is invalid. No missed-window catch-up.
export function evaluateDailySchedule({schedule,source,observation,asOf}={}){
 const s=validateDailySchedule(schedule);
 if(!instant(asOf)||!exact(source,['sourceId','importAllowed','retrievalAllowed','permissionThrough','permissionVerified'])||source.sourceId!==s.sourceId||!date(source.permissionThrough)||['importAllowed','retrievalAllowed','permissionVerified'].some(k=>typeof source[k]!=='boolean')||!exact(observation,['sourceId','observedAt','unresolved','lastStartedAt'])||observation.sourceId!==s.sourceId||!instant(observation.observedAt)||typeof observation.unresolved!=='boolean'||observation.lastStartedAt!==null&&!instant(observation.lastStartedAt))throw Error('Invalid source snapshot');
 const now=Date.parse(asOf),observed=Date.parse(observation.observedAt),last=observation.lastStartedAt===null?null:Date.parse(observation.lastStartedAt);
 if(observed>now||now-observed>60000||last!==null&&last>observed)throw Error('Stale or inconsistent observation');
 const today=asOf.slice(0,10),start=Date.parse(today+'T00:00:00.000Z'),slot=start+s.utcMinute*60000;
 // No windows straddling midnight; this keeps the one-attempt-per-day policy explicit.
 const end=Math.min(slot+windowMs,start+dayMs);
 let reason;
 if(!s.enabled)reason='schedule-disabled';
 else if(source.permissionThrough<today)reason='permission-expired';
 else if(!source.importAllowed||!source.retrievalAllowed)reason='source-disabled';
 else if(!source.permissionVerified)reason='permission-unconfirmed';
 else if(observation.unresolved)reason='unresolved-attempt';
 else if(last!==null&&last>=start)reason='attempt-already-started-today';
 else if(now<slot||now>=end)reason='outside-window';
 else reason='eligible-for-reservation-review';
 return {sourceId:s.sourceId,asOf,slotDate:today,windowStart:new Date(slot).toISOString(),windowEnd:new Date(end).toISOString(),reason,eligibleForReservationReview:reason==='eligible-for-reservation-review',executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
}
