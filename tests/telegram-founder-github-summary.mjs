import assert from 'node:assert/strict';
import {createFounderGithubSummary} from '../server/proposals/telegram-founder-github-summary.mjs';
const branch='develop/build-006-authentication',revision='a'.repeat(40),token='synthetic_token_not_a_real_secret';
const names=['Authentication verification','Exact layout acceptance','Isolated Supabase runtime smoke'];
const runs=names.map((name,i)=>({name,head_sha:revision,head_branch:branch,event:'push',run_number:i+1,run_attempt:1,status:'completed',conclusion:'success'}));
const make=({rows=runs,head=revision,secondHead=head,total=rows.length,enabled=true,redirected=false}={})=>{
 let calls=0,heads=0;
 const fetchImpl=async(url,options)=>{
  calls++;assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer '+token);
  assert.ok(url.startsWith('https://api.github.com/repos/pkaateam/PkaaJobs/'));
  const isHead=url.includes('/branches/');
  if(isHead)assert.equal(url.split('/branches/')[1],encodeURIComponent(branch));
  else assert.ok(url.includes('head_sha='+revision+'&event=push'));
  const data=isHead?{name:branch,commit:{sha:++heads===1?head:secondHead}}:{total_count:total,workflow_runs:rows};
  return {ok:true,redirected,text:async()=>JSON.stringify(data)};
 };
 return {read:createFounderGithubSummary({enabled,token,fetchImpl}),calls:()=>calls};
};
const query={intent:'development'};
let fixture=make();assert.deepEqual(await fixture.read(query),{status:'verified',revision,passed:3,failed:0,pending:0});assert.equal(fixture.calls(),3);
fixture=make({enabled:false});assert.deepEqual(await fixture.read(query),{status:'unavailable'});assert.equal(fixture.calls(),0);
fixture=make();assert.deepEqual(await fixture.read({intent:'deploy'}),{status:'unavailable'});assert.equal(fixture.calls(),0);
fixture=make({rows:[runs[0],{...runs[1],conclusion:'failure'}]});assert.deepEqual(await fixture.read(query),{status:'pending',revision,passed:1,failed:1,pending:1});
fixture=make({rows:[...runs,{...runs[0],run_attempt:2,conclusion:'cancelled'}]});assert.deepEqual(await fixture.read(query),{status:'pending',revision,passed:2,failed:0,pending:1});
for(const settings of [{secondHead:'b'.repeat(40)},{rows:[{...runs[0],head_sha:'b'.repeat(40)}]},{total:101},{redirected:true},{rows:[...runs,runs[0]]}]){
 assert.deepEqual(await make(settings).read(query),{status:'unavailable'});
}
console.log('Founder GitHub summary synthetic acceptance passed');
