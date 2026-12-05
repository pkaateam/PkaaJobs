// Review-only projection of the existing admin_security_incident_summary RPC.
// These are recorded incidents, not independently confirmed breaches or CI failures.
const keys=['total','open','investigating','resolved','active_critical','active_high','created_24h'];
const count=v=>Number.isSafeInteger(v)&&v>=0;
const stamp=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
export function projectFounderSecurityIncidentSummary(snapshot,{now=Date.now,maxAgeMs=300000}={}){
 if(snapshot?.complete!==true||typeof now!=='function'||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>300000)throw Error('Security incident evidence unavailable');
 const r=snapshot.summary,t=now();
 if(!r||!stamp(r.as_of)||!Number.isSafeInteger(t)||t<0||t>8640000000000000||!keys.every(k=>Object.hasOwn(r,k)&&count(r[k])))throw Error('Invalid or stale incident summary');
 const observed=Date.parse(r.as_of);
 // PostgreSQL may return microsecond timestamps. Date.parse truncates them;
 // do not admit evidence even one microsecond ahead of the trusted clock.
 const fraction=(r.as_of.match(/\.(\d{1,6})(?:Z|\+00:00)$/)?.[1]??'').padEnd(6,'0');
 if(observed>t||observed===t&&Number(fraction.slice(3))>0||t-observed>maxAgeMs)throw Error('Invalid or stale incident summary');
 const active=r.open+r.investigating,severe=r.active_critical+r.active_high;
 if(!count(active)||!count(severe)||!count(active+r.resolved)||active+r.resolved!==r.total||severe>active||r.created_24h>r.total)throw Error('Inconsistent incident summary');
 return Object.freeze({asOf:new Date(r.as_of).toISOString(),total:r.total,open:r.open,investigating:r.investigating,resolved:r.resolved,active,activeCritical:r.active_critical,activeHigh:r.active_high,otherActive:active-severe,recordedLast24h:r.created_24h});
}
export function deriveFounderSecurityIncidentInsights(snapshot,options={}){
 const summary=projectFounderSecurityIncidentSummary(snapshot,options),alerts=[];
 const add=(code,priority,count)=>{if(count>0)alerts.push(Object.freeze({code,priority,count}));};
 add('active_critical_review','P0',summary.activeCritical);
 add('active_high_review','P1',summary.activeHigh);
 // Existing RPC does not distinguish medium from low severity among active incidents.
 add('other_active_review','P2',summary.otherActive);
 add('recent_record_review','P2',summary.recordedLast24h);
 return Object.freeze({summary,alerts:Object.freeze(alerts),scope:'Recorded incident register snapshot; not confirmed breaches, detection coverage or security clearance.',automatedActionsEnabled:false,deliveryEnabled:false,productionReleaseAuthorized:false});
}
