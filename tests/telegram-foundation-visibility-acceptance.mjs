// Disposable restricted-owner visibility acceptance. No runtime grants.
// Claims must originate from the existing provider-verified synthetic sessions.
// Execute after the account catalog guard, within its rolled-back transaction.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationVisibilitySql({candidate,employer,admin}){
 assert.ok(admin,'Verified administrator fixture is mandatory');
 for(const c of [candidate,employer,admin]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 assert.notEqual(admin.sub,candidate.sub);assert.notEqual(admin.sub,employer.sub);assert.notEqual(admin.session_id,candidate.session_id);assert.notEqual(admin.session_id,employer.session_id);
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const claims=(c,anonymous=false,session=c.session_id,role='authenticated')=>"SET LOCAL request.jwt.claims="+q(JSON.stringify({sub:c.sub,session_id:session,role,is_anonymous:anonymous}))+"; SET LOCAL request.jwt.claim.sub="+q(c.sub)+";";
 const denyClaimLock=(session,label)=>`DO $claim_lock$ BEGIN
 BEGIN
 PERFORM private.communication_lock_participant_session('${session}','candidate');
 RAISE EXCEPTION '${label} admitted to participant lock';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $claim_lock$;`;
 const check=(c,other,role)=>`DO $visibility$
 BEGIN
 IF current_user<>'pkaa_tg_account_owner' THEN RAISE EXCEPTION 'Wrong account owner test role'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id='${c.sub}' AND role::text='${role}') THEN RAISE EXCEPTION 'Own Foundation role invisible'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id<>'${c.sub}') THEN RAISE EXCEPTION 'Foreign Foundation roles visible'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='${c.session_id}' AND user_id='${c.sub}') THEN RAISE EXCEPTION 'Own Foundation session invisible'; END IF;
 IF EXISTS(SELECT 1 FROM auth.sessions WHERE id<>'${c.session_id}' OR user_id<>'${c.sub}') THEN RAISE EXCEPTION 'Foreign Foundation sessions visible'; END IF;
 END $visibility$;
 ${role==='admin'?'':`DO $participant_lock$
 BEGIN
 IF private.communication_lock_participant_session('${c.session_id}','${role}') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Own participant session lock denied'; END IF;
 BEGIN
 PERFORM private.communication_lock_participant_session('${c.session_id}','${role==='candidate'?'employer':'candidate'}');
 RAISE EXCEPTION 'Opposite participant role admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM private.communication_lock_participant_session('${other.session_id}','${role}');
 RAISE EXCEPTION 'Foreign participant session admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $participant_lock$;`}`;
 return `
 -- Managed Auth RLS is a hard gate. Never enable it here just to pass.
 DO $rls_guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid='auth.sessions'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'Managed Auth sessions RLS disabled; account execution must remain closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.user_roles'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'Foundation role RLS disabled'; END IF;
 END $rls_guard$;

 -- Check effective privileges as the installer before switching to the
 -- restricted owner. PostgreSQL can warn, rather than fail, when a
 -- non-owner grant cannot be made. Do not repair provider ACLs in tests.
 DO $foundation_grants$
 DECLARE owner_name text:='pkaa_tg_account_owner';
 BEGIN
 IF NOT has_schema_privilege(owner_name,'auth','USAGE') THEN RAISE EXCEPTION 'Foundation account owner missing Auth schema usage' USING ERRCODE='42501'; END IF;
 IF NOT has_schema_privilege(owner_name,'public','USAGE') OR NOT has_schema_privilege(owner_name,'private','USAGE') THEN RAISE EXCEPTION 'Foundation account owner missing application schema usage' USING ERRCODE='42501'; END IF;
 IF NOT has_function_privilege(owner_name,'auth.uid()','EXECUTE') OR NOT has_function_privilege(owner_name,'auth.jwt()','EXECUTE') THEN RAISE EXCEPTION 'Foundation account owner missing Auth claim function execute' USING ERRCODE='42501'; END IF;
 IF NOT has_column_privilege(owner_name,'auth.sessions','id','SELECT') OR NOT has_column_privilege(owner_name,'auth.sessions','user_id','SELECT') OR NOT has_column_privilege(owner_name,'auth.sessions','not_after','SELECT') THEN RAISE EXCEPTION 'Foundation account owner missing scoped session column access' USING ERRCODE='42501'; END IF;
 IF NOT has_column_privilege(owner_name,'public.user_roles','user_id','SELECT') OR NOT has_column_privilege(owner_name,'public.user_roles','role','SELECT') THEN RAISE EXCEPTION 'Foundation account owner missing scoped role column access' USING ERRCODE='42501'; END IF;
 IF NOT has_function_privilege(owner_name,'private.communication_lock_participant_session(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Foundation account owner missing participant lock execute' USING ERRCODE='42501'; END IF;
 IF has_any_column_privilege(owner_name,'auth.sessions','INSERT,UPDATE') OR has_any_column_privilege(owner_name,'public.user_roles','INSERT,UPDATE') OR has_table_privilege(owner_name,'auth.sessions','DELETE,TRUNCATE') OR has_table_privilege(owner_name,'public.user_roles','DELETE,TRUNCATE') THEN RAISE EXCEPTION 'Unexpected Foundation account owner write privilege' USING ERRCODE='42501'; END IF;
 END $foundation_grants$;
 -- Test-only non-inheriting membership, after catalog acceptance.
 GRANT pkaa_tg_account_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_account_owner;
 ${claims(candidate)}
 ${check(candidate,employer,'candidate')}
 ${claims(employer)}
 ${check(employer,candidate,'employer')}
 ${claims(admin)}
 ${check(admin,candidate,'admin')}
 DO $admin_exclusion$
 BEGIN
 -- The genuine admin role must be visible despite the restricted owner.
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text='admin') THEN RAISE EXCEPTION 'Administrator membership hidden'; END IF;
 BEGIN
 PERFORM private.communication_lock_participant_session('${admin.session_id}','candidate');
 RAISE EXCEPTION 'Administrator admitted as candidate';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM private.communication_lock_participant_session('${admin.session_id}','employer');
 RAISE EXCEPTION 'Administrator admitted as employer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $admin_exclusion$;

 ${claims(candidate,false,employer.session_id)}
 DO $foreign_session$ BEGIN
 IF EXISTS(SELECT 1 FROM auth.sessions) THEN RAISE EXCEPTION 'Foreign session claim exposed session rows'; END IF;
 END $foreign_session$;
 ${denyClaimLock(employer.session_id,'Foreign session claim')}
 ${claims(candidate,true)}
 DO $anonymous$ BEGIN
 IF EXISTS(SELECT 1 FROM public.user_roles) OR EXISTS(SELECT 1 FROM auth.sessions) THEN RAISE EXCEPTION 'Anonymous claims exposed Foundation rows'; END IF;
 END $anonymous$;
 ${denyClaimLock(candidate.session_id,'Anonymous claim')}
 -- A valid synthetic identity must not expose rows under elevated, guest or
 -- incomplete JWT claims. Do not change provider roles or Auth RLS settings.
 ${claims(candidate,false,candidate.session_id,'service_role')}
 DO $service_claim$ BEGIN
 IF EXISTS(SELECT 1 FROM public.user_roles) OR EXISTS(SELECT 1 FROM auth.sessions) THEN RAISE EXCEPTION 'Service role claim exposed Foundation rows'; END IF;
 END $service_claim$;
 ${denyClaimLock(candidate.session_id,'Service role claim')}
 ${claims(candidate,false,candidate.session_id,'anon')}
 DO $anon_claim$ BEGIN
 IF EXISTS(SELECT 1 FROM public.user_roles) OR EXISTS(SELECT 1 FROM auth.sessions) THEN RAISE EXCEPTION 'Guest role claim exposed Foundation rows'; END IF;
 END $anon_claim$;
 ${denyClaimLock(candidate.session_id,'Guest claim')}
 ${claims(candidate,null)}
 DO $missing_anonymous$ BEGIN
 IF EXISTS(SELECT 1 FROM public.user_roles) OR EXISTS(SELECT 1 FROM auth.sessions) THEN RAISE EXCEPTION 'Incomplete anonymity claim exposed Foundation rows'; END IF;
 END $missing_anonymous$;
 ${denyClaimLock(candidate.session_id,'Incomplete anonymity claim')}
 RESET ROLE;
 REVOKE pkaa_tg_account_owner FROM CURRENT_USER;
 DO $cleanup$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'pkaa_tg_account_owner','SET') THEN RAISE EXCEPTION 'Test owner membership retained'; END IF;
 END $cleanup$;`;
}
// Administrator checks are mandatory; no missing-fixture bypass.
// No protected role assignments or Auth RLS configuration changes are made.
