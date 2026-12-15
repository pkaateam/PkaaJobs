// DEV-122-D14: exercise the real disposable helpers without starting a process.
// Reaching a mocked process boundary proves only fixture admission, not runtime
// consent, database authorization or release acceptance. Full isolated CI remains required.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {connectOwner} from './protected-provider-lifecycle-runtime.mjs';
import {verifyCandidateAlertLifecycleRaces} from './candidate-alert-lifecycle-races.mjs';

const d14='refs/heads/review/pk-jobs-dev-122-d14';
const dev118='refs/heads/review/pk-jobs-dev-118-runtime';
const build006='refs/heads/develop/build-006-authentication';
const marker='10000000-0000-4000-8000-000000000001';
const differentMarker='10000000-0000-4000-8000-000000000002';
const actor='10000000-0000-4000-8000-000000000003';
const session='10000000-0000-4000-8000-000000000004';
const rowId='10000000-0000-4000-8000-000000000005';
const container='0123456789ab';
// Unverified synthetic text for the lifecycle helper's local claim-shape guard.
// It is never sent to a provider, database or browser.
const token='fixture.'+Buffer.from(JSON.stringify({
 sub:actor,session_id:session,role:'authenticated',is_anonymous:false
})).toString('base64url')+'.fixture';
const processBoundary=Error('Synthetic process boundary reached');
let processCalls=[],networkCalls=0,mutationCalls=0;
const environmentKeys=['GITHUB_ACTIONS','GITHUB_REF','PK_LOCAL_DB_MARKER'];
const savedEnvironment=environmentKeys.map(key=>[key,process.env[key]]);
const savedSpawn=childProcess.spawn,savedExecFileSync=childProcess.execFileSync;
const hadFetch=Object.hasOwn(globalThis,'fetch'),savedFetch=globalThis.fetch;

function setEnvironment(key,value){
 if(value===undefined)delete process.env[key];else process.env[key]=value;
}
function defaults(){
 return {ref:d14,ci:'true',marker,processMarker:marker,container,
  dbOptIn:'reviewed-local-schema-only',provisionOptIn:'fresh-synthetic-accounts-only'};
}
const helpers=[
 {name:'owner checkout',refs:[dev118,d14],otherRef:build006,method:'spawn',
  invoke:input=>connectOwner(input.container,input.marker),
  denied:[
   ['marker mismatch',{processMarker:differentMarker}],
   ['missing process marker',{processMarker:undefined}],
   ['invalid matching marker',{marker:'not-a-uuid',processMarker:'not-a-uuid'}]
  ]},
 {name:'candidate lifecycle',refs:[build006,d14],otherRef:dev118,method:'execFileSync',
  invoke:input=>verifyCandidateAlertLifecycleRaces({
   env:{PK_LOCAL_DB_OPT_IN:input.dbOptIn,PK_LOCAL_PROVISION_OPT_IN:input.provisionOptIn,PK_LOCAL_DB_MARKER:input.marker},
   container:input.container,guard:'IF false THEN RAISE EXCEPTION \'Synthetic guard\'; END IF;',
   identity:{id:actor,token},rowId,
   mutateB:()=>{mutationCalls++;throw Error('Unexpected fixture mutation');}
  }),
  denied:[
   ['missing marker',{marker:undefined}],
   ['invalid marker',{marker:'not-a-uuid'}],
   ['missing database opt-in',{dbOptIn:undefined}],
   ['incorrect database opt-in',{dbOptIn:'unreviewed'}],
   ['missing provisioning opt-in',{provisionOptIn:undefined}],
   ['incorrect provisioning opt-in',{provisionOptIn:'existing-accounts'}]
  ]}
];
const deniedRefs=[
 ['main','refs/heads/main'],
 ['pull request merge','refs/pull/5/merge'],
 ['pull request head','refs/pull/5/head'],
 ['tag','refs/tags/review/pk-jobs-dev-122-d14'],
 ['unrelated development','refs/heads/develop/unrelated'],
 ['unrelated review','refs/heads/review/unrelated'],
 ['prefixed branch','refs/heads/prefix-review/pk-jobs-dev-122-d14'],
 ['suffixed branch',d14+'-extra'],
 ['nested branch',d14+'/child'],
 ['similar branch number',d14+'0'],
 ['bare branch','review/pk-jobs-dev-122-d14'],
 ['trailing whitespace',d14+' '],
 ['empty ref',''],
 ['missing ref',undefined]
];
const sharedDenials=[
 ['CI disabled',{ci:'false'}],
 ['CI missing',{ci:undefined}],
 ['CI not exact true',{ci:'TRUE'}],
 ['missing container',{container:undefined}],
 ['short container',{container:'0123456789a'}],
 ['uppercase container',{container:'0123456789AB'}],
 ['container shell metacharacter',{container:container+';true'}]
];

