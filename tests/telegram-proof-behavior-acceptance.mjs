// Disposable owner-level proof lifecycle tests using provider-verified fixture claims.
// Evidence rows are synthetic; this does not establish genuine reauthentication
// provenance or restricted-role execution. Caller must wrap in rollback.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramProofBehaviorSql({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const session=c=>q(c.session_id)+'::uuid';
 const actor=c=>"perform set_config('request.jwt.claims',"+q(JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false}))+",true); perform set_config('request.jwt.claim.sub',"+q(c.sub)+",true);";
 return `do $proof_behavior$
 declare p uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 p2 uuid:=gen_random_uuid(); e2 uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid();
 p5 uuid:=gen_random_uuid();
 p4 uuid:=gen_random_uuid();
 p3 uuid:=gen_random_uuid(); e3 uuid:=gen_random_uuid(); c3 uuid:=gen_random_uuid();
 stamp timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from stamp))::bigint;
 d text; d2 text; d3 text; result jsonb; fresh_key text;
 begin
 ${actor(candidate)}
 d:=private.telegram_operation_digest(auth.uid(),${session(candidate)},'candidate','link',601,repeat('e',64),epoch);
 insert into private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at)
 values(e,auth.uid(),${session(candidate)},'candidate','link',d,stamp,stamp);
 insert into private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at)
 values(c,auth.uid(),${session(candidate)},'candidate','link',d,stamp,stamp+interval '4 minutes');
 result:=private.telegram_issue_reauthentication_proof(p,${session(candidate)},'candidate','link',d,e,c);
 if result->>'status' is distinct from 'issued' or result->>'proofId' is distinct from p::text or (result->>'expiresAt')::bigint is distinct from floor(extract(epoch from stamp+interval '4 minutes')*1000)::bigint then raise exception 'Proof issuance mismatch';end if;
 if private.telegram_issue_reauthentication_proof(gen_random_uuid(),${session(candidate)},'candidate','link',d,e,c)->>'status' is distinct from 'denied' then raise exception 'Evidence replay admitted';end if;
 ${actor(employer)}
 if private.telegram_link_account_with_proof(p,${session(employer)},'employer',601,repeat('e',64),epoch) is distinct from false then raise exception 'Foreign account proof admitted';end if;
 ${actor(candidate)}
 begin
 perform private.telegram_link_account_with_proof(p,${session(employer)},'candidate',601,repeat('e',64),epoch);
 raise exception 'Foreign session admitted';exception when insufficient_privilege then null;end;
 if private.telegram_unlink_account_with_proof(p,${session(candidate)},'candidate') is distinct from false then raise exception 'Operation substitution admitted';end if;
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',602,repeat('e',64),epoch) is distinct from false then raise exception 'Identity substitution admitted';end if;
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('f',64),epoch) is distinct from false then raise exception 'Replay key substitution admitted';end if;
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('e',64),epoch-1) is distinct from false then raise exception 'Signed timestamp substitution admitted';end if;
 -- Exercise rollback after all link-side writes, including replay admission.
 begin
  if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('e',64),epoch) is distinct from true then raise exception 'Link rollback fixture failed';end if;
  if not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and not enabled and locale='en') or not exists(select 1 from private.telegram_identity_replays where replay_key=repeat('e',64)) then raise exception 'Link rollback fixture writes missing';end if;
  raise exception 'Intentional link rollback' using errcode='PZ002';
 exception when sqlstate 'PZ002' then null;end;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p and consumed_at is null and revoked_at is null) or exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) or exists(select 1 from private.telegram_identity_replays where replay_key=repeat('e',64)) then raise exception 'Link rollback did not restore proof and account state';end if;
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('e',64),epoch) is distinct from true then raise exception 'Authorized link denied';end if;
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('e',64),epoch) is distinct from false then raise exception 'Consumed proof reused';end if;
 d2:=private.telegram_operation_digest(auth.uid(),${session(candidate)},'candidate','preferences',null,null,null,true,'km');
 insert into private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at) values(e2,auth.uid(),${session(candidate)},'candidate','preferences',d2,stamp,stamp);
 insert into private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at) values(c2,auth.uid(),${session(candidate)},'candidate','preferences',d2,stamp,stamp+interval '4 minutes');
 begin
 perform private.telegram_issue_reauthentication_proof(p,${session(candidate)},'candidate','preferences',d2,e2,c2);
 raise exception 'Proof ID collision admitted';
 exception when unique_violation then null;end;
 if not exists(select 1 from private.telegram_provider_reauth_events where event_id=e2 and consumed_at is null and revoked_at is null) or not exists(select 1 from private.telegram_operation_confirmations where confirmation_id=c2 and consumed_at is null and revoked_at is null) then raise exception 'Proof ID collision consumed fresh evidence';end if;
 if private.telegram_issue_reauthentication_proof(p2,${session(candidate)},'candidate','preferences',d2,e2,c2)->>'status' is distinct from 'issued' then raise exception 'Preference proof issuance failed';end if;
 if private.telegram_set_preferences_with_proof(p2,${session(candidate)},'candidate',true,'zh') is distinct from false then raise exception 'Locale substitution admitted';end if;
 if private.telegram_set_preferences_with_proof(p2,${session(candidate)},'candidate',false,'km') is distinct from false then raise exception 'Notification consent substitution admitted';end if;
 -- Roll back the confirmed preference change and proof consumption together.
 begin
  if private.telegram_set_preferences_with_proof(p2,${session(candidate)},'candidate',true,'km') is distinct from true then raise exception 'Preference rollback fixture failed';end if;
  if not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and enabled and locale='km') then raise exception 'Preference rollback fixture writes missing';end if;
  raise exception 'Intentional preference rollback' using errcode='PZ003';
 exception when sqlstate 'PZ003' then null;end;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p2 and consumed_at is null and revoked_at is null) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and not enabled and locale='en') then raise exception 'Preference rollback did not restore proof and consent';end if;
 if private.telegram_set_preferences_with_proof(p2,${session(candidate)},'candidate',true,'km') is distinct from true then raise exception 'Confirmed preference denied';end if;
 if private.telegram_set_preferences_with_proof(p2,${session(candidate)},'candidate',true,'km') is distinct from false then raise exception 'Consumed preference proof reused';end if;
 d3:=private.telegram_operation_digest(auth.uid(),${session(candidate)},'candidate','unlink');
 insert into private.telegram_provider_reauth_events(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at) values(e3,auth.uid(),${session(candidate)},'candidate','unlink',d3,stamp,stamp);
 insert into private.telegram_operation_confirmations(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at) values(c3,auth.uid(),${session(candidate)},'candidate','unlink',d3,stamp,stamp+interval '4 minutes');
 if private.telegram_issue_reauthentication_proof(p3,${session(candidate)},'candidate','unlink',d3,e3,c3)->>'status' is distinct from 'issued' then raise exception 'Unlink proof issuance failed';end if;
 if private.telegram_revoke_reauthentication_proof(p3,${session(candidate)},'candidate') is distinct from true then raise exception 'Proof revocation failed';end if;
 if private.telegram_revoke_reauthentication_proof(p3,${session(candidate)},'candidate') is distinct from false then raise exception 'Repeated proof revocation admitted';end if;
 if private.telegram_revoke_reauthentication_proof(p2,${session(candidate)},'candidate') is distinct from false then raise exception 'Consumed proof revocation admitted';end if;
 if private.telegram_unlink_account_with_proof(p3,${session(candidate)},'candidate') is distinct from false then raise exception 'Revoked proof admitted';end if;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p3 and revoked_at is not null and consumed_at is null) or not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p2 and consumed_at is not null and revoked_at is null) then raise exception 'Proof terminal state changed';end if;
 if not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and enabled and locale='km') then raise exception 'Final account state mismatch';end if;
 -- An expired but otherwise exact proof must not unlink or consume evidence.
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p4,auth.uid(),${session(candidate)},'candidate','unlink',d3,stamp-interval '6 minutes',stamp-interval '6 minutes',stamp-interval '1 minute');
 if private.telegram_unlink_account_with_proof(p4,${session(candidate)},'candidate') is distinct from false then raise exception 'Expired proof admitted';end if;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p4 and consumed_at is null and revoked_at is null) or not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) then raise exception 'Expired proof changed account state';end if;
 -- An authorized unlink and its proof consumption must roll back together.
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p5,auth.uid(),${session(candidate)},'candidate','unlink',d3,stamp,stamp,stamp+interval '4 minutes');
 begin
  if private.telegram_unlink_account_with_proof(p5,${session(candidate)},'candidate') is distinct from true then raise exception 'Fresh unlink proof denied';end if;
  if exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) then raise exception 'Unlink cascade failed';end if;
  raise exception 'Intentional disposable rollback' using errcode='PZ001';
 exception when sqlstate 'PZ001' then null;end;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p5 and consumed_at is null and revoked_at is null) or not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and enabled and locale='km') then raise exception 'Unlink rollback did not restore proof and account';end if;
 if private.telegram_unlink_account_with_proof(p5,${session(candidate)},'candidate') is distinct from true then raise exception 'Authorized unlink denied after fixture rollback';end if;
 if private.telegram_unlink_account_with_proof(p5,${session(candidate)},'candidate') is distinct from false then raise exception 'Consumed unlink proof reused';end if;
 if exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) or not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p5 and consumed_at is not null and revoked_at is null) or not exists(select 1 from private.telegram_identity_replays where replay_key=repeat('e',64)) then raise exception 'Final unlink or replay retention mismatch';end if;
 -- A new proof must not make an already-consumed Telegram signature reusable after unlink.
 p:=gen_random_uuid();
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p,auth.uid(),${session(candidate)},'candidate','link',d,stamp,stamp,stamp+interval '4 minutes');
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('e',64),epoch) is distinct from false then raise exception 'Previously consumed signature relinked account';end if;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p and consumed_at is not null and revoked_at is null) then raise exception 'Replay business denial did not consume proof';end if;
 if exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) or not exists(select 1 from private.telegram_identity_replays where replay_key=repeat('e',64)) then raise exception 'Replay denial changed unlinked account state';end if;
 -- A fresh signed identity and fresh proof may relink, but consent defaults to off.
 stamp:=clock_timestamp(); epoch:=floor(extract(epoch from stamp))::bigint;
 fresh_key:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 d:=private.telegram_operation_digest(auth.uid(),${session(candidate)},'candidate','link',601,fresh_key,epoch);
 p:=gen_random_uuid();
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p,auth.uid(),${session(candidate)},'candidate','link',d,stamp,stamp,stamp+interval '4 minutes');
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,fresh_key,epoch) is distinct from true then raise exception 'Fresh authorized relink denied';end if;
 if not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and not enabled and locale='en') or not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p and consumed_at is not null and revoked_at is null) then raise exception 'Relink failed to reset notification consent';end if;
 if not exists(select 1 from private.telegram_identity_replays where replay_key=repeat('e',64)) or not exists(select 1 from private.telegram_identity_replays where replay_key=fresh_key) then raise exception 'Relink lost replay history';end if;
 -- Restore the unlinked fixture end state using a separate fresh unlink proof.
 p:=gen_random_uuid();
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p,auth.uid(),${session(candidate)},'candidate','unlink',d3,stamp,stamp,stamp+interval '4 minutes');
 if private.telegram_unlink_account_with_proof(p,${session(candidate)},'candidate') is distinct from true then raise exception 'Relink fixture cleanup denied';end if;
 if exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) or not exists(select 1 from private.telegram_identity_replays where replay_key=fresh_key) then raise exception 'Relink cleanup or replay retention mismatch';end if;
 -- A genuinely fresh signed identity with a new authorization can relink,
 -- but must not restore the old notification opt-in or locale.
 p:=gen_random_uuid();
 d:=private.telegram_operation_digest(auth.uid(),${session(candidate)},'candidate','link',601,repeat('f',64),epoch);
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p,auth.uid(),${session(candidate)},'candidate','link',d,stamp,stamp,stamp+interval '4 minutes');
 if private.telegram_link_account_with_proof(p,${session(candidate)},'candidate',601,repeat('f',64),epoch) is distinct from true then raise exception 'Fresh relink denied';end if;
 if not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and enabled=false and locale='en') then raise exception 'Fresh relink did not restore safe defaults';end if;
 if (select count(*) from private.telegram_identity_replays where replay_key in (repeat('e',64),repeat('f',64)))<>2 or not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p and consumed_at is not null and revoked_at is null) then raise exception 'Relink replay or proof state mismatch';end if;
 -- A separate account with a fresh operation proof cannot take an already-linked Telegram identity.
 ${actor(employer)}
 stamp:=clock_timestamp(); epoch:=floor(extract(epoch from stamp))::bigint;
 fresh_key:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 d:=private.telegram_operation_digest(auth.uid(),${session(employer)},'employer','link',601,fresh_key,epoch);
 p:=gen_random_uuid();
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p,auth.uid(),${session(employer)},'employer','link',d,stamp,stamp,stamp+interval '4 minutes');
 if private.telegram_link_account_with_proof(p,${session(employer)},'employer',601,fresh_key,epoch) is distinct from false then raise exception 'Foreign account association transfer admitted';end if;
 if exists(select 1 from private.telegram_account_links where user_id=auth.uid()) or exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid()) then raise exception 'Association conflict created foreign account state';end if;
 if not exists(select 1 from private.telegram_reauthentication_proofs where proof_id=p and consumed_at is not null and revoked_at is null) or not exists(select 1 from private.telegram_identity_replays where replay_key=fresh_key) then raise exception 'Association conflict failed to retain replay or proof consumption';end if;
 ${actor(candidate)}
 if not exists(select 1 from private.telegram_account_links where user_id=auth.uid() and telegram_user_id=601) or not exists(select 1 from private.telegram_notification_preferences where user_id=auth.uid() and not enabled and locale='en') then raise exception 'Foreign association conflict modified original account';end if;
 end;
 $proof_behavior$;`;
}
