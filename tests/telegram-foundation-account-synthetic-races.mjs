// Disposable CI only. Adapted from the native account concurrency runner;
// identical reviewed DDL, scenario plan and ordered persisted-state checks.
// No hosted database connection or production credential handling.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
export async function verifySyntheticFoundationAccountRaces({container,claims}){
   assert.equal(process.env.GITHUB_ACTIONS,'true');
   assert.match(container,/^[a-f0-9]{64}$/);
   const {telegramFoundationAccountRacePlan}=await import('./telegram-foundation-account-race-plan.mjs');
   const plan=telegramFoundationAccountRacePlan(claims);
   const required=['session-expiry-during-preference-lock','session-expiry-during-link-uniqueness','session-expiry-during-unlink-cascade','revoked-proof-contention','expired-proof-contention','same-proof-single-consumption','same-account-competing-identities','cross-account-shared-replay','cross-account-shared-identity','preference-vs-unlink','duplicate-unlink-proof','duplicate-preference-proof','unlink-vs-relink-cascade','competing-preference-proofs'];
   assert.equal(new Set(plan.map(s=>s.name)).size,plan.length,'Duplicate account race scenario');
   for(const name of required)assert.ok(plan.some(s=>s.name===name),'Missing mandatory account race: '+name);
   for(const scenario of plan){assert.equal(scenario.queries.length,2);assert.ok(scenario.allowed.length>0&&scenario.allowed.every(pair=>pair.length===2&&pair.every(v=>v==='t'||v==='f')),'Invalid account race outcome contract');}
   const caller='pkaa_fixture_tg_foundation_exec_race',owner='pkaa_tg_account_owner',replayOwner='pkaa_tg_replay_owner';
   const roles=[caller,owner,replayOwner];
   const tables=['telegram_delivery_receipts','telegram_notification_queue','telegram_notification_preferences','telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_ai_quota','telegram_reauthentication_proofs'];
   const wrappers=['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'];
   const replay='telegram_reserve_replay_via_foundation(uuid,text,text,bigint)';
   const internal=['telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_stamp_notification_consent()'];
   const routines=[...wrappers,replay,...internal];
   const qualified=names=>names.map(n=>'private.'+n).join(',');
   const incompatibleRoles=['pkaa_tg_foundation_account_owner'];
   const incompatibleRoutines=['telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_account_unlink(uuid,uuid,text)','telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'];
   const absent="IF "+[...[...roles,...incompatibleRoles].map(n=>"to_regrole('"+n+"') IS NOT NULL"),...tables.map(n=>"to_regclass('private."+n+"') IS NOT NULL"),...[...routines,...incompatibleRoutines].map(n=>"to_regprocedure('private."+n+"') IS NOT NULL")].join(' OR ')+" THEN RAISE EXCEPTION 'Unexpected Foundation account race residue'; END IF;";
   const ddl=['telegram-persistence','telegram-notification-consent-timing','telegram-reauthentication-proofs','telegram-operation-digest','telegram-foundation-participant-bridge','telegram-foundation-identity','telegram-foundation-proof-consumption','telegram-account-foundation-rls','telegram-foundation-replay','telegram-foundation-proof-bound-link','telegram-foundation-proof-bound-preferences','telegram-account-foundation-execution'].map(n=>readFileSync(new URL('../database/review/'+n+'.sql',import.meta.url),'utf8')).join('\n');
   const setup='CREATE ROLE '+caller+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT '+caller+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO '+caller+'; GRANT '+owner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; GRANT EXECUTE ON FUNCTION '+qualified(wrappers)+' TO '+caller+'; RESET ROLE; REVOKE '+owner+' FROM CURRENT_USER; '+
    "DO $acl$ DECLARE t text; f text; BEGIN IF NOT has_schema_privilege('"+caller+"','private','USAGE') OR has_schema_privilege('"+caller+"','auth','USAGE') OR has_schema_privilege('"+caller+"','private','CREATE') OR pg_has_role('"+caller+"','"+owner+"','MEMBER') OR pg_has_role('"+caller+"','"+replayOwner+"','MEMBER') OR pg_has_role('"+caller+"','authenticated','MEMBER') OR pg_has_role('"+caller+"','service_role','MEMBER') THEN RAISE EXCEPTION 'Unsafe account race fixture role'; END IF; "+
    "FOREACH f IN ARRAY ARRAY["+wrappers.map(n=>"'private."+n+"'").join(',')+"] LOOP IF NOT has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race wrapper grant ineffective'; END IF; END LOOP; "+
    "FOREACH f IN ARRAY ARRAY["+[replay,...internal].map(n=>"'private."+n+"'").join(',')+"] LOOP IF has_function_privilege('"+caller+"',f,'EXECUTE') THEN RAISE EXCEPTION 'Account race helper exposed'; END IF; END LOOP; "+
    "FOREACH t IN ARRAY ARRAY["+tables.map(n=>"'private."+n+"'").join(',')+",'auth.users','auth.sessions','public.user_roles'] LOOP IF has_any_column_privilege('"+caller+"',t,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+caller+"',t,'DELETE,TRUNCATE,TRIGGER') THEN RAISE EXCEPTION 'Account race direct table capability exposed'; END IF; END LOOP; END $acl$;";
   // Fixed CI database created by communication-db-concurrency.mjs.
   const database='pkaa_communication_fixture',dockerEnv=process.env;
   const guard="IF current_database()<>'"+database+"' OR current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id='"+claims.candidate.sub+"' AND NOT is_anonymous) OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id='"+claims.employer.sub+"' AND NOT is_anonymous) OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='"+claims.candidate.session_id+"' AND user_id='"+claims.candidate.sub+"') OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='"+claims.employer.session_id+"' AND user_id='"+claims.employer.sub+"') THEN RAISE EXCEPTION 'Not isolated synthetic account race fixture'; END IF;";
   const args=['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
   const guarded=body=>'BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN '+guard+' END $fixture$;\n'+body+'\nCOMMIT;';
   const sync=input=>execFileSync('docker',args,{input,env:dockerEnv,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,maxBuffer:65536}).trim();
   const sql=statement=>sync(guarded('DO $fixture$ BEGIN '+statement+' END $fixture$;'));
   const execute=query=>new Promise((resolve,reject)=>{
    const child=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>{
     if(error){const state=String(stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race worker sqlstate='+(state??'unknown'));reject(Error('Foundation account race worker failed'));}
     else resolve(stdout.trim().split(/\r?\n/).at(-1));
    });
    child.stdin.on('error',()=>{});
    // Synthetic auth.uid() uses fixture.actor, while native auth.uid()
    // reads request.jwt.claim.sub. Bind both to the same exact verified
    // synthetic actor before switching to the restricted caller.
    const claim=query.match(/SET LOCAL request\.jwt\.claim\.sub='([0-9a-f-]{36})';/);
    assert.ok(claim&&[claims.candidate.sub,claims.employer.sub].includes(claim[1]),'Missing exact synthetic worker actor');
    child.stdin.end(query.replace('BEGIN;',()=> 'BEGIN; DO $fixture$ BEGIN '+guard+" END $fixture$; SET LOCAL fixture.actor='"+claim[1]+"';"));
   });
   const dbEpoch=()=>{
    const value=sync(guarded('SELECT floor(extract(epoch from clock_timestamp()))::bigint;'));
    assert.match(value,/^[0-9]{1,12}$/);const n=Number(value);assert.ok(Number.isSafeInteger(n));return n;
   };
   const verify=query=>{
    const checks=sync(guarded(query)).split(/\r?\n/);
    assert.ok(checks.length>0&&checks.every(x=>x==='t'),'Persisted account race state mismatch; failed assertion positions='+checks.map((v,i)=>v==='t'?null:i+1).filter(v=>v!==null).join(','));
   };
   // Remove only the enumerated disposable objects, never CASCADE or DROP OWNED.
   const teardown='GRANT '+owner+','+replayOwner+' TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE '+owner+'; DROP FUNCTION '+qualified(wrappers)+'; RESET ROLE; SET LOCAL ROLE '+replayOwner+'; DROP FUNCTION private.'+replay+'; RESET ROLE; DROP TABLE '+qualified(tables)+'; DROP FUNCTION '+qualified(internal)+'; REVOKE USAGE ON SCHEMA private FROM '+roles.join(',')+'; REVOKE '+roles.join(',')+' FROM CURRENT_USER; DROP ROLE '+roles.join(',')+';';
   for(const scenario of plan){
    console.log('Telegram Foundation account race scenario='+scenario.name+' phase=preflight');
    sql(absent);
    try{sync(guarded(ddl+'\n'+setup));}
    catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram account race setup sqlstate='+(state??'unknown'));sql(absent);throw Error('Foundation account race setup failed');}
    let expiryEpoch=null;
    const sessionMatch="id='"+claims.candidate.session_id+"' AND user_id='"+claims.candidate.sub+"'";
    try{
     const epoch=dbEpoch();assert.ok(epoch>0);
     const bind=q=>{assert.equal(typeof q,'string');const bound=q.replaceAll('__ACCOUNT_AUTH_DATE__',String(epoch));assert.ok(!bound.includes('__ACCOUNT_AUTH_DATE__'));return bound;};
     sync(guarded(bind(scenario.seed)));
     let settled;
     if(scenario.blocker){
      // PostgreSQL truncates application_name at 63 bytes. Keep the
      // complete worker suffix observable by the exact lock-wait query.
      const tag='pkaa-tg-acct-'+randomUUID();
      assert.ok(Buffer.byteLength(tag+'-1','utf8')<=63,'Account race worker application_name exceeds PostgreSQL limit');
      const blocker=execFile('docker',args,{env:dockerEnv,encoding:'utf8',timeout:30000,maxBuffer:65536},()=>{});
      blocker.stdin.on('error',()=>{});
      let output='',workers=[],blockerResult;
      blocker.stdout.on('data',chunk=>{output=(output+String(chunk)).slice(-4096);});
      const exited=new Promise(resolve=>blocker.once('close',(code,signal)=>{blockerResult={code,signal};resolve();}));
      try{
       blocker.stdin.write("BEGIN; SET LOCAL statement_timeout=20000; DO $fixture$ BEGIN "+guard+" END $fixture$; "+scenario.blocker+" SELECT 'ACCOUNT_LOCK_READY';\n");
       for(let i=0;i<100&&!output.includes('ACCOUNT_LOCK_READY');i++)await new Promise(resolve=>setTimeout(resolve,50));
       assert.ok(output.includes('ACCOUNT_LOCK_READY'),'Account race blocker not ready');
       if(scenario.sessionExpiry){
        assert.ok(['session-expiry-during-unlink-cascade','session-expiry-during-preference-lock','session-expiry-during-link-uniqueness'].includes(scenario.name),'Unexpected session expiry scenario');
        const deadline=dbEpoch()+8;
        assert.ok(Number.isSafeInteger(deadline));
        sql("PERFORM 1 FROM auth.users WHERE id='"+claims.candidate.sub+"' AND is_anonymous=false FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic candidate missing'; END IF; UPDATE auth.sessions SET not_after=to_timestamp("+deadline+") WHERE "+sessionMatch+" AND not_after IS NULL; IF NOT FOUND THEN RAISE EXCEPTION 'Expected fresh synthetic candidate session'; END IF;");
        expiryEpoch=deadline;
       }
       workers=scenario.queries.map((query,i)=>execute(bind(query).replace('BEGIN;',"BEGIN; SET LOCAL application_name='"+tag+"-"+i+"';")));
       const results=Promise.allSettled(workers);
       let waiting=false;
       for(let i=0;i<60&&!waiting;i++){
        waiting=sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';"))==='t';
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,100));
       }
       assert.ok(waiting,'Both restricted account workers must reach lock contention');
       if(expiryEpoch!==null){
        let expired=false;
        for(let i=0;i<100&&!expired;i++){
         assert.equal(sync(guarded("SELECT count(*)=2 FROM pg_catalog.pg_stat_activity WHERE application_name IN ('"+tag+"-0','"+tag+"-1') AND wait_event_type='Lock';")),'t','Both workers must remain blocked until session expiry');
         expired=dbEpoch()>=expiryEpoch;
         if(!expired)await new Promise(resolve=>setTimeout(resolve,100));
        }
        assert.ok(expired,'Synthetic session expiry boundary not reached');
       }
       const release=scenario.release??'ROLLBACK';
       assert.ok(release==='ROLLBACK'||(release==='COMMIT'&&scenario.name==='revoked-proof-contention'),'Unsafe account race blocker release');
       blocker.stdin.end(release+';\n');await exited;
       assert.equal(blockerResult?.code,0,'Account race blocker release failed');
       settled=await results;
      }finally{
       if(!blocker.stdin.destroyed&&!blocker.stdin.writableEnded)blocker.stdin.end('ROLLBACK;\n');
       await exited;await Promise.allSettled(workers);
      }
     }else settled=await Promise.allSettled(scenario.queries.map(q=>execute(bind(q))));
     assert.ok(settled.every(x=>x.status==='fulfilled'),'Account race worker failure: '+scenario.name);
     const actual=settled.map(x=>x.value);
     assert.ok(scenario.allowed.some(pair=>JSON.stringify(pair)===JSON.stringify(actual)),'Unexpected ordered account race outcome: '+scenario.name);
     if(scenario.verifyByOutcome){
      const match=scenario.verifyByOutcome.find(x=>JSON.stringify(x.outcome)===JSON.stringify(actual));
      assert.ok(match,'Missing account outcome verification');verify(bind(match.sql));
     }else verify(bind(scenario.verify));
     if(scenario.after){assert.ok(['t','f'].includes(scenario.afterExpected),'Missing post-race outcome contract');assert.equal(await execute(bind(scenario.after)),scenario.afterExpected);}
     if(scenario.verifyAfter)verify(bind(scenario.verifyAfter));
     console.log('PASS Telegram Foundation account race: '+scenario.name);
    }finally{
     try{
      try{
       if(expiryEpoch!==null)sql("UPDATE auth.sessions SET not_after=NULL WHERE "+sessionMatch+" AND not_after=to_timestamp("+expiryEpoch+"); IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic candidate session restoration unconfirmed'; END IF;");
      }finally{sync(guarded(teardown));sql(absent);}
     }
     catch(error){const state=String(error?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1];console.error('Telegram Foundation account race cleanup sqlstate='+(state??'unknown'));throw Error('Foundation account race cleanup unconfirmed');}
    }
   }
}
