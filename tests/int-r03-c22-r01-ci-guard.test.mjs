import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {authorizeCI,branch,optIn} from './int-r03-c22-r01-ci-guard.mjs';
import {buildHostedNative} from './int-r03-c22-r01-ci-native.mjs';
import {buildC20Native} from './int-r03-c20-native-auth-tracker.mjs';
const sha='a'.repeat(40);
const env={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_REF:branch,GITHUB_EVENT_NAME:'push',GITHUB_WORKFLOW:'INT-R03-C22-R01 public isolated acceptance',PK_C22_CI_OPT_IN:optIn,GITHUB_SHA:sha};
const event={repository:{full_name:'pkaateam/PkaaJobs',private:false},ref:branch,after:sha,deleted:false};
test('only exact approved public hosted runner event is accepted',()=>{
 authorizeCI(env,sha,event);
 for(const patch of [{RUNNER_ENVIRONMENT:'self-hosted'},{GITHUB_ACTIONS:''},{GITHUB_SHA:'b'.repeat(40)},{GITHUB_REF:'refs/heads/main'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REPOSITORY:'pkaateam/FounderBot'},{PK_C22_CI_OPT_IN:''},{SUPABASE_ACCESS_TOKEN:'x'},{DOCKER_HOST:'tcp://elsewhere'},{PK_C22_LOCAL_OPT_IN:'x'},{PGHOST:'example.invalid'},{HTTPS_PROXY:'https://example.invalid'}]) assert.throws(()=>authorizeCI({...env,...patch},sha,event));
 for(const patch of [{repository:{...event.repository,private:true}},{after:'b'.repeat(40)},{deleted:true},{ref:'refs/heads/main'}])assert.throws(()=>authorizeCI(env,sha,{...event,...patch}));
});
test('native scenario and teardown match existing accepted derivative except separate authorization',()=>{
 const source=readFileSync(new URL('./ai-candidate-native-browser.mjs',import.meta.url),'utf8'),original=buildC20Native(source),hosted=buildHostedNative(source),a=original.indexOf("assert.equal(process.env.GITHUB_ACTIONS,'true');"),b=original.indexOf("const read=p=>",a),c=hosted.indexOf("const read=p=>",a);
 assert.equal(hosted.slice(0,a),original.slice(0,a));assert.equal(hosted.slice(c),original.slice(b));assert.match(hosted.slice(a,c),/authorizeRuntime/);
});
