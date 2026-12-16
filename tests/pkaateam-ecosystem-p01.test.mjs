import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {createTelegramAccountLinkComposition} from '../server/proposals/telegram-account-link-composition.mjs';
import {createTelegramAccountLink} from '../server/proposals/telegram-account-link.mjs';
import {createTelegramDualBotReview} from '../server/proposals/telegram-dual-bot-composition.mjs';
import {createTelegramBotProposal} from '../server/proposals/telegram-bot.mjs';
const t=Date.parse('2026-12-16T00:00:00Z');
const u='00000000-0000-4000-8000-000000000001',s='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const token='header.syntheticpayload.signature',botToken='123456:synthetic-token-not-a-real-credential';
const fields=new URLSearchParams({user:JSON.stringify({id:123456,is_bot:false}),auth_date:String(t/1000)});
const data=[...fields].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
fields.set('hash',createHmac('sha256',createHmac('sha256','WebAppData').update(botToken).digest()).update(data).digest('hex'));
const initData=fields.toString();
const link={operation:'link',accessToken:token,initData,confirmationId:c};
function fixture({changed={},operation='link'}={}){
 let actor={sub:u,session_id:s,role:'authenticated',is_anonymous:false,exp:t/1000+3600},role='candidate',writes=0,consumes=0;
 const run=createTelegramAccountLinkComposition({
  enabled:true,userBotToken:botToken,now:()=>t,
  verifyCredential:async()=>({...actor}),readRoles:async()=>({ownerId:actor.sub,roles:[role]}),
  readSessionEvidence:async scope=>({...scope,active:true,reauthenticationVerified:true,reauthenticatedAt:t-1000}),
  consumeConfirmation:async proof=>{consumes++;assert.equal(proof.userId,u);assert.equal(proof.sessionId,s);assert.equal(proof.role,'candidate');const {ordinaryRole,...claims}=changed;actor={...actor,...claims};role=ordinaryRole??role;return true;},
  store:{linkAtomic:async()=>{writes++;return 'linked';},unlinkAtomic:async()=>{writes++;return 'unlinked';}}
 });
 return {run,request:operation==='link'?link:{operation,accessToken:token,confirmationId:c},stats:()=>({writes,consumes})};
}
for(const operation of ['link','unlink'])for(const [label,changed] of [['actor',{sub:other}],['native session',{session_id:other}],['ordinary role',{ordinaryRole:'employer'}]])test(`${operation}: confirmation cannot authorize changed ${label}`,async()=>{
 const f=fixture({changed,operation});assert.deepEqual(await f.run(f.request),{status:'denied'});assert.deepEqual(f.stats(),{writes:0,consumes:1});
});
test('unchanged confirmed principal still links',async()=>{const f=fixture();assert.deepEqual(await f.run(f.request),{status:'linked'});assert.deepEqual(f.stats(),{writes:1,consumes:1});});
test('accessor-shaped operation cannot invoke request getters or consume proof',async()=>{
 const f=fixture();let reads=0;
 const request={...link};Object.defineProperty(request,'operation',{enumerable:true,get(){reads++;return 'link';}});
 assert.deepEqual(await f.run(request),{status:'denied'});assert.equal(reads,0);assert.deepEqual(f.stats(),{writes:0,consumes:0});
});
test('initData expiry while trusted session verification is pending denies mutation',async()=>{
 let now=t,writes=0;
 const run=createTelegramAccountLink({enabled:true,userBotToken:botToken,now:()=>now,verifySession:async()=>{now=t+301000;return {verified:true,active:true,reauthenticated:true,role:'candidate',userId:u,sessionId:s};},store:{linkAtomic:async()=>{writes++;return 'linked';},unlinkAtomic:async()=> 'unlinked'}});
 assert.deepEqual(await run({operation:'link',accessToken:token,initData,confirmation:true}),{status:'denied'});
 assert.equal(writes,0);
});
const userSecret='u'.repeat(32),founderSecret='f'.repeat(32);
test('dual review must not expose legacy boolean-only account operation',async()=>{
 let writes=0;
 const service=createTelegramDualBotReview({reviewEnabled:true,gates:{accountLink:true},user:{webhookSecret:userSecret},founder:{webhookSecret:founderSecret,id:42},account:{userBotToken:botToken,now:()=>t,verifySession:async()=>({verified:true,active:true,reauthenticated:true,role:'candidate',userId:u,sessionId:s}),store:{linkAtomic:async()=>{writes++;return 'linked';},unlinkAtomic:async()=>{writes++;return 'unlinked';}}}});
 assert.equal((await service.accountLink({operation:'link',accessToken:token,initData,confirmation:true})).status,'unavailable');
 assert.equal(writes,0);
});
const body=(text,language_code='en')=>({method:'POST',secretHeader:userSecret,body:JSON.stringify({update_id:7,message:{chat:{id:123,type:'private'},from:{id:123,is_bot:false,language_code},text}})});
test('saved Khmer preference controls both search guidance and unsupported constraint',async()=>{
 const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:async()=>true,getLanguagePreference:async()=> 'km'});
 assert.match((await bot(body('ស្វែងរកតាមពាក្យ'))).body.text,/ផ្ញើ៖/);
 assert.match((await bot(body('/search engineer salary 500'))).body.text,/លក្ខខណ្ឌស្វែងរក/);
});
test('canonical Simplified Chinese preference works with legacy adapters',async()=>{
 const bot=createTelegramBotProposal({enabled:true,webhookSecret:userSecret,admitUpdate:async()=>true,getLanguagePreference:async()=> 'zh-Hans'});
 assert.match((await bot(body('/menu'))).body.text,/欢迎使用/);
});
test('dual review proof-bound account route uses scoped transaction and rejects raw boolean',async()=>{
 const login='fixture_telegram_account_login';
 const identity={capability:'pkaa_telegram_account',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
 for(const flag of ['super','bypass','createrole','createdb','replication','inherit'])for(const prefix of ['capability_','login_'])identity[prefix+flag]=false;
 let connections=0,mutations=0,commits=0,releases=[];
 const cfg={reviewEnabled:true,gates:{accountLink:true},user:{webhookSecret:userSecret},founder:{webhookSecret:founderSecret,id:42},account:{
  expectedLogin:login,userBotToken:botToken,now:()=>t,
  verifyCredential:async input=>{assert.equal(input,token);return {sub:u,session_id:s,role:'authenticated',is_anonymous:false,exp:t/1000+3600};},
  readRoles:async()=>({ownerId:u,roles:['candidate']}),readSessionEvidence:async scope=>({...scope,active:true,reauthenticationVerified:true,reauthenticatedAt:t-1000}),
  connect:async()=>{connections++;return {query:async(query,args)=>{
   if(query.includes('current_user'))return {rows:[identity]};
   if(query.startsWith('select private.telegram_execute_foundation_unlink')){mutations++;assert.deepEqual(args,[c,s,'candidate']);return {rows:[{accepted:true}]};}
   if(query==='commit'){commits++;return {command:'COMMIT'};}return {rows:[]};
  },release:async discard=>releases.push(discard)};}
 }};
 const service=createTelegramDualBotReview(cfg);
 assert.deepEqual(await service.accountLink({operation:'unlink',accessToken:token,confirmation:true}),{status:'denied'});
 assert.equal(connections,0);
 assert.deepEqual(await service.accountLink({operation:'unlink',credential:token,proofId:c}),{status:'unlinked'});
 assert.deepEqual({connections,mutations,commits,releases},{connections:1,mutations:1,commits:1,releases:[false]});
 assert.deepEqual(await createTelegramDualBotReview({...cfg,gates:{}}).accountLink({operation:'unlink',credential:token,proofId:c}),{status:'unavailable'});
 assert.equal(connections,1);
});
test('dual composition forwards only public language preference adapters',async()=>{
 const writes=[];
 const service=createTelegramDualBotReview({reviewEnabled:true,gates:{userWebhook:true},user:{webhookSecret:userSecret,admitUpdate:async()=>true,getLanguagePreference:async()=> 'zh-Hans',saveLanguagePreference:async value=>{writes.push(value);return true;}},founder:{webhookSecret:founderSecret,id:42}});
 const menu=await service.userWebhook(body('/menu'));assert.match(menu.body.text,/PkaaJobs Smart Bot/);assert.match(menu.body.text,/欢迎使用/);
 const reply=await service.userWebhook(body('English'));assert.match(reply.body.text,/Language preference saved/);assert.deepEqual(writes,[{telegramUserId:123,language:'en',explicitUserChoice:true}]);
});
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
test('offline Mini App retains exact original logo bytes, local-only image and official name',()=>{
 const html=readFileSync(new URL('../previews/telegram-mini-app.html',import.meta.url),'utf8');
 const logo=readFileSync(new URL('../previews/PkaaChaan-flower.png',import.meta.url));
 assert.match(html,/PkaaJobs Mini App/);assert.match(html,/img-src 'self'/);assert.match(html,/src="\.\/PkaaChaan-flower\.png"/);assert.match(html,/object-fit:contain/);
 assert.equal(createHash('sha256').update(logo).digest('hex'),'217f7fd6c19da051304ddf141c8aed7e5939c8cdf748dd0603cf5369cc31ff16');
});
