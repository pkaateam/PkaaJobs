import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeC20,validateStatus,branch} from './int-r03-c20-runtime-guard.mjs';
const sha='a'.repeat(40),container='b'.repeat(12),env={GITHUB_ACTIONS:'true',GITHUB_REF:branch,PK_C20_RUNTIME_OPT_IN:'isolated-recruitment-recovery-only',PK_AI_AUTH_OPT_IN:'disposable-ai-auth-only',GITHUB_SHA:sha,PK_LOCAL_DB_MARKER:'00000000-0000-4000-8000-000000000001'};
const key=role=>'x.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.x';
const status={API_URL:'http://127.0.0.1:54321',DB_URL:'postgresql://postgres:fixture@127.0.0.1:54322/postgres',ANON_KEY:key('anon'),SERVICE_ROLE_KEY:key('service_role')};
test('exact runtime authorization rejects wrong branch, SHA, opt-in, marker, remote Docker and cloud credentials',()=>{
 authorizeC20(env,sha,container);
 for(const change of [{GITHUB_ACTIONS:'false'},{GITHUB_REF:'refs/heads/main'},{GITHUB_SHA:'c'.repeat(40)},{PK_C20_RUNTIME_OPT_IN:''},{PK_AI_AUTH_OPT_IN:''},{PK_LOCAL_DB_MARKER:'invalid'},{DOCKER_HOST:'tcp://other:2375'},{DOCKER_CONTEXT:'remote'},{SUPABASE_ACCESS_TOKEN:'fixture'},{SUPABASE_DB_PASSWORD:'fixture'}])assert.throws(()=>authorizeC20({...env,...change},sha,container));
 assert.throws(()=>authorizeC20(env,sha,''));
});
test('status accepts only exact loopback endpoints and distinct expected JWT roles',()=>{
 validateStatus(status);
 for(const change of [{API_URL:'https://example.invalid'},{API_URL:'http://127.0.0.1:54321/auth'},{DB_URL:'postgresql://postgres:fixture@example.invalid:54322/postgres'},{DB_URL:'postgresql://postgres:fixture@127.0.0.1:54322/other'},{SERVICE_ROLE_KEY:key('anon')}])assert.throws(()=>validateStatus({...status,...change}));
});
