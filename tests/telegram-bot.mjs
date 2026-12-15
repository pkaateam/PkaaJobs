import assert from 'node:assert/strict';
import {createTelegramBotProposal} from '../server/proposals/telegram-bot.mjs';
const secret='synthetic-webhook-secret-1234567890',now=Date.parse('2026-12-03T00:00:00Z');
const update=(text,language_code='en',extra={})=>({update_id:7,message:{chat:{id:123,type:'private'},from:{id:123,is_bot:false,language_code},text,...extra}});
const req=(u,overrides={})=>({method:'POST',secretHeader:secret,body:JSON.stringify(u),...overrides});
let calls=0;
const job={title:'Site Engineer',location:'Phnom Penh',employment_type:'Full-time',status:'approved',expires_at:null,companies:{name:'Synthetic Company',verification_status:'verified'},private_cv:'do not disclose'};
const make=(overrides={})=>createTelegramBotProposal({enabled:true,webhookSecret:secret,now:()=>now,admitUpdate:async()=>true,readPublicJobs:async({query,limit})=>{calls++;assert.equal(limit,5);assert.ok(query.length<=80);return [job,{...job,title:'PRIVATE DRAFT',status:'draft'},{...job,title:'EXPIRED',expires_at:'2020-01-01'},{...job,title:'UNVERIFIED',companies:{verification_status:'pending'}}];},...overrides});
assert.equal((await createTelegramBotProposal()(req(update('/jobs')))).status,503);
const bot=make();
for(const [lang,expected] of [['en','Welcome to PkaaJobs!'],['km','សូមស្វាគមន៍មកកាន់ PkaaJobs!'],['zh-CN','欢迎使用 PkaaJobs！']]){
 const menu=await bot(req(update('/start',lang)));
 assert.equal(menu.status,200);assert.equal(menu.body.method,'sendMessage');
 assert.ok(menu.body.text.includes(expected));
 assert.deepEqual(menu.body.reply_markup.keyboard,[[{text:({en:'Find Jobs',km:'ស្វែងរកការងារ',zh:'查找职位'})[lang==='zh-CN'?'zh':lang]},{text:({en:'Search Jobs',km:'ស្វែងរកតាមពាក្យ',zh:'搜索职位'})[lang==='zh-CN'?'zh':lang]}],[{text:({en:'Help',km:'ជំនួយ',zh:'帮助'})[lang==='zh-CN'?'zh':lang]},{text:({en:'Connect Account',km:'ភ្ជាប់គណនី',zh:'连接账户'})[lang==='zh-CN'?'zh':lang]}]]);
 assert.equal(menu.body.reply_markup.resize_keyboard,true);
}
assert.deepEqual((await bot(req(update('/menu')))).body.reply_markup.keyboard,[[{text:'Find Jobs'},{text:'Search Jobs'}],[{text:'Help'},{text:'Connect Account'}]]);

assert.equal((await bot(req(update('/jobs'),{secretHeader:'wrong'}))).status,403);
assert.equal((await bot(req(update('/jobs'),{method:'GET'}))).status,405);
assert.equal((await bot(req(update('/jobs'),{body:'invalid'}))).status,400);
assert.equal((await bot(req(update('/jobs'),{body:'x'.repeat(32769)}))).status,413);
assert.equal((await bot(req(update('/jobs','en',{chat:{id:123,type:'group'}})))).body,null);
assert.equal((await bot(req(update('/jobs','en',{from:{id:124,is_bot:false}})))).body,null);
assert.equal((await make({admitUpdate:async()=>false})(req(update('/jobs')))).body,null);
assert.equal((await make({admitUpdate:undefined})(req(update('/jobs')))).status,503);
assert.equal(calls,0);
assert.match((await bot(req(update('Search Jobs')))).body.text,/Send: \/search/);
assert.match((await bot(req(update('Connect Account')))).body.text,/not enabled/);
assert.match((await bot(req(update('Help')))).body.text,/Never send passwords/);
assert.equal(calls,0);
const localizedJobs=await bot(req(update('Find Jobs')));assert.ok(localizedJobs.body.text.includes('Public vacancies'));assert.ok(localizedJobs.body.text.includes('Site Engineer'));
for(const [lang,expected] of [['en','Public vacancies'],['km','ការងារសាធារណៈ'],['zh-CN','公开职位']]){
 const result=await bot(req(update('/search Engineer',lang)));
 assert.equal(result.body.method,'sendMessage');assert.equal(result.body.chat_id,123);
 assert.ok(result.body.text.includes(expected)&&result.body.text.includes('Site Engineer'));
 for(const bad of ['PRIVATE DRAFT','EXPIRED','UNVERIFIED','do not disclose'])assert.ok(!result.body.text.includes(bad));
 assert.equal(result.body.parse_mode,undefined);
}
const n=calls;assert.match((await bot(req(update('/link')))).body.text,/not enabled/);
assert.match((await bot(req(update('/alerts')))).body.text,/not enabled/);
assert.match((await bot(req(update('/search')))).body.text,/Never send passwords/);
assert.equal(calls,n);
assert.match((await make({readPublicJobs:async()=>{throw Error('secret detail')}})(req(update('/jobs')))).body.text,/temporarily unavailable/);
assert.match((await make({readPublicJobs:async()=>[]})(req(update('/jobs')))).body.text,/No matching/);
console.log('PASS Telegram proposal command, authorization, privacy and localization fixtures; no live Telegram calls');
