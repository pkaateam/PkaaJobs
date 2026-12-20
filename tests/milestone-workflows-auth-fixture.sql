create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$
 select jsonb_build_object('session_id', current_setting('fixture.session',true))
$$;
