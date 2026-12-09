-- REVIEW ONLY. Requires review of all role writers and migration ordering.
-- Serialize role changes with communication_lock_actor and dispute identity lookup.
create function private.dispute_lock_role_mutation()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare old_actor uuid; new_actor uuid;
begin
 if TG_OP <> 'INSERT' then old_actor:=OLD.user_id; end if;
 if TG_OP <> 'DELETE' then new_actor:=NEW.user_id; end if;
 perform 1 from auth.users u where u.id in (old_actor,new_actor) order by u.id for update;
 if TG_OP='DELETE' then return OLD; end if;
 return NEW;
end;
$function$;
revoke all on function private.dispute_lock_role_mutation() from public,anon,authenticated,service_role,pkaa_dispute_intake,pkaa_communication_participant,pkaa_communication_moderator;
create trigger dispute_shared_role_mutation_lock before insert or update or delete on public.user_roles
for each row execute function private.dispute_lock_role_mutation();
-- TRUNCATE is not covered by row triggers; privileged maintenance must be isolated.
-- Row-first DELETE/UPDATE can deadlock against account-first readers: PostgreSQL
-- aborts one transaction. Do not retry automatically or weaken authorization.
