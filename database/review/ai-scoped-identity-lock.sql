-- AI-R02-D-F03 review-only. Never apply to hosted production.
-- Requires a separately approved owner already authorized to lock managed
-- Auth rows and execute the existing account/role gates. No new Auth grants.
begin;
create function private.lock_ai_administrator_identity()
 returns boolean language plpgsql volatile security definer
 set search_path = ''
 as $$
 declare actor uuid; session_text text; session_id uuid;
 begin
  if session_user <> 'pkaa_ai_runtime' then return false; end if;
  actor:=auth.uid();
  session_text:=auth.jwt()->>'session_id';
  if actor is null or session_text is null
    or (auth.jwt()->>'role') is distinct from 'authenticated'
    or (auth.jwt()->>'is_anonymous') is distinct from 'false'
    or session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then return false; end if;
  session_id:=session_text::uuid;
  perform u.id from auth.users u where u.id=actor for update;
  if not found then return false; end if;
  perform s.id from auth.sessions s where s.id=session_id and s.user_id=actor for share;
  if not found then return false; end if;
  return private.account_access_allowed() is true and private.is_admin() is true;
 end;
 $$;
revoke all on function private.lock_ai_administrator_identity() from public,anon,authenticated,service_role;
grant execute on function private.lock_ai_administrator_identity() to pkaa_ai_runtime;
commit;
