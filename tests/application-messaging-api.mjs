import assert from 'node:assert/strict';
import {createApplicationMessagingApi} from '../server/proposals/application-messaging-api.mjs';
import {createApplicationMessagingClient} from '../client/proposals/application-messaging-client.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ownerId=id(1),sessionId=id(2),applicationId=id(3),participantId=id(4);
const origin='https://review.example.invalid',accessToken='synthetic.fixture.token';
const role='candidate',verified=true,body='ខ្មែរ 中文 English';
let allowed=false, serial=10, connections=0, lost=false, malformed=false;
const rows=[];
const api=createApplicationMessagingApi({
  enabled:true,origin,admit:async()=>allowed,
  verifySession:async token=>token===accessToken?{ownerId,sessionId,role,verified,anonymous:false}:null,
  verifyCredential:async token=>token===accessToken?{sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:2000}:null,
  now:()=>1000,
  readPage:async args=>{
    assert.equal(args.ownerId,ownerId);
    assert.equal(args.applicationId,applicationId);
    return {ownerId,applicationId,participantId,messages:rows.filter(m=>!args.before||m.id<args.before.id).slice(0,args.limit)};
  },
  // Synthetic SQL transport. Only make staged messages visible on commit.
  connect:async()=>{
    connections++;
    let staged;
    return {release:async()=>{},query:async(sql,params)=>{
      const one=row=>({rows:[row]});
      if(sql==='begin'||sql.startsWith('set local')||sql.startsWith('select set_config'))return {};
      if(sql.startsWith('select id from auth.users'))return one({id:ownerId});
      if(sql.startsWith('select id from auth.sessions'))return one({id:sessionId});
      if(sql.startsWith('select user_id'))return one({user_id:ownerId});
      if(sql.startsWith('select a.id'))return one({id:applicationId,applicant_id:ownerId,owner_id:participantId});
      if(sql.startsWith('select auth.uid()'))return one({actor:ownerId,active:true,session:true,role_ok:true,can_send:true});
      if(sql.startsWith('select private.record_application_message')){
        const [application_id,requestId,text]=params;
        staged={id:id(100+rows.length),sender_id:ownerId,application_id,body:text,created_at:'2026-12-03T00:00:00.123456Z'};
        return one({result:{status:'recorded',requestId,message:staged}});
      }
      if(sql==='commit'){rows.unshift(staged);return {command:'COMMIT'};}
      if(sql==='rollback')return {};
      throw Error('Unexpected query');
    }};
  }
});
const client=createApplicationMessagingClient({
  enabled:true,origin,getSession:()=>({owner:ownerId,generation:1,role,verified,accessToken}),
  ensureSession:async()=>{},newId:()=>id(serial++),
  fetchImpl:async(url,options)=>{
    const request=new Request(url,options);
    request.headers.set('Origin',origin);
    if(malformed)return Response.json({status:'rate_limited',submitted:false,requestId:id(999)},{status:429});
    const response=await api(request);
    if(lost)throw Error('Response lost');
    return response;
  }
});
assert.equal((await createApplicationMessagingApi()(new Request(origin))).status,503);
assert.equal((await api(new Request(origin+'/missing'))).status,404);
const send=()=>client.send({applicationId,body});
await assert.rejects(send);
assert.equal(connections,0);
assert.equal(client.pending(applicationId),null);
allowed=true;
const first=await send(), second=await send();
assert.equal(first.message.body,body);
const page=await client.thread({applicationId,limit:1});
assert.deepEqual(page.messages,[second.message]);
assert.equal(page.hasEarlier,true);
assert.deepEqual((await client.thread({applicationId,before:page.nextCursor})).messages,[first.message]);
lost=true;
await assert.rejects(send,/unconfirmed/);
assert.ok(client.pending(applicationId));
await assert.rejects(send);
assert.equal(rows.length,3);
lost=false;
malformed=true;
await assert.rejects(()=>client.send({applicationId:id(9),body}),/unconfirmed/);
assert.ok(client.pending(id(9)));
