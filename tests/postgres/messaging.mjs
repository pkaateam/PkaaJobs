import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {createApplicationMessagingApi} from '../../server/proposals/application-messaging-api.mjs';

const host=process.argv[2];
assert.match(host,/^\/tmp\/pkaa-qa\.[a-zA-Z0-9]{8}\/socket$/);
const config={host,port:5432,user:'postgres',ssl:false,database:'pkaa_foundation_fixture'};
const admin=new pg.Client({...config,database:'postgres'});
await admin.connect();
await admin.query('create database pkaa_foundation_fixture');
await admin.end();
const pool=new pg.Pool(config);
const sql=(file,...args)=>execFileSync(process.execPath,['tests/'+file+'.mjs',...args],
  {encoding:'utf8',maxBuffer:8000000}).replace(/^\\set ON_ERROR_STOP on$/gm,'');
const ownerId='10000000-0000-4000-8000-000000000002';
const sessionId='88000000-0000-4000-8000-000000000001';
const applicationId='86000000-0000-4000-8000-000000000001';
const requestId='87000000-0000-4000-8000-000000000001';
const origin='https://review.example.invalid';
const body='ខ្មែរ 中文 English';
try {
  await pool.query(sql('foundation-schema-fixture'));
  await pool.query(sql('foundation-schema-reference','--emit-review-sql'));
  // Reuse the established candidate, employer and approved vacancy fixtures.
  const parts=sql('foundation-schema-fixture-assertions').split('-- Server-only proposal tests.');
  assert.equal(parts.length,2);
  const gate=readFileSync('database/proposals/account-access-gate.sql','utf8');
  const start=gate.indexOf('create table private.account_access_state');
  const end=gate.indexOf('grant execute on function private.account_access_allowed()');
  assert.ok(start>=0 && end>start);
  await pool.query(parts[0]+`
    select set_config('fixture.actor','${ownerId}',true);
    insert into storage.objects(bucket_id,name) values('application-documents','${ownerId}/${applicationId}/cv.pdf');
    select public.submit_application_with_cv_verified('81000000-0000-4000-8000-000000000003','${applicationId}',
      'Messaging fixture','50000000-0000-4000-8000-000000000001','Synthetic audit company');
    alter table auth.users add column banned_until timestamptz;
    create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,not_after timestamptz);
    insert into auth.sessions values('${sessionId}','${ownerId}',now(),null);
    create function auth.jwt() returns jsonb language sql stable as $$
      select current_setting('request.jwt.claims',true)::jsonb $$;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select (auth.jwt()->>'sub')::uuid $$;
    ${gate.slice(start,end)}
    commit;`);
  const api=createApplicationMessagingApi({
    origin,enabled:true,admit:async()=>true,connect:()=>pool.connect(),
    verifySession:async()=>({ownerId,sessionId,verified:true,anonymous:false,role:'candidate'}),
    verifyCredential:async()=>({sub:ownerId,session_id:sessionId,role:'authenticated',
      is_anonymous:false,exp:Math.floor(Date.now()/1000)+300})
  });
  const send=(text=body,key=requestId)=>api(new Request(origin+'/communication/application-messages',{
    method:'POST',headers:{origin,authorization:'Bearer synthetic.fixture.token','content-type':'application/json'},
    body:JSON.stringify({applicationId,requestId:key,body:text})
  }));
  const responses=await Promise.all([send(),send()]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
  const [first,replay]=await Promise.all(responses.map(r=>r.json()));
  assert.deepEqual(first,replay);
  assert.equal(first.message.body,body);
  assert.equal(first.message.sender_id,ownerId);
  assert.equal((await send('different')).status,409);
  await pool.query('insert into private.account_access_state(user_id,suspended) values($1,true)',[ownerId]);
  const denied=await send('blocked',sessionId);
  assert.equal(denied.status,503);
  assert.deepEqual(await denied.json(),{status:'outcome_unconfirmed'});
  await pool.query('update private.account_access_state set suspended=false where user_id=$1',[ownerId]);
  await pool.query('insert into public.application_message_blocks(application_id,blocker_id) values($1,$2)',[applicationId,ownerId]);
  assert.equal((await send('paused',sessionId)).status,403);
  await pool.query('delete from public.application_message_blocks where application_id=$1',[applicationId]);
  await pool.query('delete from auth.sessions where id=$1',[sessionId]);
  assert.equal((await send('revoked',sessionId)).status,503);
  for(const table of ['private.application_message_requests','public.application_messages']){
    assert.equal((await pool.query('select count(*)::int as n from '+table)).rows[0].n,1);
  }
  console.log('PASS PostgreSQL messaging API concurrency, replay, conflict, suspension, blocks and revoked sessions');
} finally {
  await pool.end();
}
