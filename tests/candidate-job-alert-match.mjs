import assert from 'node:assert/strict';
import {matchCandidateJobAlert} from '../server/proposals/candidate-job-alert-match.mjs';
const now=Date.parse('2026-12-16T00:00:00Z');
const owner='97000000-0000-4000-8000-000000000001';
const alertId='97000000-0000-4000-8000-000000000002';
const vacancyId='97000000-0000-4000-8000-000000000003';
const base={
 account:{owner,role:'candidate',state:'active',expiresAt:now+60000},
 alert:{owner,id:alertId,keyword:'Engineer',industry:'Technology',location:'Phnom Penh',experience:'Senior',paused:false,frequency:'daily'},
 consent:{owner,channel:'in_app',granted:true,locale:'en'},
 vacancy:{id:vacancyId,title:'Senior Software Engineer',industry:'Technology',location:'Phnom Penh, Cambodia',experience:'Senior',status:'approved',employerVerification:'verified',publishedAt:now-1000,closesAt:now+60000},
 priorReservation:false
};
const run=(snapshot=base,options={enabled:true,now})=>matchCandidateJobAlert(snapshot,options);
assert.deepEqual(run(),{status:'matched_for_review',kind:'candidate_job_alert',frequency:'daily',locale:'en',deliveryAuthorized:false});
for(const [field,value] of [['keyword','Accountant'],['industry','Finance'],['location','Siem Reap'],['experience','Junior']]){
 const snapshot=structuredClone(base);snapshot.alert[field]=value;
 assert.equal(run(snapshot).status,'not_matched',field+' mismatch must not match');
}
for(const [field,value] of [['status','draft'],['employerVerification','pending'],['closesAt',now],['publishedAt',now+1]]){
 const snapshot=structuredClone(base);snapshot.vacancy[field]=value;
 assert.equal(run(snapshot).status,'not_matched',field+' must fail closed');
}
for(const [field,value] of [['paused',true],['frequency','monthly'],['owner','97000000-0000-4000-8000-000000000099']]){
 const snapshot=structuredClone(base);snapshot.alert[field]=value;
 assert.equal(run(snapshot).status,'not_matched',field+' must fail closed');
}
for(const [field,value] of [['granted',false],['channel','telegram'],['locale','fr']]){
 const snapshot=structuredClone(base);snapshot.consent[field]=value;
 assert.equal(run(snapshot).status,'not_matched',field+' consent mismatch');
}
for(const [field,value] of [['role','employer'],['state','suspended'],['expiresAt',now]]){
 const snapshot=structuredClone(base);snapshot.account[field]=value;
 assert.equal(run(snapshot).status,'not_matched',field+' account mismatch');
}
assert.equal(run({...base,priorReservation:true}).status,'not_matched');
assert.equal(run(base,{enabled:false,now}).status,'not_matched');
assert.equal(run(base,{enabled:true,now:NaN}).status,'not_matched');
const kh=structuredClone(base);kh.consent.locale='km';assert.equal(run(kh).locale,'km');
const zh=structuredClone(base);zh.consent.locale='zh';assert.equal(run(zh).locale,'zh');
const normalized=structuredClone(base);normalized.alert.keyword='  Engineer  ';assert.equal(run(normalized).status,'not_matched');
console.log('PASS P3 candidate job-alert matching: preference dimensions, approved/verified/open vacancy, active candidate, explicit in-app consent, expiry, locale, duplicate reservation and fail-closed behavior');