async function check(helper,label,patch,allowed){
 const input={...defaults(),...patch};
 processCalls=[];networkCalls=0;mutationCalls=0;
 setEnvironment('GITHUB_ACTIONS',input.ci);
 setEnvironment('GITHUB_REF',input.ref);
 setEnvironment('PK_LOCAL_DB_MARKER',input.processMarker);
 let error;
 try{await helper.invoke(input);}catch(caught){error=caught;}
 const scope=helper.name+': '+label;
 assert.ok(error,scope+' must stop before real fixture work');
 assert.equal(networkCalls,0,scope+' attempted network access');
 assert.equal(mutationCalls,0,scope+' attempted a fixture mutation');
 assert.equal(processCalls.length,allowed?1:0,scope+' process admission mismatch');
 if(allowed){
  assert.equal(processCalls[0].method,helper.method,scope+' unexpected process API');
  assert.equal(processCalls[0].command,'docker',scope+' unexpected executable');
  assert.deepEqual(processCalls[0].args.slice(0,3),['exec','-i',container],scope+' unexpected container target');
 }else{
  assert.equal(error.code,'ERR_ASSERTION',scope+' must reject at a fixture guard');
 }
}

const failures=[];
let checks=0;
async function run(helper,label,patch,allowed=false){
 checks++;
 try{await check(helper,label,patch,allowed);}
 catch(error){failures.push(Error(helper.name+': '+label+' — '+error.message));}
}
try{
 // syncBuiltinESMExports updates the helpers' already-imported named bindings.
 childProcess.spawn=(command,args)=>{
  processCalls.push({method:'spawn',command,args});throw processBoundary;
 };
 childProcess.execFileSync=(command,args)=>{
  processCalls.push({method:'execFileSync',command,args});throw processBoundary;
 };
 globalThis.fetch=()=>{networkCalls++;throw Error('Network is forbidden in fixture guard regression');};
 syncBuiltinESMExports();
 // Sequential execution is required because the real helpers read process.env.
 for(const helper of helpers){
  for(const ref of helper.refs)await run(helper,'allow '+ref,{ref},true);
  for(const [label,ref] of deniedRefs)await run(helper,'deny '+label,{ref});
  await run(helper,'deny other helper historical ref',{ref:helper.otherRef});
  for(const [label,patch] of [...sharedDenials,...helper.denied])await run(helper,label,patch);
 }
}finally{
 childProcess.spawn=savedSpawn;
 childProcess.execFileSync=savedExecFileSync;
 syncBuiltinESMExports();
 if(hadFetch)globalThis.fetch=savedFetch;else delete globalThis.fetch;
 for(const [key,value] of savedEnvironment)setEnvironment(key,value);
}
if(failures.length)throw new AggregateError(failures,'Disposable fixture guard regression: '+failures.length+' of '+checks+' checks failed');
console.log('PASS '+checks+' disposable fixture guard checks: exact D14 and original refs admitted, other refs and invalid fixture context denied before process access; no Docker or network used');
