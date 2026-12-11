import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REF,'refs/heads/develop/adm-r07-dispute-management');
const container=process.env.FIXTURE_CONTAINER;
assert.match(container,/^[a-f0-9]{64}$/);
const db='pkaa_dispute_fixture',args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const sql=s=>execFileSync('docker',args,{input:s,encoding:'utf8',timeout:15000}).trim();
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const c=id(1),e=id(2),o=id(3),cs=id(4),es=id(5),os=id(6),company=id(7),job=id(8),app=id(9);
const claims=(actor,session)=>"select set_config('fixture.actor','"+actor+"',false),set_config('request.jwt.claims','"+JSON.stringify({sub:actor,session_id:session,role:'authenticated',is_anonymous:false})+"',false);";
const call=(session,role,a,cat)=>"private.record_recruitment_dispute('"+session+"','"+role+"','"+a+"','"+cat+"','Synthetic')";
const invoke=(actor,session,role,a,cat)=>claims(actor,session)+"select "+call(session,role,a,cat)+"->>'status';";
const status=s=>sql(s).split('\n').at(-1);
const parallel=s=>new Promise((resolve,reject)=>{const p=spawn('docker',args,{stdio:['pipe','pipe','pipe']});let out='';p.stdout.on('data',v=>out+=v);p.stderr.resume();p.on('error',reject);p.on('close',code=>code===0?resolve(out.trim().split('\n').at(-1)):reject(Error('Concurrent fixture failed')));p.stdin.end(s);});
execFileSync('docker',['exec',container,'createdb','-U','postgres',db]);
try{
 const gate=read('database/proposals/account-access-gate.sql'),start=gate.indexOf('create table private.account_access_state'),end=gate.indexOf('-- Restrictive policies intersect',start);
 assert.ok(start>=0&&end>start);
 sql(`create schema auth;create schema private;
 create role anon nologin;create role authenticated nologin;create role service_role nologin;
 create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz,not_after timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
 create table public.user_roles(user_id uuid,role text,primary key(user_id,role));
 alter table auth.sessions enable row level security;alter table public.user_roles enable row level security;
 create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')$$;
 create table public.companies(id uuid primary key,owner_id uuid,verification_status text);
 create table public.jobs(id uuid primary key,company_id uuid,created_by uuid);
 create table public.applications(id uuid primary key,job_id uuid,company_id uuid,applicant_id uuid,status text);
 insert into auth.users(id) values('${c}'),('${e}'),('${o}');
 insert into auth.sessions(id,user_id,created_at) values('${cs}','${c}',now()),('${es}','${e}',now()),('${os}','${o}',now());
 insert into public.user_roles values('${c}','candidate'),('${e}','employer'),('${o}','candidate');
 insert into public.companies values('${company}','${e}','verified');
 insert into public.jobs values('${job}','${company}','${e}');
 insert into public.applications values('${app}','${job}','${company}','${c}','submitted');`+gate.slice(start,end)+['application-messaging','communication-direct-access-barrier','communication-server-capabilities','communication-scoped-locks','communication-session-locks','recruitment-dispute-intake'].map(n=>read('database/review/'+n+'.sql')).join('\n'));
 sql(read('tests/recruitment-dispute-database.sql'));
 sql(read('database/review/recruitment-dispute-capability.sql'));
 sql("create role pkaa_dispute_fixture login noinherit; grant pkaa_dispute_intake to pkaa_dispute_fixture;");
 const restricted="set session authorization pkaa_dispute_fixture;set role pkaa_dispute_intake;";
 assert.equal(sql("select has_function_privilege('pkaa_dispute_intake','private.record_recruitment_dispute(uuid,text,uuid,text,text)','EXECUTE')"),'t');
 assert.throws(()=>sql(restricted+"select * from private.recruitment_disputes;"));
 assert.throws(()=>sql(restricted+"select * from auth.sessions;"));
 assert.throws(()=>sql(restricted+invoke(o,os,'candidate',app,'vacancy_terms')));
 assert.equal(status(restricted+claims(c,cs)+"select private.communication_lock_participant_session('"+cs+"','candidate');"),'t');
 sql("delete from auth.sessions where id='"+os+"';");
 assert.throws(()=>sql(restricted+claims(o,os)+"select private.communication_lock_participant_session('"+os+"','candidate');"));
 console.log('PASS dedicated dispute capability and revoked synthetic session denial');
 assert.throws(()=>sql(invoke(o,os,'candidate',app,'vacancy_terms')));
 assert.throws(()=>sql(invoke(c,es,'candidate',app,'vacancy_terms')));
 assert.deepEqual((await Promise.all([parallel(invoke(c,cs,'candidate',app,'vacancy_terms')),parallel(invoke(c,cs,'candidate',app,'vacancy_terms'))])).sort(),['conflict','recorded']);
 assert.equal(status(invoke(e,es,'employer',app,'vacancy_terms')),'recorded');
 assert.equal(sql('select count(*) from private.recruitment_dispute_audit'),'2');
 sql("alter table private.recruitment_dispute_audit add constraint synthetic_fail check(false) not valid;");
 assert.throws(()=>sql(invoke(c,cs,'candidate',app,'application_process')));
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+c+"'"),'1');
 assert.equal(sql('select count(*) from private.recruitment_disputes'),'2');
 sql('alter table private.recruitment_dispute_audit drop constraint synthetic_fail;');
 for(let n=10;n<15;n++)sql("insert into public.applications values('"+id(n)+"','"+job+"','"+company+"','"+c+"','submitted');");
 const results=await Promise.all(Array.from({length:5},(_,i)=>parallel(invoke(c,cs,'candidate',id(i+10),'vacancy_terms'))));
 assert.equal(results.filter(x=>x==='recorded').length,4);assert.equal(results.filter(x=>x==='rate_limited').length,1);
 assert.equal(sql('select count(*) from private.recruitment_dispute_audit'),'6');
 console.log('PASS synthetic PostgreSQL participant, duplicate, quota and rollback checks');
 // Switch only the disposable Auth shim to the same claim interface as the adapter.
 sql("create or replace function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$uid$;");
 const {openDisputePhysicalClient}=await import('./dispute-physical-client.mjs');
 const {createDisputeStore}=await import('../server/proposals/recruitment-dispute-store.mjs');
 const input={credential:'a.b.c',ownerId:e,sessionId:es,role:'employer',applicationId:app,category:'application_process',reason:'Synthetic adapter'};
 const verifySession=async credential=>credential===input.credential?{verified:true,anonymous:false,ownerId:e,sessionId:es,role:'employer'}:null;
 let disposed;
 const make=(dirty=false)=>createDisputeStore({enabled:true,loginName:'pkaa_dispute_fixture',verifySession,checkout:async()=>{
  const client=await openDisputePhysicalClient(container);
  if(dirty)await client.query("select set_config('request.jwt.claim.sub',$1,false)",[e]);
  return {query:client.query,release:async discard=>{disposed=discard;await client.release(discard);}};
 }});
 assert.equal((await make()(input)).status,'recorded');assert.equal(disposed,false);
 assert.equal((await make()(input)).status,'conflict');
 await assert.rejects(make(true)(input));assert.equal(disposed,true);
 await assert.rejects(make()({...input,credential:'x.y.z'}));
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'2');
 // Force a verified provider-context change after the SQL write, before commit.
 let checks=0;
 const rollbackStore=createDisputeStore({enabled:true,loginName:'pkaa_dispute_fixture',checkout:()=>openDisputePhysicalClient(container),verifySession:async credential=>++checks===3?null:verifySession(credential)});
 await assert.rejects(rollbackStore({...input,category:'recruitment_outcome'}));
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'2');
 assert.equal(sql("select count(*) from private.recruitment_disputes where actor_id='"+e+"' and category='recruitment_outcome'"),'0');
 assert.equal(sql('select count(*) from private.recruitment_dispute_audit'),'7');
 // Confirm the contaminated physical backend actually exits.
 const dirtyClient=await openDisputePhysicalClient(container);
 const pid=(await dirtyClient.query('select pg_backend_pid() as pid')).rows[0].pid;
 assert.ok(Number.isSafeInteger(pid));
 await dirtyClient.query("select set_config('request.jwt.claim.sub',$1,false)",[e]);
 const dirtyStore=createDisputeStore({enabled:true,loginName:'pkaa_dispute_fixture',checkout:async()=>dirtyClient,verifySession});
 await assert.rejects(dirtyStore(input));
 let remainingBackend;
 for(let i=0;i<40;i++){remainingBackend=sql("select count(*) from pg_stat_activity where pid="+pid);if(remainingBackend==='0')break;await new Promise(resolve=>setTimeout(resolve,100));}
 assert.equal(remainingBackend,'0');
 console.log('PASS physical precommit rollback and contaminated backend exit');
 sql("delete from auth.sessions where id='"+es+"';");
 await assert.rejects(make()({...input,category:'recruitment_outcome'}));
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'2');
 console.log('PASS physical trusted adapter commit, duplicate, residual claims and revoked session checks');
 const {createIntegratedDisputeIntake}=await import('../server/proposals/integrated-dispute-intake.mjs');
 sql("insert into auth.sessions(id,user_id,created_at) values('"+es+"','"+e+"',now()),('"+os+"','"+o+"',now());");
 const identities=new Map([['c.a.t',[c,cs,'candidate']],['e.a.t',[e,es,'employer']],['o.a.t',[o,os,'candidate']]]);
 const exp=Math.floor(Date.now()/1000)+600;
 let admitted=true,checkouts=0;
 const intake=createIntegratedDisputeIntake({enabled:true,loginName:'pkaa_dispute_fixture',
 verifyCredential:async token=>{const x=identities.get(token);return x?{sub:x[0],session_id:x[1],role:'authenticated',is_anonymous:false,exp}:null;},
 readRoles:async ({credential,ownerId,sessionId})=>{const x=identities.get(credential);return x&&x[0]===ownerId&&x[1]===sessionId?{ownerId,roles:[x[2]]}:null;},
 admit:async ({credential,ownerId,sessionId,role,operation})=>{const x=identities.get(credential);return admitted&&x?.[0]===ownerId&&x?.[1]===sessionId&&x?.[2]===role&&operation==='dispute-intake';},
 checkout:async()=>{checkouts++;return openDisputePhysicalClient(container);}
 });
 const payload={applicationId:app,category:'recruitment_outcome',reason:'Synthetic integrated'};
 assert.equal((await intake('x.y.z',payload)).status,403);
 assert.equal((await intake('c.a.t',{...payload,ownerId:e})).status,400);
 admitted=false;assert.equal((await intake('e.a.t',payload)).status,429);assert.equal(checkouts,0);admitted=true;
 assert.equal((await intake('c.a.t',payload)).status,429);
 assert.equal((await intake('c.a.t',{...payload,category:'vacancy_terms'})).status,409);
 const recorded=await intake('e.a.t',payload);
 assert.equal(recorded.status,201);assert.deepEqual(Object.keys(recorded.body).sort(),['disputeId','status']);
 assert.equal((await intake('e.a.t',payload)).status,409);
 const unrelated=await intake('o.a.t',payload);assert.equal(unrelated.status,503);assert.deepEqual(unrelated.body,{status:'outcome_unconfirmed'});
 sql("insert into public.applications values('"+id(15)+"','"+job+"','"+company+"','"+o+"','submitted');");
 const candidateRecorded=await intake('o.a.t',{...payload,applicationId:id(15)});
 assert.equal(candidateRecorded.status,201);assert.deepEqual(Object.keys(candidateRecorded.body).sort(),['disputeId','status']);
 assert.equal((await intake('o.a.t',{...payload,applicationId:id(15)})).status,409);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+o+"'"),'1');

 sql("delete from auth.sessions where id='"+es+"';");
 assert.equal((await intake('e.a.t',{...payload,applicationId:id(10)})).status,503);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'3');
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+c+"'"),'5');
 assert.equal(sql('select count(*) from private.recruitment_dispute_audit'),'9');
 console.log('PASS integrated candidate and employer intake, admission, quota, privacy and revocation');
 const {createDisputeHttpHandler}=await import('../server/proposals/recruitment-dispute-http.mjs');
 sql("insert into auth.sessions(id,user_id,created_at) values('"+es+"','"+e+"',now());");
 const origin='https://fixture.invalid',endpoint=origin+'/recruitment/disputes/intake';
 let httpAdmission=true,httpCheckouts=0;
 const handler=createDisputeHttpHandler({enabled:true,origin,loginName:'pkaa_dispute_fixture',
 verifyCredential:async token=>{const x=identities.get(token);return x?{sub:x[0],session_id:x[1],role:'authenticated',is_anonymous:false,exp}:null;},
 readRoles:async ({credential,ownerId,sessionId})=>{const x=identities.get(credential);return x&&x[0]===ownerId&&x[1]===sessionId?{ownerId,roles:[x[2]]}:null;},
 admit:async ({credential,ownerId,sessionId,role,operation})=>{const x=identities.get(credential);return httpAdmission&&x?.[0]===ownerId&&x?.[1]===sessionId&&x?.[2]===role&&operation==='dispute-intake';},
 checkout:async()=>{httpCheckouts++;return openDisputePhysicalClient(container);}
 });
 const httpPayload={applicationId:id(15),category:'application_process',reason:'Synthetic HTTP'};
 const req=(token='o.a.t',body=JSON.stringify(httpPayload),headers={},url=endpoint)=>new Request(url,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...headers},body});
 assert.equal((await createDisputeHttpHandler()(req())).status,503);
 assert.equal((await handler(new Request(endpoint))).status,405);
 assert.equal((await handler(req('o.a.t',undefined,{origin:'https://other.invalid'}))).status,403);
 assert.equal((await handler(req('bad'))).status,401);
 assert.equal((await handler(req('o.a.t','x'.repeat(16385)))).status,400);
 assert.equal((await handler(req('o.a.t',new Uint8Array([255])))).status,400);
 assert.equal((await handler(req('o.a.t',JSON.stringify({...httpPayload,ownerId:e})))).status,400);
 assert.equal((await handler(req('o.a.t',undefined,{},endpoint+'?x=1'))).status,400);
 httpAdmission=false;assert.equal((await handler(req())).status,429);assert.equal(httpCheckouts,0);httpAdmission=true;
 const candidateHttp=await handler(req());assert.equal(candidateHttp.status,201);
 assert.equal(candidateHttp.headers.get('cache-control'),'no-store, private');
 assert.deepEqual(Object.keys(await candidateHttp.json()).sort(),['disputeId','status']);
 assert.equal((await handler(req())).status,409);
 const employerHttp=await handler(req('e.a.t'));assert.equal(employerHttp.status,201);
 assert.deepEqual(Object.keys(await employerHttp.json()).sort(),['disputeId','status']);
 assert.equal((await handler(req('c.a.t',JSON.stringify({...httpPayload,applicationId:app})))).status,429);
 assert.equal((await handler(req('o.a.t',JSON.stringify({...httpPayload,applicationId:app})))).status,503);
 sql("delete from auth.sessions where id='"+es+"';");
 assert.equal((await handler(req('e.a.t',JSON.stringify({...httpPayload,category:'vacancy_terms'})))).status,503);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'4');
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+o+"'"),'2');
 assert.equal(sql('select count(*) from private.recruitment_dispute_audit'),'11');
 console.log('PASS secure HTTP boundary and physical candidate employer intake');
 sql(read('database/review/recruitment-dispute-admission.sql'));
 const admitSql=(actor,session,role)=>restricted+claims(actor,session)+"select set_config('request.jwt.claim.sub','"+actor+"',false);select private.admit_recruitment_dispute('"+session+"','"+role+"');";
 assert.throws(()=>sql(restricted+"select * from private.recruitment_dispute_admission;"));
 assert.throws(()=>sql(admitSql(c,os,'candidate')));
 assert.throws(()=>sql(admitSql(e,es,'employer')));
 assert.throws(()=>sql(admitSql(c,cs,'employer')));
 // Seed a current window just below the limit, then race independent connections.
 sql("insert into private.recruitment_dispute_admission values('"+c+"',floor(extract(epoch from clock_timestamp())/60)::bigint,floor(extract(epoch from clock_timestamp())/86400)::bigint,9,9);");
 const admissions=await Promise.all(Array.from({length:3},()=>parallel(admitSql(c,cs,'candidate'))));
 assert.equal(admissions.filter(x=>x==='t').length,1);
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+c+"'"),'10');
 sql("update private.recruitment_dispute_admission set minute_slot=minute_slot-1,day_count=50 where actor_id='"+c+"';");
 assert.equal(status(admitSql(c,cs,'candidate')),'f');
 assert.equal(status(admitSql(o,os,'candidate')),'t');
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+o+"'"),'1');
 sql("update private.recruitment_dispute_admission set minute_slot=minute_slot-1440,day_slot=day_slot-1 where actor_id='"+c+"';");
 assert.equal(status(admitSql(c,cs,'candidate')),'t');
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+c+"'"),'1');
 console.log('PASS durable dispute admission limits, concurrency and live session checks');
 const {createDisputeAdmission}=await import('../server/proposals/recruitment-dispute-admission.mjs');
 const admissionInput={credential:'c.a.t',ownerId:c,sessionId:cs,role:'candidate',operation:'dispute-intake'};
 const admissionVerify=async token=>token==='c.a.t'?{verified:true,anonymous:false,ownerId:c,sessionId:cs,role:'candidate'}:null;
 const admissionOptions={enabled:true,loginName:'pkaa_dispute_fixture',verifySession:admissionVerify,checkout:()=>openDisputePhysicalClient(container)};
 const admitPhysical=createDisputeAdmission(admissionOptions);
 const countAdmission=()=>Number(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+c+"'"));
 const settingsQuery="select current_setting('statement_timeout') as s,current_setting('lock_timeout') as l,current_setting('idle_in_transaction_session_timeout') as i";
 const timed=async(mode)=>{
 const physical=await openDisputePhysicalClient(container);
 await physical.query("select set_config('statement_timeout','17s',false),set_config('lock_timeout','7s',false),set_config('idle_in_transaction_session_timeout','23s',false)");
 const original=(await physical.query(settingsQuery)).rows[0];
 let observed=false,released=false;
 let checks=0;
 const adapter=createDisputeAdmission({...admissionOptions,verifySession:async token=>mode==='rollback'&&++checks===3?null:admissionVerify(token),checkout:async()=>({
 query:async(s,p)=>{if(s.includes('private.admit_recruitment_dispute')){assert.deepEqual((await physical.query(settingsQuery)).rows[0],{s:'5s',l:'2s',i:'10s'});observed=true;}const q=await physical.query(s,p);if(s==='commit'&&mode==='dirty')await physical.query("select set_config('lock_timeout','9s',false)");return q;},
 release:async discard=>{try{assert.equal(discard,mode==='dirty');if(mode!=='dirty')assert.deepEqual((await physical.query(settingsQuery)).rows[0],original);released=true;}finally{await physical.release(discard);}}
 })});
 assert.equal(await adapter(admissionInput),mode!=='rollback');assert.ok(observed&&released);
 };
 await timed('commit');await timed('rollback');await timed('dirty');
 // Daily cap makes this race independent of minute-boundary timing.
 sql("update private.recruitment_dispute_admission set minute_count=1,day_count=49 where actor_id='"+c+"';");
 const race=await Promise.all(Array.from({length:3},()=>admitPhysical(admissionInput)));
 assert.equal(race.filter(Boolean).length,1);assert.equal(countAdmission(),50);
 sql("update private.recruitment_dispute_admission set minute_count=1,day_count=1 where actor_id='"+c+"';");
 console.log('PASS physical timeout restoration, mismatch disposal and adapter concurrency');
 const beforeAdmission=countAdmission();
 assert.equal(await createDisputeAdmission()(admissionInput),false);
 assert.equal(await admitPhysical({...admissionInput,ownerId:o}),false);
 assert.equal(await admitPhysical({...admissionInput,operation:'other'}),false);
 assert.equal(await admitPhysical(admissionInput),true);
 assert.equal(countAdmission(),beforeAdmission+1);
 let admissionChecks=0;
 assert.equal(await createDisputeAdmission({...admissionOptions,verifySession:async token=>++admissionChecks===3?null:admissionVerify(token)})(admissionInput),false);
 assert.equal(countAdmission(),beforeAdmission+1);
 const contaminated=await openDisputePhysicalClient(container);
 const contaminatedPid=(await contaminated.query('select pg_backend_pid() as pid')).rows[0].pid;
 await contaminated.query("select set_config('request.jwt.claim.sub',$1,false)",[c]);
 assert.equal(await createDisputeAdmission({...admissionOptions,checkout:async()=>contaminated})(admissionInput),false);
 let admissionBackend;
 for(let i=0;i<40;i++){admissionBackend=sql("select count(*) from pg_stat_activity where pid="+contaminatedPid);if(admissionBackend==='0')break;await new Promise(resolve=>setTimeout(resolve,100));}
 assert.equal(admissionBackend,'0');
 assert.equal(countAdmission(),beforeAdmission+1);
 let commits=0,rollbacks=0,discarded=false;
 const ambiguous=createDisputeAdmission({...admissionOptions,checkout:async()=>{
 const physical=await openDisputePhysicalClient(container);
 return {query:async(s,p)=>{if(s==='rollback')rollbacks++;const result=await physical.query(s,p);if(s==='commit'){commits++;throw Error('Synthetic lost commit response');}return result;},release:async discard=>{discarded=discard;await physical.release(discard);}};
 }});
 assert.equal(await ambiguous(admissionInput),false);
 assert.equal(commits,1);assert.equal(rollbacks,0);assert.equal(discarded,true);
 assert.equal(countAdmission(),beforeAdmission+2);
 sql("update private.recruitment_dispute_admission set minute_count=10,day_count=50 where actor_id='"+c+"';");
 assert.equal(await admitPhysical(admissionInput),false);
 assert.equal(countAdmission(),50);
 sql("delete from auth.sessions where id='"+cs+"';");
 assert.equal(await admitPhysical(admissionInput),false);
 assert.equal(countAdmission(),50);
 console.log('PASS physical admission adapter credential binding, rollback, contamination and ambiguous commit');
 const {createTrustedDisputeHttpHandler}=await import('../server/proposals/trusted-dispute-http.mjs');
 const trustedHttp=createTrustedDisputeHttpHandler({enabled:true,origin,loginName:'pkaa_dispute_fixture',
 verifyCredential:async token=>{const x=identities.get(token);return x?{sub:x[0],session_id:x[1],role:'authenticated',is_anonymous:false,exp}:null;},
 readRoles:async ({credential,ownerId,sessionId})=>{const x=identities.get(credential);return x&&x[0]===ownerId&&x[1]===sessionId?{ownerId,roles:[x[2]]}:null;},
 checkout:()=>openDisputePhysicalClient(container),admit:async()=>true});
 const trustedCount=()=>Number(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+o+"'"));
 const initialTrusted=trustedCount();
 assert.equal((await trustedHttp(req('x.y.z'))).status,403);
 assert.equal(trustedCount(),initialTrusted);
 const duplicateTrusted=await trustedHttp(req());
 assert.equal(duplicateTrusted.status,409);assert.deepEqual(await duplicateTrusted.json(),{status:'conflict'});
 assert.equal(trustedCount(),initialTrusted+1);
 const newTrusted=await trustedHttp(req('o.a.t',JSON.stringify({...httpPayload,category:'vacancy_terms'})));
 assert.equal(newTrusted.status,201);assert.deepEqual(Object.keys(await newTrusted.json()).sort(),['disputeId','status']);
 assert.equal(trustedCount(),initialTrusted+2);
 sql("update private.recruitment_dispute_admission set day_count=50 where actor_id='"+o+"';");
 const deniedTrusted=await trustedHttp(req());assert.equal(deniedTrusted.status,429);assert.deepEqual(await deniedTrusted.json(),{status:'rate_limited'});
 assert.equal(trustedCount(),50);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+o+"'"),'3');
 console.log('PASS trusted HTTP durable admission, independent quota and override rejection');
 const strictOptions={enabled:true,origin,loginName:'pkaa_dispute_fixture',
 verifyCredential:async token=>{const x=identities.get(token);return x?{sub:x[0],session_id:x[1],role:'authenticated',is_anonymous:false,exp}:null;},
 readRoles:async ({credential,ownerId,sessionId})=>{const x=identities.get(credential);return x&&x[0]===ownerId&&x[1]===sessionId?{ownerId,roles:[x[2]]}:null;}};
 const expectUnavailable=async checkout=>{const response=await createTrustedDisputeHttpHandler({...strictOptions,checkout})(req());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});};
 await expectUnavailable(async()=>{throw Error('synthetic private database detail');});
 const strictDirty=await openDisputePhysicalClient(container);
 await strictDirty.query("select set_config('request.jwt.claim.sub',$1,false)",[o]);
 let strictDiscard=false;
 await expectUnavailable(async()=>({query:(...args)=>strictDirty.query(...args),release:async d=>{strictDiscard=d;await strictDirty.release(d);}}));
 assert.equal(strictDiscard,true);assert.equal(trustedCount(),50);
 sql("update private.recruitment_dispute_admission set day_count=1,minute_count=1 where actor_id='"+o+"';");
 let strictCommits=0,strictRollbacks=0,strictCheckouts=0;
 await expectUnavailable(async()=>{strictCheckouts++;const physical=await openDisputePhysicalClient(container);return {query:async(s,p)=>{if(s==='rollback')strictRollbacks++;const result=await physical.query(s,p);if(s==='commit'){strictCommits++;throw Error('synthetic lost commit response');}return result;},release:d=>physical.release(d)};});
 assert.equal(strictCheckouts,1);assert.equal(strictCommits,1);assert.equal(strictRollbacks,0);assert.equal(trustedCount(),2);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+o+"'"),'3');
 console.log('PASS strict HTTP admission unavailable versus quota exhaustion and ambiguous commit preservation');
 // Fresh synthetic application, independent physical connections per HTTP request.
 sql("insert into public.applications values('"+id(16)+"','"+job+"','"+company+"','"+o+"','submitted');");
 sql("insert into auth.sessions(id,user_id,created_at) values('"+es+"','"+e+"',now());");
 const raceBody=JSON.stringify({...httpPayload,applicationId:id(16)});
 const raceHandler=createTrustedDisputeHttpHandler({...strictOptions,checkout:()=>openDisputePhysicalClient(container)});
 const auditBefore=Number(sql("select count(*) from private.recruitment_dispute_audit"));
 const duplicateRace=await Promise.all([raceHandler(req('o.a.t',raceBody)),raceHandler(req('o.a.t',raceBody))]);
 assert.deepEqual(duplicateRace.map(x=>x.status).sort(),[201,409]);
 for(const response of duplicateRace){const body=await response.json();assert.deepEqual(Object.keys(body).sort(),response.status===201?['disputeId','status']:['status']);assert.equal(response.headers.get('cache-control'),'no-store, private');}
 assert.equal(trustedCount(),4);
 assert.equal(Number(sql("select count(*) from private.recruitment_dispute_audit")),auditBefore+1);
 sql("update private.recruitment_dispute_admission set day_count=49,minute_count=1 where actor_id='"+o+"';");
 const capRace=await Promise.all(Array.from({length:3},()=>raceHandler(req('o.a.t',raceBody))));
 assert.deepEqual(capRace.map(x=>x.status).sort(),[409,429,429]);
 assert.equal(trustedCount(),50);
 assert.equal(Number(sql("select count(*) from private.recruitment_dispute_audit")),auditBefore+1);
 const employerResponse=await raceHandler(req('e.a.t',raceBody));
 assert.equal(employerResponse.status,201);
 assert.equal(trustedCount(),50);
 assert.equal(Number(sql("select count(*) from private.recruitment_dispute_audit")),auditBefore+2);
 assert.equal(sql("select count(*) from private.recruitment_disputes where application_id='"+id(16)+"'"),'2');
 console.log('PASS integrated HTTP concurrency, duplicate prevention, durable admission and account isolation');
 sql(read('database/review/recruitment-dispute-identity.sql'));
 const lookup=async(owner,session)=>{
 const p=await openDisputePhysicalClient(container);
 try{
 await p.query('begin');
 await p.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",[JSON.stringify({sub:owner,session_id:session,role:'authenticated',is_anonymous:false}),owner]);
 const q=await p.query('select private.recruitment_dispute_identity($1::uuid) as identity',[session]);
 await p.query('rollback');return q.rows[0].identity;
 }finally{await p.release(true);}
 };
 assert.deepEqual(await lookup(o,os),{ownerId:o,sessionId:os,active:true,roles:['candidate']});
 assert.deepEqual(await lookup(e,es),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 await assert.rejects(()=>lookup(o,es));
 await assert.rejects(()=>lookup(c,cs));
 sql("delete from auth.sessions where id='"+os+"';");
 await assert.rejects(()=>lookup(o,os));
 console.log('PASS restricted physical identity lookup, subject session binding and revocation');
 const {createDisputeIdentityLookup,createDisputeIdentitySnapshotLookup}=await import('../server/proposals/dispute-identity-transaction.mjs');
 const identityOptions={enabled:true,loginName:'pkaa_dispute_fixture',checkout:()=>openDisputePhysicalClient(container),verifyClaims:async token=>{const x=identities.get(token);return x?{sub:x[0],session_id:x[1],role:'authenticated',is_anonymous:false,exp}:null;}};
 const identityAdapter=createDisputeIdentityLookup(identityOptions);
 const employerIdentity={credential:'e.a.t',ownerId:e,sessionId:es};
 assert.deepEqual(await identityAdapter(employerIdentity),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 assert.equal(await identityAdapter({...employerIdentity,ownerId:o}),null);
 assert.equal(await identityAdapter({credential:'o.a.t',ownerId:o,sessionId:os}),null);
 const dirtyIdentity=await openDisputePhysicalClient(container);
 await dirtyIdentity.query("select set_config('request.jwt.claim.sub',$1,false)",[e]);
 let identityDiscard=false;
 assert.equal(await createDisputeIdentityLookup({...identityOptions,checkout:async()=>({query:(...a)=>dirtyIdentity.query(...a),release:async d=>{identityDiscard=d;await dirtyIdentity.release(d);}})})(employerIdentity),null);
 assert.equal(identityDiscard,true);
 console.log('PASS trusted physical identity transaction credential binding and contaminated checkout rejection');
 const timedIdentity=await openDisputePhysicalClient(container);
 await timedIdentity.query("select set_config('statement_timeout','17s',false),set_config('lock_timeout','7s',false),set_config('idle_in_transaction_session_timeout','23s',false)");
 const originalIdentitySettings=(await timedIdentity.query(settingsQuery)).rows[0];
 let identityTimeoutObserved=false,identityRestored=false;
 const timedLookup=createDisputeIdentityLookup({...identityOptions,checkout:async()=>({
 query:async(s,p)=>{if(s.includes('private.recruitment_dispute_identity')){assert.deepEqual((await timedIdentity.query(settingsQuery)).rows[0],{s:'5s',l:'2s',i:'10s'});identityTimeoutObserved=true;}return timedIdentity.query(s,p);},
 release:async d=>{try{assert.equal(d,false);assert.deepEqual((await timedIdentity.query(settingsQuery)).rows[0],originalIdentitySettings);identityRestored=true;}finally{await timedIdentity.release(d);}}
 })});
 assert.deepEqual(await timedLookup(employerIdentity),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 assert.ok(identityTimeoutObserved&&identityRestored);
 const dirtyBackend=await openDisputePhysicalClient(container);
 const identityPid=(await dirtyBackend.query('select pg_backend_pid() as pid')).rows[0].pid;
 await dirtyBackend.query("select set_config('request.jwt.claim.sub',$1,false)",[e]);
 assert.equal(await createDisputeIdentityLookup({...identityOptions,checkout:async()=>dirtyBackend})(employerIdentity),null);
 let identityRemaining;
 for(let i=0;i<40;i++){identityRemaining=sql("select count(*) from pg_stat_activity where pid="+identityPid);if(identityRemaining==='0')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(identityRemaining,'0');
 console.log('PASS identity transaction exact timeout restoration and contaminated backend exit');
 sql(read('database/review/recruitment-dispute-role-lock.sql'));
 const roleReader=await openDisputePhysicalClient(container);
 try{
 await roleReader.query('begin');
 await roleReader.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",[JSON.stringify({sub:e,session_id:es,role:'authenticated',is_anonymous:false}),e]);
 assert.deepEqual((await roleReader.query('select private.recruitment_dispute_identity($1::uuid) as identity',[es])).rows[0].identity.roles,['employer']);
 for(const mutation of ["insert into public.user_roles(user_id,role) values('"+e+"','candidate')","delete from public.user_roles where user_id='"+e+"' and role='employer'","update public.user_roles set role='candidate' where user_id='"+e+"' and role='employer'"]){
 assert.throws(()=>sql("set lock_timeout='250ms'; "+mutation),/lock timeout/);
 }
 await roleReader.query('rollback');
 }finally{await roleReader.release(true);}
 sql("insert into public.user_roles(user_id,role) values('"+e+"','candidate');");
 assert.equal(await identityAdapter(employerIdentity),null);
 sql("delete from public.user_roles where user_id='"+e+"' and role='candidate';");
 assert.deepEqual(await identityAdapter(employerIdentity),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 console.log('PASS shared role mutation locking, concurrent insert delete update denial and ambiguous role rejection');
 // Reverse ordering: a privileged synthetic role writer holds the account lock first.
 const {spawn}=await import('node:child_process');
 const writer=spawn('docker',['exec','-i',container,'psql','-X','-At','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
 let writerOutput='',writerError='';
 writer.stdout.on('data',b=>{writerOutput+=b.toString();});
 writer.stderr.on('data',b=>{writerError+=b.toString();});
 const writerClosed=new Promise(resolve=>writer.once('close',resolve));
 try{
 writer.stdin.write("begin; insert into public.user_roles(user_id,role) values('"+e+"','candidate'); select 'ROLE_WRITER_READY';\n");
 for(let i=0;i<100&&!writerOutput.includes('ROLE_WRITER_READY');i++)await new Promise(r=>setTimeout(r,50));
 assert.ok(writerOutput.includes('ROLE_WRITER_READY'),writerError);
 assert.equal(await identityAdapter(employerIdentity),null);
 writer.stdin.end('commit;\n');
 assert.equal(await writerClosed,0);
 assert.equal(await identityAdapter(employerIdentity),null);
 }finally{if(writer.exitCode===null){writer.kill();await writerClosed;}}
 sql("delete from public.user_roles where user_id='"+e+"' and role='candidate';");
 assert.deepEqual(await identityAdapter(employerIdentity),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 console.log('PASS reverse-order role writer contention and committed ambiguous role denial');
 const openTransaction=await openDisputePhysicalClient(container);
 const openPid=(await openTransaction.query('select pg_backend_pid() as pid')).rows[0].pid;
 await openTransaction.query('begin');
 await new Promise(r=>setTimeout(r,25));
 let openDiscard=false,unexpectedBegin=0;
 assert.equal(await createDisputeIdentityLookup({...identityOptions,checkout:async()=>({query:(s,p)=>{if(s==='begin')unexpectedBegin++;return openTransaction.query(s,p);},release:async d=>{openDiscard=d;await openTransaction.release(d);}})})(employerIdentity),null);
 assert.equal(unexpectedBegin,0);assert.equal(openDiscard,true);
 let openRemaining;
 for(let i=0;i<40;i++){openRemaining=sql("select count(*) from pg_stat_activity where pid="+openPid);if(openRemaining==='0')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(openRemaining,'0');
 console.log('PASS preexisting physical transaction rejection without nested begin and backend termination');
 const failedIdentity=await openDisputePhysicalClient(container);
 const failedPid=(await failedIdentity.query('select pg_backend_pid() as pid')).rows[0].pid;
 await failedIdentity.query('begin');
 await failedIdentity.induceFailedTransaction();
 let failedDiscard=false,failedBegin=0;
 assert.equal(await createDisputeIdentityLookup({...identityOptions,checkout:async()=>({query:(s,p)=>{if(s==='begin')failedBegin++;return failedIdentity.query(s,p);},release:async d=>{failedDiscard=d;await failedIdentity.release(d);}})})(employerIdentity),null);
 assert.equal(failedBegin,0);assert.equal(failedDiscard,true);
 let failedRemaining;
 for(let i=0;i<40;i++){failedRemaining=sql("select count(*) from pg_stat_activity where pid="+failedPid);if(failedRemaining==='0')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(failedRemaining,'0');
 console.log('PASS failed physical transaction rejection and backend termination');
 sql(read('database/review/recruitment-dispute-identity-snapshot.sql'));
 const held=await openDisputePhysicalClient(container);
 const snapshot=await openDisputePhysicalClient(container);
 try{
 const claims=JSON.stringify({sub:e,session_id:es,role:'authenticated',is_anonymous:false});
 for(const client of [held,snapshot]){
 await client.query('begin');
 await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",[claims,e]);
 }
 await held.query('select private.recruitment_dispute_identity($1::uuid) as identity',[es]);
 await snapshot.query("select set_config('lock_timeout','250ms',true)");
 assert.deepEqual((await snapshot.query('select private.recruitment_dispute_identity_snapshot($1::uuid) as identity',[es])).rows[0].identity,{ownerId:e,sessionId:es,active:true,roles:['employer']});
 await snapshot.query('rollback');
 const advisory=createDisputeIdentitySnapshotLookup(identityOptions);
 assert.deepEqual(await advisory(employerIdentity),{ownerId:e,sessionId:es,active:true,roles:['employer']});
 assert.equal(await advisory({...employerIdentity,ownerId:o}),null);
 await held.query('rollback');
 }finally{await snapshot.release(true);await held.release(true);}
 console.log('PASS nonlocking identity snapshot while authoritative account lock held');
 sql(read('database/review/recruitment-dispute-locked-mutations.sql'));
 const {createSupabaseDisputeHttpHandler}=await import('../server/proposals/dispute-supabase-composition.mjs');
 const authClient={auth:{
 getClaims:async token=>({data:{claims:await identityOptions.verifyClaims(token)}}),
 getUser:async token=>({data:{user:{id:identities.get(token)?.[0],is_anonymous:false}}})
 }};
 const sdkHttp=createSupabaseDisputeHttpHandler({enabled:true,origin,authClient,checkout:identityOptions.checkout,loginName:identityOptions.loginName});
 const employerBody=JSON.stringify({...httpPayload,applicationId:id(16)});
 const response=await sdkHttp(req('e.a.t',employerBody));
 assert.equal(response.status,409);
 assert.deepEqual(await response.json(),{status:'conflict'});
 const quotaBefore=sql("select day_count from private.recruitment_dispute_admission where actor_id='"+e+"'");
 const disputesBefore=sql('select count(*) from private.recruitment_disputes');
 sql("insert into public.user_roles values('"+e+"','candidate')");
 try{
 assert.equal((await sdkHttp(req('e.a.t',employerBody))).status,403);
 assert.throws(()=>sql(admitSql(e,es,'employer')));
 assert.throws(()=>sql(restricted+claims(e,es)+"select set_config('request.jwt.claim.sub','"+e+"',false); select "+call(es,'employer',id(16),'recruitment_outcome')+";"));
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+e+"'"),quotaBefore);
 assert.equal(sql('select count(*) from private.recruitment_disputes'),disputesBefore);
 }finally{sql("delete from public.user_roles where user_id='"+e+"' and role='candidate'");}
 assert.equal((await sdkHttp(req('e.a.t',employerBody))).status,409);
 // The employer has already exhausted the five-dispute daily quota in prior coverage.
 // Preserve that quota and verify the denial separately from fresh-account creation.
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+e+"'"),'5');
 const quotaDenied=await sdkHttp(req('e.a.t',JSON.stringify({...httpPayload,applicationId:id(16),category:'recruitment_outcome'})));
 assert.equal(quotaDenied.status,429);
 assert.deepEqual(await quotaDenied.json(),{status:'rate_limited'});
 assert.equal(sql('select count(*) from private.recruitment_disputes'),disputesBefore);
 const freshActor=id(20),freshSession=id(21),freshApplication=id(22),freshToken='fresh.a.t';
 sql("insert into auth.users(id) values('"+freshActor+"');insert into auth.sessions(id,user_id,created_at) values('"+freshSession+"','"+freshActor+"',now());insert into public.user_roles values('"+freshActor+"','candidate');insert into public.applications values('"+freshApplication+"','"+job+"','"+company+"','"+freshActor+"','submitted');");
 identities.set(freshToken,[freshActor,freshSession,'candidate']);
 const created=await sdkHttp(req(freshToken,JSON.stringify({...httpPayload,applicationId:freshApplication,category:'recruitment_outcome'})));
 assert.equal(created.status,201);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+freshActor+"'"),'1');
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+freshActor+"'"),'1');
 assert.deepEqual(Object.keys(await created.json()).sort(),['disputeId','status']);
 console.log('PASS trusted SDK composition, authoritative ambiguous role rejection and restoration');
 // Integrated SDK boundary: concurrent duplicate requests must debit admission
 // independently but persist exactly one dispute and audit entry.
 const sdkRaceBody=JSON.stringify({...httpPayload,applicationId:freshApplication,category:'vacancy_terms'});
 const sdkAuditBefore=Number(sql('select count(*) from private.recruitment_dispute_audit'));
 const sdkResults=await Promise.all([sdkHttp(req(freshToken,sdkRaceBody)),sdkHttp(req(freshToken,sdkRaceBody))]);
 assert.deepEqual(sdkResults.map(r=>r.status).sort(),[201,409]);
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+freshActor+"'"),'2');
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+freshActor+"'"),'3');
 assert.equal(Number(sql('select count(*) from private.recruitment_dispute_audit')),sdkAuditBefore+1);
 const foreign=await sdkHttp(req(freshToken,JSON.stringify({...httpPayload,applicationId:app,category:'recruitment_outcome'})));
 assert.ok([403,503].includes(foreign.status));
 assert.equal(sql("select count(*) from private.recruitment_disputes where actor_id='"+freshActor+"' and application_id='"+app+"'"),'0');
 assert.equal(sql("select count from private.recruitment_dispute_quota where actor_id='"+freshActor+"'"),'2');
 const admissionBeforeRevocation=sql("select day_count from private.recruitment_dispute_admission where actor_id='"+freshActor+"'");
 sql("delete from auth.sessions where id='"+freshSession+"'");
 const revoked=await sdkHttp(req(freshToken,sdkRaceBody));
 assert.equal(revoked.status,403);
 assert.deepEqual(await revoked.json(),{status:'denied'});
 assert.equal(sql("select day_count from private.recruitment_dispute_admission where actor_id='"+freshActor+"'"),admissionBeforeRevocation);
 assert.equal(Number(sql('select count(*) from private.recruitment_dispute_audit')),sdkAuditBefore+1);
 for(const role of ['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator']){
 for(const signature of ['private.recruitment_dispute_identity_snapshot(uuid)','private.lock_dispute_participant(uuid,text)','private.admit_recruitment_dispute(uuid,text)','private.record_recruitment_dispute(uuid,text,uuid,text,text)']){
 assert.equal(sql("select has_function_privilege('"+role+"','"+signature+"','EXECUTE')"),'f');
 }}
 console.log('PASS integrated SDK duplicate concurrency, cross-account isolation, revocation and restricted capability ACL');
 // Both mutation adapters must reject a preexisting or aborted transaction
 // before BEGIN, even when its credential context is empty.
 for(const mode of ['open','failed']){
 for(const kind of ['admission','store']){
 const physical=await openDisputePhysicalClient(container);
 const pid=(await physical.query('select pg_backend_pid() as pid')).rows[0].pid;
 await physical.query('begin');
 await new Promise(r=>setTimeout(r,25));
 if(mode==='failed')await physical.induceFailedTransaction();
 let nested=0,disposed=false;
 const checkout=async()=>({query:(s,p)=>{if(s==='begin')nested++;return physical.query(s,p);},release:async d=>{disposed=d;await physical.release(d);}});
 const verifySession=async()=>({verified:true,anonymous:false,ownerId:e,sessionId:es,role:'employer'});
 const options={enabled:true,checkout,verifySession,loginName:'pkaa_dispute_fixture'};
 if(kind==='admission')assert.equal(await createDisputeAdmission(options)({credential:'e.a.t',ownerId:e,sessionId:es,role:'employer',operation:'dispute-intake'}),false);
 else await assert.rejects(createDisputeStore(options)({credential:'e.a.t',ownerId:e,sessionId:es,role:'employer',applicationId:app,category:'vacancy_terms',reason:'Synthetic'}));
 assert.equal(nested,0);assert.equal(disposed,true);
 let remaining;
 for(let i=0;i<40;i++){remaining=sql("select count(*) from pg_stat_activity where pid="+pid);if(remaining==='0')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(remaining,'0');
 }}
 console.log('PASS admission and persistence reject open and failed physical transactions without nested BEGIN');
 sql(read('database/review/recruitment-dispute-admin-queue.sql'));
 const adminActor=id(30),adminSession=id(31);
 sql("insert into auth.users(id) values('"+adminActor+"');insert into auth.sessions(id,user_id,created_at) values('"+adminSession+"','"+adminActor+"',now());insert into public.user_roles values('"+adminActor+"','admin');");
 const queue=(actor,session,after='null',limit=2)=>"set role pkaa_dispute_review;"+claims(actor,session)+"select set_config('request.jwt.claim.sub','"+actor+"',false);select private.list_recruitment_dispute_queue('"+session+"',"+after+","+limit+");";
 const page=JSON.parse(status(queue(adminActor,adminSession)));
 assert.equal(page.length,3);
 for(const row of page)assert.deepEqual(Object.keys(row).sort(),['category','id','status']);
 const next=JSON.parse(status(queue(adminActor,adminSession,"'"+page[1].id+"'")));
 assert.equal(next[0].id,page[2].id);
 assert.throws(()=>sql(queue(e,es)));
 assert.throws(()=>sql(queue(adminActor,es)));
 assert.throws(()=>sql(queue(adminActor,adminSession,'null',51)));
 assert.throws(()=>sql("set role pkaa_dispute_review;select * from private.recruitment_disputes;"));
 for(const role of ['anon','authenticated','service_role','pkaa_dispute_intake','pkaa_communication_moderator','pkaa_communication_participant'])assert.equal(sql("select has_function_privilege('"+role+"','private.list_recruitment_dispute_queue(uuid,uuid,integer)','EXECUTE')"),'f');
 sql("insert into public.user_roles values('"+adminActor+"','candidate')");
 assert.throws(()=>sql(queue(adminActor,adminSession)));
 sql("delete from public.user_roles where user_id='"+adminActor+"' and role='candidate'");
 assert.equal(JSON.parse(status(queue(adminActor,adminSession))).length,3);
 sql("create role pkaa_dispute_review_fixture login noinherit;grant pkaa_dispute_review to pkaa_dispute_review_fixture;");
 const {createDisputeAdminQueueHttp}=await import('../server/proposals/dispute-admin-queue-http.mjs');
 identities.set('admin.a.t',[adminActor,adminSession,'admin']);
 const adminHttp=createDisputeAdminQueueHttp({enabled:true,origin,authClient,checkout:()=>openDisputePhysicalClient(container,true),loginName:'pkaa_dispute_review_fixture'});
 const adminReq=(token='admin.a.t',query='?limit=2')=>new Request(origin+'/administrator/disputes/queue'+query,{headers:{origin,authorization:'Bearer '+token}});
 const adminResponse=await adminHttp(adminReq());
 assert.equal(adminResponse.status,200);
 const adminPage=await adminResponse.json();
 assert.deepEqual(adminPage.items,page.slice(0,2));
 assert.equal(adminPage.nextCursor,page[1].id);
 assert.equal((await adminHttp(adminReq('e.a.t'))).status,503);
 sql(read('database/review/recruitment-dispute-admin-decision.sql'));
 const target=page[0].id,requestId=id(40);
 const decide=(actor,session,request,prior='pending',next='in_review',reason='review_started',confirm=true)=>"set role pkaa_dispute_decision;"+claims(actor,session)+"select set_config('request.jwt.claim.sub','"+actor+"',false);select private.decide_recruitment_dispute('"+session+"','"+request+"','"+target+"','"+prior+"','"+next+"','"+reason+"',"+confirm+");";
 assert.throws(()=>sql(decide(e,es,requestId)));
 assert.throws(()=>sql(decide(adminActor,adminSession,requestId,'pending','in_review','review_started',false)));
 assert.throws(()=>sql(decide(adminActor,adminSession,requestId,'pending','resolved','review_completed')));
 const first=JSON.parse(status(decide(adminActor,adminSession,requestId)));
 assert.deepEqual(first,{status:'recorded',disputeId:target,requestId,reviewStatus:'in_review'});
 assert.deepEqual(JSON.parse(status(decide(adminActor,adminSession,requestId))),first);
 assert.equal(JSON.parse(status(decide(adminActor,adminSession,id(41)))).status,'conflict');
 assert.equal(JSON.parse(status(decide(adminActor,adminSession,requestId,'in_review','resolved','review_completed'))).status,'conflict');
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'1');
 sql("alter table private.recruitment_dispute_decisions add constraint synthetic_decision_failure check(false) not valid;");
 assert.throws(()=>sql(decide(adminActor,adminSession,id(42),'in_review','resolved','review_completed')));
 assert.equal(sql("select status from private.recruitment_disputes where id='"+target+"'"),'in_review');
 sql("alter table private.recruitment_dispute_decisions drop constraint synthetic_decision_failure;");
 const resultsDecision=await Promise.all([parallel(decide(adminActor,adminSession,id(42),'in_review','resolved','review_completed')),parallel(decide(adminActor,adminSession,id(43),'in_review','dismissed','closed_without_action'))]);
 assert.deepEqual(resultsDecision.map(x=>JSON.parse(x).status).sort(),['conflict','recorded']);
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'2');
 assert.throws(()=>sql("set role pkaa_dispute_decision;select * from private.recruitment_dispute_decisions;"));
 assert.equal(sql("select has_function_privilege('pkaa_dispute_review','private.decide_recruitment_dispute(uuid,uuid,uuid,text,text,text,boolean)','EXECUTE')"),'f');
 sql("create role pkaa_dispute_decision_fixture login noinherit;grant pkaa_dispute_decision to pkaa_dispute_decision_fixture;");
 const {createDisputeAdminDecisionHttp}=await import('../server/proposals/dispute-admin-decision-http.mjs');
 const decisionHttp=createDisputeAdminDecisionHttp({enabled:true,origin,authClient,checkout:()=>openDisputePhysicalClient(container,'decision'),loginName:'pkaa_dispute_decision_fixture'});
 const decisionReq=(token='admin.a.t',requestId=id(45))=>new Request(origin+'/administrator/disputes/decisions',{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({requestId,disputeId:page[1].id,priorStatus:'pending',nextStatus:'in_review',reasonCode:'review_started',confirmation:true})});
 const decisionResponse=await decisionHttp(decisionReq());
 assert.equal(decisionResponse.status,200);
 assert.deepEqual(await decisionResponse.json(),{status:'recorded',disputeId:page[1].id,requestId:id(45),reviewStatus:'in_review'});
 assert.equal((await decisionHttp(decisionReq())).status,200);
 assert.equal((await decisionHttp(decisionReq('admin.a.t',id(46)))).status,409);
 assert.equal((await decisionHttp(decisionReq('e.a.t',id(47)))).status,503);
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'3');
 sql(read('database/review/recruitment-dispute-decision-reconciliation.sql'));
 const reconcile=(actor,session,request=id(45),dispute=page[1].id)=>"set role pkaa_dispute_reconcile;"+claims(actor,session)+"select set_config('request.jwt.claim.sub','"+actor+"',false);select private.reconcile_recruitment_dispute_decision('"+session+"','"+request+"','"+dispute+"');";
 assert.deepEqual(JSON.parse(status(reconcile(adminActor,adminSession))),{status:'recorded',requestId:id(45),disputeId:page[1].id,reviewStatus:'in_review'});
 assert.deepEqual(JSON.parse(status(reconcile(adminActor,adminSession,id(99)))),{status:'unconfirmed'});
 assert.deepEqual(JSON.parse(status(reconcile(adminActor,adminSession,id(45),page[0].id))),{status:'unconfirmed'});
 assert.throws(()=>sql(reconcile(e,es)));
 assert.throws(()=>sql(reconcile(adminActor,es)));
 const otherAdmin=id(80),otherSession=id(81);
 sql("insert into auth.users(id) values('"+otherAdmin+"');insert into auth.sessions(id,user_id,created_at) values('"+otherSession+"','"+otherAdmin+"',now());insert into public.user_roles values('"+otherAdmin+"','admin');");
 assert.deepEqual(JSON.parse(status(reconcile(otherAdmin,otherSession))),{status:'unconfirmed'});
 assert.throws(()=>sql("set role pkaa_dispute_reconcile;select * from private.recruitment_dispute_decisions;"));
 assert.equal(sql("select has_function_privilege('pkaa_dispute_reconcile','private.decide_recruitment_dispute(uuid,uuid,uuid,text,text,text,boolean)','EXECUTE')"),'f');
 assert.equal(sql("select has_function_privilege('pkaa_dispute_decision','private.reconcile_recruitment_dispute_decision(uuid,uuid,uuid)','EXECUTE')"),'f');
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'3');
 sql("create role pkaa_dispute_reconcile_fixture login noinherit;grant pkaa_dispute_reconcile to pkaa_dispute_reconcile_fixture;");
 const {createDisputeAdminReconciliationHttp}=await import('../server/proposals/dispute-admin-reconciliation-http.mjs');
 const reconcileHttp=createDisputeAdminReconciliationHttp({enabled:true,origin,authClient,checkout:()=>openDisputePhysicalClient(container,'reconcile'),loginName:'pkaa_dispute_reconcile_fixture'});
 const reconcileReq=(token='admin.a.t',requestId=id(45))=>new Request(origin+'/administrator/disputes/reconciliation',{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({requestId,disputeId:page[1].id})});
 assert.deepEqual(await (await reconcileHttp(reconcileReq())).json(),{status:'recorded',requestId:id(45),disputeId:page[1].id,reviewStatus:'in_review'});
 assert.deepEqual(await (await reconcileHttp(reconcileReq('admin.a.t',id(99)))).json(),{status:'unconfirmed'});
 assert.equal((await reconcileHttp(reconcileReq('e.a.t'))).status,503);
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'3');
 {
 // Browser-to-HTTP-to-physical database acceptance with a deliberately lost commit acknowledgment.
 const {startDisputeAdminQueue}=await import('../client/proposals/dispute-admin-queue-view.mjs');
 const browserNode=tag=>({tag,children:[],textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(k,f){this[k]=f;}});
 const queueRoot=browserNode('root'),decisionRoot=browserNode('root');
 let browserSession={owner:adminActor,generation:1,verifiedAdmin:true,accessToken:'admin.a.t'},writes=0,lookups=0,commits=0,rollbacks=0;
 const lostDecisionHttp=createDisputeAdminDecisionHttp({enabled:true,origin,authClient,loginName:'pkaa_dispute_decision_fixture',checkout:async()=>{const physical=await openDisputePhysicalClient(container,'decision');return {query:async(q,p)=>{if(q==='rollback')rollbacks++;const r=await physical.query(q,p);if(q==='commit'){commits++;throw Error('synthetic lost acknowledgment');}return r;},release:d=>physical.release(d)};}});
 const workspace=startDisputeAdminQueue({enabled:true,decisionEnabled:true,reconciliationEnabled:true,root:queueRoot,decisionRoot,document:{createElement:browserNode},origin,getSession:()=>browserSession,ensureSession:async()=>{},newId:()=>id(90),fetchImpl:async(url,opts)=>{const headers=new Headers(opts.headers);headers.set('origin',origin);const request=new Request(url,{method:opts.method,headers,body:opts.body,signal:opts.signal});if(url.includes('/queue?'))return adminHttp(request);if(url.endsWith('/decisions')){writes++;return lostDecisionHttp(request);}lookups++;return reconcileHttp(request);}});
 await queueRoot.children[2].click();
 const selected=queueRoot.children.at(-1).children.find(x=>x.textContent.includes(page[2].id));
 assert.ok(selected);
 selected.children[0].click();
 decisionRoot.children[2].click();
 await decisionRoot.children[3].click();
 assert.match(decisionRoot.children[2].textContent,/unconfirmed/);
 assert.equal(commits,1);assert.equal(rollbacks,0);assert.equal(writes,1);assert.equal(lookups,0);
 assert.equal(sql("select status from private.recruitment_disputes where id='"+page[2].id+"'"),'in_review');
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'4');
 await decisionRoot.children[3].click();
 assert.match(decisionRoot.children[2].textContent,/recorded/);
 assert.equal(lookups,1);assert.equal(writes,1);
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'4');
 await queueRoot.children[2].click();assert.equal(decisionRoot.children.length,0);
 browserSession=null;workspace.sync();assert.equal(queueRoot.children.length,0);workspace.destroy();
 console.log('PASS integrated browser queue and physical lost-commit receipt reconciliation without duplicate mutation');
 }
 console.log('PASS privacy-safe read-only decision receipt reconciliation and capability separation');
 sql(read('database/review/recruitment-dispute-admin-audit.sql'));
 const auditHistory=(actor,session,dispute=target)=>"set role pkaa_dispute_audit_reader;"+claims(actor,session)+"select set_config('request.jwt.claim.sub','"+actor+"',false);select private.list_recruitment_dispute_decision_audit('"+session+"','"+dispute+"');";
 const history=JSON.parse(status(auditHistory(adminActor,adminSession)));
 assert.equal(history.length,2);
 for(const row of history)assert.deepEqual(Object.keys(row).sort(),['created_at','next_status','prior_status','reason_code','request_id']);
 assert.equal(history[0].prior_status,'pending');assert.equal(history[1].prior_status,'in_review');
 assert.deepEqual(JSON.parse(status(auditHistory(adminActor,adminSession,id(999)))),[]);
 assert.throws(()=>sql(auditHistory(e,es)));assert.throws(()=>sql(auditHistory(adminActor,es)));
 assert.throws(()=>sql("set role pkaa_dispute_audit_reader;select * from private.recruitment_dispute_decisions;"));
 assert.equal(sql("select has_function_privilege('pkaa_dispute_audit_reader','private.decide_recruitment_dispute(uuid,uuid,uuid,text,text,text,boolean)','EXECUTE')"),'f');
 assert.equal(sql("select has_function_privilege('pkaa_dispute_reconcile','private.list_recruitment_dispute_decision_audit(uuid,uuid)','EXECUTE')"),'f');
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'4');
 sql("create role pkaa_dispute_audit_reader_fixture login noinherit;grant pkaa_dispute_audit_reader to pkaa_dispute_audit_reader_fixture;");
 const {createDisputeAdminAuditHttp}=await import('../server/proposals/dispute-admin-audit-http.mjs');
 const auditHttp=createDisputeAdminAuditHttp({enabled:true,origin,authClient,checkout:()=>openDisputePhysicalClient(container,'audit'),loginName:'pkaa_dispute_audit_reader_fixture'});
 const auditReq=(token='admin.a.t',disputeId=target)=>new Request(origin+'/administrator/disputes/audit',{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({disputeId})});
 assert.deepEqual(await (await auditHttp(auditReq())).json(),{items:history.map(r=>({requestId:r.request_id,priorStatus:r.prior_status,nextStatus:r.next_status,reasonCode:r.reason_code,createdAt:r.created_at}))});
 assert.deepEqual(await (await auditHttp(auditReq('admin.a.t',id(999)))).json(),{items:[]});
 assert.equal((await auditHttp(auditReq('e.a.t'))).status,503);
 {
 const {startDisputeAdminQueue}=await import('../client/proposals/dispute-admin-queue-view.mjs');
 const makeNode=tag=>({tag,children:[],textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(k,f){this[k]=f;}});
 const root=makeNode('root'),auditRoot=makeNode('root');let session={owner:adminActor,generation:1,verifiedAdmin:true,accessToken:'admin.a.t'},reads=0;
 const desk=startDisputeAdminQueue({enabled:true,auditEnabled:true,root,auditRoot,document:{createElement:makeNode},origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,opts)=>{const headers=new Headers(opts.headers);headers.set('origin',origin);const r=new Request(url,{method:opts.method,headers,body:opts.body,signal:opts.signal});if(opts.method==='GET')return adminHttp(r);reads++;return auditHttp(r);}});
 await root.children[2].click();
 const selected=root.children.at(-1).children.find(x=>x.textContent.includes(page[1].id));
 assert.ok(selected);selected.children[0].click();await auditRoot.children[2].click();
 assert.equal(reads,1);assert.match(auditRoot.children.at(-1).children[0].textContent,/Review started/);
 assert.equal(sql('select count(*) from private.recruitment_dispute_decisions'),'4');
 session=null;desk.sync();assert.equal(root.children.length,0);assert.equal(auditRoot.children.length,0);desk.destroy();
 console.log('PASS integrated browser audit history from physical committed decision without mutation');
 }
 console.log('PASS bounded privacy-safe administrator audit history and capability isolation');
   sql("delete from auth.sessions where id='"+adminSession+"'");
 assert.throws(()=>sql(decide(adminActor,adminSession,id(44))));
 assert.equal((await decisionHttp(decisionReq())).status,503);
 assert.throws(()=>sql(reconcile(adminActor,adminSession)));
 assert.equal((await reconcileHttp(reconcileReq())).status,503);
 assert.throws(()=>sql(auditHistory(adminActor,adminSession)));
 assert.equal((await auditHttp(auditReq())).status,503);
 console.log('PASS human decision confirmation, idempotency, rollback, concurrent state conflict and revocation');
 assert.equal((await adminHttp(adminReq())).status,503);
 assert.throws(()=>sql(queue(adminActor,adminSession)));
 console.log('PASS administrator queue privacy, pagination, role isolation and session revocation');




















}finally{
 execFileSync('docker',['exec',container,'dropdb','-U','postgres',db],{timeout:15000});
 execFileSync('docker',['exec',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c','drop role if exists pkaa_dispute_fixture; drop role if exists pkaa_dispute_intake; drop role if exists pkaa_dispute_review_fixture; drop role if exists pkaa_dispute_review; drop role if exists pkaa_dispute_decision_fixture; drop role if exists pkaa_dispute_decision; drop role if exists pkaa_dispute_reconcile_fixture; drop role if exists pkaa_dispute_reconcile; drop role if exists pkaa_dispute_audit_reader_fixture; drop role if exists pkaa_dispute_audit_reader;'],{timeout:15000});
 const remaining=execFileSync('docker',['exec',container,'psql','-X','-At','-U','postgres','-d','postgres','-c',"select count(*) from pg_database where datname='"+db+"'"],{encoding:'utf8'}).trim();
 assert.equal(remaining,'0');
 assert.equal(execFileSync('docker',['exec',container,'psql','-X','-At','-U','postgres','-d','postgres','-c',"select count(*) from pg_roles where rolname in ('pkaa_dispute_fixture','pkaa_dispute_intake','pkaa_dispute_review','pkaa_dispute_review_fixture','pkaa_dispute_decision','pkaa_dispute_decision_fixture','pkaa_dispute_reconcile','pkaa_dispute_reconcile_fixture','pkaa_dispute_audit_reader','pkaa_dispute_audit_reader_fixture')"],{encoding:'utf8'}).trim(),'0');
}
