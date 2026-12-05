// Disposable split-owner Foundation account execution acceptance. Synthetic proof rows
// intentionally bypass issuance; this tests consumption/mutation, not provenance.
// Run only inside the guarded local runner transaction after catalog acceptance.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramAccountFoundationExecutionSql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const context=c=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false}))+"; SET LOCAL request.jwt.claim.sub="+q(c.sub)+";";
 const proof=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const epoch="floor(extract(epoch from transaction_timestamp()))::bigint";
 const seed=(c,role,n,op,args='')=>`INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES(${proof(n)},'${c.sub}','${c.session_id}','${role}','${op}',private.telegram_operation_digest('${c.sub}','${c.session_id}','${role}','${op}'${args}),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');`;
 const link=(c,role,n,id,key)=>`private.telegram_execute_foundation_link(${proof(n)},'${c.session_id}','${role}',${id},repeat('${key}',64),${epoch})`;
 const pref=(c,role,n)=>`private.telegram_execute_foundation_preferences(${proof(n)},'${c.session_id}','${role}',true,'km')`;
 const unlink=(c,role,n)=>`private.telegram_execute_foundation_unlink(${proof(n)},'${c.session_id}','${role}')`;
 return `
 CREATE ROLE pkaa_fixture_tg_foundation_exec NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 GRANT pkaa_fixture_tg_foundation_exec TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_foundation_exec;
 -- Issue the test-only wrapper grant as its actual owner. The installer
 -- SET path was intentionally removed before catalog acceptance.
 GRANT pkaa_tg_account_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_account_owner;
 GRANT EXECUTE ON FUNCTION private.telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint),private.telegram_execute_foundation_unlink(uuid,uuid,text),private.telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text) TO pkaa_fixture_tg_foundation_exec;
 RESET ROLE;
 REVOKE pkaa_tg_account_owner FROM CURRENT_USER;
 DO $fixture_account_grants$ DECLARE f text; t text; BEGIN
 -- Verify the complete caller boundary before any synthetic mutation.
 IF has_schema_privilege('pkaa_fixture_tg_foundation_exec','auth','USAGE')
 OR has_schema_privilege('pkaa_fixture_tg_foundation_exec','private','CREATE')
 OR pg_has_role('pkaa_fixture_tg_foundation_exec','authenticated','MEMBER')
 OR pg_has_role('pkaa_fixture_tg_foundation_exec','service_role','MEMBER')
 OR pg_has_role('pkaa_fixture_tg_foundation_exec','pkaa_tg_replay_owner','MEMBER')
 THEN RAISE EXCEPTION 'Fixture bypass exposed'; END IF;
 FOREACH t IN ARRAY ARRAY['telegram_account_links','telegram_reauthentication_proofs','telegram_identity_replays','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts'] LOOP
 IF has_any_column_privilege('pkaa_fixture_tg_foundation_exec','private.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('pkaa_fixture_tg_foundation_exec','private.'||t,'DELETE,TRUNCATE,TRIGGER')
 THEN RAISE EXCEPTION 'Fixture bypass exposed'; END IF;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['telegram_foundation_participant(uuid,text)','telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)'] LOOP
 IF has_function_privilege('pkaa_fixture_tg_foundation_exec','private.'||f,'EXECUTE') THEN RAISE EXCEPTION 'Fixture bypass exposed'; END IF;
 END LOOP;
 IF NOT has_schema_privilege('pkaa_fixture_tg_foundation_exec','private','USAGE') OR pg_has_role('pkaa_fixture_tg_foundation_exec','pkaa_tg_account_owner','MEMBER') THEN RAISE EXCEPTION 'Unsafe disposable account caller'; END IF;
 FOREACH f IN ARRAY ARRAY['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'] LOOP
 IF NOT has_function_privilege('pkaa_fixture_tg_foundation_exec','private.'||f,'EXECUTE') THEN RAISE EXCEPTION 'Disposable account wrapper grant ineffective' USING ERRCODE='42501'; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'pkaa_tg_account_owner','SET') THEN RAISE EXCEPTION 'Disposable account installer SET path retained'; END IF;
 END $fixture_account_grants$;
 ${seed(candidate,'candidate',901,'link',",901,repeat('a',64),"+epoch)}
 ${seed(employer,'employer',902,'link',",902,repeat('b',64),"+epoch)}
 ${seed(candidate,'candidate',903,'preferences',",null,null,null,true,'km'")}
 ${seed(candidate,'candidate',904,'unlink')}
 ${seed(employer,'employer',905,'link',",901,repeat('c',64),"+epoch)}
 ${seed(employer,'employer',906,'link',",902,repeat('a',64),"+epoch)}
 ${seed(candidate,'candidate',907,'link',",901,repeat('a',64),"+epoch)}

 -- Exercise a proof issued before the account became ineligible. Keep the
 -- original session and proof for the active-account positive control below.
 SAVEPOINT account_state_fixture;
 INSERT INTO private.account_access_state(user_id,suspended) VALUES ('${candidate.sub}',true)
 ON CONFLICT (user_id) DO UPDATE SET suspended=true;
 SET LOCAL ROLE pkaa_fixture_tg_foundation_exec;
 ${context(candidate)}
 DO $suspended$ BEGIN
 BEGIN
 PERFORM ${link(candidate,'candidate',901,901,'a')};
 RAISE EXCEPTION 'Suspended account link was not denied';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $suspended$;
 RESET ROLE;
 ${[1,0].map(offset=>` UPDATE private.account_access_state SET suspended=false,sessions_valid_after=(
  SELECT created_at+interval '${offset} microseconds' FROM auth.sessions
  WHERE id='${candidate.session_id}' AND user_id='${candidate.sub}'
 ) WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE pkaa_fixture_tg_foundation_exec;
 ${context(candidate)}
 DO $stale$ BEGIN
 BEGIN
 PERFORM ${link(candidate,'candidate',901,901,'a')};
 RAISE EXCEPTION 'Session at or before restoration cutoff was not denied';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $stale$;
 RESET ROLE;
