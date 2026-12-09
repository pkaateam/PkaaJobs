// Disposable owner-level SQL acceptance using provider-verified fixture claims.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function telegramAccountAcceptanceSql({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);
 const claims=c=>"'"+JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false}).replaceAll("'","''")+"'";
 const actor=c=> "perform set_config('request.jwt.claims',"+claims(c)+",true); perform set_config('request.jwt.claim.sub','"+c.sub+"',true);";
 const session=c=>"'"+c.session_id+"'::uuid";
 const event=randomUUID();
 return `do $telegram_test$
 declare stamp bigint:=floor(extract(epoch from clock_timestamp()))::bigint;
 begin
 ${actor(candidate)}
 if private.telegram_link_account(${session(candidate)},'candidate',101,repeat('a',64),stamp) is distinct from true then raise exception 'Candidate link failed';end if;
 if not exists(select 1 from private.telegram_notification_preferences where user_id='${candidate.sub}' and enabled=false) then raise exception 'Consent default failed';end if;
 ${actor(employer)}
 if private.telegram_link_account(${session(employer)},'employer',101,repeat('b',64),stamp) is distinct from false then raise exception 'Identity conflict admitted';end if;
 if private.telegram_link_account(${session(employer)},'employer',102,repeat('a',64),stamp) is distinct from false then raise exception 'Replay admitted';end if;
 if private.telegram_link_account(${session(employer)},'employer',102,repeat('c',64),stamp-301) is distinct from false then raise exception 'Expired signature admitted';end if;
 if private.telegram_link_account(${session(employer)},'employer',102,repeat('d',64),stamp) is distinct from true then raise exception 'Employer link failed';end if;
 ${actor(candidate)}
 begin
 perform private.telegram_unlink_account(${session(employer)},'candidate');
 raise exception 'Foreign session admitted';
 exception when insufficient_privilege then null;
 end;
 if private.telegram_set_notification_preferences(${session(candidate)},'candidate',true,'km') is distinct from true then raise exception 'Preference change failed';end if;
 insert into private.telegram_notification_queue(event_id,bot_role,user_id,kind) values('${event}','user','${candidate.sub}','recruitment_status');
 if private.telegram_unlink_account(${session(candidate)},'candidate') is distinct from true then raise exception 'Unlink failed';end if;
 if exists(select 1 from private.telegram_notification_queue where event_id='${event}') or exists(select 1 from private.telegram_notification_preferences where user_id='${candidate.sub}') then raise exception 'Unlink cleanup failed';end if;
 if private.telegram_link_account(${session(candidate)},'candidate',101,repeat('a',64),stamp) is distinct from false then raise exception 'Replay after unlink admitted';end if;
 end;
 $telegram_test$;`;
}
