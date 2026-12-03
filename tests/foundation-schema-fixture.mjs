// SQL-only fixture for CI's dedicated PostgreSQL 17 database.
// The Auth and Storage schemas below are deliberately minimal substitutes,
// not real Supabase services. No production data, credentials or network.
process.stdout.write(String.raw`
\set ON_ERROR_STOP on
do $guard$ begin
 if current_database()<>'pkaa_foundation_fixture' or current_user<>'postgres'
 or to_regnamespace('auth') is not null or to_regnamespace('storage') is not null
 or to_regclass('public.profiles') is not null then
 raise exception 'Refusing nonfresh schema fixture';end if;
end $guard$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
create schema extensions;
create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}'::jsonb,is_anonymous boolean default false);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
create table storage.buckets(id text primary key,name text not null,public boolean not null,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now(),owner uuid,owner_id text,unique(bucket_id,name));
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:greatest(cardinality(string_to_array($1,'/'))-1,0)] $$;
create function storage.filename(text) returns text language sql immutable as $$ select (string_to_array($1,'/'))[cardinality(string_to_array($1,'/'))] $$;
create function storage.extension(text) returns text language sql immutable as $$ select reverse(split_part(reverse($1),'.',1)) $$;
grant usage on schema auth,storage to anon,authenticated;
grant select on storage.objects to anon;
grant select,insert,update,delete on storage.objects to authenticated;
`);