`).join('\n')}
 DO $denied_state$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.telegram_reauthentication_proofs WHERE proof_id=${proof(901)} AND consumed_at IS NULL)
 OR EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}')
 OR EXISTS(SELECT 1 FROM private.telegram_identity_replays WHERE replay_key=repeat('a',64))
 THEN RAISE EXCEPTION 'Denied account link changed persisted state'; END IF;
 END $denied_state$;
 -- Advance eligibility by one PostgreSQL timestamp tick with the same session.
 UPDATE private.account_access_state SET sessions_valid_after=sessions_valid_after-interval '1 microsecond'
 WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE pkaa_fixture_tg_foundation_exec;
 ${context(candidate)}
 DO $restored$ BEGIN
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Eligible session could not link after restoration'; END IF;
 END $restored$;
 RESET ROLE;
 DO $restored_state$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}' AND telegram_user_id=901)
 OR NOT EXISTS(SELECT 1 FROM private.telegram_reauthentication_proofs WHERE proof_id=${proof(901)} AND consumed_at IS NOT NULL)
 THEN RAISE EXCEPTION 'Restored account link or proof state mismatch'; END IF;
 END $restored_state$;
 ROLLBACK TO SAVEPOINT account_state_fixture;
 RELEASE SAVEPOINT account_state_fixture;

 SET LOCAL ROLE pkaa_fixture_tg_foundation_exec;
 ${context(candidate)}
 DO $candidate$ BEGIN
 IF current_user<>'pkaa_fixture_tg_foundation_exec' THEN RAISE EXCEPTION 'Wrong fixture execution role'; END IF;
 IF has_schema_privilege(current_user,'auth','USAGE') OR has_function_privilege(current_user,'private.telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_foundation_participant(uuid,text)','EXECUTE') OR pg_has_role(current_user,'pkaa_tg_replay_owner','MEMBER') OR has_any_column_privilege(current_user,'private.telegram_account_links','SELECT,INSERT,UPDATE') OR has_any_column_privilege(current_user,'private.telegram_reauthentication_proofs','SELECT,INSERT,UPDATE') OR has_any_column_privilege(current_user,'private.telegram_identity_replays','SELECT,INSERT,UPDATE') THEN RAISE EXCEPTION 'Fixture bypass exposed'; END IF;
 IF ${link(candidate,'candidate',902,902,'b')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign proof admitted'; END IF;
 IF ${link(candidate,'candidate',901,903,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Substituted identity admitted'; END IF;
 -- Exact session binding must be enforced at every public-facing wrapper,
 -- before any proof consumption or replay reservation.
 IF private.telegram_execute_foundation_link(${proof(901)},'${employer.session_id}','candidate',901,repeat('a',64),${epoch}) IS DISTINCT FROM false
 OR private.telegram_execute_foundation_preferences(${proof(903)},'${employer.session_id}','candidate',true,'km') IS DISTINCT FROM false
 OR private.telegram_execute_foundation_unlink(${proof(904)},'${employer.session_id}','candidate') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'Cross-session Foundation account operation admitted';END IF;
 IF private.telegram_execute_foundation_link(${proof(901)},NULL,'candidate',901,repeat('a',64),${epoch}) IS DISTINCT FROM false
 OR private.telegram_execute_foundation_preferences(${proof(903)},NULL,'candidate',true,'km') IS DISTINCT FROM false
 OR private.telegram_execute_foundation_unlink(${proof(904)},NULL,'candidate') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'Missing Foundation account session admitted';END IF;

 BEGIN
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted link rollback fixture failed'; END IF;
 RAISE EXCEPTION 'Intentional rollback' USING ERRCODE='PZ004';
 EXCEPTION WHEN SQLSTATE 'PZ004' THEN NULL; END;
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted link denied after rollback'; END IF;
 IF ${link(candidate,'candidate',901,901,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Restricted proof replay admitted'; END IF;
 IF private.telegram_execute_foundation_preferences(${proof(903)},'${candidate.session_id}','candidate',true,'zh') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Substituted preference admitted';END IF;
 BEGIN
 IF ${pref(candidate,'candidate',903)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Foundation preference rollback positive control failed';END IF;
 RAISE EXCEPTION 'Intentional preference rollback' USING ERRCODE='PZ084';
 EXCEPTION WHEN SQLSTATE 'PZ084' THEN NULL;END;
 IF ${pref(candidate,'candidate',903)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted preferences denied'; END IF;
 IF ${pref(candidate,'candidate',903)} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Preference proof replay admitted';END IF;
 END $candidate$;
 ${context(employer)}
 DO $employer$ BEGIN
 IF ${link(employer,'employer',905,901,'c')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign association collision admitted'; END IF;
 IF ${link(employer,'employer',906,902,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Global replay admitted'; END IF;
 IF ${link(employer,'employer',902,902,'b')} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted employer link denied'; END IF;
 IF ${unlink(employer,'employer',904)} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign unlink proof admitted'; END IF;
 END $employer$;
 ${context(admin)}
 DO $admin$ BEGIN
 BEGIN
 PERFORM ${unlink(admin,'candidate',904)};
 RAISE EXCEPTION 'Administrator participant execution admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $admin$;
 RESET ROLE;
 DO $persisted$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}' AND telegram_user_id=901) OR NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${employer.sub}' AND telegram_user_id=902) OR NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}' AND enabled AND locale='km') OR NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${employer.sub}' AND NOT enabled AND locale='en') THEN RAISE EXCEPTION 'Restricted mutation state mismatch'; END IF;
 END $persisted$;
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES(${proof(908)},'user','${candidate.sub}','recruitment_status'),(${proof(909)},'user','${employer.sub}','recruitment_status');
 INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES(${proof(910)},'user',${proof(908)}),(${proof(911)},'user',${proof(909)});
 SET LOCAL ROLE pkaa_fixture_tg_foundation_exec;
 ${context(candidate)}
 DO $unlink$ BEGIN
 BEGIN
 IF ${unlink(candidate,'candidate',904)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Foundation unlink rollback positive control failed';END IF;
 RAISE EXCEPTION 'Intentional unlink rollback' USING ERRCODE='PZ085';
 EXCEPTION WHEN SQLSTATE 'PZ085' THEN NULL;END;
 IF ${unlink(candidate,'candidate',904)} IS DISTINCT FROM true THEN RAISE EXCEPTION 'Restricted unlink denied'; END IF;
 IF ${unlink(candidate,'candidate',904)} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Restricted unlink replay admitted'; END IF;
 IF ${link(candidate,'candidate',907,901,'a')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Old replay resurrected association'; END IF;
 END $unlink$;
 RESET ROLE;
 DO $final$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_notification_queue WHERE event_id=${proof(908)}) OR EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=${proof(910)}) OR NOT EXISTS(SELECT 1 FROM private.telegram_notification_queue WHERE event_id=${proof(909)} AND user_id='${employer.sub}') OR NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=${proof(911)} AND event_id=${proof(909)}) THEN RAISE EXCEPTION 'Foundation unlink cascade isolation mismatch';END IF;
 IF EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${candidate.sub}') OR EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}') OR NOT EXISTS(SELECT 1 FROM private.telegram_account_links WHERE user_id='${employer.sub}' AND telegram_user_id=902) OR NOT EXISTS(SELECT 1 FROM private.telegram_identity_replays WHERE replay_key=repeat('a',64)) OR (SELECT count(*) FROM private.telegram_reauthentication_proofs WHERE proof_id IN (${proof(901)},${proof(902)},${proof(903)},${proof(904)},${proof(905)},${proof(906)},${proof(907)}) AND consumed_at IS NOT NULL AND revoked_at IS NULL)<>7 OR (SELECT count(*) FROM private.telegram_identity_replays)<>3 THEN RAISE EXCEPTION 'Restricted final state mismatch'; END IF;
 END $final$;
 GRANT pkaa_tg_account_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_account_owner;
 REVOKE EXECUTE ON FUNCTION private.telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint),private.telegram_execute_foundation_unlink(uuid,uuid,text),private.telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text) FROM pkaa_fixture_tg_foundation_exec;
 RESET ROLE;
 REVOKE pkaa_tg_account_owner FROM CURRENT_USER;
 REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_foundation_exec;
 REVOKE pkaa_fixture_tg_foundation_exec FROM CURRENT_USER;
 DO $cleanup_catalog$ DECLARE f text; BEGIN
 IF has_schema_privilege('pkaa_fixture_tg_foundation_exec','private','USAGE') THEN RAISE EXCEPTION 'Foundation execution fixture privileges retained';END IF;
 FOREACH f IN ARRAY ARRAY['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'] LOOP
 IF has_function_privilege('pkaa_fixture_tg_foundation_exec','private.'||f,'EXECUTE') THEN RAISE EXCEPTION 'Foundation execution fixture privileges retained';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.roleid IN (to_regrole('pkaa_fixture_tg_foundation_exec'),to_regrole('pkaa_tg_account_owner'),to_regrole('pkaa_tg_replay_owner')) OR m.member IN (to_regrole('pkaa_fixture_tg_foundation_exec'),to_regrole('pkaa_tg_account_owner'),to_regrole('pkaa_tg_replay_owner'))) THEN RAISE EXCEPTION 'Foundation execution fixture membership retained';END IF;
 END $cleanup_catalog$;
 DROP ROLE pkaa_fixture_tg_foundation_exec;
 `;
}
