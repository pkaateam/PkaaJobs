// Disposable test of the actual alternative account owner and its RLS.
// Requires telegram-account-foundation-rls.sql, not the legacy capability.
// Direct fixture writes exercise policy boundaries only; never grant the
// owner role to a runtime connection. Live authorization is a separate gate.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramAccountFoundationRlsSql({candidate,employer,admin}){
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.equal(new Set([candidate.sub,employer.sub,admin.sub]).size,3);
 assert.equal(new Set([candidate.session_id,employer.session_id,admin.session_id]).size,3);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const q=s=>"'"+String(s).replaceAll("'","''")+"'";
 const ctx=(c,overrides={})=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,...overrides}))+"; SET LOCAL request.jwt.claim.sub="+q(c.sub)+";";
 const owner='pkaa_tg_account_owner';
 const c=q(candidate.sub),e=q(employer.sub),a=q(admin.sub);
 const proof=(n,u,r)=>"INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES("+id(n)+","+q(u.sub)+","+q(u.session_id)+",'"+r+"','unlink',repeat('a',64),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');";
 const reject=sql=>"BEGIN "+sql+"; RAISE EXCEPTION 'Forbidden Foundation RLS mutation admitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;";
 const invisible="IF EXISTS(SELECT user_id FROM private.telegram_account_links) OR EXISTS(SELECT user_id FROM private.telegram_notification_preferences) OR EXISTS(SELECT proof_id FROM private.telegram_reauthentication_proofs) THEN RAISE EXCEPTION 'Invalid claim exposed account rows';END IF;";
 return `
 INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES(${c},951),(${e},952);
 INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES(${c},false,'en'),(${e},false,'en');
 INSERT INTO private.telegram_identity_replays(replay_key,expires_at) VALUES(repeat('a',64),clock_timestamp()+interval '4 minutes');
 ${proof(1711,candidate,'candidate')}
 ${proof(1712,employer,'employer')}
 GRANT ${owner} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE ${owner};
 ${ctx(candidate)}
 DO $candidate$ DECLARE changed integer; BEGIN
 IF current_user<>'${owner}' THEN RAISE EXCEPTION 'Wrong restricted account owner';END IF;
 IF (SELECT count(user_id) FROM private.telegram_account_links)<>1 OR NOT EXISTS(SELECT user_id FROM private.telegram_account_links WHERE user_id=${c}) OR EXISTS(SELECT user_id FROM private.telegram_account_links WHERE user_id=${e}) THEN RAISE EXCEPTION 'Account link RLS isolation mismatch';END IF;
 IF (SELECT count(user_id) FROM private.telegram_notification_preferences)<>1 OR EXISTS(SELECT user_id FROM private.telegram_notification_preferences WHERE user_id<>${c}) THEN RAISE EXCEPTION 'Preference RLS isolation mismatch';END IF;
 IF (SELECT count(proof_id) FROM private.telegram_reauthentication_proofs)<>1 OR NOT EXISTS(SELECT proof_id FROM private.telegram_reauthentication_proofs WHERE proof_id=${id(1711)}) OR EXISTS(SELECT proof_id FROM private.telegram_reauthentication_proofs WHERE proof_id=${id(1712)}) THEN RAISE EXCEPTION 'Proof RLS isolation mismatch';END IF;
 UPDATE private.telegram_notification_preferences SET enabled=true,locale='km' WHERE user_id=${c};
 GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>1 THEN RAISE EXCEPTION 'Own preference positive control failed';END IF;
 UPDATE private.telegram_notification_preferences SET enabled=true WHERE user_id=${e};
 GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>0 THEN RAISE EXCEPTION 'Foreign preference mutation admitted';END IF;
 DELETE FROM private.telegram_account_links WHERE user_id=${e};
 GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>0 THEN RAISE EXCEPTION 'Foreign link deletion admitted';END IF;
 UPDATE private.telegram_reauthentication_proofs SET consumed_at=clock_timestamp() WHERE proof_id=${id(1712)};
 GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>0 THEN RAISE EXCEPTION 'Foreign proof mutation admitted';END IF;
 ${reject("INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+a+",953)")}
 ${reject("INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+a+",false,'en')")}
 ${reject("UPDATE private.telegram_account_links SET telegram_user_id=999 WHERE user_id="+c)}
 ${reject("UPDATE private.telegram_reauthentication_proofs SET operation_digest=repeat('b',64) WHERE proof_id="+id(1711))}
 ${reject("PERFORM replay_key FROM private.telegram_identity_replays")}
 ${reject("INSERT INTO private.telegram_identity_replays(replay_key,expires_at) VALUES(repeat('b',64),clock_timestamp()+interval '4 minutes')")}
 END $candidate$;
 ${ctx(candidate,{session_id:employer.session_id})}
 DO $session$ BEGIN
 IF EXISTS(SELECT proof_id FROM private.telegram_reauthentication_proofs) THEN RAISE EXCEPTION 'Foreign session exposed proof rows';END IF;
 END $session$;
 ${ctx(candidate,{is_anonymous:true})}
 DO $anonymous$ BEGIN ${invisible} END $anonymous$;
 ${ctx(candidate,{role:'service_role'})}
 DO $elevated$ BEGIN ${invisible} END $elevated$;
 ${ctx(candidate,{session_id:'invalid'})}
 DO $malformed$ BEGIN ${invisible} END $malformed$;
 ${ctx(employer)}
 DO $employer$ DECLARE changed integer; BEGIN
 IF (SELECT count(user_id) FROM private.telegram_account_links)<>1 OR NOT EXISTS(SELECT user_id FROM private.telegram_account_links WHERE user_id=${e}) OR EXISTS(SELECT proof_id FROM private.telegram_reauthentication_proofs WHERE user_id<>${e}) THEN RAISE EXCEPTION 'Employer isolation mismatch';END IF;
 DELETE FROM private.telegram_account_links WHERE user_id=${e};
 GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>1 THEN RAISE EXCEPTION 'Own link deletion positive control failed';END IF;
 INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES(${e},952);
 ${reject("INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+e+",true,'en')")}
 ${reject("INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+e+",false,'zh')")}
 INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES(${e},false,'en');
 END $employer$;
 RESET ROLE;
 REVOKE ${owner} FROM CURRENT_USER;
 DO $state$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id=${c} AND enabled AND locale='km') OR NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id=${e} AND NOT enabled AND locale='en') OR (SELECT count(*) FROM private.telegram_account_links)<>2 OR (SELECT count(*) FROM private.telegram_reauthentication_proofs WHERE consumed_at IS NULL)<>2 OR (SELECT count(*) FROM private.telegram_identity_replays)<>1 THEN RAISE EXCEPTION 'Foundation RLS final state mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'${owner}','SET') THEN RAISE EXCEPTION 'Fixture owner membership retained';END IF;
 END $state$;
 `;
}
// No direct Auth changes or live caller grants. The surrounding transaction
// must roll back the entire alternative capability, fixtures and policies.
