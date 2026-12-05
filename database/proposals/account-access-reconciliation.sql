/*
-- Inactive, read-only reconciliation proposal. No automatic repair or Auth
-- mutation. Status is observational, not proof of ownership or revocation.
create function private.account_access_reconciliation_status(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $reconcile$
declare
 op private.account_access_operations%rowtype;
 gate private.account_access_state%rowtype;
 prov private.account_access_ban_provenance%rowtype;
 observed_until timestamptz;
 remaining bigint;
 account_exists boolean;
 state_code text;
begin
 if auth.uid() is null or not private.account_access_allowed() or not private.is_admin()
 then raise exception 'Administrator required' using errcode='42501';end if;
 if p_request is null then raise exception 'Invalid request' using errcode='22023';end if;
 select * into op from private.account_access_operations where request_id=p_request;
 if not found then return jsonb_build_object('status','not_found');end if;
 select * into gate from private.account_access_state where user_id=op.target_user_id;
 select * into prov from private.account_access_ban_provenance where target_user_id=op.target_user_id;
 select banned_until into observed_until from auth.users where id=op.target_user_id;
 account_exists:=found;
 select count(*) into remaining from auth.sessions where user_id=op.target_user_id;
 state_code:=case
  when not account_exists then 'account_missing'
  when op.phase='complete' then 'historical_complete'
  when gate.user_id is null then 'gate_missing'
  when prov.state='pending' then 'ban_reconciliation_required'
  when prov.state='release_pending' then 'release_reconciliation_required'
  when prov.state='confirmed' and observed_until is distinct from prov.observed_banned_until then 'provider_state_mismatch'
  when op.action='suspend' and op.phase='auth_banned' and remaining>0 then 'sessions_remaining'
  when op.action='restore' and op.phase='begin' and remaining>0 then 'sessions_remaining'
  else 'review_required' end;
 return jsonb_build_object('requestId',op.request_id,'action',op.action,'phase',op.phase,
 'status',state_code,'gateClosed',gate.suspended,'revision',gate.revision,
 'provenanceState',prov.state,'providerBanActive',coalesce(observed_until>statement_timestamp(),false),
 'remainingSessions',remaining,'observedAt',statement_timestamp());
end $reconcile$;
revoke all on function private.account_access_reconciliation_status(uuid) from public,anon,authenticated,service_role;
-- Deliberately excludes target details, reason, actor, session IDs and tokens.
-- Completed journal entries are historical, not a current account guarantee.
*/
