import assert from 'node:assert/strict';
import {createTelegramJobSearchProposal} from '../server/proposals/telegram-job-search-composition.mjs';

const secret='synthetic-telegram-webhook-secret-123456';
const stamp=Date.parse('2026-12-16T00:00:00Z');
const vacancy={
 id:'123e4567-e89b-12d3-a456-426614174000',
 title:'Site Engineer',
 location:'Phnom Penh',
 employment_type:'Full-time',
 status:'approved',
 expires_at:null,
 companies:{name:'Verified Demo Employer',verification_status:'verified'}
};
const update=(text,language_code='en')=>({
 update_id:101,
 message:{chat:{id:987654,type:'private'},from:{id:987654,is_bot:false,language_code},text}
});
const request=u=>({method:'POST',secretHeader:secret,body:JSON.stringify(u)});
let calls=0;
let requestedUrl;
const fetchImpl=async url=>{
 calls++;
 requestedUrl=new URL(url);
 return {ok:true,redirected:false,text:async()=>JSON.stringify([vacancy])};
};
const bot=createTelegramJobSearchProposal({
 enabled:true,
 webhookSecret:secret,
 publishableKey:'sb_publishable_synthetic_key',
 fetchImpl,
 admitUpdate:async()=>true,
 now:()=>stamp
});
for(const [lang,expected] of [
 ['en','Public vacancies'],
 ['km','ការងារសាធារណៈ'],
 ['zh-CN','公开职位']
]) {
 const result=await bot(request(update('/search Engineer in Phnom Penh',lang)));
 assert.equal(result.status,200);
 assert.ok(result.body.text.includes(expected));
 assert.ok(result.body.text.includes('Site Engineer'));
 assert.ok(result.body.text.includes('Verified Demo Employer'));
}
assert.equal(calls,3);
assert.equal(requestedUrl.pathname,'/rest/v1/jobs');
assert.equal(requestedUrl.searchParams.get('status'),'eq.approved');
assert.equal(requestedUrl.searchParams.get('companies.verification_status'),'eq.verified');
assert.equal(requestedUrl.searchParams.get('location'),'ilike.*Phnom Penh*');
assert.equal(requestedUrl.searchParams.get('title'),'ilike.*Engineer*');
assert.equal(requestedUrl.searchParams.get('limit'),'5');
assert.match(requestedUrl.searchParams.get('select'),/companies!inner/);

const disabled=createTelegramJobSearchProposal();
assert.equal((await disabled(request(update('/jobs')))).status,503);

const noPermission=createTelegramJobSearchProposal({
 enabled:true,webhookSecret:secret,publishableKey:'invalid',
 fetchImpl,admitUpdate:async()=>true,now:()=>stamp
});
const unavailable=await noPermission(request(update('/jobs')));
assert.equal(unavailable.status,200);
assert.match(unavailable.body.text,/temporarily unavailable/);
assert.equal(calls,3,'invalid publishable key must not call the service');

const direct=createTelegramJobSearchProposal({
 enabled:true,webhookSecret:secret,publishableKey:'sb_publishable_synthetic_key',
 fetchImpl,admitUpdate:async()=>true,now:()=>stamp
});
const bad=await direct(request(update('/search Engineer')));
assert.ok(bad.body.text.includes('Site Engineer'));
assert.equal(calls,4);

console.log('PASS Telegram-to-public-vacancy composition; verified filters, locale, fail-closed configuration and synthetic fetch only');
