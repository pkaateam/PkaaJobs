import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';

// Only use an empty, disposable loopback Auth project and its corresponding DB container.
export async function createPkaaSmartAuthFixture(statusPath, container) {
  assert.match(container, /^[a-f0-9]{12}$/);
  const {API_URL, ANON_KEY, SERVICE_ROLE_KEY} = JSON.parse(await readFile(statusPath, 'utf8'));
  assert.ok(['http://127.0.0.1:54321', 'http://localhost:54321'].includes(API_URL));
  const api = 'http://127.0.0.1:54321';
  const jwtRole = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).role;
  assert.equal(jwtRole(ANON_KEY), 'anon');
  assert.equal(jwtRole(SERVICE_ROLE_KEY), 'service_role');

  function sql(statement) {
    try {
      return execFileSync('docker', ['exec', '-i', container, 'psql', '-XqAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
        input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 15000,
      }).trim();
    } catch {
      throw Error('Disposable PkaaSmart database query failed');
    }
  }

  const tables = ['pk_drafts', 'saved_jobs', 'jobs', 'companies', 'profiles', 'user_roles'];
  assert.equal(sql("select current_database(),current_user,to_regclass('auth.users') is not null"), 'postgres|postgres|t');
  assert.equal(sql(`select ${tables.map(name => `to_regclass('public.${name}') is null`).join(',')}`), 't|t|t|t|t|t');
  assert.equal(sql('select count(*) from auth.users'), '0');

  const users = [];
  let schemaCreated = false;
  async function admin(path, method, body) {
    const result = await fetch(`${api}/auth/v1/admin/users${path}`, {
      method, headers: {apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    assert.ok(result.ok, `Synthetic Auth ${method} failed at ${result.status}`);
    return result;
  }

  async function cleanup() {
    let allDeleted = true;
    for (const user of users) {
      try { await admin(`/${user.id}`, 'DELETE'); }
      catch { allDeleted = false; }
    }
    if (schemaCreated) sql(`drop table ${tables.map(name => `public.${name}`).join(',')}; notify pgrst, 'reload schema';`);
    assert.ok(allDeleted, 'Synthetic account deletion failed');
    assert.equal(sql('select count(*) from auth.users'), '0');
    assert.equal(sql('select count(*) from auth.sessions'), '0');
  }

  try {
    for (const role of ['candidate', 'employer']) {
      const email = `pkaasmart-${role}-${randomUUID()}@example.invalid`;
      const password = `${randomBytes(32).toString('hex')}aA1!`;
      const created = await (await admin('', 'POST', {email, password, email_confirm: true})).json();
      const id = created.id ?? created.user?.id;
      assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
      users.push({id, email, password, role});
    }
    const [candidate, employer] = users;
    const company = randomUUID(), vacancy = randomUUID();
    const companyName = 'PkaaSmart Acceptance Company';
    const vacancyName = 'PkaaSmart Published Engineer';
    const skills = 'JavaScript, PostgreSQL';
    const identity = "(current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid";
    sql(`begin;
      create table public.user_roles (user_id uuid references auth.users(id) on delete cascade, role text);
      create table public.profiles (id uuid primary key references auth.users(id) on delete cascade,
        full_name text, phone text, location text, bio text, avatar_url text, discipline text,
        experience text, education text, employment_history text, skills text, qualifications text, job_preferences text);
      create table public.companies (id uuid primary key, owner_id uuid references auth.users(id) on delete cascade,
        name text, verification_status text, logo_url text);
      create table public.jobs (id uuid primary key, title text, description text, location text, employment_type text,
        company_id uuid references public.companies on delete cascade, created_by uuid, expires_at timestamptz,
        status text, salary_min numeric, salary_max numeric, currency text, created_at timestamptz default now(),
        published_at timestamptz default now(), job_category text, industry text, discipline text, career_level text,
        experience text, work_mode text, qualification text, skills text);
      create table public.saved_jobs (user_id uuid references auth.users(id) on delete cascade, job_id uuid);
      create table public.pk_drafts (owner_id uuid references auth.users(id) on delete cascade, job_id uuid references public.jobs on delete cascade,
        cv text not null, message text not null, primary key(owner_id,job_id));
      alter table public.user_roles enable row level security;
      alter table public.profiles enable row level security;
      alter table public.saved_jobs enable row level security;
      alter table public.pk_drafts enable row level security;
      create policy own_roles on public.user_roles for select to authenticated using (user_id=${identity});
      create policy own_profile on public.profiles for select to authenticated using (id=${identity});
      create policy own_bookmarks on public.saved_jobs for select to authenticated using (user_id=${identity});
      create policy own_draft on public.pk_drafts for all to authenticated using (owner_id=${identity}) with check (owner_id=${identity});
      grant select on public.user_roles,public.profiles,public.saved_jobs,public.jobs,public.companies to authenticated;
      grant select,insert,update,delete on public.pk_drafts to authenticated;
      insert into public.user_roles values ('${candidate.id}','candidate'),('${employer.id}','employer');
      insert into public.profiles(id,full_name,skills) values ('${candidate.id}','Synthetic Candidate','${skills}'),('${employer.id}','Synthetic Employer','Logistics');
      insert into public.companies(id,owner_id,name,verification_status) values ('${company}','${employer.id}','${companyName}','verified');
      insert into public.jobs(id,title,location,employment_type,company_id,created_by,status,skills)
        values ('${vacancy}','${vacancyName}','Phnom Penh','Full-time','${company}','${employer.id}','approved','${skills}');
      notify pgrst, 'reload schema'; commit;`);
    schemaCreated = true;
    return {api, key: ANON_KEY, users, skills, vacancyName, cleanup, assertSignedOut() {
      assert.equal(sql('select count(*) from auth.sessions'), '0');
    }};
  } catch (error) {
    await cleanup();
    throw error;
  }
}
