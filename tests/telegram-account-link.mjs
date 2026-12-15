import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createTelegramAccountLink as create} from '../server/proposals/telegram-account-link.mjs';
const now=1796256000000,botToken='123456:synthetic-token-not-a-real-credential',accessToken='synthetic-session-token-only';
const userId='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002';
const p=new URLSearchParams({user:JSON.stringify({id:123456,is_bot:false}),auth_date:String(now/1000)});
const signed=[...p].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
p.set('hash',createHmac('sha256',createHmac('sha256','WebAppData').update(botToken).digest()).update(signed).digest('hex'));
const request={operation:'link',accessToken,initData:p.toString(),confirmation:true};
let writes=0;
const seen=new Set();
const actor={verified:true,active:true,reauthenticated:true,userId,sessionId,role:'candidate'};
const opts={enabled:true,userBotToken:botToken,now:()=>now,verifySession:async token=>{assert.equal(token,accessToken);return actor;},store:{
 linkAtomic:async x=>{writes++;assert.equal(x.userId,userId);assert.equal(x.sessionId,sessionId);assert.equal(x.telegramUserId,'123456');assert.match(x.replayKey,/^[0-9a-f]{64}$/);if(seen.has(x.replayKey))return 'denied';seen.add(x.replayKey);return 'linked';},
 unlinkAtomic:async x=>{assert.deepEqual(x,{userId,sessionId});return 'unlinked';}
}};
assert.deepEqual(await create({...opts,enabled:false})(request),{status:'unavailable'});
for(const change of [{role:'admin'},{role:'founder'},{active:false},{verified:false},{reauthenticated:false},{sessionId:null}]){
 assert.deepEqual(await create({...opts,verifySession:async()=>({...actor,...change})})(request),{status:'denied'});
}
assert.deepEqual(await create(opts)({...request,confirmation:false}),{status:'denied'});
assert.deepEqual(await create(opts)({...request,initData:request.initData+'x'}),{status:'denied'});
assert.equal(writes,0);
const link=create(opts);
assert.deepEqual(await link(request),{status:'linked'});
assert.deepEqual(await link(request),{status:'denied'});
assert.deepEqual(await link({...request,operation:'unlink'}),{status:'unlinked'});
assert.deepEqual(await create({...opts,store:{...opts.store,linkAtomic:async()=>{throw Error('private');}}})(request),{status:'denied'});
console.log('Telegram account association synthetic authorization passed; durable store remains required');
