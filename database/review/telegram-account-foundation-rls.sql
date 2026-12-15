-- REVIEW ONLY: alternative account owner and application-table RLS.
-- Requires persistence, reauthentication proofs and Foundation identity
-- predicates. Install instead of (never alongside) telegram-account-capability.
-- No managed Auth ACL changes, legacy mutation grants or callable wrappers.
do $preflight$
begin
 if to_regrole('pkaa_tg_account_owner') is not null then raise exception 'Account capability already installed';end if;
 if to_regprocedure('private.telegram_foundation_owns_actor(uuid)') is null or to_regprocedure('private.telegram_foundation_owns_session(uuid,uuid)') is null then raise exception 'Foundation identity prerequisite unavailable';end if;
end;
$preflight$;
create role pkaa_tg_account_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_account_owner;
grant execute on function private.telegram_foundation_owns_actor(uuid),private.telegram_foundation_owns_session(uuid,uuid) to pkaa_tg_account_owner;
grant select(proof_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at),update(consumed_at)
 on private.telegram_reauthentication_proofs to pkaa_tg_account_owner;
create policy tg_bridge_proof_read on private.telegram_reauthentication_proofs for select to pkaa_tg_account_owner
 using(private.telegram_foundation_owns_session(user_id,session_id));
create policy tg_bridge_proof_consume on private.telegram_reauthentication_proofs for update to pkaa_tg_account_owner
 using(private.telegram_foundation_owns_session(user_id,session_id) and consumed_at is null and revoked_at is null)
 with check(private.telegram_foundation_owns_session(user_id,session_id) and consumed_at is not null and revoked_at is null);
grant select(user_id),insert(user_id,telegram_user_id),delete on private.telegram_account_links to pkaa_tg_account_owner;
create policy tg_bridge_link_read on private.telegram_account_links for select to pkaa_tg_account_owner using(private.telegram_foundation_owns_actor(user_id));
create policy tg_bridge_link_insert on private.telegram_account_links for insert to pkaa_tg_account_owner with check(private.telegram_foundation_owns_actor(user_id));
create policy tg_bridge_link_delete on private.telegram_account_links for delete to pkaa_tg_account_owner using(private.telegram_foundation_owns_actor(user_id));
grant select(user_id,enabled,locale),insert(user_id,enabled,locale),update(enabled,locale)
 on private.telegram_notification_preferences to pkaa_tg_account_owner;
create policy tg_bridge_preferences_read on private.telegram_notification_preferences for select to pkaa_tg_account_owner using(private.telegram_foundation_owns_actor(user_id));
create policy tg_bridge_preferences_insert on private.telegram_notification_preferences for insert to pkaa_tg_account_owner with check(private.telegram_foundation_owns_actor(user_id) and enabled=false and locale='en');
create policy tg_bridge_preferences_update on private.telegram_notification_preferences for update to pkaa_tg_account_owner using(private.telegram_foundation_owns_actor(user_id)) with check(private.telegram_foundation_owns_actor(user_id));
-- Replay storage has no actor column. Do not grant replay access until a
-- reviewed live-participant-bound insertion helper is installed and tested.
-- No SELECT on replay keys, no legacy consumer or mutation EXECUTE.
revoke pkaa_tg_account_owner from current_user;
do $guard$
declare r text:='pkaa_tg_account_owner'; t text;
begin
 if has_schema_privilege(r,'auth','USAGE') or has_schema_privilege(r,'private','CREATE')
 or has_any_column_privilege(r,'auth.sessions','SELECT,INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(r,'auth.users','SELECT,INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(r,'public.user_roles','SELECT,INSERT,UPDATE,REFERENCES')
 or has_table_privilege(r,'auth.sessions','DELETE,TRUNCATE')
 or has_table_privilege(r,'auth.users','DELETE,TRUNCATE')
 or has_table_privilege(r,'public.user_roles','DELETE,TRUNCATE')
 or pg_has_role(r,'authenticated','MEMBER') or pg_has_role(r,'service_role','MEMBER')
 or has_function_privilege(r,'private.telegram_foundation_claim_identity()','EXECUTE')
 or has_any_column_privilege(r,'private.telegram_identity_replays','SELECT,INSERT,UPDATE')
 or has_table_privilege(r,'private.telegram_identity_replays','DELETE,TRUNCATE')
 then raise exception 'Unsafe Foundation account RLS capability';end if;
 if not has_function_privilege(r,'private.telegram_foundation_owns_actor(uuid)','EXECUTE')
 or not has_function_privilege(r,'private.telegram_foundation_owns_session(uuid,uuid)','EXECUTE')
 then raise exception 'Foundation RLS identity grant ineffective';end if;
 foreach t in array array['telegram_reauthentication_proofs','telegram_account_links','telegram_notification_preferences','telegram_identity_replays'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Foundation account forced RLS prerequisite missing';end if;
 end loop;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not rolcanlogin and not rolinherit and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication) then raise exception 'Unsafe account owner attributes';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,r,'SET') then raise exception 'Foundation account installer SET path retained';end if;
end;
$guard$;
-- Claim predicates alone do not establish live authorization. This owner
-- must never be granted to a runtime caller. Future closed wrappers must
-- verify the live participant before each mutation, after blocking locks,
-- and bind exact operation proofs. Existing acceptance gate stays intact.
-- Review: replay insertion, consent timing, FK cascade and cross-account
-- policy acceptance are mandatory before considering activation.
