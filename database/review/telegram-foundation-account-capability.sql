-- REVIEW ONLY. Separate restricted owner for Foundation proof-bound operations.
-- Requires persistence, proof table, digest, participant bridge, identity
-- predicates, proof consumer and Foundation proof-bound account operations.
-- No runtime caller grants, login, managed Auth ACL/policy changes or activation.
create role pkaa_tg_foundation_account_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_foundation_account_owner;
grant execute on function private.telegram_foundation_participant(uuid,text),
 private.telegram_foundation_owns_actor(uuid),private.telegram_foundation_owns_session(uuid,uuid),
 private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text),
 private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text),
 private.telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_via_foundation_with_proof(uuid,uuid,text),
 private.telegram_preferences_via_foundation_with_proof(uuid,uuid,text,boolean,text)
 to pkaa_tg_foundation_account_owner;

grant select(proof_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at),
 update(consumed_at) on private.telegram_reauthentication_proofs to pkaa_tg_foundation_account_owner;
create policy tg_foundation_account_proof_read on private.telegram_reauthentication_proofs for select to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_session(user_id,session_id));
create policy tg_foundation_account_proof_consume on private.telegram_reauthentication_proofs for update to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_session(user_id,session_id) and consumed_at is null and revoked_at is null)
 with check(private.telegram_foundation_owns_session(user_id,session_id) and consumed_at is not null and revoked_at is null);

grant select(user_id),insert(user_id,telegram_user_id),delete on private.telegram_account_links to pkaa_tg_foundation_account_owner;
create policy tg_foundation_account_link_read on private.telegram_account_links for select to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_actor(user_id));
create policy tg_foundation_account_link_insert on private.telegram_account_links for insert to pkaa_tg_foundation_account_owner
 with check(private.telegram_foundation_owns_actor(user_id));
create policy tg_foundation_account_link_delete on private.telegram_account_links for delete to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_actor(user_id));

-- Replay insertion remains write-only. Conflict handling must be verified
-- without granting replay visibility. The verified participant is separately
-- checked by the proof-bound routine before reaching this insertion.
grant insert(replay_key,expires_at) on private.telegram_identity_replays to pkaa_tg_foundation_account_owner;
create policy tg_foundation_account_replay_insert on private.telegram_identity_replays for insert to pkaa_tg_foundation_account_owner
 with check(expires_at>pg_catalog.clock_timestamp());

grant select(user_id,enabled,locale),insert(user_id,enabled,locale),update(enabled,locale)
 on private.telegram_notification_preferences to pkaa_tg_foundation_account_owner;
create policy tg_foundation_account_preferences_read on private.telegram_notification_preferences for select to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_actor(user_id));
create policy tg_foundation_account_preferences_insert on private.telegram_notification_preferences for insert to pkaa_tg_foundation_account_owner
 with check(private.telegram_foundation_owns_actor(user_id) and enabled=false and locale='en');
create policy tg_foundation_account_preferences_update on private.telegram_notification_preferences for update to pkaa_tg_foundation_account_owner
 using(private.telegram_foundation_owns_actor(user_id)) with check(private.telegram_foundation_owns_actor(user_id));

revoke pkaa_tg_foundation_account_owner from current_user;
do $guard$
declare r text:='pkaa_tg_foundation_account_owner'; t text; sig text;
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolbypassrls)
 or not has_schema_privilege(r,'private','USAGE') or has_schema_privilege(r,'private','CREATE') or has_schema_privilege(r,'auth','USAGE')
 then raise exception 'Foundation account owner role boundary failed';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
 then raise exception 'Foundation account owner membership retained';end if;
 foreach t in array array['auth.users','auth.sessions','public.user_roles'] loop
  if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER') then raise exception 'Unexpected direct Foundation table privilege';end if;
 end loop;
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_notification_preferences','telegram_reauthentication_proofs'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Foundation account forced RLS missing';end if;
 end loop;
 if has_any_column_privilege(r,'private.telegram_identity_replays','SELECT,UPDATE')
 or has_table_privilege(r,'private.telegram_identity_replays','DELETE,TRUNCATE')
 or has_any_column_privilege(r,'private.telegram_reauthentication_proofs','INSERT')
 or has_column_privilege(r,'private.telegram_reauthentication_proofs','revoked_at','UPDATE')
 or has_column_privilege(r,'private.telegram_reauthentication_proofs','operation_digest','UPDATE')
 or has_table_privilege(r,'private.telegram_reauthentication_proofs','DELETE,TRUNCATE')
 or has_any_column_privilege(r,'private.telegram_account_links','UPDATE')
 or has_column_privilege(r,'private.telegram_account_links','telegram_user_id','SELECT')
 or has_column_privilege(r,'private.telegram_notification_preferences','user_id','UPDATE')
 then raise exception 'Foundation account mutation boundary exceeded';end if;
 foreach sig in array array['telegram_foundation_participant(uuid,text)','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_with_proof(uuid,uuid,text)','telegram_preferences_via_foundation_with_proof(uuid,uuid,text,boolean,text)'] loop
  if not has_function_privilege(r,'private.'||sig,'EXECUTE') then raise exception 'Foundation account owner function grant ineffective';end if;
 end loop;
 if has_function_privilege(r,'private.telegram_foundation_claim_identity()','EXECUTE')
 or has_function_privilege(r,'private.communication_lock_participant_session(uuid,text)','EXECUTE')
 or has_function_privilege(r,'private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','EXECUTE')
 then raise exception 'Unexpected legacy or raw Foundation execution';end if;
end;
$guard$;
-- Owner has no login or membership. Closed definer wrappers and restricted
-- behavioral acceptance are required; never expose the invoker helpers.
-- The legacy acceptance gate remains unchanged until equivalence is proven.
