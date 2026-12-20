// Local synthetic identity lifecycle. Injected adapter, not a deployed provider.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {acceptanceOrigin} from './acceptance-origin.mjs';
const kinds=['admin','candidate','employer','storage-owner','storage-other'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function withLocalFixtures({env,adapter,work,browserWork}){
 const origin=acceptanceOrigin(env);
 assert.equal(origin.origin,'http://127.0.0.1:54321','Provisioning is local only');
 assert.equal(env.PK_LOCAL_PROVISION_OPT_IN,'fresh-synthetic-accounts-only','Explicit provisioning opt-in required');
 for(const method of ['assertIsolated','createUser','assignRole','signIn','getUser','readRoles','signOut','deleteUser'])assert.equal(typeof adapter?.[method],'function','Missing local adapter: '+method);
 assert.equal(typeof work,'function');
 if(browserWork!==undefined){assert.equal(typeof browserWork,'function');assert.equal(env.PK_LOCAL_BROWSER_OPT_IN,'real-disposable-browser-only');}
 await adapter.assertIsolated(origin.origin);
 const created=[],seen=new Set(),fixtures={},browserCredentials=new Map();
 let cloudDeletionCredentials=null;
 let failed=false,cleanupFailed=false,uncertainCreate=false;
 let stage='initial',fixtureKind='none';
 // Only constant stage names and fixture kinds are logged; never errors, tokens, IDs or emails.
 const diagnostic=(event)=>console.error('Local fixture '+event+' kind='+fixtureKind+' stage='+stage);
 try{
  const run=randomUUID();
  for(const kind of kinds){
   fixtureKind=kind;stage='create';
   const role=kind.startsWith('storage-')?'candidate':kind;
   const email=(kind.startsWith('storage-')?'pkaajobs-storage-test-':'pkaajobs-admin-test-')+kind+'-'+run+'@example.invalid';
   const password=randomBytes(32).toString('base64url')+'Aa1!';
   uncertainCreate=true;
   const user=await adapter.createUser({email,password,email_confirm:true});
   assert.ok(uuid.test(user?.id||'')&&user.email===email&&!seen.has(user.id),'Unexpected creation response');
   const entry={id:user.id,email};created.push(entry);seen.add(user.id);uncertainCreate=false;
   stage='assign-role';await adapter.assignRole(user.id,role,email);
   // Browser logout can revoke other sessions. Run it before issuing the API fixture token.
   let browserFailed=false;
   if(browserWork&&!kind.startsWith('storage-')){
    const identity={id:user.id,email,password,role};
    stage='browser';try{await browserWork(identity);}catch{browserFailed=true;diagnostic('failed');}
    finally{delete identity.password;}
   }
   // Even after a browser failure, attempt to obtain a session for global cleanup.
   stage='sign-in';const session=await adapter.signIn({email,password});
   assert.ok(typeof session?.access_token==='string'&&session.access_token.length>0);
   entry.token=session.access_token;
   if(browserFailed){stage='browser';throw Error('Synthetic browser acceptance failed');}
   stage='verify-identity';
   const verified=await adapter.getUser(entry.token);
   assert.ok(verified?.id===user.id&&verified.email===email&&verified.is_anonymous===false);
   stage='read-roles';const actual=await adapter.readRoles(user.id,entry.token);
   assert.ok(Array.isArray(actual)&&actual.length===1&&actual[0]===role);
   fixtures[kind]={id:user.id,token:entry.token};
   if(browserWork&&['candidate','employer','storage-owner','storage-other'].includes(kind))browserCredentials.set(kind,{email,password});
  }
  // Only the designated disposable storage-owner identity can be logged out
  // early by integrated communication acceptance. Confirmed logout consumes
  // its cleanup token; account deletion remains mandatory.
  const revokeFounderSession=async()=>{
   assert.equal(process.env.GITHUB_REF,'refs/heads/develop/adm-r01-control-center');
   const fixture=fixtures.admin;
   const entry=created.find(x=>x.id===fixture?.id&&x.token===fixture?.token);
   assert.ok(entry&&entry.email.startsWith('pkaajobs-admin-test-admin-'));
   await adapter.signOut(entry.token);
   delete entry.token;delete fixture.token;
  };
  const revokeStorageOwnerSession=async()=>{
   const fixture=fixtures['storage-owner'];
   const entry=created.find(x=>x.id===fixture?.id&&x.token===fixture?.token);
   assert.ok(entry&&entry.email.startsWith('pkaajobs-storage-test-storage-owner-'),'Unexpected revocation fixture');
   await adapter.signOut(entry.token);
   delete entry.token;
  };
  // A second real browser login may globally revoke the existing API session.
  // Rotate that exact fixture's API session before/after the browser; never
  // hand out passwords in the fixture map or touch unrelated accounts.
  const runBrowserForKind=async(kind,runBrowser)=>{
   assert.ok(browserWork&&['candidate','employer','storage-owner','storage-other'].includes(kind)&&typeof runBrowser==='function');
   const fixture=fixtures[kind],credentials=browserCredentials.get(kind);
   const entry=created.find(x=>x.id===fixture?.id&&x.token===fixture?.token);
   assert.ok(entry&&credentials&&entry.email===credentials.email);
   browserCredentials.delete(kind); // one replay per participant
   if(kind==='storage-other')cloudDeletionCredentials=credentials;
   await adapter.signOut(entry.token);delete entry.token;delete fixture.token;
   const role=kind.startsWith('storage-')?'candidate':kind;
   const identity={id:entry.id,email:entry.email,password:credentials.password,role};
   try{await runBrowser(identity);}
   finally{
    delete identity.password;
    const session=await adapter.signIn(credentials);
    assert.ok(typeof session?.access_token==='string'&&session.access_token.length>0);
    entry.token=session.access_token;
    const verified=await adapter.getUser(entry.token);
    assert.ok(verified?.id===entry.id&&verified.email===entry.email&&verified.is_anonymous===false);
    const roles=await adapter.readRoles(entry.id,entry.token);
    assert.deepEqual(roles,[role]);fixture.token=entry.token;
   }
  };
  // Preserve the native communication participant allowlist. The additional
  // candidate can only be replayed through the dedicated alert fixture entry.
  const runParticipantBrowser=async(kind,runBrowser)=>{
   assert.ok(['candidate','employer','storage-owner'].includes(kind));
   return runBrowserForKind(kind,runBrowser);
  };
  const runCloudAlertBrowser=async runBrowser=>runBrowserForKind('storage-other',runBrowser);
  // Fixed synthetic cloud-alert identity, never a generic account revoker.
  const revokeCloudAlertSession=async()=>{
   const fixture=fixtures['storage-other'];
   const entry=created.find(x=>x.id===fixture?.id&&x.token===fixture?.token);
   assert.ok(entry&&typeof entry.token==='string'&&entry.email.startsWith('pkaajobs-storage-test-storage-other-'),'Unexpected cloud alert revocation fixture');
   await adapter.signOut(entry.token);
   delete entry.token;delete fixture.token;
  };
  // One fresh session after the dedicated synthetic database deletion race.
  // The callback is fixture-only, must confirm committed deletion and stale-token
  // denial; never resurrect a provider session or expose its password.
  const rotateCloudAlertAfterDeletion=async verifyDeletion=>{
   const fixture=fixtures['storage-other'],credentials=cloudDeletionCredentials;
   const entry=created.find(x=>x.id===fixture?.id&&x.token===fixture?.token);
   assert.ok(entry&&credentials&&entry.email===credentials.email&&typeof entry.token==='string'&&typeof verifyDeletion==='function');
   cloudDeletionCredentials=null;
   await verifyDeletion();
   delete entry.token;delete fixture.token;
   const session=await adapter.signIn(credentials);
   assert.ok(typeof session?.access_token==='string'&&session.access_token.length>0);
   entry.token=session.access_token;
   const verified=await adapter.getUser(entry.token);
   assert.ok(verified?.id===entry.id&&verified.email===entry.email&&verified.is_anonymous===false);
   assert.deepEqual(await adapter.readRoles(entry.id,entry.token),['candidate']);
   fixture.token=entry.token;
  };
  fixtureKind='all';stage='integrated-work';await work(fixtures,{revokeStorageOwnerSession,runParticipantBrowser,runCloudAlertBrowser,revokeCloudAlertSession,rotateCloudAlertAfterDeletion,revokeFounderSession});
 }catch{failed=true;diagnostic('failed');}
 finally{
  for(const entry of created.reverse()){
   fixtureKind='cleanup';stage='sign-out';
   if(entry.token)try{await adapter.signOut(entry.token);}catch{cleanupFailed=true;diagnostic('failed');}
   stage='delete';try{await adapter.deleteUser(entry.id,entry.email);}catch{cleanupFailed=true;diagnostic('failed');}
   delete entry.token;
  }
  browserCredentials.clear();cloudDeletionCredentials=null;
  for(const kind of kinds)delete fixtures[kind];
 }
 if(cleanupFailed||uncertainCreate)throw Error('Local fixture cleanup unconfirmed; inspect isolated stack only');
 if(failed)throw Error('Local synthetic acceptance failed; credentials omitted');
}
async function selfTest(){
 const env={PK_TEST_TARGET_MODE:'local',PK_LOCAL_TEST_OPT_IN:'isolated-loopback-synthetic-only',PK_TEST_SUPABASE_URL:'http://127.0.0.1:54321',PK_LOCAL_PROVISION_OPT_IN:'fresh-synthetic-accounts-only'};
 const users=new Map(),tokens=new Map();let calls=0,badRole=false,badDelete=false,failCreate=false,workCount=0;
 const adapter={
  assertIsolated:async origin=>{calls++;assert.equal(origin,env.PK_TEST_SUPABASE_URL);},
  createUser:async ({email,password,email_confirm})=>{if(failCreate)throw Error('uncertain');assert.ok(email.endsWith('@example.invalid')&&password.length>32&&email_confirm);const u={id:randomUUID(),email,is_anonymous:false};users.set(u.id,u);return u;},
  assignRole:async(id,role)=>{users.get(id).role=role;},
  signIn:async({email})=>{const u=[...users.values()].find(x=>x.email===email);const token=randomUUID();tokens.set(token,u.id);return {access_token:token};},
  getUser:async token=>users.get(tokens.get(token)),
  readRoles:async id=>badRole?['moderator']:[users.get(id).role],
  signOut:async token=>{tokens.delete(token);},
  deleteUser:async(id,email)=>{assert.equal(users.get(id).email,email);if(badDelete)throw Error('cleanup');users.delete(id);}
 };
 const work=async f=>{workCount++;assert.equal(Object.keys(f).length,5);assert.equal(new Set(Object.values(f).map(x=>x.id)).size,5);};
 await withLocalFixtures({env,adapter,work});assert.equal(workCount,1);assert.equal(users.size,0);assert.equal(tokens.size,0);
 await assert.rejects(withLocalFixtures({env:{...env,PK_TEST_TARGET_MODE:'hosted',PK_TEST_SUPABASE_URL:'https://fixture.supabase.co'},adapter,work}),/local only/);
 assert.equal(calls,1);
 badRole=true;await assert.rejects(withLocalFixtures({env,adapter,work}),/acceptance failed/);assert.equal(users.size,0);assert.equal(tokens.size,0);assert.equal(workCount,1);
 badRole=false;
 await assert.rejects(withLocalFixtures({env,adapter,work:async()=>{throw Error('test failure');}}),/acceptance failed/);assert.equal(users.size,0);
 failCreate=true;await assert.rejects(withLocalFixtures({env,adapter,work}),/cleanup unconfirmed/);failCreate=false;
 let provisioned=0;
 const partial={...adapter,createUser:async args=>{if(++provisioned===3)throw Error('uncertain third creation');return adapter.createUser(args);}};
 await assert.rejects(withLocalFixtures({env,adapter:partial,work}),/cleanup unconfirmed/);
 assert.equal(provisioned,3);assert.equal(users.size,0);assert.equal(tokens.size,0);
 const wrongIdentity={...adapter,getUser:async token=>({...await adapter.getUser(token),is_anonymous:true})};
 await assert.rejects(withLocalFixtures({env,adapter:wrongIdentity,work}),/acceptance failed/);
 assert.equal(users.size,0);assert.equal(tokens.size,0);
 // Confirmed early revocation consumes only the designated fixture session.
 const logoutCounts=new Map();let revokedToken;
 const tracked={...adapter,signOut:async token=>{
  logoutCounts.set(token,(logoutCounts.get(token)||0)+1);
  assert.ok(tokens.has(token),'Duplicate synthetic logout');
  await adapter.signOut(token);
 }};
 await withLocalFixtures({env,adapter:tracked,work:async(f,lifecycle)=>{
  revokedToken=f['storage-owner'].token;
  await lifecycle.revokeStorageOwnerSession();
  assert.equal(tokens.has(revokedToken),false);
  for(const [kind,fixture] of Object.entries(f))if(kind!=='storage-owner')assert.equal(tokens.get(fixture.token),fixture.id);
  await assert.rejects(lifecycle.revokeStorageOwnerSession());
  assert.equal(logoutCounts.get(revokedToken),1);
 }});
 assert.equal(logoutCounts.size,5);assert.ok([...logoutCounts.values()].every(n=>n===1));
 assert.equal(users.size,0);assert.equal(tokens.size,0);
 console.log('PASS early logout consumed exactly once, other fixture sessions preserved and all identities cleaned');
 // Native website replay rotates only the selected synthetic participant.
 await withLocalFixtures({env:{...env,PK_LOCAL_BROWSER_OPT_IN:'real-disposable-browser-only'},adapter,browserWork:async()=>{},work:async(f,lifecycle)=>{
  const previous=f.candidate.token,employerToken=f.employer.token;
  let identity;
  await lifecycle.runParticipantBrowser('candidate',async i=>{identity=i;assert.equal(i.id,f.candidate.id);assert.equal(i.role,'candidate');assert.ok(i.password.length>=32);assert.equal(tokens.has(previous),false);});
  assert.equal(identity.password,undefined);assert.notEqual(f.candidate.token,previous);assert.equal(tokens.get(f.candidate.token),f.candidate.id);
  assert.equal(f.employer.token,employerToken);assert.equal(tokens.get(employerToken),f.employer.id);
  await assert.rejects(lifecycle.runParticipantBrowser('candidate',async()=>{}));
  await assert.rejects(lifecycle.runParticipantBrowser('admin',async()=>{}));
  const otherBefore=f['storage-other'].token;
  await assert.rejects(lifecycle.runParticipantBrowser('storage-other',async()=>{}));
  assert.equal(f['storage-other'].token,otherBefore);
  assert.equal(tokens.get(otherBefore),f['storage-other'].id);
  const unaffected=Object.fromEntries(Object.entries(f).filter(([kind])=>kind!=='storage-other').map(([kind,x])=>[kind,x.token]));
  let alertIdentity;
  await lifecycle.runCloudAlertBrowser(async i=>{
   alertIdentity=i;
   assert.equal(i.id,f['storage-other'].id);
   assert.equal(i.role,'candidate');
   assert.match(i.email,/^pkaajobs-storage-test-storage-other-/);
   assert.ok(i.password.length>=32);
   assert.equal(tokens.has(otherBefore),false);
   assert.equal(f['storage-other'].token,undefined);
   for(const [kind,token] of Object.entries(unaffected))assert.equal(tokens.get(token),f[kind].id);
  });
  assert.equal(alertIdentity.password,undefined);
  assert.notEqual(f['storage-other'].token,otherBefore);
  assert.equal(tokens.get(f['storage-other'].token),f['storage-other'].id);
  await assert.rejects(lifecycle.runCloudAlertBrowser(async()=>{assert.fail('Replay must be denied');}));
  for(const [kind,token] of Object.entries(unaffected))assert.equal(f[kind].token,token);
  const deletedCloudToken=f['storage-other'].token;
  await lifecycle.rotateCloudAlertAfterDeletion(async()=>{assert.equal(f['storage-other'].token,deletedCloudToken);await adapter.signOut(deletedCloudToken);});
  assert.notEqual(f['storage-other'].token,deletedCloudToken);
  assert.equal(tokens.has(deletedCloudToken),false);
  assert.equal(tokens.get(f['storage-other'].token),f['storage-other'].id);
  await assert.rejects(lifecycle.rotateCloudAlertAfterDeletion(async()=>{assert.fail('Deletion rotation must be one-shot');}));
  for(const [kind,token] of Object.entries(unaffected))assert.equal(f[kind].token,token);
  const cloudToken=f['storage-other'].token;
  await lifecycle.revokeCloudAlertSession();
  assert.equal(tokens.has(cloudToken),false);assert.equal(f['storage-other'].token,undefined);
  await assert.rejects(lifecycle.revokeCloudAlertSession());
  for(const [kind,token] of Object.entries(unaffected))assert.equal(f[kind].token,token);
  const ownerBefore=f['storage-owner'].token;
  await lifecycle.runParticipantBrowser('storage-owner',async i=>{assert.equal(i.role,'candidate');assert.equal(i.id,f['storage-owner'].id);assert.equal(tokens.has(ownerBefore),false);});
  assert.notEqual(f['storage-owner'].token,ownerBefore);assert.equal(tokens.get(f['storage-owner'].token),f['storage-owner'].id);
  await assert.rejects(lifecycle.runParticipantBrowser('storage-owner',async()=>{}));
  const before=f.employer.token;await assert.rejects(lifecycle.runParticipantBrowser('employer',async()=>{throw Error('Browser failed');}));
  assert.notEqual(f.employer.token,before);assert.equal(tokens.get(f.employer.token),f.employer.id);
 }});
 assert.equal(users.size,0);assert.equal(tokens.size,0);
 console.log('PASS participant-only native browser replay, exact API session rotation, one-shot credential handling and failure cleanup');
 // A failed cloud alert browser callback still restores the selected fixture
 // session for cleanup, consumes its one-shot credential, and preserves peers.
 await withLocalFixtures({env:{...env,PK_LOCAL_BROWSER_OPT_IN:'real-disposable-browser-only'},adapter,browserWork:async()=>{},work:async(f,lifecycle)=>{
  const prior=f['storage-other'].token,candidateToken=f.candidate.token;let identity;
  await assert.rejects(lifecycle.runCloudAlertBrowser(async i=>{identity=i;assert.equal(tokens.has(prior),false);throw Error('Synthetic browser failure');}),/Synthetic browser failure/);
  assert.equal(identity.password,undefined);
  assert.notEqual(f['storage-other'].token,prior);
  assert.equal(tokens.get(f['storage-other'].token),f['storage-other'].id);
  assert.equal(f.candidate.token,candidateToken);
  await assert.rejects(lifecycle.runCloudAlertBrowser(async()=>{assert.fail('Replay must be denied');}));
 }});
 assert.equal(users.size,0);assert.equal(tokens.size,0);
 console.log('PASS dedicated cloud alert replay isolation, failure restoration and cleanup');
 badDelete=true;await assert.rejects(withLocalFixtures({env,adapter,work}),/cleanup unconfirmed/);assert.equal(tokens.size,0);
 console.log('PASS local fixture lifecycle, hosted refusal, role checks, failure cleanup and uncertain creation handling (mock only)');
}
if(process.argv.includes('--self-test'))await selfTest();
