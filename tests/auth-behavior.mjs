import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const line=source.split('\n').find(x=>x.startsWith('const accountPage = '));
const account=JSON.parse(line.slice('const accountPage = '.length).replace(/;$/,''));
const start=account.indexOf('const authTranslations='),end=account.indexOf('function changeMode(next)');
assert.ok(start>=0&&end>start);
const label={dataset:{},textContent:'Password'};
const context={document:{documentElement:{},querySelectorAll:()=>[label]},mode:'signin',changeMode:()=>{}};
runInNewContext(account.slice(start,end),context);
for(const [locale,expected] of [['km','ពាក្យសម្ងាត់'],['zh-Hans','密码'],['en','Password'],['km','ពាក្យសម្ងាត់']]){
 context.setAuthLocale(locale);assert.equal(label.textContent,expected);
}
for(const [locale,expected] of [['km','ប្រើយ៉ាងតិច ១២ តួអក្សរ និងពាក្យសម្ងាត់ដូចគ្នា។'],['zh-Hans','请使用至少12个字符，并确保密码一致。'],['en','Use at least 12 characters and matching passwords.']]){
 context.setAuthLocale(locale);
 assert.equal(context.authText('Use at least 12 characters and matching passwords.'),expected);
}
console.log('PASS multilingual password requirement consistency');
console.log('PASS repeated language switching');
const signup=source.match(/async function apiAfterSignup\(\)\{[^\n]+\}/)?.[0];
assert.ok(signup);
let password='short',confirm='short',calls=0;
const fields={cloudPassword:{value:''},cloudSignupConfirm:{get value(){return confirm},set value(v){confirm=v}}};
const sandbox={credentials:()=>({email:'test@example.invalid',password}),el:id=>fields[id],withCaptcha:fn=>fn({gotrue_meta_security:{captcha_token:'mock'}}),api:async()=>{calls++}};
runInNewContext(signup,sandbox);
await assert.rejects(sandbox.apiAfterSignup(),/at least 12/);
password='12345678901';confirm=password;
await assert.rejects(sandbox.apiAfterSignup(),/at least 12/);
assert.equal(calls,0);
password='123456789012';confirm='different';
await assert.rejects(sandbox.apiAfterSignup(),/must match/);
assert.equal(calls,0);
confirm=password;await sandbox.apiAfterSignup();assert.equal(calls,1);assert.equal(confirm,'');
console.log('PASS signup validation with mocked transport');

const captchaStart=source.indexOf(' async function withCaptcha(action){');
const captchaEnd=source.indexOf(" handle('cloudForgot'",captchaStart);
assert.ok(captchaStart>=0&&captchaEnd>captchaStart);
let resets=0;
const captchaContext={captchaBusy:false,captchaToken:'',resetCaptcha:()=>{resets++;captchaContext.captchaToken='';}};
runInNewContext(source.slice(captchaStart,captchaEnd),captchaContext);
await assert.rejects(captchaContext.withCaptcha(()=>{}),/Complete security verification/);
captchaContext.captchaToken='mock-token';
let release;
const pending=captchaContext.withCaptcha(payload=>{
 assert.equal(payload.gotrue_meta_security.captcha_token,'mock-token');
 return new Promise(resolve=>{release=resolve});
});
await assert.rejects(captchaContext.withCaptcha(()=>{}),/already in progress/);
release('ok');assert.equal(await pending,'ok');assert.equal(resets,1);
assert.equal(captchaContext.captchaToken,'');
captchaContext.captchaToken='another-mock-token';
await assert.rejects(captchaContext.withCaptcha(()=>{throw Error('network failure')}),/network failure/);
assert.equal(resets,2);assert.equal(captchaContext.captchaBusy,false);
console.log('PASS CAPTCHA request guard and cleanup with mocked transport');

const restoreStart=source.indexOf('let restorePending=null;');
const restoreEnd=source.indexOf('function discardRejectedSession(generation,userId){',restoreStart);
assert.ok(restoreStart>=0&&restoreEnd>restoreStart);
let finishRestore, persisted=0, shown=0, restoreCalls=0, statuses=[];
const restoredAccount={user:{id:'old-user'},access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600};
const restoration={sessionGeneration:0,account:null,sessionKey:'test',sessionStorage:{getItem:()=>JSON.stringify({refresh_token:'mock'})},configure:()=>{},project:'https://example.invalid',clientKey:'mock',fetch:()=>new Promise(resolve=>{restoreCalls++;finishRestore=resolve}),persistSession:()=>{persisted++},showAuthenticated:()=>{shown++},syncAccountRoles:async()=>{},syncAccountProfile:async()=>{},syncOwnedCompanies:async()=>{},syncPublishedBookmarks:async()=>{},status:x=>statuses.push(x)};
restoration.discardRejectedSession=(generation,id)=>{assert.equal(generation,restoration.sessionGeneration);assert.equal(id,restoration.account.user.id);restoration.account=null;restoration.sessionGeneration++;persisted++;};
runInNewContext(source.slice(restoreStart,restoreEnd),restoration);
let restoring=restoration.restoreSession(),joined=restoration.restoreSession();
assert.equal(restoreCalls,1,'Concurrent startup restoration shares one request');
restoration.sessionGeneration++;
const newer={user:{id:'new-user'}};
restoration.account=newer;
finishRestore({ok:true,json:async()=>restoredAccount});
await Promise.all([restoring,joined]);
assert.equal(restoration.account,newer);assert.equal(persisted,0);assert.equal(shown,0);
await restoration.restoreSession();assert.equal(restoreCalls,1,'Existing login must not be replaced');
restoration.account=null;
restoring=restoration.restoreSession();
finishRestore({ok:false,status:503});
await restoring;assert.equal(restoration.account,null);assert.equal(persisted,0,'Temporary outage preserves saved credential');
restoring=restoration.restoreSession();
finishRestore({ok:false,status:401});
await restoring;assert.equal(persisted,1);
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>({user:{id:'invalid'}})});
await restoring;assert.equal(restoration.account,null);assert.equal(persisted,2);assert.equal(shown,0);
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>({...restoredAccount,expires_in:-1})});
await restoring;assert.equal(restoration.account,null);assert.equal(persisted,3);
let finishRoles,profileCalls=0;
restoration.syncAccountRoles=()=>new Promise(resolve=>finishRoles=resolve);
restoration.syncAccountProfile=async()=>{profileCalls++;};
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>restoredAccount});
while(!finishRoles)await new Promise(resolve=>setImmediate(resolve));
restoration.sessionGeneration++;restoration.account=newer;
finishRoles();await restoring;
assert.equal(restoration.account,newer);assert.equal(profileCalls,0);assert.equal(statuses.length,0);
restoration.account=null;
restoration.syncAccountRoles=async()=>{};
restoration.syncAccountProfile=async()=>{throw Error('fixture initialization failure');};
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>restoredAccount});
await restoring;assert.equal(restoration.account,null);assert.equal(statuses.length,0);
restoration.syncAccountProfile=async()=>{};
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>restoredAccount});
await restoring;
assert.equal(restoration.account.user.id,'old-user');
assert.ok(restoration.account.expires_at>Date.now()/1000);
assert.deepEqual(statuses,['Session restored.']);
console.log('PASS single-flight startup restoration, expiry validation, stale initialization cancellation and partial failure cleanup');

const refreshStart=source.indexOf('function discardRejectedSession(generation,userId){');
const refreshEnd=source.indexOf('const cloudAuthTranslations=',refreshStart);
assert.ok(refreshStart>=0&&refreshEnd>refreshStart);
const refreshCalls=[];
const refreshSession=(id,token)=>({user:{id},access_token:'old-access',refresh_token:token,expires_at:1});
const refreshedSession=(id,token)=>({user:{id},access_token:'new-access',refresh_token:token,expires_in:3600});
let refreshPersists=0;
const refreshCtx={sessionGeneration:1,account:refreshSession('first','first-token'),refreshPending:null,project:'https://example.invalid',clientKey:'fixture',persistSession:()=>{refreshPersists++},fetch:(url,init)=>new Promise(resolve=>refreshCalls.push({body:JSON.parse(init.body),resolve}))};
runInNewContext(source.slice(refreshStart,refreshEnd),refreshCtx);
const firstRefresh=refreshCtx.ensureSession();
const joinedRefresh=refreshCtx.ensureSession();
assert.equal(refreshCalls.length,1,'Same session shares refresh');
const firstRejected=assert.rejects(firstRefresh,/Session changed/);
const joinedRejected=assert.rejects(joinedRefresh,/Session changed/);
refreshCtx.sessionGeneration++;
refreshCtx.account=refreshSession('second','second-token');
const secondRefresh=refreshCtx.ensureSession();
assert.equal(refreshCalls.length,2,'New session does not join old refresh');
assert.equal(refreshCalls[1].body.refresh_token,'second-token');
refreshCalls[0].resolve({ok:true,json:async()=>refreshedSession('first','stale-token')});
await Promise.all([firstRejected,joinedRejected]);
assert.equal(refreshCtx.account.user.id,'second');
assert.equal(refreshPersists,0);
const joinedSecond=refreshCtx.ensureSession();
assert.equal(refreshCalls.length,2,'Old completion must not clear new refresh lock');
refreshCalls[1].resolve({ok:true,json:async()=>refreshedSession('second','rotated-token')});
await Promise.all([secondRefresh,joinedSecond]);
assert.equal(refreshCtx.account.refresh_token,'rotated-token');
assert.equal(refreshPersists,1);
assert.equal(refreshCtx.refreshPending,null);
refreshCtx.account.expires_at=1;
const invalidRefresh=refreshCtx.ensureSession();
const invalidRejected=assert.rejects(invalidRefresh,/Invalid refreshed session/);
refreshCalls[2].resolve({ok:true,json:async()=>({...refreshedSession('second','invalid-token'),expires_in:-10})});
await invalidRejected;
assert.equal(refreshCtx.account.refresh_token,'rotated-token');
assert.equal(refreshPersists,1);
assert.equal(refreshCtx.refreshPending,null);
const retryRefresh=refreshCtx.ensureSession();
refreshCalls[3].resolve({ok:true,json:async()=>refreshedSession('second','retry-token')});
await retryRefresh;
assert.equal(refreshCtx.account.refresh_token,'retry-token');
assert.equal(refreshPersists,2);
// A definitive Auth rejection clears the current browser session, but a stale
// rejection cannot clear a newer login and a transient outage permits retry.
const cleanupCalls=[];
const cloudElements=Object.fromEntries(['cloudAdmin','cloudAccount','cloudCredentials','cloudPending'].map(id=>[id,{hidden:false,replaceChildren:()=>cleanupCalls.push('pending')}]));
Object.assign(refreshCtx,{currentUser:{id:'second'},sharedJobs:[1],serverSearchRows:[1],el:id=>cloudElements[id]});
for(const name of ['clearAccountApplications','lockLocalAdmin','closeUserDropdown','updateAuthUI','renderJobs'])refreshCtx[name]=()=>cleanupCalls.push(name);
refreshCtx.account.expires_at=1;
let denied=refreshCtx.ensureSession(),deniedCheck=assert.rejects(denied,/Session refresh failed/);
refreshCalls.at(-1).resolve({ok:false,status:503});await deniedCheck;
assert.equal(refreshCtx.account.user.id,'second');
assert.equal(cleanupCalls.length,0);
denied=refreshCtx.ensureSession();deniedCheck=assert.rejects(denied,/Session changed/);
refreshCtx.sessionGeneration++;
refreshCtx.account=refreshSession('third','third-token');refreshCtx.currentUser={id:'third'};
refreshCalls.at(-1).resolve({ok:false,status:401});await deniedCheck;
assert.equal(refreshCtx.account.user.id,'third');
assert.equal(cleanupCalls.length,0);
denied=refreshCtx.ensureSession();deniedCheck=assert.rejects(denied,/Session refresh failed/);
refreshCalls.at(-1).resolve({ok:false,status:403});await deniedCheck;
assert.equal(refreshCtx.account,null);
assert.equal(refreshCtx.currentUser,null);
assert.equal(refreshCtx.sharedJobs.length,0);
assert.equal(refreshCtx.serverSearchRows.length,0);
assert.equal(cloudElements.cloudAdmin.hidden,true);
assert.equal(cloudElements.cloudAccount.hidden,true);
assert.equal(cloudElements.cloudCredentials.hidden,false);
assert.deepEqual(cleanupCalls,['clearAccountApplications','lockLocalAdmin','closeUserDropdown','pending','updateAuthUI','renderJobs']);
console.log('PASS account-isolated token refresh, definitive rejection cleanup and transient failure recovery');

 // CAN-R05-I-C01: authentication must clear private workspace before loading the new owner.
 const privacyAuthStart=source.indexOf(' function showAuthenticated(){');
 const privacyAuthEnd=source.indexOf(' let restorePending=',privacyAuthStart);
 assert.ok(privacyAuthStart>=0&&privacyAuthEnd>privacyAuthStart);
 const privacyFields={cloudCredentials:{hidden:false},cloudAccount:{hidden:true},cloudAdmin:{hidden:false}};
 const privacyState={cv:'Previous CV',draft:'Previous draft',recommendations:['Previous match'],translation:'Private translation'};
 const privacyEvents=[];
 const privacyAuthCtx={account:{user:{id:'new-owner',email:'new@example.invalid'}},currentUser:{id:'old-owner'},el:id=>privacyFields[id],
   clearAccountApplications:()=>{privacyEvents.push('clear');privacyState.cv=privacyState.draft=privacyState.translation='';privacyState.recommendations=[];},
   loadAccountApplications:()=>{privacyEvents.push('load');assert.equal(privacyAuthCtx.currentUser.id,'new-owner');assert.equal(privacyState.cv,'');assert.equal(privacyState.draft,'');assert.equal(privacyState.translation,'');assert.equal(privacyState.recommendations.length,0);},
   updateAuthUI:()=>privacyEvents.push('auth'),renderJobs:()=>privacyEvents.push('render')};
 runInNewContext(source.slice(privacyAuthStart,privacyAuthEnd),privacyAuthCtx);
 privacyAuthCtx.showAuthenticated();
 assert.deepEqual(privacyEvents,['clear','load','auth','render']);
 assert.equal(privacyFields.cloudAccount.hidden,false);
 console.log('PASS new authenticated owner receives a cleared private AI workspace');


const roleStart=source.indexOf('let roleSyncRevision=0;');
const roleEnd=source.indexOf('persistAccountProfile=async function(fields)',roleStart);
assert.ok(roleStart>=0&&roleEnd>roleStart);
let roleReply;
const roleContext={sessionGeneration:0,account:{user:{id:'test-user'}},currentUser:{id:'test-user',role:'candidate'},lockLocalAdmin:()=>{},updateAuthUI:()=>{},api:()=>new Promise(resolve=>{roleReply=resolve})};
runInNewContext(source.slice(roleStart,roleEnd),roleContext);
let syncing=roleContext.syncAccountRoles();
roleReply([{role:'candidate'},{role:'candidate'},{role:'unknown'}]);
await syncing;
assert.equal(JSON.stringify(roleContext.currentUser.verifiedRoles),'["candidate"]');
assert.equal(roleContext.currentUser.rolesVerified,true);
syncing=roleContext.syncAccountRoles();roleReply(null);await syncing;
assert.equal(roleContext.currentUser.rolesVerified,false);
assert.equal(roleContext.currentUser.verifiedRoles.length,0);
syncing=roleContext.syncAccountRoles();roleContext.sessionGeneration++;
roleReply([{role:'admin'}]);await syncing;
assert.equal(roleContext.currentUser.verifiedRoles.length,0);
roleContext.currentUser.verifiedRoles=['admin'];roleContext.currentUser.rolesVerified=true;
syncing=roleContext.syncAccountRoles();
assert.equal(roleContext.currentUser.rolesVerified,false);
assert.equal(roleContext.currentUser.verifiedRoles.length,0);
roleReply([null]);await syncing;
assert.equal(roleContext.currentUser.rolesVerified,false);
// An earlier success must never reinstate privileges after a newer check.
let earlier=roleContext.syncAccountRoles(),finishEarlier=roleReply;
let later=roleContext.syncAccountRoles(),finishLater=roleReply;
finishLater([{role:'candidate'}]);await later;
finishEarlier([{role:'admin'}]);await earlier;
assert.equal(JSON.stringify(roleContext.currentUser.verifiedRoles),'["candidate"]');
assert.equal(roleContext.currentUser.rolesVerified,true);
earlier=roleContext.syncAccountRoles();finishEarlier=roleReply;
later=roleContext.syncAccountRoles();finishLater=roleReply;
finishLater(null);await later;
finishEarlier([{role:'admin'}]);await earlier;
assert.equal(roleContext.currentUser.rolesVerified,false);
assert.equal(roleContext.currentUser.verifiedRoles.length,0);
earlier=roleContext.syncAccountRoles();finishEarlier=roleReply;
later=roleContext.syncAccountRoles();finishLater=roleReply;
finishLater([{role:'admin'}]);await later;
finishEarlier(null);await earlier;
assert.equal(roleContext.currentUser.rolesVerified,true);
assert.equal(JSON.stringify(roleContext.currentUser.verifiedRoles),'["admin"]');
console.log('PASS role allowlist, deduplication, failure, session and overlapping response guards');

const permissionFunctions=['hasVerifiedRole','canApplyAsCandidate','canPostAsEmployer','canManageRecruitment'];
const permissionContext={currentUser:null};
for(const name of permissionFunctions){
 const line=source.split('\n').find(x=>x.startsWith('function '+name+'('));
 assert.ok(line,name);runInNewContext(line,permissionContext);
}
for(const [roles,verified,candidate,employer] of [
 [[],false,false,false],[['candidate'],true,true,false],[['employer'],true,false,true],
 [['admin'],true,false,false],[['candidate','employer'],true,true,true],[['candidate','employer'],false,false,false]
]){
 const user={id:'test',email:'test@example.invalid',verifiedRoles:roles,rolesVerified:verified};
 assert.equal(permissionContext.canApplyAsCandidate(user),candidate);
 assert.equal(permissionContext.canPostAsEmployer(user),employer);
 assert.equal(permissionContext.canManageRecruitment(user),false);
}
assert.equal(permissionContext.canApplyAsCandidate(null),false);
assert.equal(permissionContext.canPostAsEmployer(null),false);
console.log('PASS integrated candidate and employer permission matrix');

const profileStart=source.indexOf('async function syncAccountProfile(){');
const profileEnd=source.indexOf('function showAuthenticated(){',profileStart);
assert.ok(profileStart>=0&&profileEnd>profileStart);
let profileReply;
const profileContext={sessionGeneration:0,account:{user:{id:'a'}},currentUser:{id:'a',name:'Original',verifiedRoles:['candidate']},updateAuthUI:()=>{},api:()=>new Promise(resolve=>{profileReply=resolve})};
runInNewContext(source.slice(profileStart,profileEnd),profileContext);
let loading=profileContext.syncAccountProfile();
profileReply([{id:'a',full_name:'Updated',phone:'123',location:'City',bio:'Bio'}]);await loading;
assert.equal(profileContext.currentUser.name,'Updated');
assert.equal(profileContext.currentUser.verifiedRoles[0],'candidate');
loading=profileContext.syncAccountProfile();profileReply([{id:'b',full_name:'Other'}]);await loading;
assert.equal(profileContext.currentUser.name,'Updated');assert.equal(profileContext.currentUser.profileLoaded,false);
loading=profileContext.syncAccountProfile();profileContext.sessionGeneration++;profileReply([{id:'a',full_name:'Stale'}]);await loading;
assert.equal(profileContext.currentUser.name,'Updated');
console.log('PASS profile ownership and stale response guards');
let oldProfile=profileContext.syncAccountProfile(),finishOldProfile=profileReply;
let newProfile=profileContext.syncAccountProfile(),finishNewProfile=profileReply;
finishNewProfile([{id:'a',full_name:'Newest'}]);await newProfile;
finishOldProfile([{id:'a',full_name:'Outdated'}]);await oldProfile;
assert.equal(profileContext.currentUser.name,'Newest');
oldProfile=profileContext.syncAccountProfile();finishOldProfile=profileReply;
newProfile=profileContext.syncAccountProfile();finishNewProfile=profileReply;
finishNewProfile([{id:'a',full_name:'Confirmed'}]);await newProfile;
finishOldProfile(null);await oldProfile;
assert.equal(profileContext.currentUser.profileLoaded,true);
assert.equal(profileContext.currentUser.name,'Confirmed');
oldProfile=profileContext.syncAccountProfile();finishOldProfile=profileReply;
profileContext.syncAccountProfile.revision++;
finishOldProfile([{id:'a',full_name:'Before save'}]);await oldProfile;
assert.equal(profileContext.currentUser.name,'Confirmed');
console.log('PASS overlapping profile refresh and invalidated read protection');

const storageContext={currentUser:{id:'a'},myApplications:[],savedJobIds:[],showingOnlySaved:false,readLocal:(key)=>key.includes('saved_jobs')?[1,1,2,'bad',0,-1,1.5,Number.MAX_SAFE_INTEGER+1,null,'cloud:00000000-0000-4000-8000-000000000123','cloud:00000000-0000-4000-8000-000000000123','cloud:bad']:[{applicantId:'a'},{applicantId:'b'},{}]};
for(const name of ['applicationStorageKey','loadAccountApplications']){
 const line=source.split('\n').find(x=>x.startsWith('function '+name+'('));assert.ok(line);runInNewContext(line,storageContext);
}
storageContext.loadAccountApplications();
assert.equal(JSON.stringify(storageContext.savedJobIds),'[1,2,"cloud:00000000-0000-4000-8000-000000000123"]');
assert.equal(storageContext.myApplications.length,1);
storageContext.currentUser=null;storageContext.loadAccountApplications();
assert.equal(storageContext.myApplications.length,0);assert.equal(storageContext.savedJobIds.length,0);
console.log('PASS account-scoped local data loading');

 // Regression: malformed identity and unverified roles must fail closed.
for(const user of [
 {email:'test@example.invalid',rolesVerified:true,verifiedRoles:['candidate','employer']},
 {id:'test',email:'test@example.invalid',rolesVerified:'true',verifiedRoles:['candidate','employer']},
 {id:'test',email:'test@example.invalid',rolesVerified:true,verifiedRoles:'candidate employer'},
 {id:'test',rolesVerified:true,verifiedRoles:['candidate','employer']}
]){
 assert.equal(permissionContext.canApplyAsCandidate(user),false);
 assert.equal(permissionContext.canPostAsEmployer(user),false);
}
assert.throws(()=>storageContext.applicationStorageKey(''),/Account required/);
assert.notEqual(storageContext.applicationStorageKey('a'),storageContext.applicationStorageKey('b'));
storageContext.currentUser={id:'b'};
storageContext.loadAccountApplications();
assert.equal(storageContext.myApplications.length,1);
assert.equal(storageContext.myApplications[0].applicantId,'b');
console.log('PASS malformed identity denial and account-switch isolation');

const bookmarkStart=source.indexOf('function toggleBookmark(id) {');
const bookmarkEnd=source.indexOf('// Modals Helper',bookmarkStart);
assert.ok(bookmarkStart>=0&&bookmarkEnd>bookmarkStart);
let failWrite=false, writes=0, renders=0, messages=[],publishedCalls=[];
const bookmarkContext={togglePublishedBookmark:id=>publishedCalls.push(id),readLocal:()=>[],currentUser:{id:'a'},savedJobIds:[],showingOnlySaved:false,toast:m=>messages.push(m),localStorage:{setItem:(key,value)=>{assert.equal(key,'pkaajobs_saved_jobs:a');if(failWrite)throw Error('quota');writes++;}},updateAuthUI:()=>{},renderJobs:()=>{renders++;}};
runInNewContext(source.slice(bookmarkStart,bookmarkEnd),bookmarkContext);
for(const id of [0,-1,1.5,null,true,'bad'])bookmarkContext.toggleBookmark(id);
assert.equal(writes,0);
bookmarkContext.toggleBookmark(1);
assert.equal(JSON.stringify(bookmarkContext.savedJobIds),'[1]');
failWrite=true;
bookmarkContext.toggleBookmark(1);
assert.equal(JSON.stringify(bookmarkContext.savedJobIds),'[1]');
assert.equal(renders,1);
assert.match(messages.at(-1),/Unable to save/);
failWrite=false;
bookmarkContext.toggleBookmark(1);
assert.equal(bookmarkContext.savedJobIds.length,0);
assert.equal(writes,2);
bookmarkContext.currentUser=null;
bookmarkContext.toggleBookmark(2);
assert.equal(writes,2);
bookmarkContext.currentUser={id:'a'};
const publishedBookmark='cloud:00000000-0000-4000-8000-000000000123';
bookmarkContext.toggleBookmark('cloud:bad');assert.equal(writes,2);
bookmarkContext.toggleBookmark(publishedBookmark);assert.deepEqual(publishedCalls,[publishedBookmark.slice(6)]);assert.equal(bookmarkContext.savedJobIds.length,0);
bookmarkContext.toggleBookmark(3);assert.equal(JSON.stringify(bookmarkContext.savedJobIds),'[3]');
console.log('PASS bookmark validation, mixed published/sample identifiers, storage failure rollback and guest denial');

const reviewStart=source.indexOf('function reviewApplication(index, status) {');
const reviewEnd=source.indexOf('async function downloadApplicationDocuments',reviewStart);
assert.ok(reviewStart>=0&&reviewEnd>reviewStart);
let reviewAllowed=false, reviewFailure=false, reviewWrites=0, reviewNotices=0;
const reviewContext={requireLocalAdmin:()=>reviewAllowed,currentUser:{id:'a'},myApplications:[{applicantId:'a',jobTitle:'Test',status:'pending'},{applicantId:'b',status:'pending'}],applicationStatuses:['pending','accepted'],applicationStorageKey:id=>'applications:'+id,localStorage:{setItem:(key)=>{assert.equal(key,'applications:a');if(reviewFailure)throw Error('quota');reviewWrites++;}},notify:()=>{reviewNotices++;},toast:()=>{}};
runInNewContext(source.slice(reviewStart,reviewEnd),reviewContext);
reviewContext.reviewApplication(0,'accepted');
assert.equal(reviewWrites,0);
reviewAllowed=true;
reviewContext.reviewApplication(1,'accepted');
reviewContext.reviewApplication(0,'invalid');
assert.equal(reviewWrites,0);
reviewFailure=true;
reviewContext.reviewApplication(0,'accepted');
assert.equal(reviewContext.myApplications[0].status,'pending');
assert.equal(reviewNotices,0);
reviewFailure=false;
reviewContext.reviewApplication(0,'accepted');
assert.equal(reviewContext.myApplications[0].status,'accepted');
assert.equal(reviewWrites,1);
assert.equal(reviewNotices,1);
console.log('PASS application review authorization, ownership and persistence failure guards');

const documentStart=source.indexOf('async function downloadApplicationDocuments(index) {');
const documentEnd=source.indexOf('function archiveExpired()',documentStart);
assert.ok(documentStart>=0&&documentEnd>documentStart);
let documentAllowed=true, documentReads=0, documentDownloads=0, finishDocuments;
const documentTarget={children:[],replaceChildren(){this.children=[]},append(link){this.children.push(link)}};
const documentContext={currentUser:{id:'a'},myApplications:[{applicantId:'a',reference:'ref-a'},{applicantId:'b',reference:'ref-b'}],requireLocalAdmin:()=>documentAllowed,$:()=>documentTarget,documentStore:()=>{documentReads++;return new Promise(resolve=>{finishDocuments=resolve})},document:{createElement:()=>({})},downloadFile:()=>{documentDownloads++}};
runInNewContext(source.slice(documentStart,documentEnd),documentContext);
await documentContext.downloadApplicationDocuments(1);
await documentContext.downloadApplicationDocuments(99);
assert.equal(documentReads,0);
let pendingDocuments=documentContext.downloadApplicationDocuments(0);
documentContext.currentUser={id:'b'};
finishDocuments([{name:'mock.pdf'}]);
await pendingDocuments;
assert.equal(documentTarget.children.length,0);
documentContext.currentUser={id:'a'};
pendingDocuments=documentContext.downloadApplicationDocuments(0);
finishDocuments([{name:'mock.pdf'}]);
await pendingDocuments;
assert.equal(documentTarget.children.length,1);
documentTarget.children[0].onclick();
assert.equal(documentDownloads,1);
documentAllowed=false;
documentTarget.children[0].onclick();
assert.equal(documentDownloads,1);
console.log('PASS document ownership, stale retrieval and download authorization');

const lockStart=source.indexOf('function lockLocalAdmin() {');
const lockEnd=source.indexOf("$('adminLockForm').addEventListener",lockStart);
assert.ok(lockStart>=0&&lockEnd>lockStart);
const lockFields={adminPassphrase:{value:'mock-secret'},adminConfirm:{value:'mock-secret'}};
const closedPanels=[];let clearedLinks=0,clearedTimer=0;
const lockContext={adminUntil:123,adminTimer:7,clearTimeout:id=>{assert.equal(id,7);clearedTimer++},closeModal:id=>closedPanels.push(id),document:{querySelectorAll:()=>[{replaceChildren:()=>{clearedLinks++}}]},$:id=>lockFields[id]};
runInNewContext(source.slice(lockStart,lockEnd),lockContext);
lockContext.lockLocalAdmin();
assert.equal(lockContext.adminUntil,0);
assert.equal(clearedTimer,1);
assert.equal(clearedLinks,1);
assert.deepEqual(closedPanels,['qualityAdmin','backupModal']);
assert.equal(lockFields.adminPassphrase.value,'');
assert.equal(lockFields.adminConfirm.value,'');
console.log('PASS administrator lock clears sensitive interface data');


const resetStart=source.indexOf(" handle('cloudResetSubmit',async()=>{");
const resetEnd=source.indexOf(" handle('cloudSignup'",resetStart);
assert.ok(resetStart>=0&&resetEnd>resetStart);
let resetAction,resetCalls=[];
const resetFields={cloudNewPassword:{value:'12345678901'},cloudConfirmPassword:{value:'12345678901'},cloudReset:{hidden:false},cloudCredentials:{hidden:true}};
const resetContext={handle:(_,fn)=>{resetAction=fn},recoveryToken:'',location:{protocol:'https:'},el:id=>resetFields[id],project:'https://example.invalid',clientKey:'mock',fetch:async(url,options)=>{resetCalls.push({url,options});return {ok:true}},sessionGeneration:0,account:{},currentUser:{},persistSession:()=>{},clearAccountApplications:()=>{},updateAuthUI:()=>{},renderJobs:()=>{},status:()=>{}};
runInNewContext(source.slice(resetStart,resetEnd),resetContext);
await assert.rejects(resetAction(),/new recovery link/);
resetContext.recoveryToken='mock';resetContext.location.protocol='http:';
await assert.rejects(resetAction(),/HTTPS/);
resetContext.location.protocol='https:';
await assert.rejects(resetAction(),/at least 12/);
resetFields.cloudNewPassword.value='123456789012';
await assert.rejects(resetAction(),/matching passwords/);
assert.equal(resetCalls.length,0);
resetFields.cloudConfirmPassword.value='123456789012';
await resetAction();
assert.equal(resetCalls.length,2);
assert.equal(resetCalls[0].options.method,'PUT');
assert.ok(resetCalls[1].url.endsWith('/logout?scope=global'));
assert.equal(resetContext.recoveryToken,'');
assert.equal(resetFields.cloudNewPassword.value,'');
assert.equal(resetFields.cloudConfirmPassword.value,'');
assert.equal(resetContext.account,null);
console.log('PASS recovery token, HTTPS, password boundary and session cleanup with mocked transport');


resetContext.recoveryToken='mock-expired';
resetFields.cloudNewPassword.value=resetFields.cloudConfirmPassword.value='123456789012';
resetContext.fetch=async()=>({ok:false});
await assert.rejects(resetAction(),/Password update failed/);
assert.equal(resetContext.recoveryToken,'mock-expired');
assert.equal(resetFields.cloudNewPassword.value,'123456789012');
let resetNotice='';
resetContext.status=message=>{resetNotice=message};
resetContext.fetch=async(url)=>({ok:!url.includes('/logout')});
await resetAction();
assert.match(resetNotice,/other sessions could not be revoked/);
assert.equal(resetContext.recoveryToken,'');
assert.equal(resetFields.cloudNewPassword.value,'');
console.log('PASS recovery failure and session revocation warning');


const handlerStart=source.indexOf('function handle(id,fn){');
const handlerEnd=source.indexOf('function requireUser()',handlerStart);
assert.ok(handlerStart>=0&&handlerEnd>handlerStart);
const actionButton={disabled:false};let actionNotice='',actionCount=0,finishAction;
const actionContext={sessionGeneration:0,account:null,currentUser:null,el:()=>actionButton,status:message=>{actionNotice=message}};
runInNewContext(source.slice(handlerStart,handlerEnd),actionContext);
actionContext.handle('test',()=>{actionCount++;return new Promise(resolve=>{finishAction=resolve})});
const pendingAction=actionButton.onclick();
assert.equal(actionButton.disabled,true);
await actionButton.onclick();
assert.equal(actionCount,1);
finishAction();await pendingAction;
assert.equal(actionButton.disabled,false);
actionContext.handle('test',async()=>{throw 'unexpected'});
await actionButton.onclick();
assert.equal(actionNotice,'Request failed. Please try again.');
assert.equal(actionButton.disabled,false);
runInNewContext("handle('test',async()=>{throw new Error('Expected error')})",actionContext);
await actionButton.onclick();
assert.equal(actionNotice,'Expected error');
assert.equal(actionButton.disabled,false);
console.log('PASS duplicate cloud action guard and failure recovery');

 // CAN-R05-I-C02: delayed failures must not publish private errors into another session.
 actionContext.account={user:{id:'old-owner'}};
 actionContext.currentUser={id:'old-owner'};
 let rejectPrivateAction;
 actionContext.handle('cloudLoad',()=>new Promise((resolve,reject)=>{rejectPrivateAction=reject;}));
 const pendingPrivateAction=actionButton.onclick();
 actionContext.sessionGeneration++;
 actionContext.account={user:{id:'new-owner'}};
 actionContext.currentUser={id:'new-owner'};
 actionNotice='New account ready';
 rejectPrivateAction('Old account private error');
 await pendingPrivateAction;
 assert.equal(actionNotice,'New account ready');
 assert.equal(actionButton.disabled,false);
 actionContext.handle('cloudLoad',async()=>{throw 'same-session failure';});
 await actionButton.onclick();
 assert.equal(actionNotice,'Request failed. Please try again.');
 console.log('PASS stale asynchronous cloud failure suppressed across account transitions');



const concurrentButtons={cloudLogin:{disabled:false},cloudLogout:{disabled:false},cloudRefresh:{disabled:false}};
actionContext.el=id=>concurrentButtons[id];
let finishLogin,logoutCount=0,refreshCount=0;
actionContext.handle('cloudLogin',()=>new Promise(resolve=>{finishLogin=resolve}));
actionContext.handle('cloudLogout',async()=>{logoutCount++});
actionContext.handle('cloudRefresh',async()=>{refreshCount++});
const pendingLogin=concurrentButtons.cloudLogin.onclick();
await concurrentButtons.cloudLogout.onclick();
assert.equal(logoutCount,0);
assert.match(actionNotice,/Another account operation/);
await concurrentButtons.cloudRefresh.onclick();
assert.equal(refreshCount,1);
finishLogin();await pendingLogin;
await concurrentButtons.cloudLogout.onclick();
assert.equal(logoutCount,1);
actionContext.handle('cloudLogin',async()=>{throw 'failure'});
await concurrentButtons.cloudLogin.onclick();
await concurrentButtons.cloudLogout.onclick();
assert.equal(logoutCount,2);
console.log('PASS conflicting authentication operation lock and release');

const profileSaveStart=source.indexOf('async function saveUserProfile(e) {');
const profileSaveEnd=source.indexOf('// Enhanced Open Apply',profileSaveStart);
assert.ok(profileSaveStart>=0&&profileSaveEnd>profileSaveStart);
const profileFields={profName:{value:'Candidate'},profPhone:{value:''},profLocation:{value:''},profBio:{value:''},profDiscipline:{value:'Civil Engineering'},profExp:{value:'3–5 years'},prof_education:{value:'Degree'},prof_employment_history:{value:'Engineer'},prof_skills:{value:'AutoCAD'},prof_qualifications:{value:'Certificate'},prof_job_preferences:{value:'Full-time'}};
const profileButton={disabled:false};let finishProfileSave,profileFeedback=0,profileClosed=0;
const profileSaveContext={currentUser:{id:'a',profileLoaded:true},persistAccountProfile:()=>new Promise(resolve=>{finishProfileSave=resolve}),$:id=>profileFields[id],toast:()=>{profileFeedback++},tr:x=>x,closeModal:()=>{profileClosed++},updateAuthUI:()=>{}};
runInNewContext(source.slice(profileSaveStart,profileSaveEnd),profileSaveContext);
const profileEvent={preventDefault:()=>{},currentTarget:{querySelector:()=>profileButton}};
const pendingProfileSave=profileSaveContext.saveUserProfile(profileEvent);
profileSaveContext.currentUser={id:'b'};
assert.equal(typeof finishProfileSave,'function','Loaded profile must reach persistence');
finishProfileSave();await pendingProfileSave;
assert.equal(profileFeedback,0);assert.equal(profileClosed,0);assert.equal(profileButton.disabled,false);
console.log('PASS profile save suppresses stale account feedback');

profileSaveContext.currentUser={id:'a',profileLoaded:true};
let submittedProfile=null;
profileSaveContext.persistAccountProfile=async fields=>{submittedProfile=fields};
profileSaveContext.currentUser.profileLoaded=false;
await profileSaveContext.saveUserProfile(profileEvent);
assert.equal(submittedProfile,null,'Unavailable profile cannot be overwritten');
profileSaveContext.currentUser.profileLoaded=true;
profileFields.profExp.value='invalid';
await profileSaveContext.saveUserProfile(profileEvent);
assert.equal(submittedProfile,null);
profileFields.profExp.value='3–5 years';
profileFields.profDiscipline.value='x'.repeat(71);
await profileSaveContext.saveUserProfile(profileEvent);
assert.equal(submittedProfile,null);
profileFields.profDiscipline.value='Civil Engineering';
await profileSaveContext.saveUserProfile(profileEvent);
assert.equal(submittedProfile.discipline,'Civil Engineering');
assert.equal(submittedProfile.experience,'3–5 years');
assert.equal(profileClosed,1);
console.log('PASS professional profile validation and save payload');

assert.equal(submittedProfile.education,'Degree');
assert.equal(submittedProfile.employment_history,'Engineer');
assert.equal(submittedProfile.skills,'AutoCAD');
assert.equal(submittedProfile.qualifications,'Certificate');
assert.equal(submittedProfile.job_preferences,'Full-time');
console.log('PASS extended candidate profile save payload');

const completenessStart=source.indexOf('function profileCompletenessPercent(values){');
const completenessEnd=source.indexOf('function openProfileModal()',completenessStart);
assert.ok(completenessStart>=0&&completenessEnd>completenessStart);
const completenessIds=['profName','profPhone','profLocation','profBio','profDiscipline','profExp','prof_education','prof_employment_history','prof_skills','prof_qualifications','prof_job_preferences'];
const completenessFields=Object.fromEntries(completenessIds.map(id=>[id,{value:''}]));
completenessFields.profileCompleteness={value:0};
completenessFields.profileCompletenessText={textContent:''};
const completenessContext={$:id=>completenessFields[id],tr:x=>x};
runInNewContext(source.slice(completenessStart,completenessEnd),completenessContext);
completenessContext.updateProfileCompleteness();
assert.equal(completenessFields.profileCompleteness.value,0);
completenessFields.profName.value='Candidate';
completenessFields.profBio.value='   ';
completenessContext.updateProfileCompleteness();
assert.equal(completenessFields.profileCompleteness.value,9);
for(const id of completenessIds)completenessFields[id].value='filled';
completenessContext.updateProfileCompleteness();
assert.equal(completenessFields.profileCompleteness.value,100);
assert.match(completenessFields.profileCompletenessText.textContent,/Optional fields/);
console.log('PASS profile completeness empty, partial, whitespace and full states');

const cvStart=source.indexOf('async function readPrivateCandidateCv(){');
const cvEnd=source.indexOf('let candidateCvBusy=null;',cvStart);
assert.ok(cvStart>=0&&cvEnd>cvStart);
const goodCv=new Blob(['%PDF-1.7\nfixture'],{type:'application/pdf'});
const badCv=new Blob(['not a PDF'],{type:'application/pdf'});
let cvRequests=[];
const cvContext={Blob,account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,api:async(...args)=>{cvRequests.push(args);return goodCv;}};
runInNewContext(source.slice(cvStart,cvEnd),cvContext);
await assert.rejects(cvContext.savePrivateCandidateCv(badCv),/Invalid PDF/);
await assert.rejects(cvContext.savePrivateCandidateCv(new Blob(['%PDF-'],{type:'text/plain'})),/Select a PDF/);
await assert.rejects(cvContext.savePrivateCandidateCv(new Blob([new Uint8Array(10485761)],{type:'application/pdf'})),/Select a PDF/);
assert.equal(cvRequests.length,0);
await cvContext.savePrivateCandidateCv(goodCv);
assert.equal(cvRequests[0][0],'/storage/v1/object/candidate-cvs/owner/cv.pdf');
assert.equal(cvRequests[0][1],'POST');
assert.equal(cvRequests[0][4],true);
assert.equal(await cvContext.readPrivateCandidateCv(),goodCv);
assert.equal(cvRequests[1][0],'/storage/v1/object/authenticated/candidate-cvs/owner/cv.pdf');
cvContext.currentUser={id:'other'};
await assert.rejects(cvContext.readPrivateCandidateCv(),/Sign in/);
await assert.rejects(cvContext.savePrivateCandidateCv(goodCv),/Sign in/);
assert.equal(cvRequests.length,2);
cvContext.currentUser={id:'owner'};
cvContext.api=async()=>badCv;
await assert.rejects(cvContext.readPrivateCandidateCv(),/Invalid stored PDF/);
let finishCv;
cvContext.api=()=>new Promise(resolve=>{finishCv=resolve});
const pendingCv=cvContext.readPrivateCandidateCv();
cvContext.sessionGeneration++;
finishCv(goodCv);
await assert.rejects(pendingCv,/Account changed/);
console.log('PASS private CV validation, upload path, retrieval and stale account rejection');

const catalogStart=source.indexOf(' function loadCatalog()'),catalogEnd=source.indexOf(' function parseCsv(',catalogStart);
assert.ok(catalogStart>=0&&catalogEnd>catalogStart);
const catalogFields={smartJob:{value:'0',replaceChildren(...options){this.options=options;this.value=options[0]?.value||'';}},smartDraft:{value:''},smartDraftBox:{hidden:true},smartMatch:{textContent:''}};
const catalogJob={id:'job-a',title:'Engineer',company:'QA Employer',location:'Phnom Penh',approved:true,status:'approved',expires_at:null,description:'Original'};
const catalogOther={id:'job-b',title:'Designer',company:'Other Employer',location:'Phnom Penh',approved:true,status:'approved',expires_at:null};
const catalogCtx={tr:x=>x,currentVacancyExpiry:v=>v===null,catalog:[],jobs:[],serverSearchRows:[],sharedJobs:[catalogJob],imported:()=>[],isExpired:()=>false,el:id=>catalogFields[id],Option:function(label,value){this.label=label;this.value=value;}};
runInNewContext(source.slice(catalogStart,catalogEnd),catalogCtx);
catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Keep my unsaved message';catalogFields.smartDraftBox.hidden=false;catalogFields.smartMatch.textContent='Match';
catalogCtx.sharedJobs=[catalogOther,{...catalogJob}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartJob.value,'1');assert.equal(catalogFields.smartDraft.value,'Keep my unsaved message');assert.equal(catalogFields.smartDraftBox.hidden,false);
catalogCtx.sharedJobs=[catalogOther,{...catalogJob,description:'Changed'}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'Keep my unsaved message');assert.equal(catalogFields.smartDraftBox.hidden,false);
assert.equal(catalogFields.smartJob.value,'');assert.match(catalogFields.smartMatch.textContent,/without a selected vacancy/);
catalogFields.smartDraft.value='';
catalogCtx.sharedJobs=[catalogJob];catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Unsaved';catalogCtx.sharedJobs=[catalogJob,{...catalogJob}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'Unsaved');assert.equal(catalogFields.smartJob.value,'');
catalogFields.smartDraft.value='';
catalogCtx.sharedJobs=[catalogJob];catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Unsaved';catalogCtx.sharedJobs=[catalogOther];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'Unsaved');assert.equal(catalogFields.smartJob.value,'');
catalogFields.smartDraft.value='';
console.log('PASS catalog refresh retains only unique unchanged vacancy editor context');

const clearDraftStart=source.indexOf(' function clearDraft()'),clearDraftEnd=source.indexOf(' function savedRecommendationSkills(',clearDraftStart);
assert.ok(clearDraftStart>=0&&clearDraftEnd>clearDraftStart);
const clearDraftFields={smartDiscardDraft:{},smartResume:{},smartJob:{},smartDraft:{value:'Prior vacancy content'},smartDraftBox:{hidden:false},smartMatch:{textContent:'Old match'}};
const switchSource=source.slice(source.indexOf(' function switchDraftVacancy('),source.indexOf(' function vacancyKey(job){'));
const switchCtx={el:id=>clearDraftFields[id],sessionGeneration:1,catalog:[{},{}],tr:x=>x,confirm:()=>true,availableVacancy:()=>true};
const resetReviewSource=source.slice(source.indexOf(' function resetVacancyReview('),source.indexOf(' function availableVacancy('));
runInNewContext(resetReviewSource+switchSource+source.slice(clearDraftStart,clearDraftEnd),switchCtx);
assert.equal(typeof clearDraftFields.smartDiscardDraft.onclick,'function');
clearDraftFields.smartJob.previousVacancy=clearDraftFields.smartJob.value='0';
for(const cv of ['Updated CV','','CV កម្ពុជា','简历']){
 clearDraftFields.smartResume.value=cv;
 clearDraftFields.smartResume.oninput();
 assert.equal(clearDraftFields.smartDraft.value,'Prior vacancy content');
 assert.equal(clearDraftFields.smartDraftBox.hidden,false);
 assert.equal(clearDraftFields.smartMatch.textContent,'');
 assert.equal(clearDraftFields.smartJob.value,'0');
}
clearDraftFields.smartJob.value='1';
clearDraftFields.smartMatch.textContent='Previous match';
clearDraftFields.smartJob.onchange({currentTarget:clearDraftFields.smartJob});
assert.equal(clearDraftFields.smartDraft.value,'');
assert.equal(clearDraftFields.smartDraftBox.hidden,true);
assert.equal(clearDraftFields.smartMatch.textContent,'');
console.log('PASS CV edits preserve the application message and confirmed vacancy changes clear it');
const translateStart=source.indexOf(' let revision=0;\n function updateTranslation()'),translateEnd=source.indexOf(' const buttons=[...el(\'smartOptions\')',translateStart);
assert.ok(translateStart>=0&&translateEnd>translateStart);
const translateFields={smartText:{value:'Private fixture',addEventListener(){}},smartFrom:{value:'en',addEventListener(){}},smartTo:{value:'km',addEventListener(){}},smartOnline:{},smartTranslation:{textContent:''},smartLocal:{}};
let translateRelease,translateDestroyed=0;
const translateContext={URL,URLSearchParams,el:id=>translateFields[id],sessionGeneration:1,applyFormRevision:1,account:null,currentUser:null,Translator:{availability:async()=> 'available',create:async()=>({translate:()=>new Promise(resolve=>{translateRelease=resolve;}),destroy:()=>{translateDestroyed++;}})}};
runInNewContext(source.slice(translateStart,translateEnd),translateContext);
for(const change of ['account','reset','text','language','none']){
 translateFields.smartText.value='Private fixture';translateFields.smartTo.value='km';translateFields.smartTranslation.textContent='';translateRelease=null;
 const pending=translateFields.smartLocal.onclick();
 for(let i=0;i<8&&!translateRelease;i++)await Promise.resolve();
 assert.equal(typeof translateRelease,'function');
 if(change==='account')translateContext.sessionGeneration++;
 if(change==='reset')translateContext.applyFormRevision++;
 if(change==='text')translateFields.smartText.value='New content';
 if(change==='language')translateFields.smartTo.value='zh-CN';
 translateFields.smartTranslation.textContent='';
 translateRelease('Translated private fixture');await pending;
 assert.equal(translateFields.smartTranslation.textContent,change==='none'?'Translated private fixture':'');
}
assert.equal(translateDestroyed,5);
console.log('PASS translation stale account, reset, input and language response isolation');
const externalTranslations=[];let externalConsent=false,externalPrompts=0,externalPrevented=0;
translateContext.confirm=()=>{externalPrompts++;return externalConsent;};
translateContext.tr=english=>english;
translateContext.window={open:(...args)=>externalTranslations.push(args)};
translateFields.smartText.value='Private CV & contact details';
translateFields.smartFrom.value='en';translateFields.smartTo.value='km';
translateContext.updateTranslation();
assert.equal(translateFields.smartOnline.href,'https://translate.google.com/');
assert.equal(translateFields.smartOnline.hidden,false);
const externalClick=()=>translateFields.smartOnline.onclick({preventDefault(){externalPrevented++;}});
externalClick();assert.equal(externalPrompts,1);assert.equal(externalTranslations.length,0);
externalConsent=true;externalClick();
assert.equal(externalPrompts,2);assert.equal(externalPrevented,2);assert.equal(externalTranslations.length,1);
const externalUrl=new URL(externalTranslations[0][0]);
assert.equal(externalUrl.origin,'https://translate.google.com');
assert.equal(externalUrl.searchParams.get('text'),'Private CV & contact details');
assert.equal(externalUrl.searchParams.get('sl'),'en');assert.equal(externalUrl.searchParams.get('tl'),'km');
assert.equal(externalTranslations[0][2],'noopener,noreferrer');
assert.equal(translateFields.smartOnline.href,'https://translate.google.com/');
for(const invalid of [{text:'',from:'en',to:'km'},{text:'x'.repeat(10001),from:'en',to:'km'},{text:'CV',from:'invalid',to:'km'},{text:'CV',from:'en',to:'en'}]){
 translateFields.smartText.value=invalid.text;translateFields.smartFrom.value=invalid.from;translateFields.smartTo.value=invalid.to;
 translateContext.updateTranslation();assert.equal(translateFields.smartOnline.hidden,true);externalClick();
}
assert.equal(externalTranslations.length,1);assert.equal(externalPrompts,2);
const mutations=[
 ()=>translateContext.sessionGeneration++,
 ()=>translateContext.applyFormRevision++,
 ()=>{translateContext.account={user:{id:'candidate-b'}};},
 ()=>{translateContext.currentUser={id:'candidate-b'};},
 ()=>{translateFields.smartText.value='Different text';},
 ()=>{translateFields.smartFrom.value='zh-CN';},
 ()=>{translateFields.smartTo.value='zh-CN';},
 ()=>{translateFields.smartOnline.hidden=true;},
 ()=>translateContext.updateTranslation()
];
for(const mutate of mutations){
 translateContext.account={user:{id:'candidate-a'}};translateContext.currentUser={id:'candidate-a'};
 translateFields.smartText.value='Synthetic consent fixture';translateFields.smartFrom.value='en';translateFields.smartTo.value='km';translateContext.updateTranslation();
 translateContext.confirm=()=>{mutate();return true;};
 externalClick();assert.equal(externalTranslations.length,1,'Changed context must invalidate consent');
}
translateContext.account={user:{id:'candidate-b'}};translateContext.currentUser={id:'candidate-b'};
translateFields.smartText.value='Synthetic new candidate text';translateFields.smartFrom.value='en';translateFields.smartTo.value='km';translateContext.updateTranslation();
translateContext.confirm=()=>true;externalClick();
assert.equal(externalTranslations.length,2);assert.equal(new URL(externalTranslations[1][0]).searchParams.get('text'),'Synthetic new candidate text');
console.log('PASS external translation consent revalidation, cross-account rejection and fresh consent positive control');
translateFields.smartText.value='x'.repeat(10001);translateFields.smartFrom.value='en';translateFields.smartTo.value='km';
await translateFields.smartLocal.onclick();assert.match(translateFields.smartTranslation.textContent,/10,000 characters/);
console.log('PASS explicit external translation consent, private text excluded from link, input limits and supported languages');

const draftStart=source.indexOf(' function draftContext()'),draftEnd=source.indexOf(" handle('cloudSubmit'",draftStart);
assert.ok(draftStart>=0&&draftEnd>draftStart);
const draftFields={smartResume:{value:'Original CV'},smartDraft:{value:'Original message'},smartDraftBox:{hidden:true},
 smartMatch:{textContent:'Old result'},smartPreparation:{hidden:false,open:true},smartPreparationText:{textContent:'Old advice'},
 smartRecommendResults:{count:1,replaceChildren(){this.count=0;}},smartRecommendStatus:{textContent:'Old suggestions'}};
let draftJob={cloudId:'job-1'},draftHandlers={},draftCalls=[],draftStatuses=[],draftMutation=()=>{},draftRows=[{cv:'Restored CV',message:'Restored message'}];
const draftCtx={tr:english=>english,selectedCloudJob:()=>draftJob,account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>draftFields[id],handle:(id,fn)=>{draftHandlers[id]=fn;},status:m=>draftStatuses.push(m),api:async(...args)=>{draftCalls.push(args);draftMutation();return draftRows;}};
runInNewContext(source.slice(draftStart,draftEnd),draftCtx);
let restorePrompts=0;
draftCtx.confirm=()=>{restorePrompts++;return true;};
await draftHandlers.cloudLoad();
assert.equal(restorePrompts,1);
assert.equal(draftFields.smartResume.value,'Restored CV');
assert.equal(draftFields.smartDraft.value,'Restored message');
assert.match(draftCalls[0][0],/owner_id=eq.owner/);
assert.equal(draftFields.smartMatch.textContent,'');
assert.deepEqual(draftFields.smartPreparation,{hidden:true,open:false});
assert.equal(draftFields.smartPreparationText.textContent,'');
assert.equal(draftFields.smartRecommendResults.count,0);
assert.equal(draftFields.smartRecommendStatus.textContent,'');
for(const change of ['account','vacancy','edit']){
 draftFields.smartResume.value='Working CV';draftFields.smartDraft.value='Working message';
 draftFields.smartMatch.textContent='Keep comparison';draftStatuses=[];
 draftCtx.confirm=()=>{
   if(change==='account')draftCtx.sessionGeneration++;
   if(change==='vacancy')draftJob={cloudId:'job-2'};
   if(change==='edit')draftFields.smartResume.value='New edit';
   return true;
 };
 await draftHandlers.cloudLoad();
 assert.equal(draftFields.smartResume.value,change==='edit'?'New edit':'Working CV');
 assert.equal(draftFields.smartDraft.value,'Working message');
 assert.equal(draftFields.smartMatch.textContent,'Keep comparison');
 assert.equal(draftStatuses.length,0);
 draftJob={cloudId:'job-1'};
}
draftCtx.confirm=()=>assert.fail('Unexpected restore confirmation for stale or invalid data');
for(const changed of ['account','vacancy','vacancy-details','edit','role']){
 draftFields.smartResume.value='Original CV';draftFields.smartDraft.value='Original message';draftFields.smartDraftBox.hidden=true;draftStatuses=[];
 draftFields.smartMatch.textContent='Current result';draftFields.smartRecommendResults.count=1;
 draftMutation=()=>{if(changed==='account')draftCtx.sessionGeneration++;if(changed==='vacancy')draftJob={cloudId:'job-2'};if(changed==='vacancy-details')draftJob={cloudId:'job-1',title:'Changed vacancy'};if(changed==='edit')draftFields.smartDraft.value='New edit';if(changed==='role')draftCtx.canApplyAsCandidate=()=>false;};
 await draftHandlers.cloudLoad();
 assert.equal(draftFields.smartMatch.textContent,'Current result');
 assert.equal(draftFields.smartRecommendResults.count,1);
 assert.equal(draftFields.smartResume.value,'Original CV');
 assert.equal(draftFields.smartDraft.value,changed==='edit'?'New edit':'Original message');
 assert.equal(draftFields.smartDraftBox.hidden,true);assert.equal(draftStatuses.length,0);
 draftJob={cloudId:'job-1'};draftCtx.canApplyAsCandidate=()=>true;
}
draftMutation=()=>{};draftRows=[{cv:123,message:'invalid'}];await assert.rejects(draftHandlers.cloudLoad(),/Invalid draft response/);
draftFields.smartResume.value='Original CV';draftFields.smartDraft.value='Original message';
draftStatuses=[];draftMutation=()=>{draftCtx.sessionGeneration++;};await draftHandlers.cloudSave();assert.equal(draftStatuses.length,0);
draftMutation=()=>{};await draftHandlers.cloudSave();assert.equal(draftStatuses.at(-1),'Private draft saved.');
assert.equal(draftCalls.at(-1)[2].owner_id,'owner');
for(const character of ['A','ក','中','😀']){
 draftFields.smartResume.value=character.repeat(50000);
 draftFields.smartDraft.value=character.repeat(10000);
 const before=draftCalls.length;
 await draftHandlers.cloudSave();
 assert.equal(draftCalls.length,before+1);
 draftFields.smartResume.value+=character;
 await assert.rejects(draftHandlers.cloudSave(),/Draft exceeds the limit/);
 assert.equal(draftCalls.length,before+1);
 draftFields.smartResume.value=character;
 draftFields.smartDraft.value+=character;
 await assert.rejects(draftHandlers.cloudSave(),/Draft exceeds the limit/);
 assert.equal(draftCalls.length,before+1);
}
draftFields.smartResume.value='   ';draftFields.smartDraft.value='Message';
await assert.rejects(draftHandlers.cloudSave(),/Enter CV text/);
draftCtx.canApplyAsCandidate=()=>false;await assert.rejects(draftHandlers.cloudLoad(),/Verified candidate/);
draftCtx.canApplyAsCandidate=()=>true;
draftFields.smartResume.value='Keep CV';draftFields.smartDraft.value='Keep message';
let draftDeleteConsent=false;
draftCtx.confirm=()=>draftDeleteConsent;
draftMutation=()=>{};
const deleteBefore=draftCalls.length;
await draftHandlers.cloudDeleteDraft();assert.equal(draftCalls.length,deleteBefore);
draftDeleteConsent=true;draftRows=[];draftStatuses=[];
await draftHandlers.cloudDeleteDraft();
assert.equal(draftCalls.at(-2)[1],'DELETE');
assert.match(draftCalls.at(-2)[0],/owner_id=eq.owner&job_id=eq.job-1/);
assert.match(draftCalls.at(-1)[0],/select=job_id&limit=1/);
assert.match(draftStatuses.at(-1),/Saved draft removed/);
assert.equal(draftFields.smartResume.value,'Keep CV');assert.equal(draftFields.smartDraft.value,'Keep message');
draftRows=[{job_id:'job-1'}];await assert.rejects(draftHandlers.cloudDeleteDraft(),/Draft deletion not confirmed/);
draftRows=[];draftStatuses=[];draftMutation=()=>{draftCtx.sessionGeneration++;};
const staleDeleteBefore=draftCalls.length;
await draftHandlers.cloudDeleteDraft();assert.equal(draftCalls.length,staleDeleteBefore+1);assert.equal(draftStatuses.length,0);
draftMutation=()=>{};draftRows=[];draftStatuses=[];
const originalDraftApi=draftCtx.api;
let releaseDraft;
draftCtx.api=async(...args)=>{
 if(args[1]==='POST')await new Promise(resolve=>{releaseDraft=resolve;});
 return originalDraftApi(...args);
};
const pendingDraftSave=draftHandlers.cloudSave();
assert.equal(typeof releaseDraft,'function');
await assert.rejects(draftHandlers.cloudLoad(),/Another draft operation/);
await assert.rejects(draftHandlers.cloudDeleteDraft(),/Another draft operation/);
await assert.rejects(draftHandlers.cloudSave(),/Another draft operation/);
releaseDraft();await pendingDraftSave;
assert.match(draftStatuses.at(-1),/Private draft saved/);
draftCtx.api=async()=>{throw Error('Network interrupted');};
await assert.rejects(draftHandlers.cloudSave(),/Network interrupted/);
draftCtx.api=originalDraftApi;
await draftHandlers.cloudDeleteDraft();
assert.match(draftStatuses.at(-1),/Saved draft removed/);
console.log('PASS private draft operation serialization and lock recovery after failure');
console.log('PASS private draft deletion consent, ownership, confirmation and stale account safeguards');
console.log('PASS private draft ownership, stale session, vacancy and input safeguards');

const cloudCvSubmitStart=source.indexOf("handle('cloudSubmit',async()=>{");
const cloudCvSubmitEnd=source.indexOf('const hiringStages=',cloudCvSubmitStart);
assert.ok(cloudCvSubmitStart>=0&&cloudCvSubmitEnd>cloudCvSubmitStart);
const cloudCvJob={cloudId:'job-1',company_id:'company-1',created_by:'employer-1',company:'QA Company',companies:{name:'QA Company'}};
let cloudCvHandler,cloudCvCalls=[],cloudCvMessages=[],cloudCvConsent=true,cloudCvDuplicate=false,cloudCvReadCount=0,cloudCvRpcFailure=false,cloudCvCommitted=false;
let liveVacancy={id:'job-1',status:'approved',expires_at:null,company_id:'company-1',created_by:'employer-1',companies:{id:'company-1',name:'QA Company',owner_id:'employer-1',verification_status:'verified'}};
let vacancyChecks=0;
const cloudCvContext={
 refreshApplicationDashboards:()=>{},
 tr: english => english,
 handle:(id,fn)=>{assert.equal(id,'cloudSubmit');cloudCvHandler=fn;},
 selectedCloudJob:()=>cloudCvJob,account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,
 canApplyAsCandidate:()=>true,el:()=>({value:'Test cover letter'}),confirm:()=>cloudCvConsent,
 readPrivateCandidateCv:async()=>{cloudCvReadCount++;return goodCv;},crypto:{randomUUID:()=> 'submission-1'},
 status:message=>cloudCvMessages.push(message),
 api:async(path,method,data)=>{
   cloudCvCalls.push({path,method,data});
   if(path.startsWith('/rest/v1/jobs?')){vacancyChecks++;return liveVacancy?[liveVacancy]:[];}
   if(path.includes('job_id=eq.'))return cloudCvDuplicate?[{id:'existing'}]:[];
   if(path.includes('/rpc/')){if(cloudCvRpcFailure)throw Error('Network interruption');return 'submission-1';}
   if(path.includes('id=eq.submission-1'))return cloudCvCommitted?[{id:'submission-1',applicant_id:'owner',job_id:'job-1',company_id:'company-1'}]:[];
   return {};
 }
};
const liveCheckStart=source.indexOf('async function verifyApplicationVacancy('),liveCheckEnd=source.indexOf('function credentials(',liveCheckStart);
assert.ok(liveCheckStart>=0&&liveCheckEnd>liveCheckStart);
const liveExpiryStart=source.indexOf(' function vacancyPublicationKey('),liveExpiryEnd=source.indexOf(' function vacancyAfter(',liveExpiryStart);
assert.ok(liveExpiryStart>=0&&liveExpiryEnd>liveExpiryStart);
const handoffLockStart=source.indexOf('let candidateCvBusy=null;'),handoffLockEnd=source.indexOf('async function candidateCvAction(',handoffLockStart);
assert.ok(handoffLockStart>=0&&handoffLockEnd>handoffLockStart);
cloudCvContext.candidateCvError=error=>error.message;
runInNewContext(source.slice(handoffLockStart,handoffLockEnd)+'\n'+source.slice(liveExpiryStart,liveExpiryEnd)+'\n'+source.slice(liveCheckStart,liveCheckEnd)+'\n'+source.slice(cloudCvSubmitStart,cloudCvSubmitEnd),cloudCvContext);
cloudCvConsent=false;await cloudCvHandler();assert.equal(cloudCvCalls.length,0);assert.equal(cloudCvReadCount,0);

for(const unfinished of ['[Add truthful, relevant experience and skills]','[Your name]','[សូមបន្ថែមបទពិសោធន៍ និងជំនាញពិតដែលពាក់ព័ន្ធ]','[ឈ្មោះរបស់អ្នក]','[请填写真实且相关的工作经历和技能]','[您的姓名]','［YOUR  NAME］']){
 let consentCalls=0;
 cloudCvContext.el=()=>({value:'My application '+unfinished});
 cloudCvContext.confirm=()=>{consentCalls++;return true;};
 await assert.rejects(cloudCvHandler(),/Replace the application message placeholders/);
 assert.equal(consentCalls,0);assert.equal(cloudCvCalls.length,0);assert.equal(cloudCvReadCount,0);
}
cloudCvContext.el=()=>({value:'Test cover letter'});cloudCvContext.confirm=()=>cloudCvConsent;
console.log('PASS unfinished multilingual application templates blocked before confirmation and CV sharing');

cloudCvConsent=true;cloudCvDuplicate=true;await assert.rejects(cloudCvHandler(),/already exists/);assert.equal(cloudCvReadCount,0);
cloudCvDuplicate=false;
const approvedVacancy=liveVacancy;
for(const fixture of [null,{...approvedVacancy,status:'pending'},{...approvedVacancy,expires_at:'2000-01-01T00:00:00Z'},{...approvedVacancy,company_id:'changed'},{...approvedVacancy,companies:{id:'company-1',name:'Changed'}},{...approvedVacancy,companies:{...approvedVacancy.companies,verification_status:'rejected'}},{...approvedVacancy,created_by:'other'},{...approvedVacancy,created_by:'other',companies:{...approvedVacancy.companies,owner_id:'other'}},{...approvedVacancy,expires_at:'2099-02-29T04:00:00Z'},{...approvedVacancy,expires_at:''},{...approvedVacancy,expires_at:undefined},{...approvedVacancy,expires_at:'invalid'}]){
 liveVacancy=fixture;cloudCvCalls=[];await assert.rejects(cloudCvHandler(),/Vacancy unavailable/);assert.equal(cloudCvReadCount,0);assert.equal(cloudCvCalls.length,2);
}
liveVacancy=approvedVacancy;cloudCvCalls=[];vacancyChecks=0;await cloudCvHandler();assert.equal(vacancyChecks,3);
assert.equal(cloudCvCalls[3].path,'/storage/v1/object/application-documents/owner/submission-1/cv.pdf');
assert.equal(cloudCvCalls[3].method,'POST');assert.equal(cloudCvCalls[3].data,goodCv);
assert.ok(cloudCvCalls[4].path.startsWith('/rest/v1/jobs?'));
assert.equal(cloudCvCalls[5].path,'/rest/v1/rpc/submit_application_with_cv_verified');
assert.equal(cloudCvCalls[5].data.p_company_id,'company-1');assert.equal(cloudCvCalls[5].data.p_company_name,'QA Company');
assert.equal(cloudCvCalls[5].data.p_job_id,'job-1');assert.equal(cloudCvCalls[5].data.p_application_id,'submission-1');
assert.match(cloudCvMessages.at(-1),/Application submitted/);
cloudCvCalls=[];cloudCvMessages=[];
cloudCvContext.readPrivateCandidateCv=async()=>{liveVacancy={...approvedVacancy,status:'pending'};return goodCv;};
await assert.rejects(cloudCvHandler(),/Vacancy unavailable/);
assert.equal(cloudCvCalls.filter(call=>call.path.startsWith('/rest/v1/jobs?')).length,2);
assert.equal(cloudCvCalls.some(call=>call.path.startsWith('/storage/')||call.path.includes('/rpc/')),false);
assert.equal(cloudCvMessages.length,0);
liveVacancy=approvedVacancy;
cloudCvContext.readPrivateCandidateCv=async()=>{cloudCvReadCount++;return goodCv;};
for(const changed of ['vacancy','vacancy-details','message']){
 cloudCvCalls=[];cloudCvMessages=[];
 cloudCvContext.readPrivateCandidateCv=async()=>{
   if(changed==='vacancy')cloudCvContext.selectedCloudJob=()=>({...cloudCvJob,cloudId:'different-job'});
   else if(changed==='vacancy-details')cloudCvContext.selectedCloudJob=()=>({...cloudCvJob,company:'Changed company'});
   else cloudCvContext.el=()=>({value:'Changed cover letter'});
   return goodCv;
 };
 await cloudCvHandler();
 assert.equal(cloudCvCalls.some(call=>call.path.startsWith('/storage/')||call.path.includes('/rpc/')),false);
 assert.equal(cloudCvMessages.length,0);
 cloudCvContext.selectedCloudJob=()=>cloudCvJob;
 cloudCvContext.el=()=>({value:'Test cover letter'});
}
cloudCvContext.readPrivateCandidateCv=async()=>{cloudCvReadCount++;return goodCv;};
const originalCloudCvApi=cloudCvContext.api;
for(const changed of ['vacancy','message','account']){
 cloudCvCalls=[];cloudCvMessages=[];
 const generationBefore=cloudCvContext.sessionGeneration;
 cloudCvContext.api=async(...args)=>{
   const result=await originalCloudCvApi(...args);
   if(args[0].startsWith('/storage/')){
     if(changed==='vacancy')cloudCvContext.selectedCloudJob=()=>({...cloudCvJob,cloudId:'different-job'});
     else if(changed==='message')cloudCvContext.el=()=>({value:'Changed during upload'});
     else cloudCvContext.sessionGeneration++;
   }
   return result;
 };
 await cloudCvHandler();
 assert.equal(cloudCvCalls.filter(call=>call.path.startsWith('/storage/')).length,1);
 assert.equal(cloudCvCalls.some(call=>call.path.includes('/rpc/')),false);
 if(changed==='account')assert.equal(cloudCvMessages.length,0);
 else assert.match(cloudCvMessages.at(-1),/Application cancelled.*unlinked CV attachments.*submission-1/);
 cloudCvContext.selectedCloudJob=()=>cloudCvJob;
 cloudCvContext.el=()=>({value:'Test cover letter'});
 cloudCvContext.sessionGeneration=generationBefore;
}
cloudCvContext.api=originalCloudCvApi;
for(const accountChanged of [false,true]){
 cloudCvCalls=[];cloudCvMessages=[];
 const generationBefore=cloudCvContext.sessionGeneration;
 cloudCvContext.api=async(...args)=>{
   const result=await originalCloudCvApi(...args);
   if(args[0].startsWith('/storage/')){
     if(accountChanged)cloudCvContext.sessionGeneration++;
     throw Error('Connection interrupted');
   }
   return result;
 };
 if(accountChanged)await cloudCvHandler();
 else await assert.rejects(cloudCvHandler(),/CV upload not confirmed.*No application submission was attempted.*submission-1/);
 assert.equal(cloudCvCalls.filter(call=>call.path.startsWith('/storage/')).length,1);
 assert.equal(cloudCvCalls.some(call=>call.path.includes('/rpc/')),false);
 assert.equal(cloudCvMessages.length,0);
 cloudCvContext.sessionGeneration=generationBefore;
}
cloudCvContext.api=originalCloudCvApi;
for(const changed of ['withdrawn','employer','network']){
 cloudCvCalls=[];cloudCvMessages=[];liveVacancy=approvedVacancy;
 cloudCvContext.api=async(...args)=>{
   if(changed==='network'&&args[0].startsWith('/rest/v1/jobs?')&&cloudCvCalls.some(call=>call.path.startsWith('/storage/')))throw Error('Network interruption');
   const result=await originalCloudCvApi(...args);
   if(args[0].startsWith('/storage/')){
     if(changed==='withdrawn')liveVacancy={...approvedVacancy,status:'closed'};
     if(changed==='employer')liveVacancy={...approvedVacancy,companies:{id:'company-1',name:'New employer'}};
   }
   return result;
 };
 await assert.rejects(cloudCvHandler(),/Vacancy could not be revalidated.*No application submission was attempted.*submission-1/);
 assert.equal(cloudCvCalls.filter(call=>call.path.startsWith('/storage/')).length,1);
 assert.equal(cloudCvCalls.some(call=>call.path.includes('/rpc/')),false);
}
liveVacancy=approvedVacancy;cloudCvContext.api=originalCloudCvApi;
cloudCvRpcFailure=true;cloudCvCommitted=false;cloudCvMessages=[];
await assert.rejects(cloudCvHandler(),/Submission not confirmed/);assert.equal(cloudCvMessages.length,0);
cloudCvCommitted=true;
for(const field of ['id','applicant_id','job_id','company_id','duplicate']){
 cloudCvMessages=[];
 cloudCvContext.api=async(...args)=>{
   const result=await originalCloudCvApi(...args);
   if(args[0].includes('id=eq.submission-1')){
     if(field==='duplicate')return [result[0],result[0]];
     return [{...result[0],[field]:'wrong'}];
   }
   return result;
 };
 await assert.rejects(cloudCvHandler(),/Submission not confirmed/);
 assert.equal(cloudCvMessages.length,0);
}
cloudCvContext.api=originalCloudCvApi;
await cloudCvHandler();assert.match(cloudCvMessages.at(-1),/Application submitted/);
cloudCvCalls=[];cloudCvMessages=[];
cloudCvContext.readPrivateCandidateCv=async()=>{cloudCvContext.sessionGeneration++;return goodCv;};
await cloudCvHandler();assert.equal(cloudCvCalls.length,2);assert.equal(cloudCvMessages.length,0);
console.log('PASS cloud CV submission consent, duplicates, independent attachment, uncertain response and stale account protection');
cloudCvRpcFailure=false;cloudCvCommitted=false;cloudCvCalls=[];cloudCvMessages=[];
const externalCvLock=cloudCvContext.acquireCandidateCvLock();
assert.ok(externalCvLock);
await assert.rejects(cloudCvHandler(),/Another CV operation is in progress/);
assert.equal(cloudCvCalls.length,0);
cloudCvContext.releaseCandidateCvLock(externalCvLock);
let finishHandoffRead,signalHandoffRead;
const handoffReadStarted=new Promise(resolve=>{signalHandoffRead=resolve;});
cloudCvContext.readPrivateCandidateCv=()=>new Promise(resolve=>{finishHandoffRead=resolve;signalHandoffRead();});
const pendingHandoff=cloudCvHandler();
await handoffReadStarted;
assert.equal(cloudCvContext.acquireCandidateCvLock(),null);
const pendingCalls=cloudCvCalls.length;
await assert.rejects(cloudCvHandler(),/Another CV operation is in progress/);
assert.equal(cloudCvCalls.length,pendingCalls);
cloudCvContext.sessionGeneration++;
const newerHandoffLock=cloudCvContext.acquireCandidateCvLock();
assert.ok(newerHandoffLock);
finishHandoffRead(goodCv);await pendingHandoff;
assert.equal(cloudCvContext.acquireCandidateCvLock(),null);
assert.equal(cloudCvCalls.some(call=>call.path.startsWith('/storage/')||call.path.includes('/rpc/')),false);
cloudCvContext.releaseCandidateCvLock(newerHandoffLock);
cloudCvContext.readPrivateCandidateCv=async()=>{throw Error('fixture read failed');};
await assert.rejects(cloudCvHandler(),/fixture read failed/);
const recoveredHandoffLock=cloudCvContext.acquireCandidateCvLock();
assert.ok(recoveredHandoffLock);cloudCvContext.releaseCandidateCvLock(recoveredHandoffLock);
console.log('PASS application handoff blocks concurrent CV access and duplicate submission, preserves newer session lock and recovers after failure');


const stageStart=source.indexOf(' const hiringStages='),stageEnd=source.indexOf(' async function reviewUnlinkedCvAttachments',stageStart);
assert.ok(stageStart>=0&&stageEnd>stageStart);
function stageNode(tag){return {tag,children:[],isConnected:true,disabled:false,textContent:'',append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;this.textContent='';},add(node){this.children.push(node);},setAttribute(){}};}
let stageRequests=[],stageNotices=[],stageAllowed=true,stageResponse=[{id:'app-1',status:'reviewing'}];
let applicationDashboardRefreshes=0;
const stageCtx={refreshApplicationDashboards:()=>{applicationDashboardRefreshes++;},document:{createElement:stageNode},Option:function(label,value){this.label=label;this.value=value;},URLSearchParams,locale:'en',tr:x=>x,sessionGeneration:1,account:{user:{id:'employer'}},currentUser:{id:'employer'},canPostAsEmployer:()=>stageAllowed,status:x=>stageNotices.push(x),api:async(...args)=>{stageRequests.push(args);return stageResponse;}};
runInNewContext(source.slice(stageStart,stageEnd),stageCtx);
const stageRow=()=>({id:'app-1',status:'submitted',applied_at:'2026-12-01T00:00:00Z',jobs:{title:'QA vacancy',companies:{name:'QA',owner_id:'employer'}},application_documents:[]});
stageAllowed=false;
assert.equal(stageCtx.displayApplication(stageRow(),'employer',1).children.some(x=>x.tag==='select'),false);
stageAllowed=true;
for(const response of [[{id:'app-1',status:'hired'}],[{id:'other',status:'reviewing'}],[],[{id:'app-1',status:'reviewing'}]]){
 const row=stageRow(),card=stageCtx.displayApplication(row,'employer',1);
 const select=card.children.find(x=>x.tag==='select'),save=card.children.find(x=>x.tag==='button');
 select.value='reviewing';stageResponse=response;stageNotices=[];
 await save.onclick();
 const valid=response.length===1&&response[0].id==='app-1'&&response[0].status==='reviewing';
 assert.equal(row.status,valid?'reviewing':'submitted');
 assert.match(stageNotices.at(-1),valid?/Hiring stage saved/:/Could not update hiring stage/);
}
const revokedCard=stageCtx.displayApplication(stageRow(),'employer',1);
stageAllowed=false;const beforeStage=stageRequests.length;
await revokedCard.children.find(x=>x.tag==='button').onclick();
assert.equal(stageRequests.length,beforeStage);
let withdrawalConsent=false,withdrawalRole=true;
stageCtx.account={user:{id:'candidate'}};stageCtx.currentUser={id:'candidate'};
stageCtx.canApplyAsCandidate=()=>withdrawalRole;stageCtx.confirm=()=>withdrawalConsent;
const candidateRow=()=>({...stageRow(),applicant_id:'candidate'});
const withdrawalButton=card=>card.children.find(x=>x.tag==='button'&&x.textContent==='Withdraw application');
for(const terminal of ['withdrawn','hired','rejected','draft']){
 assert.equal(withdrawalButton(stageCtx.displayApplication({...candidateRow(),status:terminal},'candidate',1)),undefined);
}
const row=candidateRow(),card=stageCtx.displayApplication(row,'candidate',1),button=withdrawalButton(card);
assert.ok(button);
const beforeWithdraw=stageRequests.length;
await button.onclick();assert.equal(stageRequests.length,beforeWithdraw);
withdrawalConsent=true;withdrawalRole=false;await button.onclick();assert.equal(stageRequests.length,beforeWithdraw);
withdrawalRole=true;
for(const response of [[],[{id:'app-1',applicant_id:'other',status:'withdrawn'}],[{id:'app-1',applicant_id:'candidate',status:'reviewing'}],[{id:'app-1',applicant_id:'candidate',status:'withdrawn'}]]){
 stageResponse=response;stageNotices=[];await button.onclick();
 const valid=response[0]?.applicant_id==='candidate'&&response[0]?.status==='withdrawn';
 assert.equal(row.status,valid?'withdrawn':'submitted');
 assert.match(stageNotices.at(-1),valid?/Application withdrawn/:/Withdrawal not confirmed/);
 assert.equal(Boolean(button.hidden),valid);
}
assert.match(stageRequests.at(-1)[0],/applicant_id=eq.candidate/);
assert.match(stageRequests.at(-1)[0],/status=eq.submitted/);
assert.equal(stageRequests.at(-1)[2].status,'withdrawn');
console.log('PASS candidate withdrawal consent, ownership, active status and exact response validation');
for(const stage of ['shortlisted','interview']){
 const candidate={...candidateRow(),status:stage};
 const panel=stageCtx.candidateInterviewPreparation(candidate,'candidate',true);
 assert.equal(panel.children[0].textContent,'Interview preparation');
 assert.match(panel.children[1].textContent,/not a confirmed interview appointment/);
 assert.equal(panel.children[2].children.length,3);
 assert.equal(stageCtx.candidateInterviewPreparation(candidate,'other',true),null);
 assert.equal(stageCtx.candidateInterviewPreparation(candidate,'candidate',false),null);
}
for(const stage of ['draft','submitted','reviewing','hired','rejected','withdrawn'])assert.equal(stageCtx.candidateInterviewPreparation({...candidateRow(),status:stage},'candidate',true),null);
const interviewRow={...candidateRow(),status:'interview'},interviewCard=stageCtx.displayApplication(interviewRow,'candidate',1);
const interviewPrep=interviewCard.children.find(n=>n.children[0]?.textContent==='Interview preparation');
assert.ok(interviewPrep);
stageResponse=[{id:'app-1',applicant_id:'candidate',status:'withdrawn'}];
await withdrawalButton(interviewCard).onclick();
assert.equal(interviewPrep.hidden,true);assert.equal(interviewPrep.children.length,0);
console.log('PASS candidate-only interview preparation guidance and withdrawal cleanup');
const historyCard=stageCtx.displayApplication(candidateRow(),'candidate',1);
const historyPanel=historyCard.children.find(x=>typeof x.ontoggle==='function');
const historyOutput=historyPanel.children[1];
const event={application_id:'app-1',old_status:'submitted',new_status:'reviewing',created_at:'2026-12-01T00:00:00Z'};
historyPanel.open=true;stageResponse=[event];await historyPanel.ontoggle();
assert.match(historyOutput.children[0].children[0].textContent,/Submitted → Reviewing/);
assert.match(stageRequests.at(-1)[0],/application_id=eq.app-1/);
assert.ok(!stageRequests.at(-1)[0].includes('changed_by'));
for(const bad of [{...event,application_id:'unrelated'},{...event,new_status:'invalid'},{...event,created_at:'invalid'}]){
 stageResponse=[bad];await historyPanel.ontoggle();assert.match(historyOutput.textContent,/Status history unavailable/);
}
stageResponse=[];await historyPanel.ontoggle();assert.match(historyOutput.textContent,/No recorded status changes/);
let finishHistory;stageCtx.api=()=>new Promise(resolve=>{finishHistory=resolve;});
const pendingHistory=historyPanel.ontoggle();historyPanel.open=false;await historyPanel.ontoggle();finishHistory([event]);await pendingHistory;
assert.equal(historyOutput.children.length,0);assert.equal(historyOutput.textContent,'');
console.log('PASS application status history scoped query, response validation and close cancellation');
historyPanel.open=true;withdrawalRole=false;
const historyCallsBefore=stageRequests.length;
await historyPanel.ontoggle();
assert.equal(stageRequests.length,historyCallsBefore);
assert.equal(historyOutput.children.length,0);
withdrawalRole=true;
let resolveRoleHistory;
stageCtx.api=()=>new Promise(resolve=>{resolveRoleHistory=resolve;});
const roleHistoryPending=historyPanel.ontoggle();
withdrawalRole=false;resolveRoleHistory([event]);await roleHistoryPending;
assert.equal(historyOutput.children.length,0);
withdrawalRole=true;
console.log('PASS application status history role revocation before and during retrieval');


stageCtx.api=async(url,method)=>{
 if(method==='PATCH')return [{id:'app-1',applicant_id:'candidate',status:'withdrawn'}];
 return [{...event,new_status:'withdrawn'}];
};
const refreshCard=stageCtx.displayApplication(candidateRow(),'candidate',1);
const refreshPanel=refreshCard.children.find(x=>typeof x.ontoggle==='function');
refreshPanel.open=true;
await withdrawalButton(refreshCard).onclick();
await Promise.resolve();
assert.match(refreshPanel.children[1].children[0].children[0].textContent,/Submitted → Withdrawn/);
stageCtx.account={user:{id:'employer'}};stageCtx.currentUser={id:'employer'};stageAllowed=true;
stageCtx.api=async(url,method)=>method==='PATCH'?[{id:'app-1',status:'reviewing'}]:[event];
const employerHistoryCard=stageCtx.displayApplication(stageRow(),'employer',1);
const employerHistoryPanel=employerHistoryCard.children.find(x=>typeof x.ontoggle==='function');
employerHistoryPanel.open=true;
employerHistoryCard.children.find(x=>x.tag==='select').value='reviewing';
await employerHistoryCard.children.find(x=>x.tag==='button').onclick();
await Promise.resolve();
assert.match(employerHistoryPanel.children[1].children[0].children[0].textContent,/Submitted → Reviewing/);
console.log('PASS open history refresh after confirmed withdrawal and employer stage update');

const trackerStart=source.indexOf(" async function openApplicationHistory(");
const trackerEnd=source.indexOf(" handle('cloudUpload',async()=>{",trackerStart);
assert.ok(trackerStart>=0&&trackerEnd>trackerStart);
function trackerNode(tag){const n=stageNode(tag);n.contains=function(node){return this===node||this.children.some(child=>child===node||child.contains?.(node));};return n;}
const trackerOutput=trackerNode('div');
let trackerHandler,trackerResponse,trackerQuery,trackerRendered=[];
const trackerCtx={canPostAsEmployer:()=>true,canApplyAsCandidate:()=>true,handle:(id,fn)=>{assert.equal(id,'cloudHistory');trackerHandler=fn;},requireUser:()=>{},account:{user:{id:'candidate'}},currentUser:{id:'candidate'},sessionGeneration:1,el:()=>trackerOutput,tr:x=>x,document:{createElement:trackerNode},applicationStageLabel:value=>value,hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],api:async url=>{trackerQuery=url;return trackerResponse;},displayApplication:(row,owner,generation)=>{trackerRendered.push([row.id,owner,generation]);return trackerNode('article');}};
const trackerOrderStart=source.indexOf(' function candidateApplicationPageOrdered('),trackerOrderEnd=source.indexOf(' function candidateApplicationHistorySnapshot(',trackerOrderStart);
const trackerClockStart=source.indexOf(' function vacancyPublicationKey('),trackerClockEnd=source.indexOf(' function currentVacancyExpiry(',trackerClockStart);
assert.ok(trackerOrderStart>=0&&trackerOrderEnd>trackerOrderStart&&trackerClockStart>=0&&trackerClockEnd>trackerClockStart);
const trackerOrderSource=source.slice(trackerClockStart,trackerClockEnd)+source.slice(trackerOrderStart,trackerOrderEnd);
runInNewContext(trackerOrderSource+source.slice(trackerStart,trackerEnd),trackerCtx);
const trackerId=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const trackerRow={id:trackerId(101),applicant_id:'candidate',status:'submitted',applied_at:'2026-12-01T00:00:00.123456+00:00'};
const trackerRoot=()=>trackerOutput.children[0];
const trackerButton=name=>trackerRoot().children.at(-1).children.find(n=>n.textContent===name);
for(const bad of [null,[null],[{...trackerRow,status:'invalid'}],[{...trackerRow,applied_at:'invalid'}],[{...trackerRow,id:'bad,id'}],[trackerRow,trackerRow]]){
 trackerResponse=bad;trackerRendered=[];await trackerHandler();
 assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);assert.equal(trackerRendered.length,0);
}
trackerResponse=Array.from({length:101},(_,i)=>({...trackerRow,id:trackerId(101-i)}));
await trackerHandler();
assert.equal(trackerRendered.length,100);
assert.match(trackerQuery,/order=applied_at.desc,id.desc&limit=101/);
const nextTracker=trackerButton('Next page');assert.ok(nextTracker);
trackerResponse=[{...trackerRow,id:trackerId(1)}];trackerRendered=[];
await nextTracker.onclick();
assert.equal(trackerRendered.length,1);assert.match(decodeURIComponent(trackerQuery),/applied_at\.lt\.2026-12-01T00:00:00\.123456\+00:00/);
assert.ok(decodeURIComponent(trackerQuery).includes('id.lt.'+trackerId(2)));
assert.equal(trackerButton('Next page'),undefined);
const previousTracker=trackerButton('Previous page');assert.ok(previousTracker);
trackerResponse=[];await previousTracker.onclick();assert.match(trackerRoot().children[0].textContent,/No applications/);
assert.ok(!trackerQuery.includes('&or='));
const trackerFilter=()=>trackerRoot().children.at(-1).children.find(n=>n.tag==='select');
trackerFilter().value='reviewing';trackerResponse=[{...trackerRow,status:'reviewing'}];
await trackerButton('Apply filter').onclick();
assert.match(trackerQuery,/&status=eq.reviewing/);
assert.ok(!trackerQuery.includes('&or='));
assert.equal(trackerFilter().value,'reviewing');
assert.equal(trackerButton('Previous page'),undefined);
const priorFilterQuery=trackerQuery;trackerFilter().value='bad,status';
await trackerButton('Apply filter').onclick();assert.equal(trackerQuery,priorFilterQuery);
trackerFilter().value='submitted';trackerResponse=[{...trackerRow,status:'reviewing'}];
await trackerButton('Apply filter').onclick();
assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
trackerResponse=[trackerRow];
await trackerRoot().children.find(n=>n.textContent==='Retry').onclick();
assert.match(trackerQuery,/&status=eq.submitted/);
trackerFilter().value='';await trackerButton('Apply filter').onclick();
assert.ok(!trackerQuery.includes('&status='));
const trackerDates=()=>trackerRoot().children.at(-1).children.filter(n=>n.tag==='label').map(n=>n.children[0]);
let [fromDate,toDate]=trackerDates();
fromDate.value='2026-12-02';toDate.value='2026-12-01';
const invalidDateQuery=trackerQuery;await trackerButton('Apply filter').onclick();
assert.equal(trackerQuery,invalidDateQuery);
fromDate.value='2026-02-30';toDate.value='';
await trackerButton('Apply filter').onclick();assert.equal(trackerQuery,invalidDateQuery);
fromDate.value='2026-12-01';toDate.value='2026-12-01';
trackerResponse=[trackerRow];await trackerButton('Apply filter').onclick();
assert.ok(decodeURIComponent(trackerQuery).includes('applied_at=gte.2026-11-30T17:00:00.000Z'));
assert.ok(decodeURIComponent(trackerQuery).includes('applied_at=lt.2026-12-01T17:00:00.000Z'));
assert.equal(trackerDates()[0].value,'2026-12-01');
assert.equal(trackerDates()[1].value,'2026-12-01');
trackerResponse=[{...trackerRow,applied_at:'2026-12-01T17:00:00Z'}];
await trackerButton('Apply filter').onclick();
assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
trackerResponse=[trackerRow];await trackerRoot().children.find(n=>n.textContent==='Retry').onclick();
await trackerButton('Clear filters').onclick();
assert.ok(!trackerQuery.includes('&applied_at='));
assert.equal(trackerDates()[0].value,'');assert.equal(trackerDates()[1].value,'');
console.log('PASS application date bounds, invalid date rejection, exclusive end and clear filters');

const trackerSearches=()=>trackerRoot().children.at(-1).children.filter(n=>n.tag==='label').map(n=>n.children[0]).filter(n=>n.type==='search');
let [titleSearchInput,companySearchInput]=trackerSearches();
titleSearchInput.value='  Site Engineer  ';companySearchInput.value='ក្រុមហ៊ុន';
trackerResponse=[{...trackerRow,jobs:{title:'Site Engineer',companies:{name:'ក្រុមហ៊ុន',owner_id:'owner'}}}];
await trackerButton('Apply filter').onclick();
assert.ok(decodeURIComponent(trackerQuery).includes('jobs!inner(title,companies!inner(name,owner_id))'));
assert.ok(decodeURIComponent(trackerQuery).includes('jobs.title=ilike.*Site Engineer*'));
assert.ok(decodeURIComponent(trackerQuery).includes('jobs.companies.name=ilike.*ក្រុមហ៊ុន*'));
assert.equal(trackerSearches()[0].value,'Site Engineer');
assert.equal(trackerSearches()[1].value,'ក្រុមហ៊ុន');
const priorSearchQuery=trackerQuery;
for(const invalid of ['*','%','_','x'.repeat(81)]){
 trackerSearches()[0].value=invalid;
 await trackerButton('Apply filter').onclick();assert.equal(trackerQuery,priorSearchQuery);
}
trackerSearches()[0].value='工程师';trackerSearches()[1].value='';
trackerResponse=[{...trackerRow,jobs:{title:'工程师'}}];await trackerButton('Apply filter').onclick();
assert.ok(decodeURIComponent(trackerQuery).includes('jobs!inner(title,companies(name,owner_id))'));
assert.ok(decodeURIComponent(trackerQuery).includes('jobs.title=ilike.*工程师*'));
assert.ok(!trackerQuery.includes('jobs.companies.name='));
trackerResponse=[trackerRow];await trackerButton('Apply filter').onclick();
assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
trackerResponse=[{...trackerRow,jobs:{title:'工程师'}}];
await trackerRoot().children.find(n=>n.textContent==='Retry').onclick();
trackerResponse=[trackerRow];await trackerButton('Clear filters').onclick();
assert.ok(!trackerQuery.includes('!inner'));assert.ok(!trackerQuery.includes('ilike.'));
assert.equal(trackerSearches()[0].value,'');
assert.equal(trackerSearches()[1].value,'');
console.log('PASS application title and company searches, multilingual input, wildcard rejection and reset');
const trackerReferenceInput=()=>trackerRoot().children.at(-1).children.filter(n=>n.tag==='label').map(n=>n.children[0]).find(n=>n.type==='text');
const beforeReferenceQuery=trackerQuery;
trackerReferenceInput().value='invalid,reference';await trackerButton('Apply filter').onclick();
assert.equal(trackerQuery,beforeReferenceQuery);
trackerReferenceInput().value=trackerRow.id;
trackerResponse=[trackerRow];await trackerButton('Apply filter').onclick();
assert.ok(trackerQuery.includes('&id=eq.'+trackerRow.id));assert.equal(trackerReferenceInput().value,trackerRow.id);
trackerResponse=[{...trackerRow,id:trackerId(999)}];
await trackerButton('Refresh applications').onclick();
assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
trackerResponse=[trackerRow];await trackerRoot().children.find(n=>n.textContent==='Retry').onclick();
assert.equal(trackerReferenceInput().value,trackerRow.id);
await trackerButton('Clear filters').onclick();
assert.ok(!trackerQuery.includes('&id=eq.'));assert.equal(trackerReferenceInput().value,'');
await trackerCtx.openApplicationHistory('submitted','mine');
trackerReferenceInput().value=trackerRow.id;
await trackerButton('Apply filter').onclick();
assert.ok(trackerQuery.includes('&applicant_id=eq.candidate'));assert.ok(trackerQuery.includes('&id=eq.'+trackerRow.id));
const staleReferenceRefresh=trackerButton('Refresh applications');
await trackerCtx.openApplicationHistory('','mine');
const refreshedOwnerQuery=trackerQuery;await staleReferenceRefresh.onclick();assert.equal(trackerQuery,refreshedOwnerQuery);
console.log('PASS exact application reference filter, refresh, response identity and stale action protection');




trackerResponse=[trackerRow];await trackerCtx.openApplicationHistory('submitted','mine');
assert.match(trackerQuery,/&applicant_id=eq.candidate/);assert.match(trackerQuery,/&status=eq.submitted/);
trackerResponse=[{...trackerRow,applicant_id:'other'}];await trackerCtx.openApplicationHistory('submitted','mine');
assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
const priorOwnerQuery=trackerQuery;trackerCtx.canApplyAsCandidate=()=>false;
await trackerCtx.openApplicationHistory('hired','mine');assert.equal(trackerQuery,priorOwnerQuery);
trackerCtx.canApplyAsCandidate=()=>true;
const receivedRow={...trackerRow,applicant_id:'other',jobs:{title:'Engineer',companies:{name:'Owned company',owner_id:'candidate'}}};
trackerResponse=[receivedRow];await trackerCtx.openApplicationHistory('submitted','received');
assert.match(trackerQuery,/&jobs.companies.owner_id=eq.candidate/);
assert.match(trackerQuery,/&status=neq.draft/);assert.match(trackerQuery,/&status=eq.submitted/);
assert.ok(trackerQuery.includes('jobs!inner(title,companies!inner(name,owner_id))'));
assert.ok(!trackerFilter().children.some(n=>n.value==='draft'));
for(const bad of [{...receivedRow,status:'draft'},{...receivedRow,jobs:{companies:{owner_id:'unrelated'}}}]){
 trackerResponse=[bad];await trackerCtx.openApplicationHistory('','received');
 assert.match(trackerRoot().children[0].textContent,/Application history unavailable/);
}
const priorEmployerQuery=trackerQuery;trackerCtx.canPostAsEmployer=()=>false;
await trackerCtx.openApplicationHistory('','received');assert.equal(trackerQuery,priorEmployerQuery);
trackerCtx.canPostAsEmployer=()=>true;
let rejectTracker;
trackerCtx.api=()=>new Promise((resolve,reject)=>{rejectTracker=reject;});
const pendingTracker=trackerHandler();trackerCtx.sessionGeneration++;trackerOutput.replaceChildren(trackerNode('div'));
const newTrackerRoot=trackerRoot();newTrackerRoot.textContent='New account';
rejectTracker(Error('old request'));await pendingTracker;
assert.equal(trackerRoot().textContent,'New account');
console.log('PASS application tracker validation, cursor pagination and stale error suppression');

{
 // CAN-R06-P: role loss clears rendered private records and invalidates pending requests.
 trackerCtx.api=async()=>[trackerRow];
 trackerCtx.canApplyAsCandidate=()=>true;
 await trackerCtx.openApplicationHistory('','mine');
 assert.ok(trackerOutput.children.length===1);
 const oldCandidateRefresh=trackerButton('Refresh applications');
 trackerCtx.canApplyAsCandidate=()=>false;
 trackerCtx.clearCandidateHistoryIfRevoked();
 assert.equal(trackerOutput.children.length,0);
 trackerCtx.canApplyAsCandidate=()=>true;
 let staleRequests=0;
 trackerCtx.api=async()=>{staleRequests++;return [trackerRow];};
 await oldCandidateRefresh.onclick();
 assert.equal(staleRequests,0);
 let resolvePrivatePage;
 trackerCtx.api=()=>new Promise(resolve=>{resolvePrivatePage=resolve;});
 const privatePagePending=trackerCtx.openApplicationHistory('','mine');
 trackerCtx.canApplyAsCandidate=()=>false;
 trackerCtx.clearCandidateHistoryIfRevoked();
 trackerCtx.canApplyAsCandidate=()=>true;
 resolvePrivatePage([trackerRow]);await privatePagePending;
 assert.equal(trackerOutput.children.length,0);
 trackerCtx.api=async()=>[trackerRow];
 await trackerCtx.openApplicationHistory('','all');
 trackerCtx.canApplyAsCandidate=()=>false;
 trackerCtx.clearCandidateHistoryIfRevoked();
 assert.equal(trackerOutput.children.length,0);
 trackerCtx.canApplyAsCandidate=()=>true;
 await trackerCtx.openApplicationHistory('','mine');
 const otherWorkspace=trackerNode('div');otherWorkspace.textContent='Replacement workspace';
 trackerOutput.replaceChildren(otherWorkspace);
 trackerCtx.clearCandidateHistoryIfRevoked(true);
 assert.equal(trackerOutput.children[0],otherWorkspace);
 trackerCtx.api=async()=>[receivedRow];
 await trackerCtx.openApplicationHistory('','received');
 const employerWorkspace=trackerRoot();
 trackerCtx.canApplyAsCandidate=()=>false;
 trackerCtx.clearCandidateHistoryIfRevoked();
 assert.equal(trackerRoot(),employerWorkspace);
 trackerCtx.canApplyAsCandidate=()=>true;
 trackerCtx.api=async()=>[trackerRow];
 await trackerCtx.openApplicationHistory('','mine');
 trackerCtx.clearCandidateHistoryIfRevoked(true);
 assert.equal(trackerOutput.children.length,0);
 assert.ok(source.includes("window.addEventListener('pkaa-business-reset',()=>clearCandidateHistoryIfRevoked(true));"));
 assert.ok(source.includes("window.addEventListener('pkaa-business-auth-change',()=>clearCandidateHistoryIfRevoked());"));
 console.log('PASS candidate private history cleanup on role loss, reset, delayed response, stale action and workspace replacement');
}



console.log('PASS hiring stage role and exact response validation');

const previewStart=source.indexOf('let candidateCvPreviewUrl=null');
const previewEnd=source.indexOf('function toast(msg)',previewStart);
const previewActionStart=source.indexOf('let candidateCvBusy=null;');
const previewActionEnd=source.indexOf("el('candidateCvUpload').onclick",previewActionStart);
assert.ok(previewStart>=0&&previewEnd>previewStart&&previewActionStart>=0&&previewActionEnd>previewActionStart);
let previewOpen=true,previewCreated=0,previewRevoked=[],previewDownloaded=0;
const previewFields=Object.fromEntries(['candidateCvFile','candidateCvStatus','candidateCvUpload','candidateCvDownload','candidateCvDelete','candidateCvPreview','candidateCvPreviewPanel'].map(id=>[id,{}]));
previewFields.candidateCvFrame={removeAttribute:name=>{assert.equal(name,'src');delete previewFields.candidateCvFrame.src;}};
previewFields.profileModal={classList:{contains:()=>previewOpen,remove:()=>{previewOpen=false;}}};
const previewContext={Blob,$:id=>previewFields[id],el:id=>previewFields[id],URL:{createObjectURL:()=> 'blob:fixture-'+(++previewCreated),revokeObjectURL:url=>previewRevoked.push(url)},account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,candidateCvBusy:false,readPrivateCandidateCv:async()=>goodCv,downloadFile:()=>{previewDownloaded++},candidateCvError:e=>e.message};
runInNewContext(source.slice(previewStart,previewEnd)+'\n'+source.slice(previewActionStart,previewActionEnd),previewContext);
await previewContext.candidateCvAction('preview');
assert.equal(previewFields.candidateCvFrame.src,'blob:fixture-1');
assert.equal(previewFields.candidateCvPreviewPanel.hidden,false);
previewContext.closeModal('profileModal');
assert.equal(previewFields.candidateCvFrame.src,undefined);
assert.equal(previewFields.candidateCvPreviewPanel.hidden,true);
assert.deepEqual(previewRevoked,['blob:fixture-1']);
previewOpen=true;
let finishPreview;
previewContext.readPrivateCandidateCv=()=>new Promise(resolve=>{finishPreview=resolve});
const pendingPreview=previewContext.candidateCvAction('preview');
previewContext.closeModal('profileModal');previewOpen=true;finishPreview(goodCv);await pendingPreview;
assert.equal(previewCreated,1);assert.equal(previewFields.candidateCvPreviewPanel.hidden,true);
const stalePreview=previewContext.candidateCvAction('preview');
previewContext.sessionGeneration++;finishPreview(goodCv);await stalePreview;
assert.equal(previewCreated,1);assert.equal(previewFields.candidateCvPreview.disabled,false);
previewContext.readPrivateCandidateCv=async()=>goodCv;
await previewContext.candidateCvAction('download');assert.equal(previewDownloaded,1);
console.log('PASS private CV preview cleanup, stale modal and account rejection, download fallback');
const overlayStart=source.indexOf('// Modal Overlay Click Handler');
const overlayEnd=source.indexOf('// Init',overlayStart);
assert.ok(overlayStart>=0&&overlayEnd>overlayStart);
let backdropHandler;
const backdrop=previewFields.profileModal;
backdrop.id='profileModal';backdrop.addEventListener=(type,fn)=>{assert.equal(type,'click');backdropHandler=fn;};
previewContext.document={querySelectorAll:selector=>{assert.equal(selector,'.modal');return [backdrop];}};
runInNewContext(source.slice(overlayStart,overlayEnd),previewContext);
previewOpen=true;
await previewContext.candidateCvAction('preview');
assert.equal(previewFields.candidateCvFrame.src,'blob:fixture-2');
backdropHandler({target:{}});
assert.equal(previewOpen,true);assert.equal(previewFields.candidateCvFrame.src,'blob:fixture-2');
backdropHandler({target:backdrop});
assert.equal(previewOpen,false);assert.equal(previewFields.candidateCvFrame.src,undefined);
assert.equal(previewFields.candidateCvPreviewPanel.hidden,true);
assert.deepEqual(previewRevoked,['blob:fixture-1','blob:fixture-2']);
previewOpen=true;
previewContext.readPrivateCandidateCv=()=>new Promise(resolve=>{finishPreview=resolve;});
const backdropPending=previewContext.candidateCvAction('preview');
backdropHandler({target:backdrop});previewOpen=true;finishPreview(goodCv);await backdropPending;
assert.equal(previewCreated,2);assert.equal(previewFields.candidateCvPreviewPanel.hidden,true);
console.log('PASS private CV backdrop dismissal revokes preview and rejects pending stale reads');
let finishOldCvOperation,finishNewCvOperation;
previewContext.readPrivateCandidateCv=()=>new Promise(resolve=>{finishOldCvOperation=resolve;});
const oldCvOperation=previewContext.candidateCvAction('download');
previewContext.account={user:{id:'new-owner'}};previewContext.currentUser={id:'new-owner'};previewContext.sessionGeneration++;
previewContext.resetStaleCandidateCvLock();
assert.equal(previewFields.candidateCvDownload.disabled,false);
previewContext.readPrivateCandidateCv=()=>new Promise(resolve=>{finishNewCvOperation=resolve;});
const newCvOperation=previewContext.candidateCvAction('download');
assert.equal(previewFields.candidateCvDownload.disabled,true);
finishOldCvOperation(goodCv);await oldCvOperation;
assert.equal(previewDownloaded,1);assert.equal(previewFields.candidateCvDownload.disabled,true);
finishNewCvOperation(goodCv);await newCvOperation;
assert.equal(previewDownloaded,2);assert.equal(previewFields.candidateCvDownload.disabled,false);
console.log('PASS private CV stale operation cannot unlock or download into a new account');

const cloudCvStart=source.indexOf(" handle('cloudUpload',async()=>{");
const cloudCvEnd=source.indexOf(" el('cloudSetup').onclick",cloudCvStart);
assert.ok(cloudCvStart>=0&&cloudCvEnd>cloudCvStart);
const cloudCvHandlers={},cloudCvStatuses=[];
previewFields.cloudPdf={files:[goodCv],value:'fixture.pdf'};
previewContext.handle=(id,fn)=>{cloudCvHandlers[id]=fn;};
previewContext.status=message=>cloudCvStatuses.push(message);
previewContext.tr=x=>x;
let finishCloudRead,finishCloudWrite,cloudWrites=0,cloudReads=0;
previewContext.readPrivateCandidateCv=()=>{cloudReads++;return new Promise(resolve=>{finishCloudRead=resolve;});};
previewContext.savePrivateCandidateCv=()=>{cloudWrites++;return new Promise(resolve=>{finishCloudWrite=resolve;});};
runInNewContext(source.slice(cloudCvStart,cloudCvEnd),previewContext);
const pendingCloudDownload=cloudCvHandlers.cloudGetPdf();
assert.equal(previewFields.candidateCvUpload.disabled,true);
await cloudCvHandlers.cloudUpload();
await previewContext.candidateCvAction('download');
assert.equal(cloudWrites,0);assert.equal(cloudReads,1);
assert.equal(cloudCvStatuses.at(-1),'Another CV operation is in progress.');
finishCloudRead(goodCv);await pendingCloudDownload;
assert.equal(previewDownloaded,3);assert.equal(previewFields.candidateCvUpload.disabled,false);
const pendingCloudUpload=cloudCvHandlers.cloudUpload();
await cloudCvHandlers.cloudGetPdf();
assert.equal(cloudReads,1);assert.equal(cloudWrites,1);
previewContext.account={user:{id:'third-owner'}};previewContext.currentUser={id:'third-owner'};previewContext.sessionGeneration++;
previewContext.resetStaleCandidateCvLock();
const nextCloudDownload=cloudCvHandlers.cloudGetPdf();
finishCloudWrite();await pendingCloudUpload;
assert.equal(previewFields.cloudPdf.value,'fixture.pdf');
assert.equal(previewFields.candidateCvDownload.disabled,true);
finishCloudRead(goodCv);await nextCloudDownload;
assert.equal(previewDownloaded,4);assert.equal(previewFields.candidateCvDownload.disabled,false);
previewContext.readPrivateCandidateCv=async()=>{throw Error('fixture failure');};
await cloudCvHandlers.cloudGetPdf();
assert.equal(previewFields.candidateCvDownload.disabled,false);
assert.equal(cloudCvStatuses.at(-1),'fixture failure');
console.log('PASS shared cloud and profile CV lock, stale upload isolation and error recovery');

const formLifecycleStart=source.indexOf('let applyFormRevision=0;'),formLifecycleEnd=source.indexOf('// Show Details',formLifecycleStart);
const formSubmitStart=source.indexOf("$('applyForm').addEventListener('submit', async event => {"),formSubmitEnd=source.indexOf('const engineeringRoles',formSubmitStart);
assert.ok(formLifecycleStart>=0&&formLifecycleEnd>formLifecycleStart&&formSubmitStart>=0&&formSubmitEnd>formSubmitStart);
const formFields=Object.fromEntries(['applyJob','candidateCV','candidateCertificates','applySavedCvStatus','applyJobTitleHeader','candidateEmail','candidateName','candidatePhone','candidateExp','candidateMessage','applyAutofillNotice','applySavedCv','applyModal'].map(id=>[id,{value:'',textContent:'',style:{},files:[],disabled:false}]));
const formSubmitButton={disabled:false};let formSubmitHandler,formOpen=false,formWrites=[],formDocuments=[],formNotices=[];
formFields.applyModal.classList={contains:()=>formOpen};
formFields.applyForm={reset(){for(const id of ['candidateName','candidateEmail','candidatePhone','candidateMessage','candidateCV','candidateCertificates','applyJob']){formFields[id].value='';formFields[id].files=[];}formFields.candidateExp.value='Fresh graduate';},querySelector:()=>formSubmitButton,addEventListener:(type,fn)=>{assert.equal(type,'submit');formSubmitHandler=fn;}};
const formUser={id:'owner-a',name:'Candidate A',email:'a@example.invalid',phone:'123'};
let formReferenceCounter=0,formStored=new Map(),formWriteFails=false;
const formCtx={crypto:{randomUUID:()=>('00000000-0000-4000-8000-'+String(++formReferenceCounter).padStart(12,'0'))},$:id=>formFields[id],jobs:[{id:1,title:'First',company:'A'},{id:2,title:'Second',company:'B'}],currentUser:formUser,canApplyAsCandidate:()=>true,isExpired:()=>false,jobTitle:j=>j.title,openModal:()=>{formOpen=true;},closeModal:()=>{formOpen=false;formCtx.resetApplicationForm();},toast:x=>formNotices.push(x),notify:x=>formNotices.push(x),checkSubmission:()=>true,recordSubmission:()=>{},myApplications:[],localStorage:{getItem:key=>formStored.get(key)??null,setItem:(key,value)=>{if(formWriteFails)throw Error('quota');formWrites.push([key,value]);formStored.set(key,value);}},applicationStorageKey:id=>'applications:'+id,documentStore:async(...args)=>{formDocuments.push(args);},updateAuthUI:()=>{},renderJobs:()=>{}};
runInNewContext(source.slice(formLifecycleStart,formLifecycleEnd)+'\n'+source.slice(formSubmitStart,formSubmitEnd),formCtx);
formCtx.openApply(1);formFields.candidateMessage.value='old message';formFields.candidateExp.value='10+ years';formFields.applySavedCv.disabled=true;
formCtx.openApply(2);assert.equal(formFields.candidateMessage.value,'');assert.equal(formFields.candidateExp.value,'Fresh graduate');assert.equal(formFields.applySavedCv.disabled,false);assert.equal(formFields.applyJob.value,2);
let finishFormHeader;
formFields.candidateCV.files=[{name:'cv.pdf',size:10,slice:()=>({text:()=>new Promise(resolve=>{finishFormHeader=resolve;})})}];
const submitEvent={preventDefault(){},currentTarget:formFields.applyForm};
const pendingForm=formSubmitHandler(submitEvent);assert.equal(formSubmitButton.disabled,true);
await formSubmitHandler(submitEvent);assert.equal(formWrites.length,0);
formCtx.closeModal();formCtx.openApply(1);finishFormHeader('%PDF-');await pendingForm;
assert.equal(formWrites.length,0);assert.equal(formDocuments.length,0);assert.equal(formFields.applyJob.value,1);
let finishFormStore,signalFormStore;
const formStoreStarted=new Promise(resolve=>{signalFormStore=resolve;});
formFields.candidateCV.files=[{name:'cv.pdf',size:10,slice:()=>({text:async()=>'%PDF-'})}];
formCtx.documentStore=async(...args)=>{formDocuments.push(args);if(args[0]==='add'){signalFormStore();await new Promise(resolve=>{finishFormStore=resolve;});}};
const staleStore=formSubmitHandler(submitEvent);await formStoreStarted;
formCtx.currentUser={id:'owner-b',name:'Candidate B',email:'b@example.invalid'};formCtx.openApply(2);
finishFormStore();await staleStore;
assert.equal(formWrites.length,0);assert.equal(formDocuments.at(-1)[0],'delete');assert.equal(formFields.candidateName.value,'Candidate B');assert.equal(formFields.applyJob.value,2);
assert.equal(formSubmitButton.disabled,false);assert.equal(formNotices.length,0);
await formSubmitHandler(submitEvent);assert.equal(formWrites.length,1);assert.equal(formWrites[0][0],'applications:owner-b');assert.equal(formOpen,false);
console.log('PASS application form reset, duplicate action prevention, stale header and storage completion isolation');
const firstLocalReference=JSON.parse(formWrites[0][1])[0].reference;
assert.match(firstLocalReference,/^PJ-[0-9A-F-]{36}$/);
formCtx.openApply(2);formCtx.myApplications=[];
const duplicateWrites=formWrites.length;
await formSubmitHandler(submitEvent);assert.equal(formWrites.length,duplicateWrites);
formCtx.openApply(1);
formFields.candidateCV.files=[{name:'cv.pdf',size:10,slice:()=>({text:async()=>'%PDF-'})}];
formCtx.documentStore=async(...args)=>{formDocuments.push(args);};
formWriteFails=true;await formSubmitHandler(submitEvent);
assert.equal(formWrites.length,duplicateWrites);
assert.equal(formDocuments.at(-2)[0],'add');assert.equal(formDocuments.at(-1)[0],'delete');
assert.equal(formDocuments.at(-2)[1],formDocuments.at(-1)[1]);assert.notEqual(formDocuments.at(-1)[1],firstLocalReference);
formWriteFails=false;
formCtx.recordSubmission=()=>{throw Error('rate tracking unavailable');};
const beforeRecovery=formDocuments.length;
await formSubmitHandler(submitEvent);
assert.equal(formWrites.length,duplicateWrites+1);
assert.equal(formDocuments.length,beforeRecovery+1);assert.equal(formDocuments.at(-1)[0],'add');
assert.equal(JSON.parse(formStored.get('applications:owner-b')).length,2);
assert.equal(formOpen,false);
console.log('PASS collision-resistant references, persisted duplicate checks, owned document rollback and post-commit recovery');


const localWithdrawStart=source.indexOf('const localWithdrawalOperations=new Set();'),localWithdrawEnd=source.indexOf('// User Profile Modal',localWithdrawStart);
assert.ok(localWithdrawStart>=0&&localWithdrawEnd>localWithdrawStart);
const localWithdrawRow={applicantId:'owner',reference:'PJ-LOCAL',documents:['cv.pdf']};
let localWithdrawRaw=JSON.stringify([localWithdrawRow]),localWithdrawFail=false,localWithdrawDocs=[],localWithdrawNotices=[],localWithdrawRefresh=0,localWithdrawConsent=true;
const localWithdrawCtx={currentUser:{id:'owner'},applyFormRevision:1,myApplications:[localWithdrawRow],canApplyAsCandidate:()=>true,confirm:()=>localWithdrawConsent,applicationStorageKey:id=>'applications:'+id,localStorage:{getItem:()=>localWithdrawRaw,setItem:(key,value)=>{if(localWithdrawFail)throw Error('quota');localWithdrawRaw=value;}},documentStore:async(...args)=>{localWithdrawDocs.push(args);},toast:x=>localWithdrawNotices.push(x),updateAuthUI:()=>localWithdrawRefresh++,renderJobs:()=>{},openApplicationsModal:()=>{}};
runInNewContext(source.slice(localWithdrawStart,localWithdrawEnd),localWithdrawCtx);
localWithdrawConsent=false;await localWithdrawCtx.withdrawApplication(0);assert.equal(localWithdrawDocs.length,0);
localWithdrawConsent=true;localWithdrawFail=true;await localWithdrawCtx.withdrawApplication(0);
assert.equal(JSON.parse(localWithdrawRaw).length,1);assert.equal(localWithdrawDocs.length,0);
localWithdrawFail=false;localWithdrawCtx.documentStore=async(...args)=>{localWithdrawDocs.push(args);throw Error('cleanup failed');};
await localWithdrawCtx.withdrawApplication(0);assert.equal(JSON.parse(localWithdrawRaw).length,0);assert.equal(localWithdrawDocs.length,1);
assert.match(localWithdrawNotices.at(-1),/cleanup could not be confirmed/);assert.equal(localWithdrawRefresh,1);
localWithdrawRaw=JSON.stringify([localWithdrawRow]);localWithdrawCtx.myApplications=[localWithdrawRow];
let finishLocalWithdraw,signalLocalWithdraw;
const localWithdrawStarted=new Promise(resolve=>{signalLocalWithdraw=resolve;});
localWithdrawCtx.documentStore=async(...args)=>{localWithdrawDocs.push(args);signalLocalWithdraw();await new Promise(resolve=>{finishLocalWithdraw=resolve;});};
const pendingLocalWithdraw=localWithdrawCtx.withdrawApplication(0);await localWithdrawStarted;
localWithdrawCtx.myApplications=[localWithdrawRow];await localWithdrawCtx.withdrawApplication(0);
assert.equal(localWithdrawDocs.length,2);
localWithdrawCtx.applyFormRevision++;localWithdrawCtx.currentUser={id:'other'};localWithdrawCtx.myApplications=[];
finishLocalWithdraw();await pendingLocalWithdraw;assert.equal(localWithdrawRefresh,1);assert.equal(localWithdrawCtx.myApplications.length,0);
console.log('PASS local withdrawal persistence before document cleanup, failure reporting, duplicate guard and stale account isolation');

const inboxStart=source.indexOf('function localInboxKey(){'),inboxEnd=source.indexOf('function documentStore(',inboxStart);
assert.ok(inboxStart>=0&&inboxEnd>inboxStart);
const inboxOwnerA='00000000-0000-4000-8000-000000000071',inboxOwnerB='00000000-0000-4000-8000-000000000072';
const inboxData=new Map([['pkaajobs_inbox',JSON.stringify([{message:'LEGACY PRIVATE',date:'2026-12-03T00:00:00Z'}])]]);
function inboxNode(){return {textContent:'',children:[],append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[];this.textContent=''}}}
const inboxOut=inboxNode(),inboxOpened=[],inboxToasts=[];
const inboxCtx={currentUser:null,readLocal:(key,fallback)=>JSON.parse(inboxData.get(key)||JSON.stringify(fallback)),localStorage:{setItem:(key,value)=>inboxData.set(key,value)},document:{createElement:inboxNode},$:()=>inboxOut,tr:x=>x,toast:x=>inboxToasts.push(x),openModal:id=>inboxOpened.push(id)};
runInNewContext(source.slice(inboxStart,inboxEnd),inboxCtx);
inboxCtx.notify('guest message');inboxCtx.showInbox();
assert.equal(inboxData.size,1);assert.equal(inboxOpened.length,0);
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};inboxCtx.notify('Owner A notice');inboxCtx.showInbox();
assert.equal(inboxOut.children[0].textContent,'Owner A notice');
inboxCtx.currentUser={id:inboxOwnerB,rolesVerified:true};inboxCtx.showInbox();
assert.match(inboxOut.children[0].textContent,/No device notifications/);
inboxCtx.notify('<b>Owner B notice</b>');inboxCtx.showInbox();
assert.equal(inboxOut.children[0].textContent,'<b>Owner B notice</b>');
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:false};inboxCtx.showInbox();assert.equal(inboxOut.children.length,0);
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};inboxCtx.showInbox();
assert.equal(inboxOut.children[0].textContent,'Owner A notice');
assert.match(inboxData.get('pkaajobs_inbox'),/LEGACY PRIVATE/);
assert.match(source,/\$\('inboxItems'\)\?\.replaceChildren\(\);closeModal\('qualityInbox'\)/);
console.log('PASS account-scoped local notifications, unverified denial, legacy isolation and session cleanup anchor');
const privacyInboxA='pkaajobs_inbox:v1:'+inboxOwnerA,privacyInboxB='pkaajobs_inbox:v1:'+inboxOwnerB;
const privacyPrefsA='pkaajobs_career_preferences:v1:'+inboxOwnerA,privacyPrefsB='pkaajobs_career_preferences:v1:'+inboxOwnerB;
inboxData.set(privacyPrefsA,'{"location":"Phnom Penh"}');inboxData.set(privacyPrefsB,'{"location":"Siem Reap"}');
const preservedPrivacyKeys=['pkaajobs_applications:'+inboxOwnerA,'pkaajobs_saved_jobs:'+inboxOwnerA,'pkaajobs_inbox','unrelated'];
for(const key of preservedPrivacyKeys)if(!inboxData.has(key))inboxData.set(key,'preserve');
const privacyStatus={textContent:''},privacyRemoved=[],privacyClosed=[];
inboxCtx.$=id=>id==='devicePrivacyStatus'?privacyStatus:inboxOut;
inboxCtx.localStorage.getItem=key=>inboxData.get(key)??null;
inboxCtx.localStorage.removeItem=key=>{privacyRemoved.push(key);inboxData.delete(key)};
inboxCtx.closeModal=id=>privacyClosed.push(id);
inboxCtx.confirm=()=>true;
inboxCtx.currentUser=null;assert.equal(inboxCtx.manageDevicePrivacy('review'),false);assert.equal(inboxCtx.manageDevicePrivacy('notifications'),false);
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};
assert.equal(inboxCtx.manageDevicePrivacy('review'),true);assert.match(privacyStatus.textContent,/Device notifications: saved/);assert.match(privacyStatus.textContent,/Career preferences: saved/);
assert.equal(inboxCtx.manageDevicePrivacy('all'),false);
inboxCtx.confirm=()=>false;assert.equal(inboxCtx.manageDevicePrivacy('notifications'),false);
inboxCtx.confirm=()=>{inboxCtx.currentUser={id:inboxOwnerB,rolesVerified:true};return true};
assert.equal(inboxCtx.manageDevicePrivacy('notifications'),false);assert.equal(privacyRemoved.length,0);
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};inboxCtx.confirm=()=>true;
assert.equal(inboxCtx.manageDevicePrivacy('notifications'),true);assert.deepEqual(privacyRemoved,[privacyInboxA]);assert.deepEqual(privacyClosed,['qualityInbox']);
assert.equal(inboxCtx.manageDevicePrivacy('preferences'),true);assert.deepEqual(privacyRemoved,[privacyInboxA,privacyPrefsA]);
assert.ok(inboxData.has(privacyInboxB)&&inboxData.has(privacyPrefsB)&&preservedPrivacyKeys.every(key=>inboxData.has(key)));
assert.equal(inboxCtx.manageDevicePrivacy('review'),true);assert.match(privacyStatus.textContent,/Device notifications: not saved/);
inboxCtx.localStorage.removeItem=()=>{throw Error('storage blocked')};assert.equal(inboxCtx.manageDevicePrivacy('notifications'),false);assert.match(privacyStatus.textContent,/Unable to confirm/);
console.log('PASS scoped device privacy controls, confirmation, account changes and preservation of unrelated data');
const exportReads=[];
const exportStorage={getItem:key=>{exportReads.push(key);return ({[privacyInboxA]:JSON.stringify([{message:'My notification',date:'2026-12-03T00:00:00Z',token:'PRIVATE TOKEN'}]),[privacyPrefsA]:JSON.stringify({location:'Phnom Penh',type:'Full-time',mode:'Hybrid',privateCv:'PRIVATE CV'})})[key]??null;}};
const exportData=inboxCtx.buildDevicePrivacyExport(privacyInboxA,privacyPrefsA,exportStorage,new Date('2026-12-03T00:00:00Z'));
assert.deepEqual(exportReads,[privacyInboxA,privacyPrefsA]);
assert.deepEqual(Object.keys(exportData).sort(),['careerPreferences','exportedAt','notifications','schema','scope']);
assert.ok(!JSON.stringify(exportData).includes('PRIVATE'));
assert.equal(exportData.notifications[0].message,'My notification');
assert.equal(exportData.careerPreferences.location,'Phnom Penh');
assert.equal(inboxCtx.buildDevicePrivacyExport(privacyInboxA,privacyPrefsA,{getItem:()=>null}).careerPreferences,null);
assert.throws(()=>inboxCtx.buildDevicePrivacyExport(privacyInboxA,privacyPrefsA,{getItem:()=>'{bad json'}));
assert.throws(()=>inboxCtx.buildDevicePrivacyExport(privacyInboxA,privacyPrefsA,{getItem:()=> 'x'.repeat(100001)}));
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};inboxCtx.confirm=()=>false;
assert.equal(inboxCtx.manageDevicePrivacy('export'),false);
inboxCtx.confirm=()=>{inboxCtx.currentUser={id:inboxOwnerB,rolesVerified:true};return true};
assert.equal(inboxCtx.manageDevicePrivacy('export'),false);
inboxCtx.currentUser={id:inboxOwnerA,rolesVerified:true};inboxCtx.confirm=()=>true;
inboxCtx.localStorage.getItem=exportStorage.getItem;
let exportedBlob,exportClicked=false;const revokedExport=[];
inboxCtx.Blob=Blob;inboxCtx.URL={createObjectURL:blob=>{exportedBlob=blob;return 'blob:device-export';},revokeObjectURL:url=>revokedExport.push(url)};
inboxCtx.document.createElement=()=>({click(){exportClicked=true;assert.equal(this.download,'PkaaJobs-device-data.json');}});
inboxCtx.setTimeout=fn=>fn();
assert.equal(inboxCtx.manageDevicePrivacy('export'),true);assert.equal(exportClicked,true);
assert.deepEqual(revokedExport,['blob:device-export']);
assert.equal(JSON.parse(await exportedBlob.text()).notifications[0].message,'My notification');
console.log('PASS bounded device privacy export, allowlisted fields, account changes, confirmation and object URL cleanup');





const orphanAuditStart=source.indexOf('async function reviewUnlinkedCvAttachments(){');
const orphanAuditEnd=source.indexOf("handle('cloudOrphanAudit'",orphanAuditStart);
assert.ok(orphanAuditStart>=0&&orphanAuditEnd>orphanAuditStart);
const orphanOwner='00000000-0000-4000-8000-000000000071',orphanId='00000000-0000-4000-8000-000000000072';
const orphanFixture={storage_path:orphanOwner+'/'+orphanId+'/cv.pdf',last_modified:'2026-11-29T12:00:00Z'};
const orphanOutput={textContent:'',children:[],replaceChildren(...nodes){this.children=nodes;},append(node){this.children.push(node);}};
let orphanRequests=[],orphanResponse=[];
const orphanContext={account:{user:{id:orphanOwner}},currentUser:{id:orphanOwner},sessionGeneration:1,el:()=>orphanOutput,locale:'en',tr:x=>x,document:{createElement:()=>({textContent:''})},api:async(...args)=>{orphanRequests.push(args);return orphanResponse;}};
runInNewContext(source.slice(orphanAuditStart,orphanAuditEnd),orphanContext);
await orphanContext.reviewUnlinkedCvAttachments();
assert.match(orphanOutput.children[0].textContent,/No unlinked attachments/);
orphanResponse=[orphanFixture];
await orphanContext.reviewUnlinkedCvAttachments();
assert.match(orphanOutput.children[0].textContent,/read-only.*1/);
assert.match(orphanOutput.children[1].textContent,new RegExp(orphanId));
assert.ok(orphanRequests.every(args=>args[0]==='/rest/v1/rpc/audit_my_unlinked_application_cvs'&&args[1]==='POST'));
for(const invalid of [[{...orphanFixture,storage_path:'another-owner/'+orphanId+'/cv.pdf'}],[{...orphanFixture,storage_path:orphanOwner+'/../cv.pdf'}],[{...orphanFixture,last_modified:'invalid'}],Array(101).fill(orphanFixture)]){
 orphanResponse=invalid;
 await orphanContext.reviewUnlinkedCvAttachments();
 assert.match(orphanOutput.textContent,/Could not review/);
}
let finishOrphanAudit;
orphanContext.api=()=>new Promise(resolve=>{finishOrphanAudit=resolve;});
const staleOrphanAudit=orphanContext.reviewUnlinkedCvAttachments();
orphanContext.sessionGeneration++;orphanOutput.replaceChildren();finishOrphanAudit([orphanFixture]);await staleOrphanAudit;
assert.equal(orphanOutput.children.length,0);
console.log('PASS orphan CV audit read-only requests, owner and path validation, result limits and stale response rejection');

const logoTestStart=source.indexOf('function renderCompanyLogo(row)');
const logoTestEnd=source.indexOf("function resetVerificationPanel()",logoTestStart);
assert.ok(logoTestStart>=0&&logoTestEnd>logoTestStart);
const logoOwner='owner',logoCompany='company',logoVersion='00000000-0000-4000-8000-000000000099';
const logoProject='https://example.invalid';
const logoUrl=logoProject+'/storage/v1/object/public/company-logos/'+logoOwner+'/'+logoCompany+'/'+logoVersion+'.png';
const logoRow={id:logoCompany,owner_id:logoOwner,name:'Example Company',logo_url:logoUrl};
const logoFile=new Blob(['fixture'],{type:'image/jpeg'});
const processedLogo=new Blob(['fixture'],{type:'image/png'});
const logoFields={companyLogoPreview:{removeAttribute(){delete this.src;}},companyLogoInitials:{},companySelect:{value:logoCompany},companyLogoFile:{files:[logoFile],value:'fixture'},companyLogoStatus:{}};
let logoHandler,logoConsent=true,logoRequests=[],logoBitmapClosed=0,logoWidth=1024,logoHeight=256,logoCanvas;
const logoContext={Blob,project:logoProject,el:id=>logoFields[id],account:{user:{id:logoOwner}},currentUser:{id:logoOwner},sessionGeneration:1,companyLogoRevision:0,companyWorkspaceRows:[logoRow],canPostAsEmployer:()=>true,confirm:()=>logoConsent,tr:x=>x,crypto:{randomUUID:()=>logoVersion},handle:(id,fn)=>{assert.equal(id,'companyLogoUpload');logoHandler=fn;},createImageBitmap:async()=>({width:logoWidth,height:logoHeight,close:()=>logoBitmapClosed++}),document:{createElement:()=>{logoCanvas={getContext:()=>({drawImage(){}}),toBlob:fn=>fn(processedLogo)};return logoCanvas;}},api:async(path,method,data)=>{logoRequests.push({path,method,data});return method==='PATCH'?[{...logoRow,logo_url:logoUrl}]:{};}};
runInNewContext(source.slice(logoTestStart,logoTestEnd),logoContext);
logoContext.renderCompanyLogo(logoRow);
assert.equal(logoFields.companyLogoPreview.src,logoUrl);
logoContext.renderCompanyLogo({...logoRow,logo_url:'https://other.invalid/logo.png'});
assert.equal(logoFields.companyLogoPreview.hidden,true);
assert.equal(logoFields.companyLogoInitials.textContent,'EC');
await assert.rejects(logoContext.prepareCompanyLogo(new Blob(['x'],{type:'text/plain'})),/Choose a PNG/);
await assert.rejects(logoContext.prepareCompanyLogo(new Blob([new Uint8Array(5242881)],{type:'image/png'})),/Choose a PNG/);
assert.equal(await logoContext.prepareCompanyLogo(logoFile),processedLogo);
assert.equal(logoCanvas.width,512);assert.equal(logoCanvas.height,128);
logoWidth=4097;await assert.rejects(logoContext.prepareCompanyLogo(logoFile),/dimensions/);assert.equal(logoBitmapClosed,2);logoWidth=1024;
logoConsent=false;await logoHandler();assert.equal(logoRequests.length,0);
logoConsent=true;await logoHandler();
assert.equal(logoRequests.length,2);assert.equal(logoRequests[0].path,'/storage/v1/object/company-logos/owner/company/'+logoVersion+'.png');
assert.equal(logoRequests[1].data.logo_url,logoUrl);
logoContext.currentUser={id:'other'};await assert.rejects(logoHandler(),/owned company/);assert.equal(logoRequests.length,2);
logoContext.currentUser={id:logoOwner};
let finishLogoDecode;logoContext.createImageBitmap=()=>new Promise(resolve=>{finishLogoDecode=resolve;});
const pendingLogo=logoHandler();logoContext.companyLogoRevision++;finishLogoDecode({width:1024,height:256,close(){}});await pendingLogo;
assert.equal(logoRequests.length,2);
console.log('PASS company logo validation, resizing, public consent, trusted preview and stale selection isolation');

const verificationTestStart=source.indexOf('function resetVerificationPanel()');
const verificationTestEnd=source.indexOf("handle('companyRefresh'",verificationTestStart);
assert.ok(verificationTestStart>=0&&verificationTestEnd>verificationTestStart);
const verifyOwner='owner',verifyCompany='company',verifyRequest='request';
const verifyPdf=new Blob(['%PDF-1.7 fixture'],{type:'application/pdf'});
const verifyFields={companySelect:{value:verifyCompany},companyVerificationFile:{files:[verifyPdf],value:'fixture'},companyVerificationResults:{textContent:'',children:[],replaceChildren(){this.children=[];},append(x){this.children.push(x);}}};
const verifyHandlers={};let verifyCalls=[],verifyPending=false,verifyConsent=true,verifyInterrupted=false;
const verifyContext={el:id=>verifyFields[id],account:{user:{id:verifyOwner}},currentUser:{id:verifyOwner},sessionGeneration:1,companyLogoRevision:0,canPostAsEmployer:()=>true,companyWorkspaceRows:[{id:verifyCompany,owner_id:verifyOwner}],confirm:()=>verifyConsent,tr:x=>x,locale:'en',document:{createElement:()=>({textContent:''})},crypto:{randomUUID:()=>verifyRequest},handle:(id,fn)=>{verifyHandlers[id]=fn;},api:async(path,method,data)=>{verifyCalls.push({path,method,data});if(path.includes('status=eq.pending'))return verifyPending?[{id:'existing'}]:[];if(method==='POST'&&path==='/rest/v1/employer_verifications'){if(verifyInterrupted)throw Error('response lost');return [{id:verifyRequest,company_id:verifyCompany,employer_id:verifyOwner}];}if(path.includes('id=eq.request'))return [{id:verifyRequest,company_id:verifyCompany,employer_id:verifyOwner,status:'pending'}];return {};}};
runInNewContext(source.slice(verificationTestStart,verificationTestEnd),verifyContext);
const submitVerification=verifyHandlers.companyVerificationSubmit;
verifyConsent=false;await submitVerification();assert.equal(verifyCalls.length,0);
verifyConsent=true;verifyPending=true;await assert.rejects(submitVerification(),/pending request/);assert.equal(verifyCalls.length,1);
verifyPending=false;verifyCalls=[];await submitVerification();
assert.equal(verifyCalls.length,3);
assert.equal(verifyCalls[1].path,'/storage/v1/object/employer-verification/owner/company/request.pdf');
assert.equal(verifyCalls[2].data.document_path,'owner/company/request.pdf');
assert.ok(!Object.hasOwn(verifyCalls[2].data,'status')&&!Object.hasOwn(verifyCalls[2].data,'reviewed_by'));
assert.match(verifyFields.companyVerificationResults.textContent,/request submitted/);
verifyInterrupted=true;verifyCalls=[];await submitVerification();
assert.equal(verifyCalls.length,4);assert.match(verifyFields.companyVerificationResults.textContent,/request submitted/);
verifyContext.currentUser={id:'other'};await assert.rejects(submitVerification(),/saved company/);assert.equal(verifyCalls.length,4);
verifyContext.currentUser={id:verifyOwner};verifyFields.companyVerificationFile.files=[new Blob(['invalid'],{type:'application/pdf'})];await assert.rejects(submitVerification(),/valid PDF/);
console.log('PASS employer verification consent, duplicate guard, document validation, owner scope and interrupted submission recovery');

const companyLabelStart=source.indexOf('function companyVerificationLabel(value)');
const companyLabelEnd=source.indexOf('function companyWorkspaceFill()',companyLabelStart);
assert.ok(companyLabelStart>=0&&companyLabelEnd>companyLabelStart);
let companyLanguage=0;
const companyLabelContext={tr:(...labels)=>labels[companyLanguage]};
runInNewContext(source.slice(companyLabelStart,companyLabelEnd),companyLabelContext);
for(const [key,expected] of [['unverified',['Unverified','មិនទាន់ផ្ទៀងផ្ទាត់','未认证']],['pending',['Pending','កំពុងរង់ចាំ','待审核']],['verified',['Verified','បានផ្ទៀងផ្ទាត់','已认证']],['rejected',['Rejected','បានបដិសេធ','已拒绝']],['unexpected',['Unknown','មិនស្គាល់','未知']]]){
 for(companyLanguage=0;companyLanguage<3;companyLanguage++)assert.equal(companyLabelContext.companyVerificationLabel(key),expected[companyLanguage]);
}
const savedDashboardCompletenessStart=source.indexOf('function profileCompletenessPercent(values){');
const savedDashboardCompletenessEnd=source.indexOf('function updateProfileCompleteness(){',savedDashboardCompletenessStart);
assert.ok(savedDashboardCompletenessStart>=0&&savedDashboardCompletenessEnd>savedDashboardCompletenessStart);
const savedDashboardCompletenessOut=stageNode('div');
let savedDashboardCompletenessOpened=0;
const savedDashboardCompletenessContext={$:()=>savedDashboardCompletenessOut,canApplyAsCandidate:()=>true,currentUser:{id:'candidate',profileLoaded:true,name:'Fallback',skills:'Engineering'},document:{createElement:stageNode},tr:x=>x,openProfileModal:()=>savedDashboardCompletenessOpened++};
runInNewContext(source.slice(savedDashboardCompletenessStart,savedDashboardCompletenessEnd),savedDashboardCompletenessContext);
assert.equal(savedDashboardCompletenessContext.profileCompletenessPercent(Array(11).fill(' ')),0);
assert.equal(savedDashboardCompletenessContext.profileCompletenessPercent(Array(11).fill('yes')),100);
savedDashboardCompletenessContext.renderCandidateProfileCompleteness();
assert.match(savedDashboardCompletenessOut.children[0].textContent,/9%$/);
const savedDashboardCompletenessButton=savedDashboardCompletenessOut.children[1];
savedDashboardCompletenessButton.onclick();assert.equal(savedDashboardCompletenessOpened,1);
savedDashboardCompletenessContext.currentUser={id:'other',profileLoaded:false};
savedDashboardCompletenessButton.onclick();assert.equal(savedDashboardCompletenessOpened,1);
savedDashboardCompletenessContext.renderCandidateProfileCompleteness();assert.equal(savedDashboardCompletenessOut.children.length,0);
console.log('PASS saved profile completeness and stale navigation');
const dashboardBookmarkFixtureStart=source.indexOf('function renderCandidateSavedJobsSummary(){');
const dashboardBookmarkFixtureEnd=source.indexOf('function profileCompletenessPercent(values){',dashboardBookmarkFixtureStart);
assert.ok(dashboardBookmarkFixtureStart>=0&&dashboardBookmarkFixtureEnd>dashboardBookmarkFixtureStart);
const dashboardBookmarkOutput=stageNode('div');
let dashboardBookmarkOpened=0;
const dashboardBookmarkFixture={$:()=>dashboardBookmarkOutput,canApplyAsCandidate:()=>true,currentUser:{id:'owner'},savedJobIds:[1,1,'cloud:123'],document:{createElement:stageNode},tr:x=>x,showSavedJobsOnly:()=>dashboardBookmarkOpened++};
runInNewContext(source.slice(dashboardBookmarkFixtureStart,dashboardBookmarkFixtureEnd),dashboardBookmarkFixture);
dashboardBookmarkFixture.renderCandidateSavedJobsSummary();
assert.match(dashboardBookmarkOutput.children[0].textContent,/2$/);
const dashboardBookmarkButton=dashboardBookmarkOutput.children[1];
dashboardBookmarkButton.onclick();assert.equal(dashboardBookmarkOpened,1);
dashboardBookmarkFixture.savedJobIds=[1];
dashboardBookmarkFixture.renderCandidateSavedJobsSummary();
assert.match(dashboardBookmarkOutput.children[0].textContent,/1$/);
dashboardBookmarkFixture.currentUser={id:'other'};
dashboardBookmarkButton.onclick();assert.equal(dashboardBookmarkOpened,1);
dashboardBookmarkFixture.currentUser=null;
dashboardBookmarkFixture.renderCandidateSavedJobsSummary();assert.equal(dashboardBookmarkOutput.children.length,0);
console.log('PASS candidate saved bookmark summary and account isolation');
const candidateDashboardStart=source.indexOf('let candidateDashboardRevision=0;');
const candidateDashboardEnd=source.indexOf('let candidateNotificationRevision=0;',candidateDashboardStart);
assert.ok(candidateDashboardStart>=0&&candidateDashboardEnd>candidateDashboardStart);
const candidateDashboardOutput=stageNode('div');
let candidateDashboardHandler,candidateDashboardAllowed=true,candidateDashboardCalls=0;
const candidateDashboardData={applications:3,draft:1,submitted:1,reviewing:0,shortlisted:0,interview:1,hired:0,rejected:0,withdrawn:0};
let candidateDashboardResponse={...candidateDashboardData};
const candidateDashboardLinks=[];
const candidateDashboardContext={openApplicationHistory:(...args)=>candidateDashboardLinks.push(args),account:{user:{id:'candidate'}},currentUser:{id:'candidate'},sessionGeneration:1,canApplyAsCandidate:()=>candidateDashboardAllowed,el:()=>candidateDashboardOutput,locale:'en',tr:x=>x,applicationStageLabel:x=>x,document:{createElement:stageNode},handle:(id,fn)=>{assert.equal(id,'candidateDashboardRefresh');candidateDashboardHandler=fn;},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/my_candidate_dashboard');assert.equal(method,'POST');candidateDashboardCalls++;return candidateDashboardResponse;}};
runInNewContext(source.slice(candidateDashboardStart,candidateDashboardEnd),candidateDashboardContext);
await candidateDashboardHandler();assert.equal(candidateDashboardOutput.children.length,10);
assert.equal(candidateDashboardOutput.children[0].children[0].textContent,'3');
assert.equal(candidateDashboardOutput.children[9].children[1].textContent,'Drafts: 1');
assert.equal(candidateDashboardOutput.children[9].children[2].textContent,'In progress: 2');
assert.equal(candidateDashboardOutput.children[9].children[3].textContent,'Closed: 0');
assert.match(candidateDashboardOutput.children[9].children[4].textContent,/browser-only records.*excluded/);
candidateDashboardOutput.children[0].children[2].onclick();
candidateDashboardOutput.children[2].children[2].onclick();
assert.deepEqual(candidateDashboardLinks,[['','mine'],['submitted','mine']]);
candidateDashboardOutput.children[2].isConnected=false;
candidateDashboardOutput.children[2].children[2].onclick();assert.equal(candidateDashboardLinks.length,2);
candidateDashboardAllowed=false;await candidateDashboardHandler();assert.equal(candidateDashboardCalls,1);assert.equal(candidateDashboardOutput.children.length,0);
candidateDashboardAllowed=true;
for(const bad of [null,{...candidateDashboardData,draft:-1},{...candidateDashboardData,applications:4},{...candidateDashboardData,interview:'1'}]){
 candidateDashboardOutput.replaceChildren();candidateDashboardResponse=bad;await candidateDashboardHandler();
 assert.equal(candidateDashboardOutput.children.length,1);assert.match(candidateDashboardOutput.textContent,/Statistics unavailable/);assert.equal(candidateDashboardOutput.children[0].textContent,'Retry');
}
const candidateRetry=candidateDashboardOutput.children[0];
candidateDashboardResponse=candidateDashboardData;
await candidateRetry.onclick();
assert.equal(candidateDashboardOutput.children.length,10);
const callsAfterRetry=candidateDashboardCalls;
await candidateRetry.onclick();
assert.equal(candidateDashboardCalls,callsAfterRetry,'Stale retry must not issue another request');
candidateDashboardResponse=null;await candidateDashboardHandler();
const revokedRetry=candidateDashboardOutput.children[0];
candidateDashboardContext.sessionGeneration++;
await revokedRetry.onclick();
assert.equal(candidateDashboardCalls,callsAfterRetry+1,'Retry must not cross session generations');
console.log('PASS candidate dashboard retry recovery and stale session rejection');
let firstCandidateRefresh,secondCandidateRefresh;
candidateDashboardContext.api=()=>new Promise(resolve=>{if(!firstCandidateRefresh)firstCandidateRefresh=resolve;else secondCandidateRefresh=resolve;});
const oldCandidateRefresh=candidateDashboardHandler(),newCandidateRefresh=candidateDashboardHandler();
secondCandidateRefresh(candidateDashboardData);await newCandidateRefresh;
firstCandidateRefresh({...candidateDashboardData,applications:4,submitted:2});await oldCandidateRefresh;
assert.equal(candidateDashboardOutput.children[0].children[0].textContent,'3');
let completeCandidateDashboard;
candidateDashboardContext.api=()=>new Promise(resolve=>{completeCandidateDashboard=resolve;});
const pendingCandidateDashboard=candidateDashboardHandler();candidateDashboardContext.sessionGeneration++;candidateDashboardOutput.replaceChildren();completeCandidateDashboard(candidateDashboardData);await pendingCandidateDashboard;
assert.equal(candidateDashboardOutput.children.length,0);
console.log('PASS candidate dashboard role, totals, malformed response and account isolation');
let finishRevokedDashboard;
candidateDashboardContext.api=()=>new Promise(resolve=>{finishRevokedDashboard=resolve;});
const revokedDashboardPending=candidateDashboardHandler();candidateDashboardAllowed=false;finishRevokedDashboard(candidateDashboardData);await revokedDashboardPending;
assert.equal(candidateDashboardOutput.children.length,0);assert.equal(candidateDashboardOutput.textContent,'');candidateDashboardAllowed=true;
candidateDashboardContext.api=async()=>({...candidateDashboardData,applications:0,draft:0,submitted:0,interview:0});
await candidateDashboardHandler();assert.equal(candidateDashboardOutput.children[9].children[1].textContent,'Drafts: 0');assert.equal(candidateDashboardOutput.children[9].children[2].textContent,'In progress: 0');assert.equal(candidateDashboardOutput.children[9].children[3].textContent,'Closed: 0');
assert.match(candidateDashboardOutput.children[9].children[4].textContent,/browser-only records.*excluded/);
assert.equal(candidateDashboardOutput.children[9].children[5].textContent,'No cloud applications yet. Browse jobs to get started.');
console.log('PASS candidate dashboard progress summary, empty counts and revoked access cleanup');

const dashboardStart=source.indexOf('let employerDashboardRevision=0;');
const dashboardEnd=source.indexOf("function recruitmentWeeklyTotals(",dashboardStart);
assert.ok(dashboardStart>=0&&dashboardEnd>dashboardStart);
const dashboardOutput={textContent:'',children:[],replaceChildren(){this.children=[];this.textContent='';},append(node){this.children.push(node);}};
let dashboardHandler,dashboardRequests=0,dashboardAllowed=true,dashboardData=Object.fromEntries(['companies','verified_companies','active_vacancies','pending_vacancies','draft_vacancies','applications','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn'].map(key=>[key,0]));
dashboardData.companies=2;
const employerDashboardLinks=[];
const dashboardContext={hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],openApplicationHistory:(...args)=>employerDashboardLinks.push(args),account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canPostAsEmployer:()=>dashboardAllowed,el:()=>dashboardOutput,locale:'en',tr:x=>x,document:{createElement:stageNode},handle:(id,fn)=>{assert.equal(id,'employerDashboardRefresh');dashboardHandler=fn;},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/my_employer_dashboard');assert.equal(method,'POST');dashboardRequests++;return dashboardData;}};
runInNewContext(source.slice(dashboardStart,dashboardEnd),dashboardContext);
await dashboardHandler();
assert.equal(dashboardOutput.children.length,14);assert.equal(dashboardOutput.children[0].children[0].textContent,'2');
assert.match(dashboardOutput.children[13].children[1].textContent,/In progress: 0 · —/);
const analyticsExample={...dashboardData,applications:8,submitted:1,reviewing:1,shortlisted:1,interview:1,hired:2,rejected:1,withdrawn:1};
const analyticsCard=dashboardContext.renderEmployerRecruitmentSummary(analyticsExample);
assert.deepEqual(analyticsCard.children.slice(1,5).map(n=>n.textContent),['In progress: 4 · 50%','Hired: 2 · 25%','Rejected: 1 · 12.5%','Withdrawn: 1 · 12.5%']);
assert.match(analyticsCard.children[5].textContent,/not historical stage conversion rates/);
dashboardOutput.children[5].children[2].onclick();dashboardOutput.children[8].children[2].onclick();
assert.deepEqual(employerDashboardLinks,[['','received'],['shortlisted','received']]);
dashboardOutput.children[8].isConnected=false;dashboardOutput.children[8].children[2].onclick();
assert.equal(employerDashboardLinks.length,2);
dashboardAllowed=false;await assert.rejects(dashboardHandler(),/Employer required/);assert.equal(dashboardRequests,1);
dashboardAllowed=true;dashboardData={...dashboardData,companies:-1};await dashboardHandler();assert.equal(dashboardOutput.children.length,0);assert.match(dashboardOutput.textContent,/Statistics unavailable/);
dashboardData.companies=2;
dashboardData.applications=1;await dashboardHandler();assert.equal(dashboardOutput.children.length,0);assert.match(dashboardOutput.textContent,/Statistics unavailable/);
dashboardData.applications=0;
let firstEmployerRefresh,secondEmployerRefresh;
dashboardContext.api=()=>new Promise(resolve=>{if(!firstEmployerRefresh)firstEmployerRefresh=resolve;else secondEmployerRefresh=resolve;});
const oldEmployerRefresh=dashboardHandler(),newEmployerRefresh=dashboardHandler();
secondEmployerRefresh(dashboardData);await newEmployerRefresh;
firstEmployerRefresh({...dashboardData,companies:99});await oldEmployerRefresh;
assert.equal(dashboardOutput.children[0].children[0].textContent,'2');
let completeDashboard;dashboardContext.api=()=>new Promise(resolve=>{completeDashboard=resolve;});
const pendingDashboard=dashboardHandler();dashboardContext.sessionGeneration++;dashboardOutput.replaceChildren();completeDashboard(dashboardData);await pendingDashboard;
assert.equal(dashboardOutput.children.length,0);
console.log('PASS company verification localization and employer dashboard role, response and session validation');
const recruitmentActivityStart=source.indexOf('function recruitmentWeeklyTotals(');
const recruitmentActivityEnd=source.indexOf('let recruitmentConversionRevision=0;',recruitmentActivityStart);
assert.ok(recruitmentActivityStart>=0&&recruitmentActivityEnd>recruitmentActivityStart);
const activityOutput=trackerNode('div');
const activityDownloads=[];
let activityHandler,activityAllowed=true,activityRequests=0;
const activityDays=Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2026,10,2+i)).toISOString().slice(0,10),events:i===30?5:0}));
const activityExample={days:30,events:5,submitted:2,reviewing:1,shortlisted:0,interview:1,hired:1,rejected:0,withdrawn:0,daily:activityDays};
let activityResponse=activityExample;
const activityCtx={Blob,downloadFile:(blob,name)=>activityDownloads.push({blob,name}),account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canPostAsEmployer:()=>activityAllowed,el:()=>activityOutput,locale:'en',tr:x=>x,applicationStageLabel:x=>x,document:{createElement:stageNode},hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],handle:(id,fn)=>{assert.equal(id,'recruitmentActivityRefresh');activityHandler=fn;},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/my_employer_recruitment_activity');assert.equal(method,'POST');activityRequests++;return activityResponse;}};
runInNewContext(source.slice(recruitmentActivityStart,recruitmentActivityEnd),activityCtx);
await activityHandler();assert.equal(activityOutput.children.length,12);assert.equal(activityOutput.children[8].children.length,33);assert.equal(activityOutput.children[8].children[32].children[1].value,5);
assert.match(activityOutput.children[0].textContent,/last 30 days: 5/);
assert.equal(activityOutput.children[1].children[0].textContent,'2');
const weekRows=activityCtx.recruitmentWeeklyTotals(activityDays);
assert.equal(weekRows.length,5);assert.equal(weekRows[0].weekStart,'2026-11-02');assert.equal(weekRows[4].from,'2026-11-30');assert.equal(weekRows[4].to,'2026-12-02');assert.equal(weekRows[4].events,5);assert.equal(weekRows.reduce((sum,row)=>sum+row.events,0),5);
const boundaryWeeks=activityCtx.recruitmentWeeklyTotals([{date:'2026-12-06',events:2},{date:'2026-12-07',events:3}]);assert.equal(boundaryWeeks[0].weekStart,'2026-11-30');assert.equal(boundaryWeeks[1].weekStart,'2026-12-07');assert.equal(boundaryWeeks[1].events,3);
assert.equal(activityOutput.children[9].children.length,7);
const activityExport=activityOutput.children[10];assert.equal(activityExport.textContent,'Download activity CSV');
activityExport.onclick();assert.equal(activityDownloads.length,1);
const exportedActivity=await activityDownloads[0].blob.text();
assert.match(activityDownloads[0].name,/^PkaaJobs-Recruitment-Activity-/);
assert.ok(exportedActivity.includes('window_days,30'));
assert.ok(exportedActivity.includes('unit,recorded_status_entries_not_unique_applicants'));
assert.ok(exportedActivity.includes('total_events,5'));
assert.ok(exportedActivity.includes('submitted,2'));assert.ok(exportedActivity.includes('date_cambodia,events'));assert.ok(exportedActivity.includes('2026-12-02,5'));assert.ok(exportedActivity.includes('week_monday_cambodia,included_from,included_to,events'));assert.ok(exportedActivity.includes('2026-11-30,2026-11-30,2026-12-02,5'));
assert.ok(!exportedActivity.includes('owner'));
activityAllowed=false;activityExport.onclick();await activityHandler();assert.equal(activityRequests,1);assert.equal(activityDownloads.length,1);
activityAllowed=true;activityExport.onclick();assert.equal(activityDownloads.length,1);
for(const bad of [null,{...activityExample,days:31},{...activityExample,events:6},{...activityExample,hired:-1},{...activityExample,daily:[]},{...activityExample,daily:activityDays.map((r,i)=>i===1?{...r,date:activityDays[0].date}:r)},{...activityExample,daily:activityDays.map((r,i)=>i===30?{...r,events:4}:r)}]){
 activityResponse=bad;activityOutput.replaceChildren();await activityHandler();assert.match(activityOutput.textContent,/Activity unavailable/);assert.equal(activityOutput.children.length,0);
}
let oldActivityResolve,newActivityResolve;
activityCtx.api=()=>new Promise(resolve=>{if(!oldActivityResolve)oldActivityResolve=resolve;else newActivityResolve=resolve;});
const oldActivity=activityHandler(),newActivity=activityHandler();
newActivityResolve(activityExample);await newActivity;
oldActivityResolve({...activityExample,events:6,submitted:3});await oldActivity;
assert.match(activityOutput.children[0].textContent,/last 30 days: 5/);
const detachedExport=activityOutput.children[10];activityOutput.replaceChildren();detachedExport.onclick();assert.equal(activityDownloads.length,1);
let completeActivity;activityCtx.api=()=>new Promise(resolve=>{completeActivity=resolve;});
const pendingActivity=activityHandler();activityCtx.sessionGeneration++;activityOutput.replaceChildren();completeActivity(activityExample);await pendingActivity;
assert.equal(activityOutput.children.length,0);
console.log('PASS recruitment activity authorization, event totals and stale-session rejection');
const conversionStart=source.indexOf('let recruitmentConversionRevision=0;');
const conversionEnd=source.indexOf('let recruitmentWorkspaceRevision=0;',conversionStart);
assert.ok(conversionStart>=0&&conversionEnd>conversionStart);
const conversionOutput=stageNode('div');
let conversionHandler,conversionAllowed=true,conversionRequests=0;
const conversionExample={days:30,cohort:4,reviewing:3,shortlisted:2,interview:2,hired:1,rejected:1,withdrawn:1,mean_shortlist_hours:12,mean_interview_hours:36,mean_hire_hours:96,median_shortlist_hours:10,median_interview_hours:36,median_hire_hours:96};
let conversionResponse=conversionExample;
const conversionCtx={account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canPostAsEmployer:()=>conversionAllowed,el:()=>conversionOutput,locale:'en',tr:x=>x,applicationStageLabel:x=>x,document:{createElement:stageNode},hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],handle:(id,fn)=>{assert.equal(id,'recruitmentConversionRefresh');conversionHandler=fn;},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/my_employer_recruitment_conversion');assert.equal(method,'POST');conversionRequests++;return conversionResponse;}};
runInNewContext(source.slice(conversionStart,conversionEnd),conversionCtx);
await conversionHandler();assert.equal(conversionOutput.children.length,9);assert.equal(conversionOutput.children[7].children[1].textContent,'shortlisted: Mean 0.5 days · Median 0.42 days · sample: 2');assert.equal(conversionOutput.children[7].children[2].textContent,'interview: Mean 1.5 days · Median 1.5 days · sample: 2');assert.equal(conversionOutput.children[7].children[3].textContent,'hired: Mean 4 days · Median 4 days · sample: 1');
assert.equal(conversionOutput.children[1].children[0].textContent,'3 · 75%');
assert.equal(conversionOutput.children[4].children[0].textContent,'1 · 25%');
conversionAllowed=false;await conversionHandler();assert.equal(conversionRequests,1);conversionAllowed=true;
for(const bad of [null,{...conversionExample,cohort:0},{...conversionExample,hired:5},{...conversionExample,rejected:-1},{...conversionExample,mean_hire_hours:null},{...conversionExample,mean_interview_hours:721},{...conversionExample,mean_interview_hours:-1},{...conversionExample,mean_hire_hours:'96'},{...conversionExample,median_shortlist_hours:-1}]){
 conversionResponse=bad;conversionOutput.replaceChildren();await conversionHandler();assert.match(conversionOutput.textContent,/Conversion metrics unavailable/);assert.equal(conversionOutput.children.length,0);
}
conversionResponse={days:30,cohort:0,reviewing:0,shortlisted:0,interview:0,hired:0,rejected:0,withdrawn:0,mean_shortlist_hours:null,mean_interview_hours:null,mean_hire_hours:null,median_shortlist_hours:null,median_interview_hours:null,median_hire_hours:null};await conversionHandler();assert.equal(conversionOutput.children[1].children[0].textContent,'0 · —');assert.equal(conversionOutput.children[7].children[2].textContent,'interview: Mean — · Median — · sample: 0');
let firstConversion,secondConversion;conversionCtx.api=()=>new Promise(resolve=>{if(!firstConversion)firstConversion=resolve;else secondConversion=resolve;});
const oldConversion=conversionHandler(),newConversion=conversionHandler();
secondConversion(conversionExample);await newConversion;firstConversion({...conversionExample,cohort:10});await oldConversion;
assert.equal(conversionOutput.children[1].children[0].textContent,'3 · 75%');
let finishConversion;conversionCtx.api=()=>new Promise(resolve=>{finishConversion=resolve;});
const pendingConversion=conversionHandler();conversionCtx.sessionGeneration++;conversionOutput.replaceChildren();finishConversion(conversionExample);await pendingConversion;assert.equal(conversionOutput.children.length,0);
console.log('PASS cohort conversion overlapping stages, denominator validation, zero state and session isolation');
const workspaceStart=source.indexOf('let recruitmentWorkspaceRevision=0;');
const workspaceEnd=source.indexOf('function refreshApplicationDashboards()',workspaceStart);
const workspaceStatus=stageNode('p'),workspaceHandlers={},workspaceDownloads=[];
let workspaceAllowed=true,workspaceCalls=0;
const workspaceOverview={applications:4,hired:1};
const workspaceCtx={account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canPostAsEmployer:()=>workspaceAllowed,el:()=>workspaceStatus,tr:x=>x,Blob,downloadFile:(blob,name)=>workspaceDownloads.push({blob,name}),hiringStages:['submitted','reviewing','shortlisted','interview','hired','rejected'],employerMetricLabels:{applications:[],hired:[]},recruitmentWeeklyTotals:activityCtx.recruitmentWeeklyTotals,employerDashboardRevision:0,recruitmentActivityRevision:0,recruitmentConversionRevision:0,handle:(id,fn)=>workspaceHandlers[id]=fn};
workspaceCtx.refreshEmployerDashboard=async()=>{workspaceCalls++;workspaceCtx.employerDashboardRevision++;return workspaceOverview;};
workspaceCtx.refreshRecruitmentActivity=async()=>{workspaceCtx.recruitmentActivityRevision++;return activityExample;};
workspaceCtx.refreshRecruitmentConversion=async()=>{workspaceCtx.recruitmentConversionRevision++;return conversionExample;};
runInNewContext(source.slice(workspaceStart,workspaceEnd),workspaceCtx);
await workspaceHandlers.recruitmentWorkspaceRefresh();assert.match(workspaceStatus.textContent,/All reports refreshed/);assert.equal(workspaceDownloads.length,0);
await workspaceHandlers.recruitmentWorkspaceExport();assert.equal(workspaceDownloads.length,1);
const fullCsv=await workspaceDownloads[0].blob.text();assert.ok(fullCsv.includes('first_recorded_stage,sample,mean_hours,median_hours'));assert.ok(fullCsv.includes('shortlisted,2,12,10'));assert.ok(fullCsv.includes('current_metric,count'));assert.ok(fullCsv.includes('week_monday_cambodia'));
workspaceCtx.refreshRecruitmentConversion=async()=>undefined;
await workspaceHandlers.recruitmentWorkspaceExport();assert.equal(workspaceDownloads.length,1);assert.match(workspaceStatus.textContent,/Full report incomplete/);
workspaceAllowed=false;await workspaceHandlers.recruitmentWorkspaceExport();assert.equal(workspaceCalls,3);
workspaceAllowed=true;let finishWorkspace;workspaceCtx.refreshRecruitmentConversion=()=>new Promise(resolve=>{finishWorkspace=resolve;});
const pendingWorkspace=workspaceHandlers.recruitmentWorkspaceExport();workspaceCtx.sessionGeneration++;finishWorkspace(conversionExample);await pendingWorkspace;assert.equal(workspaceDownloads.length,1);
console.log('PASS combined recruitment refresh and export, partial failure and account change guards');
const refreshDashStart=source.indexOf('function refreshApplicationDashboards()');
const refreshDashEnd=source.indexOf("el('candidateDashboard').addEventListener('toggle'",refreshDashStart);
assert.ok(refreshDashStart>=0&&refreshDashEnd>refreshDashStart);
let candidateRefreshes=0,notificationRefreshes=0,employerRefreshes=0,employerRoleAllowed=true;
const refreshPanels={candidateDashboard:{hidden:false,open:true},employerDashboard:{hidden:false,open:false},candidateDashboardMetrics:stageNode('div'),employerDashboardMetrics:stageNode('div')};
refreshPanels.employerDashboardMetrics.append(stageNode('article'));
const refreshDashCtx={el:id=>refreshPanels[id],canApplyAsCandidate:()=>true,canPostAsEmployer:()=>employerRoleAllowed,refreshCandidateDashboard:async()=>{candidateRefreshes++;},refreshCandidateNotifications:async()=>{notificationRefreshes++;},refreshRecruitmentWorkspace:async()=>{employerRefreshes++;},candidateDashboardRevision:0,employerDashboardRevision:0,recruitmentActivityRevision:0,recruitmentConversionRevision:0,recruitmentWorkspaceRevision:0};
runInNewContext(source.slice(refreshDashStart,refreshDashEnd),refreshDashCtx);
refreshDashCtx.refreshApplicationDashboards();
assert.equal(candidateRefreshes,1);assert.equal(notificationRefreshes,1);assert.equal(employerRefreshes,0);assert.equal(refreshPanels.employerDashboardMetrics.children.length,0);assert.equal(refreshDashCtx.employerDashboardRevision,1);
refreshPanels.employerDashboard.open=true;refreshPanels.candidateDashboard.hidden=true;
refreshDashCtx.refreshApplicationDashboards();assert.equal(candidateRefreshes,1);assert.equal(notificationRefreshes,1);assert.equal(employerRefreshes,1);
employerRoleAllowed=false;refreshDashCtx.refreshApplicationDashboards();assert.equal(employerRefreshes,1);
assert.ok(applicationDashboardRefreshes>0);
console.log('PASS dashboard refresh, stale response protection and role-gated invalidation');

const selectionStart=source.indexOf('select.onclick=()=>{\n       if(!card.isConnected)');
const selectionEnd=source.indexOf("const bookmark=document.createElement('button')",selectionStart);
assert.ok(selectionStart>=0&&selectionEnd>selectionStart);
let opened=0,focused=0,rerendered=0,chosen='';
const selectionElements={pkaiTools:{open:false,showModal(){opened++;this.open=true;}},smartJob:{value:'',focus(){focused++;}},smartDraft:{value:'Previous vacancy message'},smartDraftBox:{hidden:false},smartMatch:{textContent:'Old match'}};
const selectedFixture={id:'job-a',approved:true,status:'approved',expires_at:null};
selectionElements.smartResume={value:'CV'};
const selectionContext={sessionGeneration:1,serverSearchRows:[],tr:x=>x,confirm:()=>true,currentVacancyExpiry:v=>v===null,cardSnapshot:JSON.stringify(selectedFixture),serverRows:null,select:{},card:{isConnected:true},row:{id:'job-a'},sharedJobs:[selectedFixture],catalog:[{cloudId:'job-b'},{...selectedFixture,cloudId:'job-a',source:'Supabase'}],el:id=>selectionElements[id],choose:id=>{chosen=id;},renderSharedVacancyCards:()=>{rerendered++;},out:{}};
runInNewContext(source.slice(source.indexOf(' function availableVacancy('),source.indexOf(' function vacancyKey(job){'))+source.slice(clearDraftStart,source.indexOf(' function discardCurrentApplicationDraft('))+source.slice(selectionStart,selectionEnd),selectionContext);
selectionContext.select.onclick();
assert.equal(selectionElements.smartJob.value,'1');assert.equal(chosen,'smartCV');assert.equal(opened,1);assert.equal(focused,1);assert.equal(selectionElements.smartDraftBox.hidden,true);assert.equal(selectionElements.smartDraft.value,'');assert.equal(selectionElements.smartMatch.textContent,'');
selectionContext.select.onclick();assert.equal(opened,1);assert.equal(focused,2);
selectionContext.sharedJobs[0].status='pending';selectionContext.select.onclick();assert.equal(rerendered,1);assert.equal(focused,2);
selectionContext.sharedJobs[0].status='approved';selectionContext.sharedJobs[0].expires_at='2000-01-01T00:00:00Z';selectionContext.select.onclick();assert.equal(rerendered,2);assert.equal(focused,2);
selectionContext.sharedJobs[0].expires_at=null;selectionContext.card.isConnected=false;selectionContext.select.onclick();assert.equal(focused,2);assert.equal(rerendered,2);
selectionContext.card.isConnected=true;selectionContext.catalog=[];selectionContext.select.onclick();assert.equal(focused,2);
console.log('PASS published vacancy assistant selection, expiry, approval and detached card guards');

const sharedLoadStart=source.indexOf('let homeSharedPage=1;');
const sharedLoadEnd=source.indexOf("window.addEventListener('pkaa-auth-locale',()=>renderSharedVacancyCards",sharedLoadStart);
assert.ok(sharedLoadStart>=0&&sharedLoadEnd>sharedLoadStart);
const sharedId=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const sharedFixture=i=>({id:sharedId(i),title:'Test vacancy '+i,status:'approved',company_id:sharedId(9999),created_by:sharedId(9998),expires_at:null,companies:{id:sharedId(9999),owner_id:sharedId(9998),name:'Test company',verification_status:'verified'}});
const sharedPages=[Array.from({length:250},(_,i)=>sharedFixture(i+1)),[sharedFixture(251)]];
const sharedRequests=[],sharedElements={homeSharedRefresh:{disabled:false},homeSharedStatus:stageNode('p'),homeSharedVacancyCards:stageNode('div'),cloudPending:stageNode('div')};
let sharedRenders=0;
for(const id of ['serverVacancyForm','serverVacancyTitle','serverVacancyLocation','serverVacancySkills','serverVacancyAdvanced','serverVacancyStatus','serverVacancyCards','serverVacancyPrev','serverVacancyNext','serverVacancyRetry','serverVacancySort','serverVacancySkillMode'])sharedElements[id]=stageNode('div');
const sharedSearchEvents={};
const sharedLoadCtx={window:{addEventListener:(name,fn)=>{sharedSearchEvents[name]=fn;}},URLSearchParams,serverSearchRows:[],renderHomeShared:null,resetSharedVacancies:null,sharedJobs:[],sessionGeneration:1,account:null,el:id=>sharedElements[id],configure:()=>{},loadCatalog:()=>{},scan:()=>{},renderSharedVacancyCards:()=>{sharedRenders++;},tr:x=>x,api:async path=>{sharedRequests.push(path);return sharedPages.shift();}};
runInNewContext(source.slice(sharedLoadStart,sharedLoadEnd),sharedLoadCtx);
await sharedLoadCtx.refreshShared();assert.equal(sharedLoadCtx.sharedJobs.length,251);assert.ok(sharedRequests[1].includes('&id=gt.'+sharedId(250)));assert.ok(!sharedRequests[0].includes('&offset='));assert.equal(sharedRenders,2);
sharedLoadCtx.api=async()=>[sharedFixture(2),sharedFixture(2)];await assert.rejects(sharedLoadCtx.refreshShared(),/pagination order/);
sharedLoadCtx.api=async()=>[{...sharedFixture(2),status:'pending'}];await sharedLoadCtx.refreshHomeShared();assert.equal(sharedLoadCtx.sharedJobs.length,0);assert.match(sharedElements.homeSharedStatus.textContent,/Published vacancies unavailable/);
let completeShared;sharedLoadCtx.api=()=>new Promise(resolve=>{completeShared=resolve;});
const oldShared=sharedLoadCtx.refreshShared();sharedLoadCtx.resetSharedVacancies();completeShared([sharedFixture(3)]);await oldShared;assert.equal(sharedLoadCtx.sharedJobs.length,0);
for(const available of [10000,10001,50000]){
 let requests=0,transferred=0;
 sharedLoadCtx.api=async path=>{
  const params=new URLSearchParams(path.split('?')[1]);
  assert.equal(params.get('limit'),'250');
  assert.equal(params.get('order'),'id.asc');
  assert.equal(params.has('offset'),false);
  assert.equal(params.get('id'),requests?'gt.'+sharedId(requests*250):null);
  assert.equal(params.get('status'),'eq.approved');
  assert.equal(params.get('companies.verification_status'),'eq.verified');
  const first=requests++*250+1;
  const rows=Array.from({length:Math.max(0,Math.min(250,available-first+1))},(_,i)=>sharedFixture(first+i));
  transferred+=rows.length;return rows;
 };
 await sharedLoadCtx.refreshShared();
 assert.equal(sharedLoadCtx.sharedJobs.length,10000);
 assert.equal(requests,41);
 assert.equal(transferred,Math.min(available,10250));
 assert.equal(new Set(Array.from(sharedLoadCtx.sharedJobs,j=>j.id)).size,10000);
 assert.equal(sharedLoadCtx.sharedJobs[9999].id,sharedId(10000));
 assert.equal(sharedElements.homeSharedStatus.textContent,available===10000?'':'Showing up to 10,000 published vacancies. Search covers loaded vacancies only.');
}
console.log('PASS 50,000-record synthetic catalog boundary: at most 41 requests and 10,250 returned rows; no offset pagination');
console.log('PASS published vacancy keyset pagination, response validation, failure cleanup and stale request rejection');
console.log('PASS exact catalog limit and disclosed truncation without discarding vacancies');

sharedLoadCtx.account={user:{id:'owner'}};sharedLoadCtx.currentUser={id:'owner'};
sharedLoadCtx.savedJobIds=['cloud:'+sharedId(1),'cloud:'+sharedId(10001),'cloud:'+sharedId(10002),'cloud:invalid'];
const lookupRequests=[];
sharedLoadCtx.api=async path=>{lookupRequests.push(path);return path.includes('&id=in.')?[sharedFixture(10001)]:[sharedFixture(1)];};
await sharedLoadCtx.refreshShared();assert.equal(sharedLoadCtx.sharedJobs.length,2);
assert.equal(sharedLoadCtx.sharedJobs[1].id,sharedId(10001));assert.equal(lookupRequests.length,2);
assert.ok(lookupRequests[1].includes('&id=in.('+sharedId(10001)+','+sharedId(10002)+')'));
assert.ok(!lookupRequests[1].includes('invalid'));
sharedLoadCtx.api=async path=>path.includes('&id=in.')?[sharedFixture(50000)]:[sharedFixture(1)];
await sharedLoadCtx.refreshShared();assert.equal(sharedLoadCtx.sharedJobs.length,1);assert.match(sharedElements.homeSharedStatus.textContent,/Some saved vacancies could not be checked/);
let finishSavedLookup,enteredSavedLookup;const lookupEntered=new Promise(resolve=>enteredSavedLookup=resolve);
sharedLoadCtx.api=async path=>{if(!path.includes('&id=in.'))return [sharedFixture(1)];enteredSavedLookup();return new Promise(resolve=>finishSavedLookup=resolve);};
const pendingSavedLookup=sharedLoadCtx.refreshShared();await lookupEntered;
sharedLoadCtx.sessionGeneration++;sharedLoadCtx.account={user:{id:'other'}};sharedLoadCtx.currentUser={id:'other'};sharedLoadCtx.savedJobIds=[];sharedLoadCtx.resetSharedVacancies();
finishSavedLookup([sharedFixture(10001)]);await pendingSavedLookup;assert.equal(sharedLoadCtx.sharedJobs.length,0);
console.log('PASS missing saved vacancy lookup, allowlist validation and account-switch isolation');

const cloudBookmarkStart=source.indexOf('let savedCloudLock=null,savedCloudReady=null;'),cloudBookmarkEnd=source.indexOf('function trustedSharedLogo(',cloudBookmarkStart);
assert.ok(cloudBookmarkStart>=0&&cloudBookmarkEnd>cloudBookmarkStart);
const cloudBookmarkId='00000000-0000-4000-8000-000000000123';
const cloudBookmarkNotices=stageNode('p'),cloudBookmarkHandlers={};
let cloudBookmarkRequests=[],cloudBookmarkResponse=[{user_id:'owner',job_id:cloudBookmarkId}];
const cloudBookmarkCtx={serverSearchRows:[],account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,savedJobIds:[3,'cloud:00000000-0000-4000-8000-000000000456'],showingOnlySaved:false,togglePublishedBookmark:null,el:()=>cloudBookmarkNotices,tr:x=>x,updateAuthUI:()=>{},renderJobs:()=>{},renderSharedVacancyCards:()=>{},refreshShared:async()=>{},handle:(id,fn)=>cloudBookmarkHandlers[id]=fn,api:async(...args)=>{cloudBookmarkRequests.push(args);return cloudBookmarkResponse;}};
runInNewContext(source.slice(cloudBookmarkStart,cloudBookmarkEnd),cloudBookmarkCtx);
assert.equal(await cloudBookmarkCtx.syncPublishedBookmarks(),true);
assert.equal(JSON.stringify(cloudBookmarkCtx.savedJobIds),JSON.stringify([3,'cloud:'+cloudBookmarkId]));
cloudBookmarkResponse=false;await cloudBookmarkCtx.togglePublishedBookmark(cloudBookmarkId);
assert.equal(JSON.stringify(cloudBookmarkCtx.savedJobIds),'[3]');assert.equal(cloudBookmarkRequests.at(-1)[2].p_saved,false);
cloudBookmarkResponse=true;await cloudBookmarkCtx.togglePublishedBookmark(cloudBookmarkId);
assert.equal(JSON.stringify(cloudBookmarkCtx.savedJobIds),JSON.stringify([3,'cloud:'+cloudBookmarkId]));assert.equal(cloudBookmarkRequests.at(-1)[2].p_saved,true);
cloudBookmarkResponse=[{user_id:'other',job_id:cloudBookmarkId}];assert.equal(await cloudBookmarkCtx.syncPublishedBookmarks(),false);
const callsBefore=cloudBookmarkRequests.length;await cloudBookmarkCtx.togglePublishedBookmark(cloudBookmarkId);assert.equal(cloudBookmarkRequests.length,callsBefore);
let finishBookmarkSync;cloudBookmarkCtx.api=()=>new Promise(resolve=>finishBookmarkSync=resolve);
const pendingBookmarkSync=cloudBookmarkCtx.syncPublishedBookmarks();cloudBookmarkCtx.sessionGeneration++;cloudBookmarkCtx.account={user:{id:'other'}};cloudBookmarkCtx.currentUser={id:'other'};cloudBookmarkCtx.savedJobIds=[];
finishBookmarkSync([{user_id:'owner',job_id:cloudBookmarkId}]);assert.equal(await pendingBookmarkSync,false);assert.equal(cloudBookmarkCtx.savedJobIds.length,0);
console.log('PASS cloud bookmark synchronization, confirmed mutations, malformed ownership and account-change protection');

cloudBookmarkCtx.sessionGeneration++;cloudBookmarkCtx.account={user:{id:'owner'}};cloudBookmarkCtx.currentUser={id:'owner'};cloudBookmarkCtx.savedJobIds=[3];
const legacyA='cloud:'+sharedId(101),legacyB='cloud:'+sharedId(102),legacyC='cloud:'+sharedId(103);
let legacyStore=[3,legacyA,legacyA,legacyB,legacyC,'cloud:bad'],legacyCloud=new Set([sharedId(101)]),legacyMutations=[];
cloudBookmarkCtx.readLocal=(key)=>{assert.equal(key,'pkaajobs_saved_jobs:owner');return legacyStore;};
cloudBookmarkCtx.localStorage={setItem:(key,value)=>{assert.equal(key,'pkaajobs_saved_jobs:owner');legacyStore=JSON.parse(value);}};
cloudBookmarkCtx.api=async(path,method,body)=>{
 if(path.startsWith('/rest/v1/saved_jobs?'))return [...legacyCloud].sort().map(job_id=>({user_id:'owner',job_id}));
 assert.equal(path,'/rest/v1/rpc/set_my_saved_job');assert.equal(body.p_saved,true);legacyMutations.push(body.p_job_id);
 if(body.p_job_id===sharedId(103))throw Error('Unavailable');
 legacyCloud.add(body.p_job_id);return true;
};
assert.equal(await cloudBookmarkCtx.syncPublishedBookmarks(),true);assert.equal(legacyMutations.length,0);
assert.equal(await cloudBookmarkCtx.importLegacyPublishedBookmarks(),true);
assert.deepEqual(legacyMutations,[sharedId(102),sharedId(103)]);
assert.deepEqual(legacyStore,[3,legacyC,'cloud:bad']);assert.match(cloudBookmarkNotices.textContent,/Confirmed imports: 2.*Unconfirmed: 1/);
legacyStore=[3,...Array.from({length:51},(_,i)=>'cloud:'+sharedId(200+i))];legacyMutations=[];
assert.equal(await cloudBookmarkCtx.importLegacyPublishedBookmarks(),true);assert.equal(legacyMutations.length,50);assert.deepEqual(legacyStore,[3,'cloud:'+sharedId(250)]);
let finishLegacySave,enteredLegacySave;const legacyEntered=new Promise(resolve=>enteredLegacySave=resolve);
cloudBookmarkCtx.api=async(path)=>{if(path.startsWith('/rest/v1/saved_jobs?'))return [];enteredLegacySave();return new Promise(resolve=>finishLegacySave=resolve);};
const pendingLegacy=cloudBookmarkCtx.importLegacyPublishedBookmarks();await legacyEntered;
cloudBookmarkCtx.sessionGeneration++;cloudBookmarkCtx.account={user:{id:'other'}};cloudBookmarkCtx.currentUser={id:'other'};cloudBookmarkCtx.savedJobIds=[];
finishLegacySave(true);assert.equal(await pendingLegacy,false);assert.deepEqual(legacyStore,[3,'cloud:'+sharedId(250)]);assert.equal(cloudBookmarkCtx.savedJobIds.length,0);
console.log('PASS explicit legacy import, deduplication, partial failure, bounded batch and account isolation');

const dbSearchRequests=[];
sharedLoadCtx.api=async path=>{dbSearchRequests.push(new URLSearchParams(path.split('?')[1]));return Array.from({length:51},(_,i)=>sharedFixture(i+1));};
await sharedLoadCtx.searchServerVacancies({title:'Engineer',location:'Phnom Penh',group:'Engineering',industry:'Construction',type:'Full-time',level:'Junior',experience:'1 - 2 Years',workMode:'On-site',qualification:"Bachelor's Degree",discipline:'Civil Engineering',skills:'AutoCAD, Excel; AutoCAD'});
assert.equal(sharedLoadCtx.serverSearchRows.length,50);
assert.equal(dbSearchRequests[0].get('title'),'ilike.*Engineer*');
assert.equal(dbSearchRequests[0].get('location'),'ilike.*Phnom Penh*');
assert.equal(dbSearchRequests[0].get('limit'),'51');assert.equal(dbSearchRequests[0].get('companies.verification_status'),'eq.verified');assert.match(dbSearchRequests[0].get('select'),/companies!inner/);
assert.deepEqual(dbSearchRequests[0].getAll('skills'),['ilike.*autocad*','ilike.*excel*']);
for(const [column,value] of Object.entries({job_category:'Engineering',industry:'Construction',employment_type:'Full-time',career_level:'Junior',experience:'1 - 2 Years',work_mode:'On-site',qualification:"Bachelor's Degree",discipline:'Civil Engineering'}))assert.equal(dbSearchRequests[0].get(column),'eq.'+value);
assert.equal(sharedElements.serverVacancyNext.disabled,false);
assert.equal(sharedElements.serverVacancyPrev.disabled,true);
sharedLoadCtx.api=async path=>{dbSearchRequests.push(new URLSearchParams(path.split('?')[1]));return [sharedFixture(51)];};
sharedElements.serverVacancyNext.onclick();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(dbSearchRequests[1].get('id'),'gt.'+sharedId(50));assert.equal(dbSearchRequests[1].get('industry'),'eq.Construction');assert.deepEqual(dbSearchRequests[1].getAll('skills'),['ilike.*autocad*','ilike.*excel*']);
assert.equal(sharedLoadCtx.serverSearchRows[0].id,sharedId(51));
assert.equal(sharedElements.serverVacancyNext.disabled,true);
assert.equal(sharedElements.serverVacancyPrev.disabled,false);
await sharedLoadCtx.searchServerVacancies({title:'Engineer,admin',location:''});
assert.equal(dbSearchRequests.length,2);assert.equal(sharedLoadCtx.serverSearchRows.length,0);
await sharedLoadCtx.searchServerVacancies({title:'Engineer',location:'',industry:'bad,filter'});assert.equal(dbSearchRequests.length,2);
let finishDbSearch;
sharedLoadCtx.api=()=>new Promise(resolve=>finishDbSearch=resolve);
const pendingDbSearch=sharedLoadCtx.searchServerVacancies({title:'Engineer',location:''});
sharedLoadCtx.resetSharedVacancies();finishDbSearch([sharedFixture(1)]);await pendingDbSearch;
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
console.log('PASS database search query, cursor pagination, input validation and stale response rejection');
const rangeSearchParams=new URLSearchParams();
sharedLoadCtx.addServerVacancyRangeFilters(rangeSearchParams,{salary:'$300 - $500',postedFrom:'2026-12-01',postedTo:'2026-12-02'});
assert.deepEqual(rangeSearchParams.getAll('published_at'),['gte.2026-11-30T17:00:00.000Z','lt.2026-12-02T17:00:00.000Z']);
assert.equal(rangeSearchParams.get('currency'),'eq.USD');
assert.match(rangeSearchParams.get('and'),/salary_max\.gte\.300/);
assert.match(rangeSearchParams.get('and'),/salary_min\.lt\.500/);
assert.match(rangeSearchParams.get('and'),/salary_max\.gt\.300/);
const openRangeParams=new URLSearchParams();
sharedLoadCtx.addServerVacancyRangeFilters(openRangeParams,{salary:'$2,000+'});
assert.match(openRangeParams.get('and'),/salary_max\.gte\.2000/);
assert.ok(!openRangeParams.get('and').includes('Infinity'));
assert.throws(()=>sharedLoadCtx.addServerVacancyRangeFilters(new URLSearchParams(),{postedFrom:'2026-02-30'}),/Invalid publication date/);
assert.throws(()=>sharedLoadCtx.addServerVacancyRangeFilters(new URLSearchParams(),{postedFrom:'2026-12-02',postedTo:'2026-12-01'}),/Invalid publication range/);
assert.throws(()=>sharedLoadCtx.addServerVacancyRangeFilters(new URLSearchParams(),{salary:'Negotiable'}),/not separately recorded/);
assert.throws(()=>sharedLoadCtx.addServerVacancyRangeFilters(new URLSearchParams(),{salary:'constructor'}),/Invalid salary filter/);
console.log('PASS server salary overlap, open-ended ranges and Cambodia publication date boundaries');
const cachedSalaryStart=source.indexOf(' function sharedSalaryMatches('),cachedSalaryEnd=source.indexOf(' function sharedSearchRecord(',cachedSalaryStart);
assert.ok(cachedSalaryStart>=0&&cachedSalaryEnd>cachedSalaryStart);
const cachedSalaryCtx={};runInNewContext(source.slice(cachedSalaryStart,cachedSalaryEnd),cachedSalaryCtx);
const salaryCheck=(min,max,band,currency='USD')=>cachedSalaryCtx.sharedSalaryMatches({salary_min:min,salary_max:max,currency},band);
assert.equal(salaryCheck(null,300,'Under $300'),true);
assert.equal(salaryCheck(null,300,'$300 - $500'),false);
assert.equal(salaryCheck(300,300,'$300 - $500'),true);
assert.equal(salaryCheck(500,500,'$300 - $500'),false);
assert.equal(salaryCheck(500,500,'$500 - $1,000'),true);
assert.equal(salaryCheck(2000,null,'$2,000+'),true);
assert.equal(salaryCheck('299.99','300.00','Under $300'),true);
assert.equal(salaryCheck(null,null,'Under $300'),false);
assert.equal(salaryCheck(100,200,'Under $300','KHR'),false);
assert.equal(salaryCheck(100,200,'constructor'),false);
assert.equal(salaryCheck(400,300,'$300 - $500'),false);
for(const malformed of ['', ' ', '0x10','Infinity','1e2',true,[],{},NaN,Infinity,-1]){
 assert.equal(salaryCheck(malformed,250,'Under $300'),false);
 assert.equal(salaryCheck(0,malformed,'Under $300'),false);
}
console.log('PASS cached salary boundaries, USD restriction, numeric strings and malformed salary rejection');

assert.deepEqual(Array.from(sharedLoadCtx.serverVacancySkillTerms('AutoCAD, Excel; AUTOCAD\nC++')),['autocad','excel','c++']);
assert.deepEqual(Array.from(sharedLoadCtx.serverVacancySkillTerms('ភាសាខ្មែរ, 中文')),['ភាសាខ្មែរ','中文']);
assert.deepEqual(Array.from(sharedLoadCtx.serverVacancySkillTerms('  , ; ')),[]);
for(const invalid of ['%', 'Excel*', 'Excel_','a,b,c,d,e,f,g,h,i','a'.repeat(61),'+','a'.repeat(481)])assert.throws(()=>sharedLoadCtx.serverVacancySkillTerms(invalid),/Invalid skills filter/);
console.log('PASS multilingual database skills, bounded phrases, deduplication and wildcard rejection');

assert.equal(sharedLoadCtx.serverVacancyTerm("R&D Engineer"),"R&D Engineer");
assert.equal(sharedLoadCtx.serverVacancyTerm("Children’s Hospital"),"Children’s Hospital");
assert.equal(sharedLoadCtx.serverVacancyTerm("UI/UX Designer"),"UI/UX Designer");
assert.equal(sharedLoadCtx.serverVacancyTerm("  ភ្នំពេញ  "),"ភ្នំពេញ");
assert.equal(sharedLoadCtx.serverVacancyTerm(""),"");
for(const invalid of ["***","%","_","---","a,b","a(b)","a".repeat(81)])assert.throws(()=>sharedLoadCtx.serverVacancyTerm(invalid),/Invalid search term/);
console.log('PASS legitimate vacancy search punctuation, multilingual input and wildcard rejection');
for(const value of [123,true,[],{},['Engineer']])assert.throws(()=>sharedLoadCtx.serverVacancyTerm(value),/Invalid search term/);
assert.equal(sharedLoadCtx.serverVacancyTerm('Cafe\u0301'),'Café');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm('  1–2 years  '),'1–2 years');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm('Bachelor’s Degree'),'Bachelor’s Degree');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm('Cafe\u0301'),'Café');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm('ភាសាខ្មែរ'),'ភាសាខ្មែរ');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm('中文'),'中文');
assert.equal(sharedLoadCtx.serverVacancyStructuredTerm(null),'');
for(const value of [false,123,{},[],['Engineer'],'  ','---','%','*','a,b','x'.repeat(101)])assert.throws(()=>sharedLoadCtx.serverVacancyStructuredTerm(value),/Invalid structured filter/);
assert.deepEqual(Array.from(sharedLoadCtx.serverVacancySkillTerms('CAFÉ, Cafe\u0301')),['café']);
let multilingualFilterQuery;
sharedLoadCtx.api=async path=>{multilingualFilterQuery=new URLSearchParams(path.split('?')[1]);return [];};
await sharedLoadCtx.searchServerVacancies({experience:'1–2 years',qualification:'Bachelor’s Degree',industry:'中文',location:'ភ្នំពេញ'});
assert.equal(multilingualFilterQuery.get('experience'),'eq.1–2 years');
assert.equal(multilingualFilterQuery.get('qualification'),'eq.Bachelor’s Degree');
assert.equal(multilingualFilterQuery.get('industry'),'eq.中文');
assert.equal(multilingualFilterQuery.get('location'),'ilike.*ភ្នំពេញ*');
let malformedFilterRequests=0;
sharedLoadCtx.api=async()=>{malformedFilterRequests++;return [];};
await sharedLoadCtx.searchServerVacancies({industry:['Construction']});
assert.equal(malformedFilterRequests,0);
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
console.log('PASS Unicode filter normalization, multilingual exact query encoding and invalid input rejection');

const homepageBridgeStart=source.indexOf('function submitPublishedVacancySearch()');
const homepageBridgeEnd=source.indexOf('function applyHomepageSearch',homepageBridgeStart);
assert.ok(homepageBridgeStart>=0&&homepageBridgeEnd>homepageBridgeStart);
let homepageDatabaseSubmissions=0;
const homepageBridgeNodes={serverVacancyForm:{onsubmit:()=>{},requestSubmit(){homepageDatabaseSubmissions++;}},searchKeyword:{value:'  UI/UX Designer  '},searchLocation:{value:'Phnom Penh'},matchSkills:{value:' Excel '},serverVacancyTitle:{},serverVacancyLocation:{},serverVacancySkills:{},serverVacancyAdvanced:{checked:false},serverVacancySearch:{open:false}};
const homepageBridgeCtx={$:id=>homepageBridgeNodes[id]};
runInNewContext(source.slice(homepageBridgeStart,homepageBridgeEnd),homepageBridgeCtx);
homepageBridgeCtx.submitPublishedVacancySearch();
assert.equal(homepageDatabaseSubmissions,1);
assert.equal(homepageBridgeNodes.serverVacancyTitle.value,'UI/UX Designer');
assert.equal(homepageBridgeNodes.serverVacancyLocation.value,'Phnom Penh');
assert.equal(homepageBridgeNodes.serverVacancySkills.value,'Excel');
assert.equal(homepageBridgeNodes.serverVacancyAdvanced.checked,true);
assert.equal(homepageBridgeNodes.serverVacancySearch.open,true);
homepageBridgeNodes.serverVacancyForm.onsubmit=null;
homepageBridgeCtx.submitPublishedVacancySearch();
assert.equal(homepageDatabaseSubmissions,1);
console.log('PASS homepage database search bridge and unavailable handler guard');

let finishInvalidatedSearch;
sharedLoadCtx.api=()=>new Promise(resolve=>finishInvalidatedSearch=resolve);
const invalidatedSearch=sharedLoadCtx.searchServerVacancies({title:'Engineer'});
sharedSearchEvents['pkaa-invalidate-vacancy-search']();
finishInvalidatedSearch([sharedFixture(1)]);await invalidatedSearch;
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
assert.equal(sharedElements.serverVacancyStatus.textContent,'');
assert.equal(sharedElements.serverVacancyNext.disabled,true);
assert.equal(sharedElements.serverVacancyPrev.disabled,true);
console.log('PASS main search invalidation discards in-flight database results');

const retryQueries=[];
sharedLoadCtx.api=async path=>{retryQueries.push(path);throw Error('Network unavailable');};
await sharedLoadCtx.searchServerVacancies({title:'UI/UX Designer'});
assert.equal(sharedElements.serverVacancyRetry.hidden,false);
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
sharedLoadCtx.api=async path=>{retryQueries.push(path);return [sharedFixture(1)];};
sharedElements.serverVacancyRetry.onclick();await new Promise(resolve=>setImmediate(resolve));
assert.equal(new URLSearchParams(retryQueries[0].split('?')[1]).get('title'),new URLSearchParams(retryQueries[1].split('?')[1]).get('title'));
assert.equal(sharedLoadCtx.serverSearchRows.length,1);
assert.equal(sharedElements.serverVacancyRetry.hidden,true);
await sharedLoadCtx.searchServerVacancies({title:'bad,query'});assert.equal(sharedElements.serverVacancyRetry.hidden,true);
sharedLoadCtx.api=async()=>[];await sharedLoadCtx.searchServerVacancies({title:'Engineer'});
assert.match(sharedElements.serverVacancyStatus.textContent,/No published vacancies found/);
sharedLoadCtx.api=async()=>{throw Error('Network unavailable');};
await sharedLoadCtx.searchServerVacancies({title:'Engineer'});
sharedSearchEvents['pkaa-invalidate-vacancy-search']();assert.equal(sharedElements.serverVacancyRetry.hidden,true);
const retryCount=retryQueries.length;sharedElements.serverVacancyRetry.onclick();assert.equal(retryQueries.length,retryCount);
console.log('PASS vacancy retry, empty result notice and retry invalidation');

const newestRequests=[],pub='2026-12-02T04:00:00.123456+00:00';
sharedSearchEvents['pkaa-invalidate-vacancy-search']();
sharedLoadCtx.api=async path=>{newestRequests.push(new URLSearchParams(path.split('?')[1]));return Array.from({length:51},(_,i)=>({...sharedFixture(i+1),published_at:pub}));};
await sharedLoadCtx.searchServerVacancies({sort:'newest',salary:'$300 - $500'});
assert.equal(sharedLoadCtx.serverSearchRows.length,50);
assert.equal(newestRequests[0].get('order'),'published_at.desc.nullslast,id.asc');
assert.equal(sharedElements.serverVacancyNext.disabled,false);
sharedLoadCtx.api=async path=>{newestRequests.push(new URLSearchParams(path.split('?')[1]));return [{...sharedFixture(51),published_at:pub},{...sharedFixture(1),published_at:null}];};
sharedElements.serverVacancyNext.onclick();await new Promise(resolve=>setImmediate(resolve));
assert.ok(newestRequests[1].get('and').includes('salary_max.gte.300'));
assert.ok(newestRequests[1].get('and').includes('published_at.eq."'+pub+'",id.gt.'+sharedId(50)));
assert.ok(newestRequests[1].get('and').includes('published_at.is.null'));
assert.equal(sharedLoadCtx.serverSearchRows.length,2);
assert.equal(sharedLoadCtx.vacancyAfter({id:sharedId(9),published_at:pub},{id:sharedId(1),published_at:'2026-12-02T04:00:00.123455Z'},true),true);
assert.equal(sharedLoadCtx.vacancyAfter({id:sharedId(9),published_at:null},{id:sharedId(10),published_at:pub},true),false);
assert.equal(sharedLoadCtx.vacancyAfter({id:sharedId(9),published_at:pub},{id:sharedId(10),published_at:'2026-12-02T04:00:00.123456Z'},true),true);
const nullCursorParams=new URLSearchParams();
sharedLoadCtx.addVacancyCursor(nullCursorParams,{id:sharedId(99),published_at:null},true);
assert.equal(nullCursorParams.get('published_at'),'is.null');
assert.equal(nullCursorParams.get('id'),'gt.'+sharedId(99));
assert.throws(()=>sharedLoadCtx.vacancyPublicationKey('2026-12-02),invalid'),/Invalid publication timestamp/);
for(const impossible of ['2026-02-29T04:00:00Z','2026-02-30T04:00:00Z','2026-04-31T04:00:00+07:00','2026-12-02T24:00:00Z','2026-12-02T04:60:00Z','2026-12-02T04:00:60Z'])assert.throws(()=>sharedLoadCtx.vacancyPublicationKey(impossible),/Invalid publication timestamp/);
assert.equal(sharedLoadCtx.vacancyPublicationKey('2028-02-29T04:00:00.123456+07:00'),sharedLoadCtx.vacancyPublicationKey('2028-02-28T21:00:00.123456Z'));
sharedLoadCtx.api=async()=>[{...sharedFixture(1),published_at:'2026-02-30T04:00:00Z'}];
await sharedLoadCtx.searchServerVacancies({sort:'newest'});
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
assert.equal(sharedElements.serverVacancyNext.disabled,true);
console.log('PASS invalid calendar timestamps fail closed; leap-day and timezone equivalence preserved');
const expiryClock=Date.parse('2028-02-29T04:00:00Z');
assert.equal(sharedLoadCtx.currentVacancyExpiry(null,expiryClock),true);
assert.equal(sharedLoadCtx.currentVacancyExpiry('2028-02-29T11:00:00.000001+07:00',expiryClock),true);
assert.equal(sharedLoadCtx.currentVacancyExpiry('2028-02-29T04:00:00Z',expiryClock),false);
for(const expiry of ['2028-02-30T04:00:00Z','2028-02-29T24:00:00Z','2099-02-29T04:00:00Z',undefined,1234567890123])assert.equal(sharedLoadCtx.currentVacancyExpiry(expiry,expiryClock),false);
sharedLoadCtx.api=async()=>[{...sharedFixture(1),expires_at:'2099-02-29T04:00:00Z'}];
await sharedLoadCtx.searchServerVacancies({title:'Engineer'});
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
assert.equal(sharedElements.serverVacancyNext.disabled,true);
await assert.rejects(sharedLoadCtx.refreshShared(),/Invalid vacancy row/);
sharedLoadCtx.sharedJobs=[{...sharedFixture(1),expires_at:'2099-02-29T04:00:00Z'},sharedFixture(2)];
assert.equal(sharedLoadCtx.pruneExpiredVacancyCache(expiryClock),true);
assert.deepEqual(Array.from(sharedLoadCtx.sharedJobs,j=>j.id),[sharedId(2)]);
sharedLoadCtx.sharedJobs=[];
console.log('PASS malformed closing dates rejected by search, refresh and cache pruning; exact microsecond expiry boundary');
sharedLoadCtx.api=async()=>[{...sharedFixture(1),published_at:null},{...sharedFixture(2),published_at:pub}];
await sharedLoadCtx.searchServerVacancies({sort:'newest'});assert.equal(sharedLoadCtx.serverSearchRows.length,0);
console.log('PASS newest-first keyset, salary conjunction, tied timestamps, microsecond ordering and missing publication dates');

const skillModeParams=new URLSearchParams();
sharedLoadCtx.addServerVacancyRangeFilters(skillModeParams,{salary:'$300 - $500',postedFrom:'2026-12-01'});
sharedLoadCtx.addServerVacancySkills(skillModeParams,'AutoCAD, Excel, AUTOCAD','any');
assert.ok(skillModeParams.get('and').includes('salary_max.gte.300'));
assert.ok(skillModeParams.get('and').includes('or(skills.ilike."*autocad*",skills.ilike."*excel*")'));
assert.equal(skillModeParams.get('published_at'),'gte.2026-11-30T17:00:00.000Z');
sharedLoadCtx.addVacancyCursor(skillModeParams,{id:sharedId(50),published_at:pub},true);
assert.ok(skillModeParams.get('and').includes('published_at.eq."'+pub+'"'));
assert.ok(skillModeParams.get('and').includes('skills.ilike."*excel*"'));
const allSkillParams=new URLSearchParams();sharedLoadCtx.addServerVacancySkills(allSkillParams,'AutoCAD, Excel','all');
assert.deepEqual(allSkillParams.getAll('skills'),['ilike.*autocad*','ilike.*excel*']);
const emptySkillParams=new URLSearchParams();sharedLoadCtx.addServerVacancySkills(emptySkillParams,'','any');assert.equal(emptySkillParams.toString(),'');
assert.throws(()=>sharedLoadCtx.addServerVacancySkills(new URLSearchParams(),'Excel','invalid'),/Invalid skill matching mode/);
assert.throws(()=>sharedLoadCtx.addServerVacancySkills(new URLSearchParams(),'Excel*','any'),/Invalid skills filter/);
sharedSearchEvents['pkaa-invalidate-vacancy-search']();assert.equal(sharedElements.serverVacancySkillMode.value,'all');
let anySkillQuery;
sharedLoadCtx.api=async path=>{anySkillQuery=new URLSearchParams(path.split('?')[1]);return [];};
await sharedLoadCtx.searchServerVacancies({title:'Engineer',skills:'AutoCAD, Excel',skillMode:'any',sort:'newest'});
assert.equal(anySkillQuery.get('status'),'eq.approved');
assert.match(anySkillQuery.get('or'),/expires_at/);
assert.equal(anySkillQuery.get('title'),'ilike.*Engineer*');
assert.equal(anySkillQuery.get('and'),'(or(skills.ilike."*autocad*",skills.ilike."*excel*"))');
console.log('PASS flexible skills matching, conjunction isolation and cursor compatibility');

const skillCoverageStart=source.indexOf(' function explicitSkillCoverage(');
const skillCoverageEnd=source.indexOf(' function clearDraft()',skillCoverageStart);
assert.ok(skillCoverageStart>=0&&skillCoverageEnd>skillCoverageStart);
const coverageCtx={currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry};
runInNewContext(source.slice(skillCoverageStart,skillCoverageEnd),coverageCtx);
const coverage=coverageCtx.explicitSkillCoverage('I use AutoCAD, C++ and Excel. Familiar with 中文 and ភាសាខ្មែរ.','AutoCAD, Excel; ETABS, C++, C#, AUTOCAD, 中文、ភាសាខ្មែរ');
assert.equal(coverage.total,7);assert.equal(coverage.percent,71);
assert.deepEqual(Array.from(coverage.missing),['etabs','c#']);
assert.equal(coverageCtx.explicitSkillCoverage('Excelled in JavaScript, C++','Excel, Java, C').percent,0);
assert.equal(coverageCtx.explicitSkillCoverage('Civil   engineering','Civil engineering').percent,100);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCAD',''),null);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCAD',null),null);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCAD','++'),null);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCAD','a'.repeat(151)),null);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCAD',Array.from({length:101},(_,i)=>'Skill '+i).join(', ')),null);
assert.equal(coverageCtx.explicitSkillCoverage('Excel','ETABS').percent,0);
console.log('PASS explicit skill coverage, deduplication, multilingual phrases, technical skill boundaries and unavailable scores');

const aliasCoverage=coverageCtx.explicitSkillCoverage('MS Excel; CSI ETABS; 项目管理; C++','Excel, Microsoft Excel, ETABS, Project management, C, C#');
assert.equal(aliasCoverage.total,5);
assert.equal(aliasCoverage.percent,60);
assert.deepEqual(Array.from(aliasCoverage.matched),['excel','etabs','project management']);
assert.deepEqual(Array.from(aliasCoverage.missing),['c','c#']);
// The most-specific evidence contract attributes longer explicit aliases,
// rather than their embedded shorter names, while preserving requirement deduplication.
assert.deepEqual(Array.from(aliasCoverage.aliasMatches,x=>[x.required,x.mentioned]),[
 ['excel','ms excel'],['etabs','csi etabs'],['project management','项目管理']
]);
const directSkillEvidence=coverageCtx.explicitSkillCoverage('Excel, ETABS, project management','Excel, ETABS, Project management');
assert.equal(directSkillEvidence.percent,100);
assert.equal(directSkillEvidence.aliasMatches.length,0);
assert.equal(coverageCtx.explicitSkillCoverage('MS Excelled; CSI ETABSx','Excel, ETABS').percent,0);
const reverseAliasCoverage=coverageCtx.explicitSkillCoverage('Excel; ETABS; Project management','Microsoft Excel, CSI ETABS, 项目管理');
assert.equal(reverseAliasCoverage.total,3);
assert.equal(reverseAliasCoverage.percent,100);
assert.deepEqual(Array.from(reverseAliasCoverage.aliasMatches,x=>[x.required,x.mentioned]),[['microsoft excel','excel'],['csi etabs','etabs'],['项目管理','project management']]);
assert.equal(coverageCtx.explicitSkillCoverage('JavaScript','Java').percent,0);
assert.equal(coverageCtx.explicitSkillCoverage('Autodesk Robot','Revit').percent,0);
assert.equal(coverageCtx.explicitSkillCoverage('客户服务','Customer service').percent,100);
assert.equal(coverageCtx.explicitSkillCoverage('Unknown skill','Unknown skill').percent,100);
console.log('PASS curated skill aliases, cross-language mentions, equivalent requirement deduplication and unrelated skill exclusion');
const multilingualSkills=coverageCtx.explicitSkillCoverage('品質管制、記帳、ការគ្រប់គ្រងសារពើភ័ណ្ឌ、結構分析','Quality control, 质量控制, Bookkeeping, Inventory management, Structural analysis');
assert.equal(multilingualSkills.total,4);assert.equal(multilingualSkills.percent,100);
for(const [cv,required] of [['專案管理','ការគ្រប់គ្រងគម្រោង'],['客戶服務','Customer service'],['資料輸入','数据录入'],['ការត្រួតពិនិត្យការដ្ឋាន','施工现场监督'],['財務報告','របាយការណ៍ហិរញ្ញវត្ថុ'],['ការគ្រប់គ្រងធនធានមនុស្ស','人力资源管理'],['ＡＵＴＯＣＡＤ','AutoCAD']]){
 assert.equal(coverageCtx.explicitSkillCoverage(cv,required).percent,100);
}
assert.equal(coverageCtx.explicitSkillCoverage('結構分析','Site supervision').percent,0);
assert.equal(coverageCtx.explicitSkillCoverage('財務報告','Bookkeeping').percent,0);
assert.equal(coverageCtx.explicitSkillCoverage('AutoCADx','ＡＵＴＯＣＡＤ').percent,0);
console.log('PASS Khmer, simplified and traditional Chinese equivalence, fullwidth normalization and unrelated skill exclusion');



const rankingStart=source.indexOf(' function explicitSkillCoverage('),rankingEnd=source.indexOf(' function clearDraft()',rankingStart);
const rankingCtx={currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry};runInNewContext(source.slice(rankingStart,rankingEnd),rankingCtx);
const published=(id,skills,extra={})=>({cloudId:id,skills,approved:true,status:'approved',expires_at:null,...extra});
const ranked=rankingCtx.rankPublishedSkills('AutoCAD and Excel',[published('a','AutoCAD, Revit'),published('b','Excel'),published('c','AutoCAD, Excel'),published('d','AutoCAD',{status:'draft'}),published('e','Excel',{expires_at:'2020-01-01T00:00:00Z'}),published('f','Revit'),published('g','AutoCAD'),published('g','Excel'),{skills:'AutoCAD'}],Date.parse('2026-12-02T00:00:00Z'));
assert.deepEqual(Array.from(ranked.items,x=>x.job.cloudId),['c','b','a']);
assert.equal(ranked.scanned,4);
assert.equal(rankingCtx.rankPublishedSkills('',[]).invalid,true);
assert.equal(rankingCtx.rankPublishedSkills('a'.repeat(10001),[]).invalid,true);
const largeRanking=rankingCtx.rankPublishedSkills('Excel',Array.from({length:1001},(_,i)=>published(String(i).padStart(4,'0'),'Excel')));
assert.equal(largeRanking.scanned,1000);assert.equal(largeRanking.truncated,true);assert.equal(largeRanking.items.length,10);
console.log('PASS local vacancy recommendation ranking, eligibility, duplicate exclusion and bounded results');
const reverseBounded=rankingCtx.rankPublishedSkills('Excel',Array.from({length:1001},(_,i)=>published(String(1000-i).padStart(4,'0'),'Excel')));
assert.equal(reverseBounded.scanned,1000);assert.equal(reverseBounded.truncated,true);
assert.deepEqual(Array.from(reverseBounded.items,x=>x.job.cloudId),Array.from(largeRanking.items,x=>x.job.cloudId));
const deterministicTie=rankingCtx.rankPublishedSkills('Excel',[published('z','Excel'),published('a','Excel'),published('B','Excel')]);
assert.deepEqual(Array.from(deterministicTie.items,x=>x.job.cloudId),['B','a','z']);
assert.equal(rankingCtx.rankPublishedSkills('Excel\u202e',[published('valid','Excel')]).invalid,true);
console.log('PASS deterministic relevance ties, scan boundary and unsafe CV rejection');

const exactSkillMentions=Array.from({length:67},(_,i)=>'Skill '+(i+1));
const exactMissingSkills=Array.from({length:33},(_,i)=>'Unlisted '+(i+1));
const exactRanking=rankingCtx.rankPublishedSkills(exactSkillMentions.join(', '),[
 published('lower-exact',exactSkillMentions.concat(exactMissingSkills).join(', ')),
 published('higher-exact',exactSkillMentions.slice(0,65).concat(exactMissingSkills.slice(0,32)).join(', '))
]);
assert.deepEqual(Array.from(exactRanking.items,x=>x.job.cloudId),['higher-exact','lower-exact']);
assert.deepEqual(Array.from(exactRanking.items,x=>x.coverage.percent),[67,67]);
assert.equal(exactRanking.items[0].coverage.matched.length,65);
assert.equal(exactRanking.items[0].coverage.total,97);
assert.match(source,/found\.textContent=tr\('Skill mentions found'/);
assert.match(source,/missing\.textContent=tr\('Skills to review \(not found in your text\)'/);
console.log('PASS exact skill coverage ordering despite rounded ties and explanation rendering anchors');

const careerExpiryClock=Date.parse('2028-02-29T04:00:00Z');
const strictCareer=rankingCtx.rankPublishedSkills('Excel',[
 published('valid','Excel',{expires_at:'2028-02-29T04:00:00.000001Z'}),
 published('invalid','Excel',{expires_at:'2099-02-29T04:00:00Z'}),
 published('closed','Excel',{expires_at:'2028-02-29T04:00:00Z'}),
 published('missing','Excel',{expires_at:undefined}),
 published(123,'Excel'),
 published('','Excel')
],careerExpiryClock);
assert.deepEqual(Array.from(strictCareer.items,x=>x.job.cloudId),['valid']);
assert.equal(rankingCtx.rankPublishedSkills('Excel',null).invalid,true);
assert.equal(rankingCtx.rankPublishedSkills('Excel',[],NaN).invalid,true);
assert.equal(rankingCtx.rankPublishedSkills('Excel',[],careerExpiryClock,null).invalidPreferences,true);
assert.equal(rankingCtx.rankPublishedSkills('Excel',[],careerExpiryClock,[]).invalidPreferences,true);
console.log('PASS strict recommendation expiry, exact closing boundary and malformed input handling');
const conflictingRecommendations=rankingCtx.rankPublishedSkills('Excel',[
 published('conflict','Excel'),published('conflict','Excel',{status:'rejected',approved:false}),
 published('expired-copy','Excel'),published('expired-copy','Excel',{expires_at:'2020-01-01T00:00:00Z'}),
 published(' safe ','Excel'),published('clean','Excel'),null
],careerExpiryClock);
assert.deepEqual(Array.from(conflictingRecommendations.items,x=>x.job.cloudId),['clean']);
assert.equal(conflictingRecommendations.scanned,1);
assert.equal(rankingCtx.rankPublishedSkills('Excel',[
 published('one','Excel'),published('one','Excel',{approved:false})
],careerExpiryClock).items.length,0);
console.log('PASS recommendation conflict exclusion across publication states and malformed identities');
for(const unsafe of ['\u0000','\u202e','\u2066','\u0085']){
 assert.equal(rankingCtx.explicitSkillCoverage('Excel'+unsafe,'Excel'),null);
 assert.equal(rankingCtx.explicitSkillCoverage('Excel','Excel'+unsafe),null);
 assert.equal(rankingCtx.rankPublishedSkills('Excel',[],careerExpiryClock,{location:'Phnom'+unsafe}).invalidPreferences,true);
}
assert.equal(rankingCtx.explicitSkillCoverage('Excel\nAutoCAD\tRevit','Excel; AutoCAD; Revit').percent,100);
const canonicalConflicts=rankingCtx.rankPublishedSkills('Excel',[
 published('case-copy','Excel'),published('CASE-COPY','Excel',{approved:false,status:'rejected'}),
 published('space-copy','Excel'),published(' space-copy ','Excel'),
 published('bad\u202eid','Excel'),published('x'.repeat(129),'Excel'),published('valid-id','Excel')
],careerExpiryClock);
assert.deepEqual(Array.from(canonicalConflicts.items,x=>x.job.cloudId),['valid-id']);
console.log('PASS matching control-character rejection and canonical vacancy conflict exclusion');

const salaryEntry=(salary_min,salary_max,currency='USD')=>({job:{salary_min,salary_max,currency}});
const summary=rankingCtx.recommendationSalarySummary([salaryEntry(300,500),salaryEntry('400.50','800'),salaryEntry(null,200),salaryEntry(900,100),salaryEntry(100,200,'KHR'),salaryEntry(-1,100),salaryEntry('1e3',2000),salaryEntry(500,null)]);
assert.equal(summary.count,2);assert.equal(summary.total,8);assert.equal(summary.min,300);assert.equal(summary.max,800);
assert.equal(rankingCtx.recommendationSalarySummary([]).count,0);
assert.equal(rankingCtx.recommendationSalarySummary([salaryEntry(null,null)]).min,null);
assert.equal(rankingCtx.recommendationSalarySummary(Array.from({length:11},()=>salaryEntry(1,2))),null);
assert.equal(rankingCtx.recommendationSalarySummary(null),null);
console.log('PASS scoped disclosed salary summary, numeric validation and currency exclusion');
const prep=rankingCtx.careerReviewSteps({matched:['excel','autocad'],missing:['revit','etabs','bim','robot','civil 3d','survey'],total:8});
assert.deepEqual(Array.from(prep.evidence),['excel','autocad']);
assert.deepEqual(Array.from(prep.review),['revit','etabs','bim','robot','civil 3d']);
assert.equal(prep.remaining,1);
assert.equal(rankingCtx.careerReviewSteps(null),null);
assert.equal(rankingCtx.careerReviewSteps({matched:[],missing:[],total:0}),null);
assert.equal(rankingCtx.careerReviewSteps({matched:['excel'],missing:[],total:2}),null);
assert.equal(rankingCtx.careerReviewSteps({matched:['excel'],missing:[],total:1}).review.length,0);
console.log('PASS bounded evidence-based career preparation without invented skill claims');
const requirementReview=rankingCtx.careerRequirementReview({experience:' 3 – 5 Years ',qualification:'Bachelor degree',privateCv:'PRIVATE'},rankingCtx.explicitSkillCoverage('MS Excel','Excel, ETABS'));
assert.equal(requirementReview.experience,'3 – 5 Years');
assert.equal(requirementReview.qualification,'Bachelor degree');
assert.equal(requirementReview.eligibility,'not-assessed');
assert.equal(requirementReview.aliases.length,1);
assert.equal(requirementReview.aliases[0].mentioned,'ms excel');
assert.ok(!JSON.stringify(requirementReview).includes('PRIVATE'));
assert.equal(rankingCtx.careerRequirementReview({experience:'x'.repeat(501),qualification:123},null).experience,null);
assert.equal(rankingCtx.careerRequirementReview({},null).qualification,null);
assert.equal(rankingCtx.careerRequirementReview(null,null),null);
rankingCtx.tr=(en)=>en;
const rankExplanation=rankingCtx.recommendationRankExplanation(exactRanking.items[0].coverage,1);
assert.match(rankExplanation,/Recommendation rank 1 · 65\/97/);
assert.match(rankExplanation,/exact skill mention coverage/);
assert.match(rankExplanation,/not an eligibility decision/);
assert.equal(rankingCtx.recommendationRankExplanation(null,1),'');
assert.equal(rankingCtx.recommendationRankExplanation({matched:['excel'],missing:[],total:2},1),'');
assert.equal(rankingCtx.recommendationRankExplanation(exactRanking.items[0].coverage,11),'');
assert.match(source,/explanation\.textContent=recommendationRankExplanation\(coverage,rankIndex\+1\)/);
for(const languageIndex of [1,2]){
 rankingCtx.tr=(...labels)=>labels[languageIndex];
 assert.ok(rankingCtx.recommendationRankExplanation(exactRanking.items[0].coverage,1).includes('65/97'));
 assert.ok(!rankingCtx.recommendationRankExplanation(exactRanking.items[0].coverage,1).includes('Recommendation rank'));
}
rankingCtx.tr=(en)=>en;
console.log('PASS localized ranking explanation, exact evidence counts and invalid input guards');

const requirementText=rankingCtx.careerRequirementSummary(requirementReview);
assert.match(requirementText,/3 – 5 Years/);
assert.match(requirementText,/Bachelor degree/);
assert.match(requirementText,/excel = ms excel/);
assert.match(requirementText,/not verified/);
assert.match(rankingCtx.careerRequirementSummary(rankingCtx.careerRequirementReview({},null)),/Not recorded/);
assert.match(source,/requirements\.textContent=careerRequirementSummary\(careerRequirementReview\(job,coverage\)\)/);
assert.match(source,/if\(el\('smartDraft'\)\.value\.trim\(\)\)\{status\.textContent=tr\('Keep or clear your existing application draft before opening another vacancy/);
console.log('PASS employer-stated requirement review, alias explanation and draft protection anchors');

const plan=rankingCtx.careerPreparationPlan({title:' Site Engineer ',privateCv:'PRIVATE'},rankingCtx.explicitSkillCoverage('AutoCAD, Excel','AutoCAD, Excel, ETABS, Revit'));
assert.equal(plan.title,'Site Engineer');assert.deepEqual(Array.from(plan.evidence),['autocad','excel']);assert.deepEqual(Array.from(plan.review),['etabs','revit']);assert.equal(plan.scope,'preparation-only');
assert.ok(!JSON.stringify(plan).includes('PRIVATE'));
const preparationText=rankingCtx.careerPreparationText(plan);assert.match(preparationText,/CV review/);assert.match(preparationText,/Learning plan/);assert.match(preparationText,/Interview practice/);assert.match(preparationText,/No application has been sent/);
const noSkills=rankingCtx.careerPreparationPlan({title:'Engineer'},null);assert.equal(noSkills.hasSkillList,false);assert.match(rankingCtx.careerPreparationText(noSkills),/No recorded skill list/);assert.equal(rankingCtx.careerPreparationPlan({title:''},null),null);
assert.match(source,/el\('smartPreparationText'\)\.textContent=preparation/);assert.match(source,/el\('smartPreparation'\)\.hidden=true/);
console.log('PASS local vacancy-specific career preparation, learning and interview prompts without invented claims');

const messageJob={title:' Site Engineer ',company:' Example Company ',location:'Phnom Penh',privateCv:'PRIVATE CV SENTINEL'};
for(const language of ['en','km','zh-Hans']){
 const msg=rankingCtx.applicationMessageTemplate(messageJob,language);
 assert.match(msg,/Site Engineer/);assert.match(msg,/Example Company/);
 assert.ok(!msg.includes('PRIVATE CV SENTINEL')&&!msg.includes('undefined')&&msg.includes('['));
 assert.ok(msg.length<1000);
}
assert.notEqual(rankingCtx.applicationMessageTemplate(messageJob,'km'),rankingCtx.applicationMessageTemplate(messageJob,'en'));
assert.notEqual(rankingCtx.applicationMessageTemplate(messageJob,'zh-Hans'),rankingCtx.applicationMessageTemplate(messageJob,'en'));
assert.equal(rankingCtx.applicationMessageTemplate(null),'');
assert.equal(rankingCtx.applicationMessageTemplate({title:'   '}),'');
assert.equal(rankingCtx.applicationMessageTemplate({title:'x'.repeat(251)}),'');
assert.match(rankingCtx.applicationMessageTemplate({title:'Engineer'}),/^Dear hiring team,/);
assert.match(rankingCtx.applicationMessageTemplate({title:'Site\nEngineer',company:'Example\nCompany'}),/Example Company hiring team/);
const compareStart=source.indexOf(" el('smartCompare').onclick="),compareEnd=source.indexOf(' function currentRecommendationPreferences()',compareStart);
assert.ok(compareStart>=0&&compareEnd>compareStart);
const compareNodes={smartDiscardDraft:{},smartResume:{value:'Excel PRIVATE CV SENTINEL'},smartJob:{value:'0'},smartMatch:{textContent:''},smartDraft:{value:''},smartDraftBox:{hidden:true},smartPreparation:{hidden:true,open:false},smartPreparationText:{textContent:''}};
const compareCtx={catalog:[{title:'Site Engineer',company:'Example Company',skills:'Excel, AutoCAD'}],locale:'en',el:id=>compareNodes[id],tr:x=>x,currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry};
// Load production comparison helpers together instead of maintaining individual fixture stubs.
const compareHelpersStart=source.indexOf(" const stop=new Set('and the for with");
const compareHelpersEnd=source.indexOf(" el('smartResume').oninput=",compareHelpersStart);
assert.ok(compareHelpersStart>=0&&compareHelpersEnd>compareHelpersStart);
runInNewContext(source.slice(compareHelpersStart,compareHelpersEnd),compareCtx);
assert.equal(typeof compareNodes.smartDiscardDraft.onclick,'function');
compareNodes.smartCompare={};
runInNewContext(source.slice(compareStart,compareEnd),compareCtx);
compareNodes.smartCompare.onclick();
assert.equal(compareNodes.smartDraftBox.hidden,false);
assert.match(compareNodes.smartDraft.value,/Site Engineer/);
assert.ok(!compareNodes.smartDraft.value.includes('PRIVATE CV SENTINEL'));
assert.match(compareNodes.smartMatch.textContent,/1\/2/);
assert.equal(compareNodes.smartPreparation.hidden,false);
assert.match(compareNodes.smartPreparationText.textContent,/Preparation checklist for Site Engineer/);
assert.match(compareNodes.smartPreparationText.textContent,/No application has been sent/);
assert.ok(!compareNodes.smartPreparationText.textContent.includes('PRIVATE CV SENTINEL'));
assert.match(compareNodes.smartMatch.textContent,/Experience stated by employer/);
assert.match(compareNodes.smartMatch.textContent,/not verified/);
assert.ok(!compareNodes.smartMatch.textContent.includes('PRIVATE CV SENTINEL'));
compareNodes.smartDraft.value='My edited application';compareNodes.smartCompare.onclick();
assert.equal(compareNodes.smartDraft.value,'My edited application');assert.match(compareNodes.smartMatch.textContent,/existing application draft/);
compareNodes.smartDraft.value='';compareNodes.smartResume.value='x'.repeat(10001);compareNodes.smartCompare.onclick();
assert.equal(compareNodes.smartDraftBox.hidden,true);assert.equal(compareNodes.smartDraft.value,'');
assert.equal(compareNodes.smartPreparation.hidden,true);assert.equal(compareNodes.smartPreparationText.textContent,'');
// Exercise the real no-recorded-skills fallback, not just the scored path.
compareCtx.catalog[0]={title:'Site Engineer',company:'Example Company',skills:null,requirements:'Concrete inspection and AutoCAD',description:'Site supervision',experience:'2 years',qualification:'Engineering degree'};
compareNodes.smartResume.value='Concrete inspection PRIVATE CV SENTINEL';
compareNodes.smartCompare.onclick();
assert.equal(compareNodes.smartDraftBox.hidden,false);
assert.match(compareNodes.smartMatch.textContent,/No usable recorded skill list; no percentage calculated/);
assert.match(compareNodes.smartMatch.textContent,/Experience stated by employer: 2 years/);
assert.match(compareNodes.smartMatch.textContent,/Qualification stated by employer: Engineering degree/);
assert.match(compareNodes.smartMatch.textContent,/not verified/);
assert.ok(!compareNodes.smartMatch.textContent.includes('PRIVATE CV SENTINEL'));
assert.ok(!compareNodes.smartDraft.value.includes('PRIVATE CV SENTINEL'));
assert.doesNotMatch(compareNodes.smartMatch.textContent,/\d+%/);
assert.match(compareNodes.smartPreparationText.textContent,/No recorded skill list/);
assert.ok(!compareNodes.smartPreparationText.textContent.includes('PRIVATE CV SENTINEL'));
compareNodes.smartDraft.value='';compareNodes.smartJob.value='999';compareNodes.smartCompare.onclick();
assert.equal(compareNodes.smartDraftBox.hidden,true);assert.equal(compareNodes.smartDraft.value,'');
console.log('PASS unscored CV comparison, truthful employer requirements, private CV minimization and invalid vacancy reset');
console.log('PASS multilingual application message templates, CV data minimization, input limit and compare integration');
compareNodes.smartJob.value='0';
for(const unsafe of ['\u0000','\u202e','\u2066','\u0085']){
 compareNodes.smartResume.value='Excel'+unsafe;compareNodes.smartCompare.onclick();
 assert.equal(compareNodes.smartDraft.value,'');assert.equal(compareNodes.smartPreparation.hidden,true);
 assert.match(compareNodes.smartMatch.textContent,/Choose a valid vacancy/);
 assert.equal(rankingCtx.applicationMessageTemplate({title:'Engineer'+unsafe}),'');
 assert.match(rankingCtx.applicationMessageTemplate({title:'Engineer',company:'Company'+unsafe}),/^Dear hiring team,/);
}
console.log('PASS assistant edited draft preservation and unsafe input rejection before fallback');


const profileSkillStart=source.indexOf(' function savedRecommendationSkills('),profileSkillEnd=source.indexOf(" el('smartCompare').onclick=",profileSkillStart);
assert.ok(profileSkillStart>=0&&profileSkillEnd>profileSkillStart);
let inputs=0;
const profileSkillNodes={smartUseProfileSkills:{},smartRecommendStatus:{textContent:''},smartResume:{value:'',oninput(){inputs++;}}};
const profileSkillCtx={currentUser:{id:'owner',profileLoaded:true,skills:' AutoCAD, ETABS ',phone:'private-phone'},account:{user:{id:'owner'}},canApplyAsCandidate:()=>true,el:id=>profileSkillNodes[id],tr:x=>x};
runInNewContext(source.slice(profileSkillStart,profileSkillEnd),profileSkillCtx);
profileSkillNodes.smartUseProfileSkills.onclick();
assert.equal(profileSkillNodes.smartResume.value,'AutoCAD, ETABS');assert.equal(inputs,1);
profileSkillNodes.smartResume.value='Existing CV text';profileSkillNodes.smartUseProfileSkills.onclick();
assert.equal(profileSkillNodes.smartResume.value,'Existing CV text');assert.equal(inputs,1);
profileSkillNodes.smartResume.value='';profileSkillCtx.account={user:{id:'another'}};profileSkillNodes.smartUseProfileSkills.onclick();assert.equal(profileSkillNodes.smartResume.value,'');
profileSkillCtx.account={user:{id:'owner'}};profileSkillCtx.canApplyAsCandidate=()=>false;profileSkillNodes.smartUseProfileSkills.onclick();assert.equal(profileSkillNodes.smartResume.value,'');
assert.equal(profileSkillCtx.savedRecommendationSkills({id:'owner',profileLoaded:false,skills:'Excel'},'owner',true),'');
assert.equal(profileSkillCtx.savedRecommendationSkills({id:'owner',profileLoaded:true,skills:'x'.repeat(1001)},'owner',true),'');
console.log('PASS explicit profile skill reuse, ownership, verified role, loaded profile and existing CV protection');
profileSkillCtx.canApplyAsCandidate=()=>true;
profileSkillNodes.smartDraft={value:'Unsaved application message'};
profileSkillNodes.smartResume.value='';
profileSkillNodes.smartUseProfileSkills.onclick();
assert.equal(profileSkillNodes.smartResume.value,'');assert.equal(inputs,1);
assert.match(profileSkillNodes.smartRecommendStatus.textContent,/existing application draft/);
profileSkillNodes.smartDraft.value='';
profileSkillNodes.smartUseProfileSkills.onclick();assert.equal(inputs,2);
profileSkillNodes.smartDraft.value='Keep this draft';
profileSkillNodes.smartUseProfileSkills.onclick();assert.equal(inputs,2);
assert.equal(profileSkillNodes.smartDraft.value,'Keep this draft');
assert.match(profileSkillNodes.smartRecommendStatus.textContent,/already loaded/);
for(const skills of ['---','Excel\u202e','Excel\u0000','\u2066Excel']){
 assert.equal(profileSkillCtx.savedRecommendationSkills({id:'owner',profileLoaded:true,skills},'owner',true),'');
}
assert.equal(profileSkillCtx.savedRecommendationSkills({id:'owner',profileLoaded:true,skills:'  គ្រប់គ្រងគម្រោង\n项目管理  '},'owner',true),'គ្រប់គ្រងគម្រោង\n项目管理');
console.log('PASS safe multilingual saved skills, idempotent import and unsaved draft protection');


const preferenceRows=[
 published('a','Excel',{location:'Phnom Penh',employment_type:'Full-time',work_mode:'Hybrid'}),
 published('b','Excel',{location:'Siem Reap',employment_type:'Full-time',work_mode:'Remote'}),
 published('c','Excel',{location:'Phnom Penh',employment_type:'Part-time',work_mode:'Hybrid'}),
 published('d','Excel',{location:'ភ្នំពេញ',employment_type:'Contract',work_mode:'On-site'}),
 published('e','Excel',{location:'Phnom Penh',employment_type:'Full-time',work_mode:null})
];
const preferredRanking=rankingCtx.rankPublishedSkills('Excel',preferenceRows,Date.now(),{location:'  PHNOM   PENH ',type:'Full-time',mode:'Hybrid'});
assert.deepEqual(Array.from(preferredRanking.items,x=>x.job.cloudId),['a']);
assert.equal(preferredRanking.scanned,1);
assert.deepEqual(Array.from(rankingCtx.rankPublishedSkills('Excel',preferenceRows,Date.now(),{location:'ភ្នំពេញ',type:'Contract'}).items,x=>x.job.cloudId),['d']);
assert.equal(rankingCtx.rankPublishedSkills('Excel',preferenceRows,Date.now(),{location:'',mode:'Invalid'}).invalidPreferences,true);
assert.equal(rankingCtx.rankPublishedSkills('Excel',preferenceRows,Date.now(),{location:'x'.repeat(81)}).invalidPreferences,true);
assert.equal(rankingCtx.rankPublishedSkills('Excel',preferenceRows,Date.now(),{location:'',mode:'Remote'}).items.length,1);
assert.equal(rankingCtx.rankPublishedSkills('Excel',preferenceRows).items.length,5);
const scopedRows=[
 published('scope-a','Excel',{industry:'Construction',career_level:'Entry Level'}),
 published('scope-b','Excel',{industry:'Construction',career_level:'Senior'}),
 published('scope-c','Excel',{industry:'Finance',career_level:'Entry Level'}),
 published('scope-d','Excel',{industry:'Construction Services',career_level:'Entry Level'}),
 published('scope-e','Excel',{industry:'Construction'})
];
const scopedIds=(scope)=>Array.from(rankingCtx.rankPublishedSkills('Excel',scopedRows,careerExpiryClock,{location:''},scope).items,x=>x.job.cloudId);
assert.deepEqual(scopedIds({industry:' CONSTRUCTION ',level:'entry   level'}),['scope-a']);
assert.deepEqual(scopedIds({industry:'Construction'}),['scope-a','scope-b','scope-e']);
assert.deepEqual(scopedIds({level:'Entry Level'}),['scope-a','scope-c','scope-d']);
assert.deepEqual(scopedIds({}),['scope-a','scope-b','scope-c','scope-d','scope-e']);
assert.equal(rankingCtx.rankPublishedSkills('Excel',scopedRows,careerExpiryClock,{location:''},{industry:'x\u202e'}).invalidPreferences,true);
assert.equal(rankingCtx.recommendationCareerScope({level:'x'.repeat(81)}),null);
assert.equal(rankingCtx.recommendationCareerScope({industry:42}),null);
assert.match(source,/JSON\.stringify\(currentRecommendationScope\(\)\)!==JSON\.stringify\(scope\)/);
assert.match(source,/'smartPreferIndustry','smartPreferLevel','pkaiQuickName'/);
console.log('PASS session-only industry and career-level filters, exact matching, unsafe input and stale-result guards');

console.log('PASS optional career preferences, multilingual location, strict employment filters and missing work mode');

const prefStoreStart=source.indexOf(' function preferenceStorageKey('),prefStoreEnd=source.indexOf(' let careerCloudLock=null;',prefStoreStart);
assert.ok(prefStoreStart>=0&&prefStoreEnd>prefStoreStart);
const prefMemory=new Map(),prefFields={smartRecommendStatus:{textContent:''},smartPreferLocation:{value:'Phnom Penh'},smartPreferType:{value:'Full-time'},smartPreferMode:{value:'Hybrid'},smartRecommendResults:{replaceChildren(){}},smartSavePreferences:{},smartRestorePreferences:{},smartDeletePreferences:{}};
const prefStoreCtx={currentUser:{id:'owner'},account:{user:{id:'owner'}},canApplyAsCandidate:()=>true,el:id=>prefFields[id],tr:x=>x,recommendationPreferences:rankingCtx.recommendationPreferences,currentRecommendationPreferences:()=>({location:prefFields.smartPreferLocation.value,type:prefFields.smartPreferType.value,mode:prefFields.smartPreferMode.value}),localStorage:{setItem:(k,v)=>prefMemory.set(k,v),getItem:k=>prefMemory.get(k)??null,removeItem:k=>prefMemory.delete(k)}};
runInNewContext(source.slice(prefStoreStart,prefStoreEnd),prefStoreCtx);
assert.equal(prefStoreCtx.manageCareerPreferences('save'),true);
assert.equal(prefMemory.size,1);
prefFields.smartPreferLocation.value='';assert.equal(prefStoreCtx.manageCareerPreferences('restore'),true);assert.equal(prefFields.smartPreferLocation.value,'phnom penh');
prefStoreCtx.account={user:{id:'other'}};assert.equal(prefStoreCtx.manageCareerPreferences('delete'),false);assert.equal(prefMemory.size,1);
prefStoreCtx.currentUser={id:'other'};assert.equal(prefStoreCtx.manageCareerPreferences('restore'),false);
prefStoreCtx.account={user:{id:'owner'}};prefStoreCtx.currentUser={id:'owner'};
prefMemory.set('pkaajobs_career_preferences:v1:owner','{invalid');assert.equal(prefStoreCtx.manageCareerPreferences('restore'),false);
assert.equal(prefFields.smartPreferLocation.value,'phnom penh');
assert.equal(prefStoreCtx.manageCareerPreferences('delete'),true);assert.equal(prefMemory.size,0);
prefStoreCtx.canApplyAsCandidate=()=>false;assert.equal(prefStoreCtx.manageCareerPreferences('save'),false);
console.log('PASS device-only career preference persistence, account isolation, invalid storage and role checks');

const cloudCareerStart=source.indexOf(' let careerCloudLock=null;'),cloudCareerEnd=source.indexOf(" el('smartRecommend').onclick=",cloudCareerStart);
assert.ok(cloudCareerStart>=0&&cloudCareerEnd>cloudCareerStart);
const careerNodes={smartCareerStatus:{textContent:''},smartCareerResults:stageNode('div'),smartCareerAlerts:{checked:true},smartPreferLocation:{value:'Phnom Penh'},smartPreferType:{value:'Full-time'},smartPreferMode:{value:'Hybrid'},smartRecommendResults:stageNode('div'),smartRecommendStatus:{textContent:''},smartCloudPrefSave:{},smartCloudPrefRestore:{},smartCloudPrefDelete:{},smartCareerRefresh:{}};
const careerRequests=[],careerOwner=sharedId(900),careerRecord={user_id:careerOwner,location:'phnom penh',employment_type:'Full-time',work_mode:'Hybrid',alerts_enabled:true};
const careerCtx={currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry,account:{user:{id:careerOwner}},currentUser:{id:careerOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>careerNodes[id],tr:x=>x,document:{createElement:stageNode},recommendationPreferences:rankingCtx.recommendationPreferences,currentRecommendationPreferences:()=>({location:careerNodes.smartPreferLocation.value,type:careerNodes.smartPreferType.value,mode:careerNodes.smartPreferMode.value}),api:async(...args)=>{careerRequests.push(args);return [careerRecord];}};
runInNewContext(source.slice(cloudCareerStart,cloudCareerEnd),careerCtx);
assert.equal(await careerCtx.manageCloudCareer('save'),true);
assert.equal(careerRequests[0][2].user_id,careerOwner);assert.equal(careerRequests[0][2].alerts_enabled,true);
careerCtx.api=async path=>path.includes('/rpc/')?[{id:sharedId(1),title:'Engineer',published_at:'2026-12-02T00:00:00Z'}]:[careerRecord];
careerNodes.smartPreferLocation.value='';assert.equal(await careerCtx.manageCloudCareer('restore'),true);assert.equal(careerNodes.smartPreferLocation.value,'phnom penh');assert.equal(careerNodes.smartCareerResults.children.length,1);
careerCtx.api=async()=>[{...careerRecord,user_id:'other'}];assert.equal(await careerCtx.manageCloudCareer('restore'),false);
let finishCareer;careerCtx.api=()=>new Promise(resolve=>finishCareer=resolve);
const oldCareer=careerCtx.manageCloudCareer('restore');careerCtx.sessionGeneration++;careerCtx.account={user:{id:'other'}};careerCtx.currentUser={id:'other'};careerNodes.smartPreferLocation.value='';
finishCareer([careerRecord]);assert.equal(await oldCareer,false);assert.equal(careerNodes.smartPreferLocation.value,'');
assert.throws(()=>careerCtx.validateCareerFeed([{id:'bad',title:'Engineer',published_at:'2026-12-02T00:00:00Z'}]),/Invalid recent vacancy response/);
careerCtx.api=async()=>[];assert.equal(await careerCtx.manageCloudCareer('delete'),true);
console.log('PASS cloud career preference synchronization, feed validation and stale account response protection');
careerCtx.account={user:{id:careerOwner}};careerCtx.currentUser={id:careerOwner};
let finishFeed;careerCtx.api=()=>new Promise(resolve=>finishFeed=resolve);
const pendingFeed=careerCtx.manageCloudCareer('refresh');careerNodes.smartPreferLocation.value='Siem Reap';
finishFeed([{id:sharedId(1),title:'Engineer',published_at:'2026-12-02T00:00:00Z'}]);
assert.equal(await pendingFeed,false);assert.equal(careerNodes.smartCareerResults.children.length,0);assert.match(careerNodes.smartCareerStatus.textContent,/Inputs changed/);
careerCtx.api=async()=>[{id:sharedId(1),title:'Engineer',published_at:'2026-12-02T00:00:00Z'}];
assert.equal(await careerCtx.manageCloudCareer('refresh'),true);
const staleFeedButton=careerNodes.smartCareerResults.children[0].children[1];
let feedOpenCalls=0;careerCtx.openCareerMatch=()=>{feedOpenCalls++;return true;};
careerNodes.smartCareerAlerts.checked=!careerNodes.smartCareerAlerts.checked;
assert.equal(staleFeedButton.onclick(),undefined);assert.equal(feedOpenCalls,0);
careerNodes.smartCareerAlerts.checked=!careerNodes.smartCareerAlerts.checked;
assert.equal(staleFeedButton.onclick(),true);assert.equal(feedOpenCalls,1);
console.log('PASS personalized feed stale input and selection guard');


const careerOpenNodes={smartCareerStatus:{textContent:''},smartDraft:{value:''},smartResume:{value:'Excel'},smartJob:{value:'0'},smartCompare:{focus(){this.focused=true;}}};
const openOwner=sharedId(900),openJob={cloudId:sharedId(1),status:'approved',approved:true,expires_at:null,title:'Engineer'};
const careerOpenStart=source.indexOf(' async function openCareerMatch('),careerOpenEnd=source.indexOf(' async function manageCloudCareer(',careerOpenStart);
assert.ok(careerOpenStart>=0&&careerOpenEnd>careerOpenStart);
let verifies=0,clears=0;
const openCtx={currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry,account:{user:{id:openOwner}},currentUser:{id:openOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>careerOpenNodes[id],tr:x=>x,catalog:[{cloudId:sharedId(2)},openJob],verifyApplicationVacancy:async()=>{verifies++;},refreshShared:async()=>{},clearDraft:()=>{clears++;}};
runInNewContext(source.slice(careerOpenStart,careerOpenEnd),openCtx);
const feedButton={isConnected:true,disabled:false},feedJob={id:openJob.cloudId};
assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),true);assert.equal(careerOpenNodes.smartJob.value,'1');assert.equal(verifies,1);assert.equal(clears,1);
careerOpenNodes.smartDraft.value='Unsaved draft';assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),false);assert.equal(verifies,1);assert.equal(careerOpenNodes.smartDraft.value,'Unsaved draft');
careerOpenNodes.smartDraft.value='';openCtx.catalog=[openJob,openJob];assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),false);assert.equal(verifies,1);
for(const conflict of [{...openJob,approved:false,status:'rejected'},{...openJob,cloudId:' '+openJob.cloudId+' '},{...openJob,cloudId:openJob.cloudId.toUpperCase(),approved:false}]){openCtx.catalog=[openJob,conflict];assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),false);assert.equal(verifies,1);}
openCtx.catalog=[openJob];let finishOpen;openCtx.verifyApplicationVacancy=()=>new Promise(resolve=>finishOpen=resolve);
const pendingOpen=openCtx.openCareerMatch(feedJob,feedButton);openCtx.sessionGeneration++;finishOpen();assert.equal(await pendingOpen,false);assert.equal(clears,1);
console.log('PASS recent vacancy opening, duplicate protection, unsaved draft preservation and stale account guard');

const secondOpenJob={...openJob,cloudId:sharedId(3),title:'Second vacancy'};
openCtx.catalog=[openJob,secondOpenJob];careerOpenNodes.smartJob.value='0';
const openResolvers=[];
openCtx.verifyApplicationVacancy=()=>new Promise(resolve=>openResolvers.push(resolve));
const firstButton={isConnected:true,disabled:false},secondButton={isConnected:true,disabled:false};
const firstOpen=openCtx.openCareerMatch(feedJob,firstButton);
const secondOpen=openCtx.openCareerMatch({id:secondOpenJob.cloudId},secondButton);
openResolvers[0]();assert.equal(await firstOpen,false);
openResolvers[1]();assert.equal(await secondOpen,true);assert.equal(careerOpenNodes.smartJob.value,'1');
const thirdOpenJob={...openJob,cloudId:sharedId(4),title:'Third vacancy'};
let finishRefresh;
openCtx.refreshShared=()=>new Promise(resolve=>finishRefresh=()=>{openCtx.catalog.push(thirdOpenJob);resolve();});
const refreshOpen=openCtx.openCareerMatch({id:thirdOpenJob.cloudId},{isConnected:true,disabled:false});
careerOpenNodes.smartJob.value='0';finishRefresh();assert.equal(await refreshOpen,false);assert.equal(careerOpenNodes.smartJob.value,'0');
console.log('PASS latest career vacancy selection wins and refresh preserves user-selected vacancy');

 // CAN-R05-I-B: a catalog refresh can change the vacancy behind an unchanged select index.
 careerOpenNodes.smartJob.value='0';
 openCtx.catalog=[openJob,secondOpenJob];
 let finishReorder;
 openCtx.verifyApplicationVacancy=()=>new Promise(resolve=>finishReorder=resolve);
 const clearsBeforeReorder=clears;
 const pendingReorder=openCtx.openCareerMatch({id:secondOpenJob.cloudId},{isConnected:true,disabled:false});
 openCtx.catalog=[secondOpenJob,openJob];
 finishReorder();
 assert.equal(await pendingReorder,false);
 assert.equal(careerOpenNodes.smartJob.value,'0');
 assert.equal(clears,clearsBeforeReorder);
 console.log('PASS career handoff rejects changed vacancy identity at unchanged selection index');
 
// CAN-R05-I-A: exercise the production recommendation handler and secure opening helper together.
const aiJourneyNodes={smartRecommend:{},smartResume:{value:'项目管理'},smartRecommendResults:stageNode('div'),smartRecommendStatus:{textContent:''},smartDraft:{value:''},smartJob:{value:'0'},smartCompare:{focus(){this.focused=true;}}};
const aiJourneyJob=published(sharedId(72),'Project Management',{title:'Project Engineer',company:'Fixture Employer',industry:'Construction',career_level:'Entry Level'});
let aiJourneyScope={industry:'Construction',level:'Entry Level'},aiJourneyChecks=0,aiJourneyClears=0,aiJourneyFinish;
const aiJourneyCtx={...rankingCtx,locale:'en',tr:x=>x,document:{createElement:stageNode},el:id=>aiJourneyNodes[id],account:{user:{id:openOwner}},currentUser:{id:openOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,catalog:[{cloudId:sharedId(73)},aiJourneyJob],currentRecommendationPreferences:()=>({location:''}),currentRecommendationScope:()=>aiJourneyScope,verifyApplicationVacancy:async()=>{aiJourneyChecks++;},refreshShared:async()=>{},clearDraft:()=>{aiJourneyClears++;}};
runInNewContext(source.slice(careerOpenStart,careerOpenEnd),aiJourneyCtx);
const aiJourneyStart=source.indexOf(" el('smartRecommend').onclick="),aiJourneyEnd=source.indexOf(" el('smartDownload').onclick=",aiJourneyStart);
assert.ok(aiJourneyStart>=0&&aiJourneyEnd>aiJourneyStart);
runInNewContext(source.slice(aiJourneyStart,aiJourneyEnd),aiJourneyCtx);
const aiJourneySearch=()=>{aiJourneyNodes.smartRecommend.onclick();const card=aiJourneyNodes.smartRecommendResults.children.find(x=>x.tag==='article');assert.ok(card);return card.children[0];};
let aiJourneyButton=aiJourneySearch();
assert.match(aiJourneyButton.textContent,/1\/1/);
assert.equal(await aiJourneyButton.onclick(),true);
assert.equal(aiJourneyNodes.smartJob.value,'1');assert.equal(aiJourneyChecks,1);assert.equal(aiJourneyClears,1);
aiJourneyNodes.smartJob.value='0';aiJourneyButton=aiJourneySearch();aiJourneyCtx.sessionGeneration++;
await aiJourneyButton.onclick();assert.equal(aiJourneyChecks,1);assert.equal(aiJourneyNodes.smartJob.value,'0');
aiJourneyButton=aiJourneySearch();
aiJourneyCtx.verifyApplicationVacancy=()=>new Promise(resolve=>{aiJourneyChecks++;aiJourneyFinish=resolve;});
const aiJourneyPending=aiJourneyButton.onclick();aiJourneyScope={industry:'Finance',level:'Entry Level'};aiJourneyFinish();
assert.equal(await aiJourneyPending,false);assert.equal(aiJourneyNodes.smartJob.value,'0');assert.equal(aiJourneyClears,1);
aiJourneyScope={industry:'Construction',level:'Entry Level'};aiJourneyButton=aiJourneySearch();
aiJourneyCtx.verifyApplicationVacancy=async()=>{throw Error('Vacancy rejected by server');};
assert.equal(await aiJourneyButton.onclick(),false);assert.equal(aiJourneyNodes.smartJob.value,'0');
aiJourneyButton=aiJourneySearch();aiJourneyNodes.smartDraft.value='Private edited draft';
await aiJourneyButton.onclick();assert.equal(aiJourneyNodes.smartDraft.value,'Private edited draft');assert.equal(aiJourneyClears,1);
console.log('PASS integrated multilingual recommendation handoff, server verification, stale session and scope rejection, and draft protection');
 
// CAN-R05-I-B: connect actual recommendation, comparison and submission handlers.
aiJourneyNodes.smartDraft.value='';
aiJourneyNodes.smartResume.value='项目管理';
aiJourneyNodes.smartJob.value='0';
aiJourneyCtx.verifyApplicationVacancy=async()=>{};
Object.assign(aiJourneyJob,{company_id:'company-1',created_by:'employer-1',company:'QA Company',companies:{name:'QA Company'}});
aiJourneyButton=aiJourneySearch();
assert.equal(await aiJourneyButton.onclick(),true);
Object.assign(aiJourneyNodes,{smartMatch:{textContent:''},smartDraftBox:{hidden:true},smartPreparation:{hidden:true,open:false},smartPreparationText:{textContent:''}});
runInNewContext(source.slice(compareStart,compareEnd),aiJourneyCtx);
aiJourneyNodes.smartCompare.onclick();
assert.match(aiJourneyNodes.smartDraft.value,/Project Engineer/);
assert.equal(aiJourneyNodes.smartDraftBox.hidden,false);
assert.ok(!aiJourneyNodes.smartDraft.value.includes('项目管理'));
const integratedOwner=aiJourneyCtx.account.user.id,integratedJobId=aiJourneyJob.cloudId;
let integratedSubmit,integratedConsent=false,integratedReads=0;
const integratedCalls=[],integratedMessages=[];
const integratedSubmissionId=sharedId(74);
const integratedLive={id:integratedJobId,status:'approved',expires_at:null,company_id:'company-1',created_by:'employer-1',companies:{id:'company-1',name:'QA Company',owner_id:'employer-1',verification_status:'verified'}};
const integratedCtx={refreshApplicationDashboards:()=>{},tr:x=>x,handle:(id,fn)=>{assert.equal(id,'cloudSubmit');integratedSubmit=fn;},selectedCloudJob:()=>aiJourneyCtx.catalog[Number(aiJourneyNodes.smartJob.value)],account:{user:{id:integratedOwner}},currentUser:{id:integratedOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,el:()=>aiJourneyNodes.smartDraft,confirm:()=>integratedConsent,readPrivateCandidateCv:async()=>{integratedReads++;return goodCv;},crypto:{randomUUID:()=>integratedSubmissionId},status:x=>integratedMessages.push(x),candidateCvError:e=>e.message,api:async(path,method,data)=>{integratedCalls.push({path,method,data});if(path.startsWith('/rest/v1/jobs?'))return [integratedLive];if(path.includes('job_id=eq.'))return [];if(path.includes('/rpc/'))return integratedSubmissionId;return {};}};
runInNewContext(source.slice(handoffLockStart,handoffLockEnd)+'\n'+source.slice(liveExpiryStart,liveExpiryEnd)+'\n'+source.slice(liveCheckStart,liveCheckEnd)+'\n'+source.slice(cloudCvSubmitStart,cloudCvSubmitEnd),integratedCtx);
await assert.rejects(integratedSubmit(),/Replace the application message placeholders/);
assert.equal(integratedReads,0);assert.equal(integratedCalls.length,0);
aiJourneyNodes.smartDraft.value='I am applying for Project Engineer. I have project management experience.';
await integratedSubmit();assert.equal(integratedReads,0);assert.equal(integratedCalls.length,0);
integratedConsent=true;await integratedSubmit();
assert.equal(integratedReads,1);
const integratedRpc=integratedCalls.find(c=>c.path.endsWith('/submit_application_with_cv_verified'));
assert.equal(integratedRpc.data.p_job_id,integratedJobId);
assert.equal(integratedRpc.data.p_application_id,integratedSubmissionId);
assert.ok(integratedCalls.some(c=>c.path==='/storage/v1/object/application-documents/'+integratedOwner+'/'+integratedSubmissionId+'/cv.pdf'&&c.data===goodCv));
assert.match(integratedMessages.at(-1),/Application submitted/);
const integratedTrackerOut=trackerNode('div'),integratedTracked=[];
let integratedHistory;
const integratedTrackerCtx={...trackerCtx,canPostAsEmployer:()=>false,canApplyAsCandidate:()=>true,account:{user:{id:integratedOwner}},currentUser:{id:integratedOwner},el:()=>integratedTrackerOut,handle:(id,fn)=>{integratedHistory=fn;},api:async()=>[{...trackerRow,id:integratedSubmissionId,applicant_id:integratedOwner}],displayApplication:(row,owner)=>{integratedTracked.push([row.id,owner]);return trackerNode('article');}};
runInNewContext(trackerOrderSource+source.slice(trackerStart,trackerEnd),integratedTrackerCtx);
await integratedHistory();
assert.deepEqual(integratedTracked,[[integratedSubmissionId,integratedOwner]]);
console.log('PASS integrated AI recommendation, draft, consent, private CV submission and owner history journey');



const transportStart=source.indexOf(" async function api(path,method='GET',data,prefer,upsert=false){"),transportEnd=source.indexOf(' async function readPrivateCandidateCv(){',transportStart);
assert.ok(transportStart>=0&&transportEnd>transportStart);
const transportCalls=[],transportPdf=new Blob(['%PDF-1.7\nfixture'],{type:'application/pdf'}),transportPng=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
let transportResponse=()=>new Response('{"ok":true}',{headers:{'Content-Type':'application/json'}});
const transportCtx={Blob,sessionGeneration:1,account:{user:{id:'owner'},access_token:'fixture-token'},clientKey:'fixture-key',project:'https://example.invalid',ensureSession:async()=>{},fetch:async(url,init)=>{transportCalls.push({url,...init});return transportResponse();}};
runInNewContext(source.slice(transportStart,transportEnd),transportCtx);
for(const bucket of ['candidate-cvs','application-documents','employer-verification']){
 await transportCtx.api('/storage/v1/object/'+bucket+'/owner/fixture.pdf','POST',transportPdf,undefined,true);
 const call=transportCalls.at(-1);
 assert.equal(call.headers['Content-Type'],'application/pdf');assert.equal(call.body,transportPdf);
 assert.equal(call.headers['x-upsert'],bucket==='candidate-cvs'?'true':undefined);
}
await transportCtx.api('/storage/v1/object/company-logos/owner/company/fixture.png','POST',transportPng);
assert.equal(transportCalls.at(-1).headers['Content-Type'],'image/png');assert.equal(transportCalls.at(-1).body,transportPng);
const priorCalls=transportCalls.length;
await assert.rejects(transportCtx.api('/storage/v1/object/company-logos/owner/company/fixture.png','POST',transportPdf),/Unsupported binary upload/);
await assert.rejects(transportCtx.api('/storage/v1/object/candidate-cvs/owner/cv.pdf','POST',transportPng),/Unsupported binary upload/);
await assert.rejects(transportCtx.api('/rest/v1/profiles','POST',transportPdf),/Unsupported binary upload/);
assert.equal(transportCalls.length,priorCalls);
transportResponse=()=>new Response(transportPdf,{headers:{'Content-Type':'Application/PDF; charset=binary'}});
const downloaded=await transportCtx.api('/storage/v1/object/authenticated/candidate-cvs/owner/cv.pdf');
assert.equal(await downloaded.text(),await transportPdf.text());assert.equal(downloaded.size,transportPdf.size);
let finishBody;
transportResponse=()=>({ok:true,headers:{get:()=> 'application/pdf'},blob:()=>new Promise(resolve=>finishBody=resolve)});
const pendingBody=transportCtx.api('/storage/v1/object/authenticated/candidate-cvs/owner/cv.pdf');
while(!finishBody)await new Promise(resolve=>setImmediate(resolve));
transportCtx.sessionGeneration++;finishBody(transportPdf);await assert.rejects(pendingBody,/Account changed/);
let finishText;
transportResponse=()=>({ok:true,headers:{get:()=> 'application/json'},text:()=>new Promise(resolve=>finishText=resolve)});
const pendingText=transportCtx.api('/rest/v1/profiles');
while(!finishText)await new Promise(resolve=>setImmediate(resolve));
transportCtx.sessionGeneration++;finishText('[]');await assert.rejects(pendingText,/Account changed/);
let finishError;
transportResponse=()=>({ok:false,status:403,json:()=>new Promise(resolve=>finishError=resolve)});
const pendingError=transportCtx.api('/rest/v1/profiles');
while(!finishError)await new Promise(resolve=>setImmediate(resolve));
transportCtx.sessionGeneration++;finishError({message:'private fixture'});await assert.rejects(pendingError,/Account changed/);
const rejectedApiSessions=[];
transportCtx.discardRejectedSession=(generation,user)=>rejectedApiSessions.push({generation,user});
transportResponse=()=>new Response('{"message":"denied"}',{status:403});
await assert.rejects(transportCtx.api('/rest/v1/profiles'),/denied/);
assert.equal(rejectedApiSessions.length,0,'Ordinary permission denial must not clear session');
transportResponse=()=>new Response('{"message":"unauthorized"}',{status:401});
await assert.rejects(transportCtx.api('/rest/v1/profiles'),/Session expired/);
assert.equal(rejectedApiSessions.length,1);
assert.equal(rejectedApiSessions[0].generation,transportCtx.sessionGeneration);
assert.equal(rejectedApiSessions[0].user,'owner');
let finishRejectedToken;
transportResponse=()=>({ok:false,status:401,json:()=>new Promise(resolve=>finishRejectedToken=resolve)});
const oldTokenResponse=transportCtx.api('/rest/v1/profiles');
while(!finishRejectedToken)await new Promise(resolve=>setImmediate(resolve));
transportCtx.account.access_token='rotated-token';
finishRejectedToken({message:'old token rejected'});
await assert.rejects(oldTokenResponse,/Session expired/);
assert.equal(rejectedApiSessions.length,1,'Old token rejection must not clear rotated credentials');
transportResponse=()=>new Response('{"message":"unauthorized"}',{status:401});
await assert.rejects(transportCtx.api('/auth/v1/token','POST',{}),/Session expired/);
assert.equal(rejectedApiSessions.length,1,'Auth action rejection must not discard existing account');
console.log('PASS binary guards, stale response cancellation and current API credential rejection isolation');

execFileSync(process.execPath,[fileURLToPath(new URL('./storage-http-acceptance.mjs',import.meta.url)),'--self-test'],{stdio:'inherit',timeout:10000});

const journeyOwner='employer',journeyCandidate='candidate',journeyCompany='company-journey';
const journeyRecord={...stageRow(),id:'journey-app',applicant_id:journeyCandidate,company_id:journeyCompany};
const journeyEvents=[{application_id:journeyRecord.id,old_status:null,new_status:'submitted',created_at:'2026-12-01T00:00:00Z'}],journeyRequests=[];
const journeyCtx={...stageCtx,sessionGeneration:1,account:{user:{id:journeyOwner}},currentUser:{id:journeyOwner},canPostAsEmployer:()=>journeyCtx.currentUser?.id===journeyOwner,canApplyAsCandidate:()=>journeyCtx.currentUser?.id===journeyCandidate,confirm:()=>true,status:()=>{},refreshApplicationDashboards:()=>{}};
journeyCtx.api=async(path,method,body)=>{
 journeyRequests.push({path,method,body});
 const q=new URLSearchParams(path.split('?')[1]),actor=journeyCtx.currentUser.id;
 if(method==='PATCH'){
   if(q.get('id')!=='eq.'+journeyRecord.id||q.get('status')!=='eq.'+journeyRecord.status)return [];
   if(actor===journeyOwner&&q.get('company_id')!=='eq.'+journeyCompany)return [];
   if(actor===journeyCandidate&&(q.get('applicant_id')!=='eq.'+journeyCandidate||body.status!=='withdrawn'))return [];
   if(actor!==journeyOwner&&actor!==journeyCandidate)return [];
   const old=journeyRecord.status;journeyRecord.status=body.status;
   journeyEvents.unshift({application_id:journeyRecord.id,old_status:old,new_status:body.status,created_at:'2026-12-02T00:00:00Z'});
   return [{id:journeyRecord.id,applicant_id:journeyCandidate,status:journeyRecord.status}];
 }
 return journeyEvents;
};
runInNewContext(source.slice(stageStart,stageEnd),journeyCtx);
const employerJourneyCard=journeyCtx.displayApplication({...journeyRecord},journeyOwner,1);
const journeySelect=employerJourneyCard.children.find(x=>x.tag==='select'),journeySave=employerJourneyCard.children.find(x=>x.tag==='button');
await journeySave.onclick();assert.equal(journeyRequests.length,0,'Unchanged stage must not make a write');
for(const next of ['reviewing','shortlisted','interview']){journeySelect.value=next;await journeySave.onclick();assert.equal(journeyRecord.status,next);}
assert.equal(journeyEvents.length,4);
journeyCtx.sessionGeneration=2;journeyCtx.account={user:{id:journeyCandidate}};journeyCtx.currentUser={id:journeyCandidate};
const candidateJourneyCard=journeyCtx.displayApplication({...journeyRecord},journeyCandidate,2);
const journeyPanel=candidateJourneyCard.children.find(x=>typeof x.ontoggle==='function');journeyPanel.open=true;await journeyPanel.ontoggle();
assert.match(journeyPanel.children[1].children[0].children[0].textContent,/Shortlisted → Interview/);
await withdrawalButton(candidateJourneyCard).onclick();assert.equal(journeyRecord.status,'withdrawn');
const beforeJourney=journeyRequests.length;journeySelect.value='hired';await journeySave.onclick();assert.equal(journeyRequests.length,beforeJourney);
journeyCtx.sessionGeneration=3;journeyCtx.account={user:{id:journeyOwner}};journeyCtx.currentUser={id:journeyOwner};
assert.equal(journeyCtx.displayApplication({...journeyRecord},journeyOwner,3).children.some(x=>x.tag==='select'),false);
console.log('PASS simulated recruitment lifecycle, employer company scope, redundant write avoidance and candidate withdrawal handoff');

const adminHandlers={},adminVerifyOutput=stageNode('div'),adminVacancyOutput=stageNode('div'),adminRequests=[],adminNotices=[];
const adminId=sharedId(901),adminCompany=sharedId(902),adminEmployer=sharedId(903),adminRequest=sharedId(904),adminJob=sharedId(905);
const adminVerifyRow={id:adminRequest,company_id:adminCompany,employer_id:adminEmployer,document_path:adminEmployer+'/'+adminCompany+'/'+adminRequest+'.pdf',status:'pending',created_at:'2026-12-01T00:00:00Z',companies:{name:'Fixture Employer'}};
const adminVacancyRow={id:adminJob,created_at:'2026-12-01T00:00:00Z',title:'Fixture Vacancy',description:'Synthetic data',status:'pending',updated_at:'2026-12-01T00:00:00Z',expires_at:null,company_id:adminCompany,created_by:adminEmployer,companies:{id:adminCompany,name:'Fixture Employer',owner_id:adminEmployer,verification_status:'verified'}};
let adminRole=true,adminDownloads=0,verifyQueue=[adminVerifyRow],vacancyQueue=[adminVacancyRow],adminPdf=goodCv;
let changeVerificationCompany;
const adminSearch={value:''};const adminVerificationCompany={value:'',addEventListener:(type,fn)=>{assert.equal(type,'input');changeVerificationCompany=fn;}};
const adminCtx={Blob,locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&adminRole,el:id=>id==='adminVerificationCompany'?adminVerificationCompany:id==='adminVacancySearch'?adminSearch:id==='adminVerificationRecords'?adminVerifyOutput:adminVacancyOutput,document:{createElement:tag=>({...stageNode(tag),style:{},value:''})},handle:(id,fn)=>adminHandlers[id]=fn,status:x=>adminNotices.push(x),confirm:()=>true,downloadFile:()=>{adminDownloads++;},api:async(path,method,body)=>{
 adminRequests.push({path,method,body});
 if(path.startsWith('/rest/v1/employer_verifications?'))return verifyQueue;
 if(path.startsWith('/rest/v1/jobs?'))return vacancyQueue;
 if(path.startsWith('/storage/'))return adminPdf;
 if(path.endsWith('/review_employer_verification'))return adminRequest;
 if(path.endsWith('/review_pending_vacancy'))return adminJob;
 throw Error('Unexpected mock request');
}};
for(const [begin,end] of [[" let adminVerificationRevision=0;"," function adminRevocationSession("],[" let adminVacancyRevision=0;"," let vacancyHealthRevision=0;"]]){
 const i=source.indexOf(begin),j=source.indexOf(end,i);assert.ok(i>=0&&j>i);runInNewContext(source.slice(i,j),adminCtx);
}
await adminHandlers.adminVerificationRefresh();
const verifyCard=adminVerifyOutput.children[0],verifyApprove=verifyCard.children.find(x=>x.textContent==='Approve'),verifyDownload=verifyCard.children.find(x=>x.textContent==='Download private verification PDF');
assert.equal(verifyApprove.disabled,true);
const verifyBefore=adminRequests.length;await verifyApprove.onclick();assert.equal(adminRequests.length,verifyBefore);
adminPdf=badCv;await verifyDownload.onclick();assert.equal(verifyApprove.disabled,true);assert.equal(adminDownloads,0);
adminPdf=goodCv;await verifyDownload.onclick();assert.equal(verifyApprove.disabled,false);assert.equal(adminDownloads,1);
await verifyApprove.onclick();assert.equal(adminRequests.at(-1).body.p_request_id,adminRequest);assert.equal(adminRequests.at(-1).body.p_decision,'approved');
verifyQueue=[adminVerifyRow,adminVerifyRow];await assert.rejects(adminHandlers.adminVerificationRefresh(),/Invalid review response/);
verifyQueue=[{...adminVerifyRow,document_path:'wrong-owner.pdf'}];await adminHandlers.adminVerificationRefresh();
assert.equal(adminVerifyOutput.children[0].children.find(x=>x.textContent==='Approve').disabled,true);
assert.ok(!adminVerifyOutput.children[0].children.some(x=>x.textContent==='Download private verification PDF'));
// Rejection is independent of document retrieval; a completed or uncertain write stays locked.
verifyQueue=[adminVerifyRow];await adminHandlers.adminVerificationRefresh();
const rejectCard=adminVerifyOutput.children[0],rejectVerify=rejectCard.children.find(x=>x.textContent==='Reject'),rejectNotes=rejectCard.children.find(x=>x.tag==='textarea');
rejectNotes.value='Incomplete documentation';await rejectVerify.onclick();assert.equal(adminRequests.at(-1).body.p_decision,'rejected');assert.equal(rejectVerify.disabled,true);
verifyQueue=[{...adminVerifyRow,employer_id:adminId}];await adminHandlers.adminVerificationRefresh();
const selfVerify=adminVerifyOutput.children[0];assert.ok(selfVerify.children.filter(x=>x.tag==='button').every(x=>x.disabled));assert.ok(!selfVerify.children.some(x=>x.textContent==='Download private verification PDF'));
const originalVerifyApi=adminCtx.api;let releaseVerify;
adminCtx.api=(path,method,body)=>path.startsWith('/rest/v1/employer_verifications?')?new Promise(resolve=>{releaseVerify=resolve;}):originalVerifyApi(path,method,body);
const oldVerify=adminHandlers.adminVerificationRefresh();adminCtx.api=originalVerifyApi;verifyQueue=[adminVerifyRow];await adminHandlers.adminVerificationRefresh();
const latestVerifyCard=adminVerifyOutput.children[0];releaseVerify([]);await oldVerify;assert.equal(adminVerifyOutput.children[0],latestVerifyCard);
const uncertainVerify=latestVerifyCard.children.find(x=>x.textContent==='Reject');latestVerifyCard.children.find(x=>x.tag==='textarea').value='Fixture rejection';
let verifyAttempts=0;adminCtx.api=(path,method,body)=>{if(path.endsWith('/review_employer_verification')){verifyAttempts++;throw Error('Network failure');}return originalVerifyApi(path,method,body);};
await uncertainVerify.onclick();await uncertainVerify.onclick();assert.equal(verifyAttempts,1);assert.equal(uncertainVerify.disabled,true);
adminCtx.api=originalVerifyApi;
console.log('PASS employer verification rejection without download, self-review, stale queue and uncertain write locks');
adminVerificationCompany.value=adminCompany;verifyQueue=Array.from({length:26},(_,i)=>({...adminVerifyRow,id:sharedId(3500+i)}));
await adminHandlers.adminVerificationRefresh();assert.equal(adminVerifyOutput.children.length,26);assert.match(adminRequests.at(-1).path,/limit=26/);assert.ok(adminRequests.at(-1).path.includes('company_id=eq.'+adminCompany));
const verificationNext=adminVerifyOutput.children.at(-1).children.find(x=>x.textContent==='Next page');
verifyQueue=[{...adminVerifyRow,id:sharedId(3600)}];await verificationNext.onclick();
assert.ok(decodeURIComponent(adminRequests.at(-1).path).includes('id.gt.'+sharedId(3524)));assert.ok(adminRequests.at(-1).path.includes('company_id=eq.'+adminCompany));
await adminVerifyOutput.children.at(-1).children.find(x=>x.textContent==='Previous page').onclick();assert.ok(!adminRequests.at(-1).path.includes('&or='));
adminVerificationCompany.value='invalid';const beforeInvalidVerification=adminRequests.length;await assert.rejects(adminHandlers.adminVerificationRefresh(),/valid company ID/);assert.equal(adminRequests.length,beforeInvalidVerification);
adminVerificationCompany.value='';verifyQueue=[adminVerifyRow];
await adminHandlers.adminVerificationRefresh();
const staleVerificationCard=adminVerifyOutput.children[0],staleVerificationDownload=staleVerificationCard.children.find(x=>x.textContent==='Download private verification PDF'),staleVerificationReject=staleVerificationCard.children.find(x=>x.textContent==='Reject');
staleVerificationCard.children.find(x=>x.tag==='textarea').value='Synthetic stale review';
adminVerificationCompany.value=adminCompany;changeVerificationCompany();assert.equal(adminVerifyOutput.children.length,0);
adminVerificationCompany.value='';changeVerificationCompany();
const staleVerificationCount=adminRequests.length;await staleVerificationDownload.onclick();await staleVerificationReject.onclick();assert.equal(adminRequests.length,staleVerificationCount);
let resolveFilteredVerification;
adminCtx.api=(path,method,body)=>path.startsWith('/rest/v1/employer_verifications?')?new Promise(resolve=>{resolveFilteredVerification=resolve;}):originalVerifyApi(path,method,body);
const pendingFilteredVerification=adminHandlers.adminVerificationRefresh();
adminVerificationCompany.value=adminCompany;changeVerificationCompany();adminVerificationCompany.value='';changeVerificationCompany();
resolveFilteredVerification([adminVerifyRow]);await pendingFilteredVerification;assert.equal(adminVerifyOutput.children.length,0);
adminCtx.api=originalVerifyApi;await adminHandlers.adminVerificationRefresh();assert.equal(adminVerifyOutput.children.length,1);
console.log('PASS company verification queue pagination, company filter, invalid-filter protection and stale review invalidation');

await adminHandlers.adminVacancyRefresh();
const vacancyCard=adminVacancyOutput.children[0],vacancyApprove=vacancyCard.children.find(x=>x.textContent==='Approve and publish'),vacancyReject=vacancyCard.children.find(x=>x.textContent==='Reject');
const noReason=adminRequests.length;await vacancyReject.onclick();assert.equal(adminRequests.length,noReason);
await vacancyApprove.onclick();assert.equal(adminRequests.at(-1).body.p_job_id,adminJob);assert.equal(adminRequests.at(-1).body.p_expected_updated_at,adminVacancyRow.updated_at);
vacancyQueue=[{...adminVacancyRow,companies:{...adminVacancyRow.companies,verification_status:'pending'}}];await adminHandlers.adminVacancyRefresh();
assert.equal(adminVacancyOutput.children[0].children.find(x=>x.textContent==='Approve and publish').disabled,true);
vacancyQueue=[adminVacancyRow,adminVacancyRow];await assert.rejects(adminHandlers.adminVacancyRefresh(),/Invalid vacancy review response/);
// Only the newest queue refresh may publish cards; review errors require a fresh revision.
const originalAdminApi=adminCtx.api;
let releaseOldQueue;
adminCtx.api=(path,method,body)=>path.startsWith('/rest/v1/jobs?')?new Promise(resolve=>{releaseOldQueue=resolve;}):originalAdminApi(path,method,body);
const oldQueueRequest=adminHandlers.adminVacancyRefresh();
adminCtx.api=originalAdminApi;vacancyQueue=[adminVacancyRow];await adminHandlers.adminVacancyRefresh();
const currentQueueCard=adminVacancyOutput.children[0];
releaseOldQueue([{...adminVacancyRow,title:'Stale vacancy'}]);await oldQueueRequest;
assert.equal(adminVacancyOutput.children.length,1);assert.equal(adminVacancyOutput.children[0],currentQueueCard);
vacancyQueue=[{...adminVacancyRow,created_by:adminId,companies:{...adminVacancyRow.companies,owner_id:adminId}}];
await adminHandlers.adminVacancyRefresh();
const selfCard=adminVacancyOutput.children[0],selfButtons=selfCard.children.filter(x=>x.tag==='button');
assert.equal(selfButtons.length,2);assert.ok(selfButtons.every(x=>x.disabled));
const beforeSelf=adminRequests.length;for(const button of selfButtons)await button.onclick();assert.equal(adminRequests.length,beforeSelf);
vacancyQueue=[adminVacancyRow];await adminHandlers.adminVacancyRefresh();
const uncertainCard=adminVacancyOutput.children[0],uncertainButtons=uncertainCard.children.filter(x=>x.tag==='button');
let attempts=0;adminCtx.api=(path,method,body)=>{if(path.endsWith('/review_pending_vacancy')){attempts++;throw Error('Network interrupted');}return originalAdminApi(path,method,body);};
await uncertainButtons[0].onclick();assert.ok(uncertainButtons.every(x=>x.disabled));
await uncertainButtons[0].onclick();assert.equal(attempts,1);assert.match(uncertainCard.children.at(-1).textContent,/Refresh the queue/);
adminCtx.api=originalAdminApi;await adminHandlers.adminVacancyRefresh();
assert.equal(adminVacancyOutput.children[0].children.find(x=>x.textContent==='Approve and publish').disabled,false);
console.log('PASS administrator queue refresh race, self-review controls and uncertain-write retry lock');
// Keyset queue pages use a bounded lookahead and preserve the validated title filter.
adminSearch.value='Site Engineer';vacancyQueue=Array.from({length:26},(_,i)=>({...adminVacancyRow,id:sharedId(1000+i),title:'Site Engineer '+i}));
await adminHandlers.adminVacancyRefresh();
assert.equal(adminVacancyOutput.children.length,26);
assert.match(adminRequests.at(-1).path,/limit=26/);
assert.ok(decodeURIComponent(adminRequests.at(-1).path).includes('title=ilike.*Site Engineer*'));
const queueNav=adminVacancyOutput.children.at(-1),queueNext=queueNav.children.find(x=>x.textContent==='Next page');
const lastPageId=sharedId(1024);
vacancyQueue=[{...adminVacancyRow,id:sharedId(1025),title:'Site Engineer 25'}];
await queueNext.onclick();
assert.ok(decodeURIComponent(adminRequests.at(-1).path).includes('id.gt.'+lastPageId));
assert.ok(decodeURIComponent(adminRequests.at(-1).path).includes('title=ilike.*Site Engineer*'));
assert.equal(adminVacancyOutput.children.length,2);
const queuePrevious=adminVacancyOutput.children.at(-1).children.find(x=>x.textContent==='Previous page');
await queuePrevious.onclick();assert.ok(!adminRequests.at(-1).path.includes('&or='));
adminSearch.value='bad*,query';const filterBefore=adminRequests.length;
await assert.rejects(adminHandlers.adminVacancyRefresh(),/valid vacancy title/);assert.equal(adminRequests.length,filterBefore);
adminSearch.value='';vacancyQueue=[{...adminVacancyRow,created_at:'malformed'}];
await assert.rejects(adminHandlers.adminVacancyRefresh(),/Invalid vacancy review response/);
vacancyQueue=[adminVacancyRow];await adminHandlers.adminVacancyRefresh();
console.log('PASS administrator vacancy keyset pagination, title filter, cursor and invalid filter protection');
adminRole=false;await assert.rejects(adminHandlers.adminVerificationRefresh(),/Administrator required/);await assert.rejects(adminHandlers.adminVacancyRefresh(),/Administrator required/);
console.log('PASS administrator queue validation, PDF retrieval approval gate, rejection reason and verified company protection');

const auditStart=source.indexOf(' let adminAuditRevision=0;'),auditEnd=source.indexOf(' let adminIntegratedRevision=0;',auditStart);
assert.ok(auditStart>=0&&auditEnd>auditStart);
const auditNodes=Object.fromEntries(['adminAuditAction','adminAuditJob','adminAuditFrom','adminAuditTo','adminAuditRecords'].map(id=>[id,{...stageNode('div'),value:''}]));
const auditHandlers={},auditRequests=[],auditDownloads=[];
let auditAllowed=true,auditRows=[],releaseAudit;
const auditRow={id:sharedId(2000),job_id:adminJob,reviewer_id:adminId,action:'approved',created_at:'2026-12-02T04:00:00Z',notes:'=1+1'};
const auditCtx={Blob,locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&auditAllowed,el:id=>auditNodes[id],document:{createElement:tag=>({...stageNode(tag),style:{}})},handle:(id,fn)=>auditHandlers[id]=fn,status:()=>{},downloadFile:(blob,name)=>auditDownloads.push({blob,name}),api:async path=>{auditRequests.push(path);return auditRows;}};
runInNewContext(source.slice(auditStart,auditEnd),auditCtx);
auditNodes.adminAuditAction.value='approved';auditNodes.adminAuditJob.value=adminJob;auditNodes.adminAuditFrom.value='2026-12-02';auditNodes.adminAuditTo.value='2026-12-02';
auditRows=Array.from({length:26},(_,i)=>({...auditRow,id:sharedId(2100+i)}));
await auditHandlers.adminAuditRefresh();
assert.equal(auditNodes.adminAuditRecords.children.length,26);
const auditPath=decodeURIComponent(auditRequests.at(-1));
assert.ok(auditPath.includes('action=eq.approved')&&auditPath.includes('job_id=eq.'+adminJob)&&auditPath.includes('created_at=gte.2026-12-01T17:00:00.000Z')&&auditPath.includes('created_at=lt.2026-12-02T17:00:00.000Z'));
let auditNav=auditNodes.adminAuditRecords.children.at(-1),auditExport=auditNav.children.find(n=>n.textContent==='Export this page (CSV)');
auditExport.onclick();assert.equal(auditDownloads.length,1);assert.ok((await auditDownloads[0].blob.text()).includes("'=1+1"));
const auditNext=auditNav.children.find(n=>n.textContent==='Next page');auditRows=[{...auditRow,id:sharedId(2200)}];await auditNext.onclick();
assert.ok(decodeURIComponent(auditRequests.at(-1)).includes('id.lt.'+sharedId(2124)));
assert.equal(auditNodes.adminAuditRecords.children.length,2);
auditExport.onclick();assert.equal(auditDownloads.length,1,'Stale export must not operate');
auditNodes.adminAuditFrom.value='2026-02-30';const auditCount=auditRequests.length;
await assert.rejects(auditHandlers.adminAuditRefresh(),/Invalid audit filters/);assert.equal(auditRequests.length,auditCount);
auditNodes.adminAuditFrom.value='';auditNodes.adminAuditTo.value='';
auditRows=[{...auditRow,reviewer_id:'invalid'}];await assert.rejects(auditHandlers.adminAuditRefresh(),/Invalid audit response/);
const normalAuditApi=auditCtx.api;auditCtx.api=()=>new Promise(resolve=>{releaseAudit=resolve;});const staleAudit=auditHandlers.adminAuditRefresh();
auditCtx.api=normalAuditApi;auditRows=[auditRow];await auditHandlers.adminAuditRefresh();const latestAuditCard=auditNodes.adminAuditRecords.children[0];
releaseAudit([{...auditRow,notes:'Stale response'}]);await staleAudit;assert.equal(auditNodes.adminAuditRecords.children[0],latestAuditCard);
auditAllowed=false;await assert.rejects(auditHandlers.adminAuditRefresh(),/Administrator required/);
console.log('PASS administrator audit filters, pagination, CSV formula protection, stale response and role gate');

const iaStart=source.indexOf(' let adminIntegratedRevision=0;'),iaEnd=source.indexOf(' let adminIntegrityRevision=0;',iaStart);
assert.ok(iaStart>=0&&iaEnd>iaStart);
const iaNodes=Object.fromEntries(['adminIntegratedSource','adminIntegratedAction','adminIntegratedActor','adminIntegratedSubject','adminIntegratedFrom','adminIntegratedTo','adminIntegratedRecords'].map(id=>[id,{...stageNode('div'),value:''}]));
const iaHandlers={},iaRequests=[],iaDownloads=[];
let iaAllowed=true,iaRows=[],iaRelease;
const iaRow={source:'vacancy',event_id:sharedId(6100),subject_id:adminJob,actor_id:adminId,action:'approved',detail:null,notes:'=1+1',event_at:'2026-12-02T04:00:00Z'};
const iaCtx={Blob,locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&iaAllowed,el:id=>iaNodes[id],document:{createElement:tag=>({...stageNode(tag),style:{}})},handle:(id,fn)=>iaHandlers[id]=fn,status:()=>{},confirm:()=>true,downloadFile:(blob,name)=>iaDownloads.push({blob,name}),api:async(path,method,body)=>{iaRequests.push({path,method,body});return iaRows;}};
runInNewContext(source.slice(iaStart,iaEnd),iaCtx);
iaNodes.adminIntegratedActor.value=adminId;iaNodes.adminIntegratedFrom.value='2026-12-02';iaNodes.adminIntegratedTo.value='2026-12-02';
iaRows=[iaRow,{...iaRow,source:'company_review',subject_id:adminCompany,action:'rejected',detail:'Request: '+iaRow.event_id},{...iaRow,source:'company_revocation',subject_id:adminCompany,action:'revoked'},{...iaRow,source:'account_role',subject_id:adminEmployer,action:'granted',detail:'employer'}];
await iaHandlers.adminIntegratedRefresh();assert.equal(iaNodes.adminIntegratedRecords.children.length,5);assert.equal(iaRequests.at(-1).body.p_actor,adminId);assert.equal(iaRequests.at(-1).body.p_from,'2026-12-01T17:00:00.000Z');assert.equal(iaRequests.at(-1).body.p_to,'2026-12-02T17:00:00.000Z');
const iaExport=iaNodes.adminIntegratedRecords.children.at(-1).children.find(n=>n.textContent==='Export this page (CSV)');iaExport.onclick();assert.equal(iaDownloads.length,1);assert.ok((await iaDownloads[0].blob.text()).includes("'=1+1"));
iaNodes.adminIntegratedSource.value='vacancy';iaNodes.adminIntegratedAction.value='approved';iaNodes.adminIntegratedSubject.value=adminJob;
iaRows=Array.from({length:26},(_,i)=>({...iaRow,event_id:sharedId(6200+i)}));await iaHandlers.adminIntegratedRefresh();assert.equal(iaNodes.adminIntegratedRecords.children.length,26);
assert.equal(iaRequests.at(-1).body.p_source,'vacancy');assert.equal(iaRequests.at(-1).body.p_action,'approved');assert.equal(iaRequests.at(-1).body.p_subject,adminJob);
iaExport.onclick();assert.equal(iaDownloads.length,1);
const iaNext=iaNodes.adminIntegratedRecords.children.at(-1).children.find(n=>n.textContent==='Next page');iaRows=[{...iaRow,event_id:sharedId(6300)}];await iaNext.onclick();assert.equal(iaRequests.at(-1).body.p_before_id,sharedId(6224));assert.equal(iaRequests.at(-1).body.p_before_source,'vacancy');assert.equal(iaRequests.at(-1).body.p_before_time,iaRow.event_at);
iaNodes.adminIntegratedActor.value='bad';const iaCount=iaRequests.length;await assert.rejects(iaHandlers.adminIntegratedRefresh(),/Invalid audit filters/);assert.equal(iaRequests.length,iaCount);iaNodes.adminIntegratedActor.value=adminId;
iaRows=[{...iaRow,action:'rejected'}];await assert.rejects(iaHandlers.adminIntegratedRefresh(),/Invalid integrated audit response/);
iaRows=[{...iaRow,event_at:'2026-12-02T17:00:00Z'}];await assert.rejects(iaHandlers.adminIntegratedRefresh(),/Invalid integrated audit response/);
const iaOriginal=iaCtx.api;iaCtx.api=()=>new Promise(resolve=>iaRelease=resolve);const iaPending=iaHandlers.adminIntegratedRefresh();iaCtx.api=iaOriginal;iaRows=[iaRow];await iaHandlers.adminIntegratedRefresh();const iaCurrent=iaNodes.adminIntegratedRecords.children[0];iaRelease([]);await iaPending;assert.equal(iaNodes.adminIntegratedRecords.children[0],iaCurrent);
// Filtered export uses one authorized database snapshot, not a series of live pages.
iaNodes.adminIntegratedSource.value='vacancy';iaRows=[iaRow];await iaHandlers.adminIntegratedRefresh();
let iaAll=iaNodes.adminIntegratedRecords.children.at(-1).children.find(n=>n.textContent==='Export filtered audit (max 500 records)');
const iaBatch=Array.from({length:26},(_,i)=>({...iaRow,event_id:sharedId(7000+i)}));
const iaSnapshot={as_of:'2026-12-02T05:00:00Z',status:'complete',rows:iaBatch};
let iaCalls=0;iaCtx.api=async(path,method,body)=>{iaRequests.push({path,method,body});iaCalls++;return iaSnapshot;};
const iaExportBefore=iaDownloads.length;await iaAll.onclick();assert.equal(iaDownloads.length,iaExportBefore+1);assert.equal(iaCalls,1);assert.equal(iaRequests.at(-1).path,'/rest/v1/rpc/admin_integrated_audit_export');assert.ok(!Object.hasOwn(iaRequests.at(-1).body,'p_before_id'));assert.equal(iaRequests.at(-1).body.p_source,'vacancy');assert.equal((await iaDownloads.at(-1).blob.text()).split('\r\n').length,27);
iaCtx.api=async()=>{throw Error('Network interrupted');};const iaCompleteCount=iaDownloads.length;await iaAll.onclick();assert.equal(iaDownloads.length,iaCompleteCount);
iaCtx.api=async()=>({...iaSnapshot,rows:[iaBatch[0],iaBatch[0]]});await iaAll.onclick();assert.equal(iaDownloads.length,iaCompleteCount);
for(const reply of [{...iaSnapshot,status:'record_limit',rows:[]},{...iaSnapshot,status:'size_limit',rows:[]},{...iaSnapshot,status:'record_limit',rows:[iaRow]},{...iaSnapshot,as_of:'invalid'},{...iaSnapshot,rows:Array.from({length:501},(_,i)=>({...iaRow,event_id:sharedId(8000+i)}))}]){
 iaCtx.api=async()=>reply;await iaAll.onclick();assert.equal(iaDownloads.length,iaCompleteCount);
}
let iaReleaseExport;iaCtx.api=()=>new Promise(resolve=>iaReleaseExport=resolve);const iaPendingExport=iaAll.onclick();await iaAll.onclick();iaCtx.sessionGeneration++;iaReleaseExport(iaSnapshot);await iaPendingExport;assert.equal(iaDownloads.length,iaCompleteCount);
iaCtx.api=iaOriginal;
console.log('PASS integrated audit single-snapshot filtered export, CSV rows, error/duplicate/cap protection and stale session');
for(const id of ['adminIntegratedSource','adminIntegratedAction','adminIntegratedActor','adminIntegratedSubject','adminIntegratedFrom','adminIntegratedTo'])iaNodes[id].value='';
const accessEvent={...iaRow,source:'account_access',action:'suspended',subject_id:adminEmployer,notes:null,detail:'Application gate revision: 1'};
iaRows=[accessEvent];await iaHandlers.adminIntegratedRefresh();assert.match(iaNodes.adminIntegratedRecords.children[0].children[0].textContent,/Application access suspended/);
const accessExport=iaNodes.adminIntegratedRecords.children.at(-1).children.find(n=>n.textContent==='Export this page (CSV)');accessExport.onclick();assert.match(await iaDownloads.at(-1).blob.text(),/account_access/);
for(const invalid of [{...accessEvent,action:'approved'},{...accessEvent,notes:'private reason'},{...iaRow,action:'restored'}]){iaRows=[invalid];await assert.rejects(iaHandlers.adminIntegratedRefresh(),/Invalid integrated audit response/);}
iaAllowed=false;await assert.rejects(iaHandlers.adminIntegratedRefresh(),/Administrator required/);
console.log('PASS integrated audit sources, actor and date filters, cursor, CSV safety, stale guards and role access');

const integrityStart=source.indexOf(' let adminIntegrityRevision=0;'),integrityEnd=source.indexOf(' let adminEvidenceRevision=0;',integrityStart);
assert.ok(integrityStart>=0&&integrityEnd>integrityStart);
const integrityNodes={adminIntegrityStatus:stageNode('p'),adminIntegrityMetrics:stageNode('div')},integrityHandlers={};
let integrityAllowed=true,integrityReply={as_of:'2026-12-02T08:00:00Z',live_events:4,retained_events:5,missing_evidence:0,retained_without_source:1,metadata_mismatch:0};
const integrityCtx={locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&integrityAllowed,el:id=>integrityNodes[id],document:{createElement:stageNode},handle:(id,fn)=>integrityHandlers[id]=fn,api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/admin_audit_integrity_health');assert.equal(method,'POST');return integrityReply;}};
runInNewContext(source.slice(integrityStart,integrityEnd),integrityCtx);
await integrityHandlers.adminIntegrityRefresh();assert.equal(integrityNodes.adminIntegrityMetrics.children.length,5);assert.match(integrityNodes.adminIntegrityStatus.textContent,/No missing or mismatched metadata/);
integrityReply={...integrityReply,metadata_mismatch:1};await integrityHandlers.adminIntegrityRefresh();assert.match(integrityNodes.adminIntegrityStatus.textContent,/differences require review/);
integrityReply={...integrityReply,missing_evidence:1};await integrityHandlers.adminIntegrityRefresh();assert.equal(integrityNodes.adminIntegrityMetrics.children.length,0);assert.match(integrityNodes.adminIntegrityStatus.textContent,/unavailable/);
integrityReply={...integrityReply,missing_evidence:0};let releaseIntegrity;integrityCtx.api=()=>new Promise(resolve=>releaseIntegrity=resolve);const integrityPending=integrityHandlers.adminIntegrityRefresh();integrityCtx.sessionGeneration++;releaseIntegrity(integrityReply);await integrityPending;assert.equal(integrityNodes.adminIntegrityMetrics.children.length,0);
integrityAllowed=false;await assert.rejects(integrityHandlers.adminIntegrityRefresh(),/Administrator required/);
console.log('PASS audit evidence integrity counts, discrepancy warnings, malformed response and session guards');

const evStart=source.indexOf(' let adminEvidenceRevision=0;'),evEnd=source.indexOf(' let adminActivityRevision=0;',evStart);
assert.ok(evStart>=0&&evEnd>evStart);
const evNodes=Object.fromEntries(['adminEvidenceSource','adminEvidenceState','adminEvidenceEvent','adminEvidenceRecords'].map(id=>[id,{...stageNode('div'),value:''}]));
const evHandlers={},evRequests=[],evDownloads=[];let evAllowed=true,evRows=[],evConsent=true;
const evTime='2026-12-02T00:00:00Z',evRow={source:'vacancy',event_id:sharedId(9100),integrity_state:'matched',live_action:'approved',retained_action:'approved',live_at:evTime,retained_at:evTime,captured_at:evTime};
const evCtx={Blob,locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&evAllowed,el:id=>evNodes[id],document:{createElement:stageNode},handle:(id,fn)=>evHandlers[id]=fn,status:()=>{},confirm:()=>evConsent,downloadFile:(blob,name)=>evDownloads.push({blob,name}),api:async(path,method,body)=>{evRequests.push({path,method,body});return evRows;}};
runInNewContext(source.slice(evStart,evEnd),evCtx);
evRows=[evRow,{...evRow,event_id:sharedId(9101),integrity_state:'missing',retained_action:null,retained_at:null,captured_at:null},{...evRow,event_id:sharedId(9102),integrity_state:'source_absent',live_action:null,live_at:null},{...evRow,event_id:sharedId(9103),integrity_state:'mismatch',retained_action:'rejected'}];
await evHandlers.adminEvidenceRefresh();assert.equal(evNodes.adminEvidenceRecords.children.length,5);
let evExport=evNodes.adminEvidenceRecords.children.at(-1).children.find(x=>x.textContent==='Export evidence page (CSV)');evConsent=false;evExport.onclick();assert.equal(evDownloads.length,0);evConsent=true;evExport.onclick();assert.equal(evDownloads.length,1);assert.match(await evDownloads[0].blob.text(),/source_absent/);
evNodes.adminEvidenceSource.value='vacancy';evNodes.adminEvidenceState.value='matched';evRows=Array.from({length:26},(_,i)=>({...evRow,event_id:sharedId(9200+i)}));await evHandlers.adminEvidenceRefresh();assert.equal(evNodes.adminEvidenceRecords.children.length,26);assert.equal(evRequests.at(-1).body.p_state,'matched');assert.equal(evRequests.at(-1).body.p_source,'vacancy');
evExport.onclick();assert.equal(evDownloads.length,1);
const evNext=evNodes.adminEvidenceRecords.children.at(-1).children.find(x=>x.textContent==='Next page');evRows=[{...evRow,event_id:sharedId(9300)}];await evNext.onclick();assert.equal(evRequests.at(-1).body.p_after_id,sharedId(9224));assert.equal(evRequests.at(-1).body.p_after_source,'vacancy');
evNodes.adminEvidenceEvent.value='bad';const evCount=evRequests.length;await assert.rejects(evHandlers.adminEvidenceRefresh(),/Invalid evidence filters/);assert.equal(evRequests.length,evCount);evNodes.adminEvidenceEvent.value='';
evRows=[{...evRow,retained_at:null}];await assert.rejects(evHandlers.adminEvidenceRefresh(),/Invalid evidence response/);
evRows=[evRow];await evHandlers.adminEvidenceRefresh();const evOldExport=evNodes.adminEvidenceRecords.children.at(-1).children.find(x=>x.textContent==='Export evidence page (CSV)');evCtx.sessionGeneration++;evOldExport.onclick();assert.equal(evDownloads.length,1);
evNodes.adminEvidenceSource.value='';evNodes.adminEvidenceState.value='';
const accessEvidence={...evRow,source:'account_access',live_action:'suspended',retained_action:'suspended'};
evRows=[accessEvidence];await evHandlers.adminEvidenceRefresh();assert.match(evNodes.adminEvidenceRecords.children[0].children[0].textContent,/Account access gate/);
evRows=[{...accessEvidence,live_action:'approved',retained_action:'approved'}];await assert.rejects(evHandlers.adminEvidenceRefresh(),/Invalid evidence response/);
evAllowed=false;await assert.rejects(evHandlers.adminEvidenceRefresh(),/Administrator required/);
console.log('PASS evidence browser four integrity states, filtering, keyset paging, export confirmation and session guards');

const auditSummaryActivityStart=source.indexOf(' let adminActivityRevision=0;'),auditSummaryActivityEnd=source.indexOf(' let adminIncidentRevision=0,',auditSummaryActivityStart);
assert.ok(auditSummaryActivityStart>=0&&auditSummaryActivityEnd>auditSummaryActivityStart);
const auditSummaryActivityNodes={adminActivityStatus:stageNode('p'),adminActivityMetrics:stageNode('div')},auditSummaryActivityHandlers={};
const auditSummaryActivityCounts={last_24h:1,last_7d:2,last_30d:3};
let auditSummaryActivityAllowed=true,auditSummaryActivityReply={as_of:'2026-12-02T08:00:00Z',sources:{vacancy:auditSummaryActivityCounts,company_review:auditSummaryActivityCounts,company_revocation:auditSummaryActivityCounts,account_role:auditSummaryActivityCounts},total:{last_24h:4,last_7d:8,last_30d:12}};
const auditSummaryActivityCtx={locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&auditSummaryActivityAllowed,el:id=>auditSummaryActivityNodes[id],document:{createElement:stageNode},handle:(id,fn)=>auditSummaryActivityHandlers[id]=fn,api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/admin_audit_activity_summary');assert.equal(method,'POST');return auditSummaryActivityReply;}};
runInNewContext(source.slice(auditSummaryActivityStart,auditSummaryActivityEnd),auditSummaryActivityCtx);
await auditSummaryActivityHandlers.adminActivityRefresh();assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,5);
const auditSummaryActivityValid=auditSummaryActivityReply;
auditSummaryActivityReply={...auditSummaryActivityValid,sources:{...auditSummaryActivityValid.sources,account_access:auditSummaryActivityCounts},total:{last_24h:5,last_7d:10,last_30d:15}};
await auditSummaryActivityHandlers.adminActivityRefresh();assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,6);
assert.match(auditSummaryActivityNodes.adminActivityMetrics.children[4].textContent,/Account access gate/);
auditSummaryActivityReply={...auditSummaryActivityReply,total:auditSummaryActivityValid.total};await auditSummaryActivityHandlers.adminActivityRefresh();assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,0);
auditSummaryActivityReply={...auditSummaryActivityValid,total:{last_24h:5,last_7d:8,last_30d:12}};await auditSummaryActivityHandlers.adminActivityRefresh();assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,0);assert.match(auditSummaryActivityNodes.adminActivityStatus.textContent,/unavailable/);
auditSummaryActivityReply={...auditSummaryActivityValid,sources:{...auditSummaryActivityValid.sources,vacancy:{last_24h:3,last_7d:2,last_30d:3}}};await auditSummaryActivityHandlers.adminActivityRefresh();assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,0);
let auditSummaryReleaseActivity;auditSummaryActivityCtx.api=()=>new Promise(resolve=>auditSummaryReleaseActivity=resolve);const auditSummaryPendingActivity=auditSummaryActivityHandlers.adminActivityRefresh();auditSummaryActivityCtx.sessionGeneration++;auditSummaryReleaseActivity(auditSummaryActivityValid);await auditSummaryPendingActivity;assert.equal(auditSummaryActivityNodes.adminActivityMetrics.children.length,0);
auditSummaryActivityAllowed=false;await assert.rejects(auditSummaryActivityHandlers.adminActivityRefresh(),/Administrator required/);
console.log('PASS retained audit activity windows, totals, role and session guards');

const incTestStart=source.indexOf(' let adminIncidentRevision=0,'),incTestEnd=source.indexOf(' let adminIncidentSummaryRevision=0;',incTestStart);
assert.ok(incTestStart>=0&&incTestEnd>incTestStart);
const incTestNodes=Object.fromEntries(['adminIncidentCategory','adminIncidentSeverity','adminIncidentTitle','adminIncidentReason','adminIncidentCreate','adminIncidentFilter','adminIncidentStatus','adminIncidentRecords'].map(id=>[id,{...stageNode('div'),value:''}]));
const incTestHandlers={},incTestRequests=[],incTestDownloads=[];
const incTestId=sharedId(9700),incTestTime='2026-12-02T08:00:00Z';
let incTestAllowed=true,incTestConsent=true,incTestRows=[{id:incTestId,category:'authorization',severity:'high',title:'Synthetic incident',status:'open',created_at:incTestTime,updated_at:incTestTime}],incTestFail=false;
let incHistoryRows=[{id:sharedId(9701),incident_id:incTestId,actor_id:adminId,action:'created',reason:'Synthetic finding',created_at:incTestTime}];
const incTestCtx={Blob,TextEncoder,Uint8Array,downloadFile:(blob,name)=>incTestDownloads.push({blob,name}),crypto:{randomUUID:()=>incTestId,subtle:{digest:async(_algorithm,bytes)=>bytes}},locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&incTestAllowed,el:id=>incTestNodes[id],document:{createElement:tag=>({...stageNode(tag),value:''})},handle:(id,fn)=>incTestHandlers[id]=fn,confirm:()=>incTestConsent,api:async(path,method,body)=>{incTestRequests.push({path,method,body});if(path.includes('/rpc/')){if(incTestFail)throw Error('Network');return incTestId;}if(path.includes('security_incident_events?'))return incHistoryRows;return incTestRows;}};
runInNewContext(source.slice(incTestStart,incTestEnd),incTestCtx);
Object.assign(incTestNodes.adminIncidentCategory,{value:'authorization'});incTestNodes.adminIncidentSeverity.value='high';incTestNodes.adminIncidentTitle.value='Synthetic incident';
await assert.rejects(incTestHandlers.adminIncidentCreate(),/Invalid incident details/);assert.equal(incTestRequests.length,0);
incTestNodes.adminIncidentReason.value='Synthetic finding';incTestConsent=false;await incTestHandlers.adminIncidentCreate();assert.equal(incTestRequests.length,0);
incTestConsent=true;await incTestHandlers.adminIncidentCreate();assert.match(incTestRequests.at(-1).path,/admin_create_security_incident_once$/);assert.equal(incTestRequests.at(-1).body.p_request_id,incTestId);assert.equal(incTestNodes.adminIncidentTitle.value,'');
incTestNodes.adminIncidentTitle.value='Retry fixture';incTestNodes.adminIncidentReason.value='Synthetic finding';incTestFail=true;await incTestHandlers.adminIncidentCreate();const incRetryId=incTestRequests.at(-1).body.p_request_id,incRetryCount=incTestRequests.length;incTestNodes.adminIncidentTitle.value='Changed details';await incTestHandlers.adminIncidentCreate();assert.equal(incTestRequests.length,incRetryCount);incTestNodes.adminIncidentTitle.value='Retry fixture';incTestFail=false;await incTestHandlers.adminIncidentCreate();assert.equal(incTestRequests.at(-1).body.p_request_id,incRetryId);assert.equal(incTestNodes.adminIncidentTitle.value,'');
incTestNodes.adminIncidentFilter.value='open';await incTestHandlers.adminIncidentRefresh();assert.match(incTestRequests.at(-1).path,/status=eq.open/);
let incTestCard=incTestNodes.adminIncidentRecords.children[0];const incTestHistory=incTestCard.children.find(x=>x.textContent==='Load history');await incTestHistory.onclick();assert.match(incTestRequests.at(-1).path,/security_incident_events/);
incHistoryRows=Array.from({length:26},(_,i)=>({id:sharedId(9750-i),incident_id:incTestId,actor_id:adminId,action:'created',reason:'Synthetic finding',created_at:incTestTime}));
await incTestHistory.onclick();const incHistoryBox=incTestCard.children.at(-1);assert.equal(incHistoryBox.children.length,26);assert.match(incTestRequests.at(-1).path,/limit=26/);
const incHistoryNext=incHistoryBox.children.at(-1).children.find(x=>x.textContent==='Next history page');
incHistoryRows=[{...incHistoryRows[0],id:sharedId(9700)}];await incHistoryNext.onclick();assert.ok(decodeURIComponent(incTestRequests.at(-1).path).includes('id.lt.'+sharedId(9726)));
const incHistoryPrevious=incHistoryBox.children.at(-1).children.find(x=>x.textContent==='Previous history page');await incHistoryPrevious.onclick();assert.ok(!incTestRequests.at(-1).path.includes('&or='));
const incHistoryOldCount=incTestRequests.length;await incHistoryNext.onclick();assert.equal(incTestRequests.length,incHistoryOldCount);
incHistoryRows=[{...incHistoryRows[0],incident_id:sharedId(9999)}];await incTestHistory.onclick();assert.match(incHistoryBox.textContent,/History unavailable/);

const incTestInvestigate=incTestCard.children.find(x=>x.textContent==='Investigate');const incTestReason=incTestCard.children.find(x=>x.tag==='textarea');const incTestBefore=incTestRequests.length;await incTestInvestigate.onclick();assert.equal(incTestRequests.length,incTestBefore);
incTestReason.value='Investigation started';await incTestInvestigate.onclick();assert.equal(incTestRequests.at(-1).body.p_expected_status,'open');assert.equal(incTestRequests.at(-1).body.p_action,'investigating');await incTestInvestigate.onclick();assert.equal(incTestRequests.length,incTestBefore+1);
incTestRows=[{...incTestRows[0],status:'resolved'}];incTestNodes.adminIncidentFilter.value='resolved';await incTestHandlers.adminIncidentRefresh();incTestCard=incTestNodes.adminIncidentRecords.children[0];const incTestReopen=incTestCard.children.find(x=>x.textContent==='Reopen');incTestCard.children.find(x=>x.tag==='textarea').value='New evidence';incTestFail=true;await incTestReopen.onclick();const incTestAfter=incTestRequests.length;await incTestReopen.onclick();assert.equal(incTestRequests.length,incTestAfter);assert.equal(incTestReopen.disabled,true);
for(const id of ['adminIncidentSeverityFilter','adminIncidentCategoryFilter','adminIncidentIdFilter'])incTestNodes[id]={value:''};
incTestNodes.adminIncidentFilter.value='open';incTestNodes.adminIncidentSeverityFilter.value='high';incTestNodes.adminIncidentCategoryFilter.value='authorization';
incTestRows=Array.from({length:26},(_,i)=>({id:sharedId(9900+i),category:'authorization',severity:'high',title:'Synthetic incident',status:'open',created_at:incTestTime,updated_at:incTestTime}));
await incTestHandlers.adminIncidentRefresh();assert.equal(incTestNodes.adminIncidentRecords.children.length,26);assert.match(incTestRequests.at(-1).path,/severity=eq.high/);assert.match(incTestRequests.at(-1).path,/category=eq.authorization/);
const incTestExport=incTestNodes.adminIncidentRecords.children.at(-1).children.find(x=>x.textContent==='Export incident page (CSV)');incTestConsent=false;incTestExport.onclick();assert.equal(incTestDownloads.length,0);incTestConsent=true;incTestExport.onclick();assert.equal(incTestDownloads.length,1);assert.match(await incTestDownloads[0].blob.text(),/Synthetic incident/);
const incTestNext=incTestNodes.adminIncidentRecords.children.at(-1).children.find(x=>x.textContent==='Next page');incTestRows=[{...incTestRows[0],id:sharedId(9800)}];await incTestNext.onclick();assert.ok(decodeURIComponent(incTestRequests.at(-1).path).includes('id.lt.'+sharedId(9924)));incTestExport.onclick();assert.equal(incTestDownloads.length,1);
incTestNodes.adminIncidentIdFilter.value='invalid';const incTestInvalidBefore=incTestRequests.length;await assert.rejects(incTestHandlers.adminIncidentRefresh(),/Invalid incident filter/);assert.equal(incTestRequests.length,incTestInvalidBefore);
incTestNodes.adminIncidentIdFilter.value='';
incTestAllowed=false;await assert.rejects(incTestHandlers.adminIncidentRefresh(),/Administrator required/);await assert.rejects(incTestHandlers.adminIncidentCreate(),/Administrator required/);
console.log('PASS security incident recording, history, status transitions, retry locks and role gate');

const isSummaryStart=source.indexOf(' let adminIncidentSummaryRevision=0;'),isSummaryEnd=source.indexOf(' async function openApplicationHistory(',isSummaryStart);
assert.ok(isSummaryStart>=0&&isSummaryEnd>isSummaryStart);
const isSummaryNodes={adminIncidentSummaryMetrics:stageNode('div'),adminIncidentSummaryStatus:stageNode('p')},isSummaryHandlers={};
let isSummaryAllowed=true,isSummaryReply={as_of:'2026-12-02T08:00:00Z',total:5,open:2,investigating:1,resolved:2,active_critical:1,active_high:2,created_24h:1};
const isSummaryCtx={locale:'en',tr:x=>x,incidentSession:()=>()=>isSummaryAllowed,el:id=>isSummaryNodes[id],document:{createElement:stageNode},handle:(id,fn)=>isSummaryHandlers[id]=fn,api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/admin_security_incident_summary');assert.equal(method,'POST');return isSummaryReply;}};
runInNewContext(source.slice(isSummaryStart,isSummaryEnd),isSummaryCtx);
await isSummaryHandlers.adminIncidentSummaryRefresh();assert.equal(isSummaryNodes.adminIncidentSummaryMetrics.children.length,7);assert.match(isSummaryNodes.adminIncidentSummaryStatus.textContent,/Critical incidents require review/);
isSummaryReply={...isSummaryReply,active_high:3};await isSummaryHandlers.adminIncidentSummaryRefresh();assert.equal(isSummaryNodes.adminIncidentSummaryMetrics.children.length,0);assert.match(isSummaryNodes.adminIncidentSummaryStatus.textContent,/unavailable/);
isSummaryAllowed=false;await assert.rejects(isSummaryHandlers.adminIncidentSummaryRefresh(),/Administrator required/);
console.log('PASS incident summary totals, severity alerts, and role guard');

const revocationStart=source.indexOf(' function adminRevocationSession('),revocationEnd=source.indexOf(' let adminOverviewRevision=0;',revocationStart);
assert.ok(revocationStart>=0&&revocationEnd>revocationStart);
const revOwner=sharedId(950),revCompany=sharedId(951),revAdmin=sharedId(952),revEvent=sharedId(953);
const revCompanyRow={id:revCompany,owner_id:revOwner,name:'Fixture Company',verification_status:'verified'};
const revEventRow={id:revEvent,company_id:revCompany,reviewer_id:revAdmin,action:'revoked',reason:'Fixture reason',closed_vacancies:2,created_at:'2026-12-02T00:00:00Z'};
const revNodes={adminRevocationCompanies:stageNode('div'),adminRevocationEvents:stageNode('div'),adminRevocationStatus:stageNode('p')},revHandlers={},revRequests=[];
let revRole=true,revConsent=false,revCompanies=[revCompanyRow],revEvents=[revEventRow],revRefreshes=0,revInvalidations=0;
const revCtx={account:{user:{id:revAdmin}},currentUser:{id:revAdmin},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&revRole,el:id=>revNodes[id],tr:x=>x,locale:'en',handle:(id,fn)=>revHandlers[id]=fn,document:{createElement:tag=>({...stageNode(tag),value:''})},confirm:()=>revConsent,window:{dispatchEvent:()=>{revInvalidations++;}},Event:class{},refreshShared:async()=>{revRefreshes++;},api:async(path,method,body)=>{revRequests.push({path,method,body});if(path.startsWith('/rest/v1/companies?'))return revCompanies;if(path.startsWith('/rest/v1/company_verification_events?'))return revEvents;if(path.endsWith('/revoke_company_verification'))return revCompany;throw Error('Unexpected request');}};
runInNewContext(source.slice(revocationStart,revocationEnd),revCtx);
await revHandlers.adminRevocationRefresh();
const revCard=revNodes.adminRevocationCompanies.children[0],revReason=revCard.children.find(n=>n.tag==='textarea'),revButton=revCard.children.find(n=>n.tag==='button');
const revBefore=revRequests.length;
await revButton.onclick();assert.equal(revRequests.length,revBefore);
revReason.value='Fixture reason';await revButton.onclick();assert.equal(revRequests.length,revBefore);
revConsent=true;await revButton.onclick();assert.equal(revRequests.at(-1).body.p_company_id,revCompany);assert.equal(revRequests.at(-1).body.p_expected_name,'Fixture Company');assert.equal(revRequests.at(-1).body.p_reason,'Fixture reason');assert.equal(revRefreshes,1);assert.equal(revInvalidations,1);assert.equal(revButton.disabled,true);
await revHandlers.adminRevocationHistory();assert.equal(revNodes.adminRevocationEvents.children[0].children[2].textContent,'Fixture reason');
revEvents=[{...revEventRow,closed_vacancies:-1}];await assert.rejects(revHandlers.adminRevocationHistory(),/Invalid revocation response/);
revCompanies=[{...revCompanyRow,owner_id:revAdmin}];await revHandlers.adminRevocationRefresh();assert.equal(revNodes.adminRevocationCompanies.children[0].children.find(n=>n.tag==='button').disabled,true);
revCompanies=[revCompanyRow,revCompanyRow];await assert.rejects(revHandlers.adminRevocationRefresh(),/Invalid revocation response/);
revRole=false;await assert.rejects(revHandlers.adminRevocationRefresh(),/Administrator required/);await assert.rejects(revHandlers.adminRevocationHistory(),/Administrator required/);
revRole=true;let finishRev;revCtx.api=()=>new Promise(resolve=>finishRev=resolve);const pendingRev=revHandlers.adminRevocationHistory();revCtx.sessionGeneration++;finishRev([revEventRow]);await pendingRev;assert.equal(revNodes.adminRevocationEvents.children.length,0);
console.log('PASS administrator revocation UI consent, reason, self-review block, audit validation and stale account protection');

const resubmitStart=source.indexOf(" handle('employerVacanciesRefresh',async()=>{"),resubmitEnd=source.indexOf(" handle('adminVacancyRefresh',async()=>{",resubmitStart);
assert.ok(resubmitStart>=0&&resubmitEnd>resubmitStart);
const resubmitOwner=sharedId(960),resubmitId=sharedId(961),resubmitOutput=stageNode('div'),resubmitCalls=[];
let resubmitHandler,resubmitConsent=false,resubmitRole=true;
const closedFixture={id:resubmitId,created_by:resubmitOwner,status:'closed',title:'Fixture vacancy',location:'Phnom Penh',updated_at:'2026-12-02T00:00:00Z',expires_at:null,companies:{name:'Fixture company',owner_id:resubmitOwner,verification_status:'verified'}};
let resubmitRows=[closedFixture];
const resubmitCtx={account:{user:{id:resubmitOwner}},currentUser:{id:resubmitOwner},sessionGeneration:1,canPostAsEmployer:()=>resubmitRole,el:()=>resubmitOutput,tr:x=>x,document:{createElement:stageNode},handle:(id,fn)=>{resubmitHandler=fn;},confirm:()=>resubmitConsent,api:async(path,method,body)=>{resubmitCalls.push({path,method,body});return method==='POST'?resubmitId:resubmitRows;}};
runInNewContext(source.slice(resubmitStart,resubmitEnd),resubmitCtx);
await resubmitHandler();
let resubmitButton=resubmitOutput.children[0].children.find(n=>n.tag==='button');
assert.equal(resubmitButton.disabled,false);
await resubmitButton.onclick();assert.equal(resubmitCalls.length,1);
resubmitConsent=true;await resubmitButton.onclick();
assert.equal(resubmitCalls.at(-1).path,'/rest/v1/rpc/resubmit_closed_vacancy');assert.equal(resubmitCalls.at(-1).body.p_job_id,resubmitId);assert.equal(resubmitCalls.at(-1).body.p_expected_updated_at,closedFixture.updated_at);
assert.equal(closedFixture.status,'pending');assert.equal(resubmitButton.disabled,true);
for(const fixture of [{...closedFixture,status:'closed',companies:{...closedFixture.companies,verification_status:'unverified'}},{...closedFixture,status:'closed',expires_at:'2020-01-01T00:00:00Z'}]){
 resubmitRows=[fixture];await resubmitHandler();resubmitButton=resubmitOutput.children[0].children.find(n=>n.tag==='button');assert.equal(resubmitButton.disabled,true);
}
resubmitRole=false;await assert.rejects(resubmitHandler(),/Employer required/);
console.log('PASS closed vacancy resubmission confirmation, verified employer company, expiry and revision scoping');

const renewalFixture={...closedFixture,status:'expired',expires_at:'2020-01-01T00:00:00Z',companies:{...closedFixture.companies,verification_status:'verified'}};
resubmitRows=[renewalFixture];resubmitRole=true;resubmitConsent=true;
await resubmitHandler();
const renewalCard=resubmitOutput.children[0],renewalButton=renewalCard.children.find(n=>n.textContent==='Renew and submit for approval'),renewalDate=renewalCard.children.find(n=>n.tag==='label').children[0];
assert.equal(renewalButton.disabled,false);
let renewalBefore=resubmitCalls.length;
renewalDate.value='2020-02-30';await renewalButton.onclick();assert.equal(resubmitCalls.length,renewalBefore);
renewalDate.value=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
resubmitConsent=false;await renewalButton.onclick();assert.equal(resubmitCalls.length,renewalBefore);
resubmitConsent=true;await renewalButton.onclick();
assert.equal(resubmitCalls.at(-1).path,'/rest/v1/rpc/renew_expired_vacancy');
assert.equal(resubmitCalls.at(-1).body.p_job_id,resubmitId);
assert.equal(resubmitCalls.at(-1).body.p_expected_updated_at,renewalFixture.updated_at);
assert.equal(resubmitCalls.at(-1).body.p_new_expires_at,renewalDate.value+'T16:59:59.000Z');
assert.equal(renewalFixture.status,'pending');assert.equal(renewalButton.disabled,true);
resubmitRows=[{...renewalFixture,status:'expired',companies:{...renewalFixture.companies,verification_status:'unverified'}}];await resubmitHandler();
assert.equal(resubmitOutput.children[0].children.find(n=>n.textContent==='Renew and submit for approval').disabled,true);
console.log('PASS expired vacancy renewal date, Cambodia timezone, confirmation and company eligibility');

for(const bad of [{...sharedFixture(1),companies:{...sharedFixture(1).companies,verification_status:'rejected'}},{...sharedFixture(1),created_by:sharedId(42)},{...sharedFixture(1),companies:null}]){
 sharedLoadCtx.api=async()=>[bad];
 await assert.rejects(sharedLoadCtx.refreshShared(),/Invalid vacancy row/);
 await sharedLoadCtx.searchServerVacancies({title:'',location:''});
 assert.equal(sharedLoadCtx.serverSearchRows.length,0);
}
assert.match(sharedRequests[0],/companies!inner/);
assert.match(sharedRequests[0],/companies.verification_status=eq.verified/);
console.log('PASS public catalog and application validation reject unverified, mismatched or absent company records');

const cacheNow=Date.parse('2026-12-02T12:00:00Z');
sharedLoadCtx.sharedJobs=[sharedFixture(1),{...sharedFixture(2),expires_at:'2026-12-02T11:59:59Z'}];
sharedLoadCtx.serverSearchRows=[{...sharedFixture(3),expires_at:'invalid'},sharedFixture(4)];
const beforeCacheRender=sharedRenders;
assert.equal(sharedLoadCtx.pruneExpiredVacancyCache(cacheNow),true);
assert.deepEqual(Array.from(sharedLoadCtx.sharedJobs,j=>j.id),[sharedId(1)]);
assert.deepEqual(Array.from(sharedLoadCtx.serverSearchRows,j=>j.id),[sharedId(4)]);
assert.equal(sharedRenders,beforeCacheRender+3);
assert.equal(sharedLoadCtx.pruneExpiredVacancyCache(cacheNow),false);
assert.equal(sharedRenders,beforeCacheRender+3);
sharedLoadCtx.serverSearchRows=[];
sharedLoadCtx.sharedJobs=[{...sharedFixture(5),expires_at:'2000-01-01T00:00:00Z'}];
sharedSearchEvents.focus();assert.equal(sharedLoadCtx.sharedJobs.length,0);
console.log('PASS cached vacancy expiration across browse and search, focus refresh and idempotence');

const remoteBase=Date.now();
sharedLoadCtx.sharedJobs=[sharedFixture(11),sharedFixture(12),sharedFixture(13)];
sharedLoadCtx.serverSearchRows=[sharedFixture(12),sharedFixture(13)];
const remoteRequests=[];
sharedLoadCtx.api=async path=>{remoteRequests.push(new URLSearchParams(path.split('?')[1]));return [sharedFixture(11),{...sharedFixture(13),companies:{...sharedFixture(13).companies,name:'Changed company'}}];};
assert.equal(await sharedLoadCtx.recheckCachedVacancies(remoteBase),true);
assert.deepEqual(Array.from(sharedLoadCtx.sharedJobs,j=>j.id),[sharedId(11)]);
assert.equal(sharedLoadCtx.serverSearchRows.length,0);
assert.equal(remoteRequests[0].get('companies.verification_status'),'eq.verified');
assert.equal(remoteRequests[0].get('id'),'in.('+[12,13,11].map(sharedId).join(',')+')');
assert.equal(await sharedLoadCtx.recheckCachedVacancies(remoteBase+1000),false);
assert.equal(remoteRequests.length,1);
sharedLoadCtx.api=async()=>{throw Error('Offline');};
assert.equal(await sharedLoadCtx.recheckCachedVacancies(remoteBase+61000),false);
assert.equal(sharedLoadCtx.sharedJobs.length,1);
assert.match(sharedElements.homeSharedStatus.textContent,/Live vacancy check unavailable/);
let finishRemote;
sharedLoadCtx.api=()=>new Promise(resolve=>finishRemote=resolve);
const remotePending=sharedLoadCtx.recheckCachedVacancies(remoteBase+122000);
sharedLoadCtx.sessionGeneration++;
sharedLoadCtx.sharedJobs=[sharedFixture(21)];
finishRemote([]);assert.equal(await remotePending,false);
assert.equal(sharedLoadCtx.sharedJobs[0].id,sharedId(21));
sharedLoadCtx.sharedJobs=Array.from({length:160},(_,i)=>sharedFixture(i+1));
let checkedIds=[];
sharedLoadCtx.api=async path=>{checkedIds=new URLSearchParams(path.split('?')[1]).get('id').slice(4,-1).split(',');return sharedLoadCtx.sharedJobs.filter(j=>checkedIds.includes(j.id));};
assert.equal(await sharedLoadCtx.recheckCachedVacancies(remoteBase+183000),true);
assert.equal(checkedIds.length,100);
assert.equal(sharedLoadCtx.sharedJobs.length,160);
const firstChecked=new Set(checkedIds);
assert.equal(await sharedLoadCtx.recheckCachedVacancies(remoteBase+244000),true);
assert.ok(checkedIds.some(id=>!firstChecked.has(id)));
console.log('PASS bounded remote vacancy revalidation, changed identity removal, throttle, network failure and stale session protection');

const overviewStart=source.indexOf(' let adminOverviewRevision=0;'),overviewEnd=source.indexOf(' let adminRoleDirectoryRevision=0;',overviewStart);
assert.ok(overviewStart>=0&&overviewEnd>overviewStart);
const ovNodes={adminOverviewStatus:stageNode('p'),adminOverviewMetrics:stageNode('div')},ovHandlers={};
let ovAllowed=true,ovReply={as_of:'2026-12-02T00:00:00Z',accounts_with_roles:5,candidates:4,employers:2,administrators:1,moderators:0,companies:2,verified_companies:1,pending_verifications:1,applications:3,vacancy_health:{total:4,current_public:1,pending:1,expired:1,closed:1,due_expiration:0,invalid_company:0,expired_last_24h:5}};
const ovCtx={locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&ovAllowed,el:id=>ovNodes[id],document:{createElement:stageNode},handle:(id,fn)=>ovHandlers[id]=fn,api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/admin_control_overview');assert.equal(method,'POST');return ovReply;}};
runInNewContext(source.slice(overviewStart,overviewEnd),ovCtx);
await ovHandlers.adminOverviewRefresh();assert.equal(ovNodes.adminOverviewMetrics.children.length,17);assert.match(ovNodes.adminOverviewStatus.textContent,/multiple roles/);
ovReply={...ovReply,verified_companies:3};await ovHandlers.adminOverviewRefresh();assert.equal(ovNodes.adminOverviewMetrics.children.length,0);assert.match(ovNodes.adminOverviewStatus.textContent,/unavailable/);
ovReply={...ovReply,verified_companies:1};let releaseOverview;ovCtx.api=()=>new Promise(resolve=>releaseOverview=resolve);const ovPending=ovHandlers.adminOverviewRefresh();ovCtx.sessionGeneration++;releaseOverview(ovReply);await ovPending;assert.equal(ovNodes.adminOverviewMetrics.children.length,0);
ovAllowed=false;await assert.rejects(ovHandlers.adminOverviewRefresh(),/Administrator required/);
console.log('PASS admin platform overview validation, account change and administrator gate');

const rdStart=source.indexOf(' let adminRoleDirectoryRevision=0;'),rdEnd=source.indexOf(' let adminRoleTargetRevision=0,',rdStart);
assert.ok(rdStart>=0&&rdEnd>rdStart);
const rdNodes={adminRoleFilter:{value:'candidate'},adminRoleUser:{value:adminEmployer},adminRoleRecords:stageNode('div')},rdHandlers={},rdPaths=[];
let rdAllowed=true,rdRows=[];
const rdRow={id:sharedId(4000),user_id:adminEmployer,role:'candidate',created_at:'2026-12-02T00:00:00Z'};
const rdCtx={locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&rdAllowed,el:id=>rdNodes[id],document:{createElement:stageNode},handle:(id,fn)=>rdHandlers[id]=fn,status:()=>{},api:async path=>{rdPaths.push(path);return rdRows;}};
runInNewContext(source.slice(rdStart,rdEnd),rdCtx);
rdRows=Array.from({length:26},(_,i)=>({...rdRow,id:sharedId(4100+i)}));await rdHandlers.adminRoleRefresh();
assert.equal(rdNodes.adminRoleRecords.children.length,26);assert.ok(rdPaths.at(-1).includes('role=eq.candidate')&&rdPaths.at(-1).includes('user_id=eq.'+adminEmployer));
const rdNext=rdNodes.adminRoleRecords.children.at(-1).children.find(x=>x.textContent==='Next page');
rdRows=[{...rdRow,id:sharedId(4200)}];await rdNext.onclick();assert.ok(rdPaths.at(-1).includes('id=gt.'+sharedId(4124)));
rdRows=[{...rdRow,role:'admin'}];await assert.rejects(rdHandlers.adminRoleRefresh(),/Invalid role directory response/);
rdNodes.adminRoleFilter.value='invalid';const rdCount=rdPaths.length;await assert.rejects(rdHandlers.adminRoleRefresh(),/Invalid role directory filter/);assert.equal(rdPaths.length,rdCount);
rdAllowed=false;await assert.rejects(rdHandlers.adminRoleRefresh(),/Administrator required/);
console.log('PASS administrator read-only role directory, filtering, keyset pagination and role gate');

const rtStart=source.indexOf(' let adminRoleTargetRevision=0,'),rtEnd=source.indexOf(' let adminCompanyHistoryRevision=0;',rtStart);
assert.ok(rtStart>=0&&rtEnd>rtStart);
const rtNodes=Object.fromEntries(['adminRoleTarget','adminRoleTargetRecords','adminRoleEvents','adminRoleRecords','adminOverviewMetrics','adminOverviewStatus'].map(id=>[id,{...stageNode('div'),value:''}]));
const rtHandlers={},rtRequests=[];let rtAllowed=true,rtRows=[],rtEvents=[],rtConsent=true,rtFail=false;
const rtActor=sharedId(5000),rtTarget=sharedId(5001),rtEvent=sharedId(5002);
rtNodes.adminRoleTarget.value=rtTarget;
let rtTargetInput;
rtNodes.adminRoleTarget.addEventListener=(type,fn)=>{assert.equal(type,'input');rtTargetInput=fn;};
const rtCtx={locale:'en',tr:x=>x,account:{user:{id:rtActor}},currentUser:{id:rtActor},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&rtAllowed,el:id=>rtNodes[id],document:{createElement:tag=>({...stageNode(tag),value:''})},handle:(id,fn)=>rtHandlers[id]=fn,confirm:()=>rtConsent,api:async(path,method,body)=>{rtRequests.push({path,method,body});if(path.includes('/rpc/')){if(rtFail)throw Error('Uncertain network result');return rtEvent;}if(path.includes('/account_role_events?'))return rtEvents;return rtRows;}};
runInNewContext(source.slice(rtStart,rtEnd),rtCtx);
rtRows=[{user_id:rtTarget,role:'candidate'}];await rtHandlers.adminRoleTargetLoad();
const rtGrant=rtNodes.adminRoleTargetRecords.children.find(x=>x.textContent==='Grant Employer'),rtRevoke=rtNodes.adminRoleTargetRecords.children.find(x=>x.textContent==='Revoke Candidate'),rtReason=rtNodes.adminRoleTargetRecords.children.find(x=>x.tag==='textarea');
assert.equal(rtRevoke.disabled,true);const rtBefore=rtRequests.length;await rtGrant.onclick();assert.equal(rtRequests.length,rtBefore);
rtReason.value='Approved role request';rtConsent=false;await rtGrant.onclick();assert.equal(rtRequests.length,rtBefore);
rtConsent=true;await rtGrant.onclick();assert.equal(rtRequests.at(-1).body.p_expected_present,false);assert.equal(rtRequests.at(-1).body.p_grant,true);assert.equal(rtRequests.at(-1).body.p_target,rtTarget);assert.equal(rtGrant.disabled,true);await rtGrant.onclick();assert.equal(rtRequests.length,rtBefore+1);
rtRows=[{user_id:rtTarget,role:'candidate'},{user_id:rtTarget,role:'employer'}];await rtHandlers.adminRoleTargetLoad();const rtUncertain=rtNodes.adminRoleTargetRecords.children.find(x=>x.textContent==='Revoke Employer');rtNodes.adminRoleTargetRecords.children.find(x=>x.tag==='textarea').value='Fixture';rtFail=true;await rtUncertain.onclick();const rtAfter=rtRequests.length;await rtUncertain.onclick();assert.equal(rtRequests.length,rtAfter);assert.equal(rtUncertain.disabled,true);rtFail=false;
rtRows=[{user_id:rtTarget,role:'admin'}];await rtHandlers.adminRoleTargetLoad();assert.ok(!rtNodes.adminRoleTargetRecords.children.some(x=>x.tag==='button'));
rtRows=[{user_id:rtTarget,role:'candidate'}];await rtHandlers.adminRoleTargetLoad();const rtStale=rtNodes.adminRoleTargetRecords.children.find(x=>x.textContent==='Grant Employer');rtNodes.adminRoleTargetRecords.children.find(x=>x.tag==='textarea').value='Synthetic stale reason';rtNodes.adminRoleTarget.value=sharedId(5003);rtTargetInput();assert.equal(rtNodes.adminRoleTargetRecords.children.length,0);const rtStaleCount=rtRequests.length;await rtStale.onclick();assert.equal(rtRequests.length,rtStaleCount);rtNodes.adminRoleTarget.value=rtTarget;rtTargetInput();await rtStale.onclick();assert.equal(rtRequests.length,rtStaleCount);
rtEvents=[{id:rtEvent,target_user_id:rtTarget,actor_id:rtActor,role:'employer',action:'granted',reason:'Approved role request',created_at:'2026-12-02T00:00:00Z'}];await rtHandlers.adminRoleEventsRefresh();assert.equal(rtNodes.adminRoleEvents.children.length,1);
rtAllowed=false;await assert.rejects(rtHandlers.adminRoleTargetLoad(),/Administrator required/);await assert.rejects(rtHandlers.adminRoleEventsRefresh(),/Administrator required/);
console.log('PASS audited role controls, expected state, protected roles, required reasons and retry locks');

const companyHistoryStart=source.indexOf(' let adminCompanyHistoryRevision=0;'),companyHistoryEnd=source.indexOf(' let candidateDashboardRevision=0;',companyHistoryStart);
assert.ok(companyHistoryStart>=0&&companyHistoryEnd>companyHistoryStart);
const chNodes={adminCompanyHistoryStatus:{value:'approved'},adminCompanyHistoryRecords:stageNode('div')},chHandlers={},chPaths=[];
let chAllowed=true,chRows=[];
const chRow={id:sharedId(3000),company_id:adminCompany,status:'approved',reviewed_by:adminId,reviewed_at:'2026-12-02T04:00:00Z',notes:'Verified'};
const chCtx={locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&chAllowed,el:id=>chNodes[id],document:{createElement:tag=>({...stageNode(tag),style:{}})},handle:(id,fn)=>chHandlers[id]=fn,status:()=>{},api:async path=>{chPaths.push(path);return chRows;}};
runInNewContext(source.slice(companyHistoryStart,companyHistoryEnd),chCtx);
chRows=Array.from({length:26},(_,i)=>({...chRow,id:sharedId(3100+i)}));await chHandlers.adminCompanyHistoryRefresh();
assert.equal(chNodes.adminCompanyHistoryRecords.children.length,26);assert.match(chPaths.at(-1),/status=eq.approved/);assert.ok(!chPaths.at(-1).includes('document_path'));
const chNext=chNodes.adminCompanyHistoryRecords.children.at(-1).children.find(x=>x.textContent==='Next page');
chRows=[{...chRow,id:sharedId(3200)}];await chNext.onclick();assert.ok(decodeURIComponent(chPaths.at(-1)).includes('id.lt.'+sharedId(3124)));
chRows=[{...chRow,status:'rejected'}];await assert.rejects(chHandlers.adminCompanyHistoryRefresh(),/Invalid company history response/);
chNodes.adminCompanyHistoryStatus.value='invalid';const chCount=chPaths.length;await assert.rejects(chHandlers.adminCompanyHistoryRefresh(),/Invalid company review filter/);assert.equal(chPaths.length,chCount);
chAllowed=false;await assert.rejects(chHandlers.adminCompanyHistoryRefresh(),/Administrator required/);
console.log('PASS company review history filtering, bounded pagination and role restrictions');

const healthStart=source.indexOf(' let vacancyHealthRevision=0;'),healthEnd=source.indexOf(' let adminAuditRevision=0;',healthStart);
assert.ok(healthStart>=0&&healthEnd>healthStart);
const healthNodes={adminVacancyHealthMetrics:stageNode('div'),adminVacancyHealthStatus:stageNode('p')};
let healthHandler,healthAllowed=true,healthResponse={as_of:'2026-12-02T08:15:00Z',total:6,current_public:1,due_expiration:1,invalid_company:1,pending:1,expired:1,closed:1,expired_last_24h:1};
const healthCtx={account:{user:{id:'admin'}},currentUser:{id:'admin'},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&healthAllowed,handle:(id,fn)=>healthHandler=fn,el:id=>healthNodes[id],tr:x=>x,locale:'en',document:{createElement:stageNode},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/admin_vacancy_health');assert.equal(method,'POST');return healthResponse;}};
runInNewContext(source.slice(healthStart,healthEnd),healthCtx);
await healthHandler();assert.equal(healthNodes.adminVacancyHealthMetrics.children.length,8);assert.match(healthNodes.adminVacancyHealthStatus.textContent,/Review outstanding publication conditions/);
healthResponse={...healthResponse,due_expiration:-1};await healthHandler();assert.equal(healthNodes.adminVacancyHealthMetrics.children.length,0);assert.match(healthNodes.adminVacancyHealthStatus.textContent,/Vacancy health unavailable/);
healthAllowed=false;await assert.rejects(healthHandler(),/Administrator required/);
healthAllowed=true;let finishHealth;healthCtx.api=()=>new Promise(resolve=>finishHealth=resolve);
const pendingHealth=healthHandler();healthCtx.sessionGeneration++;finishHealth({...healthResponse,due_expiration:1});await pendingHealth;assert.equal(healthNodes.adminVacancyHealthMetrics.children.length,0);
console.log('PASS administrator vacancy health metrics, invalid response handling and stale account guards');

// CAN-R07-A exact source regression: private device alert CRUD and lifecycle.
{
 const begin=source.indexOf('const alertFields='),end=source.indexOf("document.querySelectorAll('.candidate-shortcuts",begin);
 assert.ok(begin>=0&&end>begin);
 const ownerA='11111111-1111-4111-8111-111111111111',ownerB='22222222-2222-4222-8222-222222222222';
 const keyA='pkaajobs_job_alerts:v2:'+ownerA,keyB='pkaajobs_job_alerts:v2:'+ownerB,legacy='pkaaJobsSavedAlertsV1';
 const storage=new Map([[legacy,'[{"keyword":"old unowned secret"}]']]),reads=[],writes=[],events={},nodes={};
 function node(tag='div'){
   return {tag,children:[],options:[],value:'',dataset:{},hidden:false,disabled:false,open:false,textContent:'',
     append(...args){this.children.push(...args);},replaceChildren(...args){this.children=args;this.textContent='';},
     contains(target){return this===target||this.children.some(x=>x.contains?.(target));},
     add(option){option.remove=()=>{this.options=this.options.filter(x=>x!==option);};this.options.push(option);},
     focus(){},addEventListener(name,fn){this[name]=fn;},close(){this.open=false;this.closeEvent?.();}
   };
 }
 const get=id=>nodes[id]??=node();const fields=['Keyword','Industry','Location','Experience','Frequency'];
 for(const f of fields)get('pjAlert'+f);
 get('pjAlertForm').reset=()=>{for(const f of fields)get('pjAlert'+f).value=f==='Frequency'?'instant':'';};
 get('pkaiJobAlerts').addEventListener=(name,fn)=>{if(name==='close')get('pkaiJobAlerts').closeEvent=fn;};
 let candidate=true,consent=true,sequence=0;
 const ctx={$:get,currentUser:{id:ownerA},canApplyAsCandidate:()=>candidate,
   active:()=>[{title:'Site Engineer',company:'Example',location:'Phnom Penh',industry:'Engineering',experience:'Entry level'},{title:'Accountant',company:'Example',location:'Kandal'}],
   title:j=>j.title,place:j=>j.location,industryLabel:x=>x,legacyAlertStore:legacy,
   localStorage:{getItem(k){reads.push(k);return storage.get(k)??null;},setItem(k,v){writes.push(k);storage.set(k,v);},removeItem(k){storage.delete(k);}},
   crypto:{randomUUID:()=>('00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0'))},
   document:{createElement:node},Option:function(text,value){this.text=text;this.value=value;this.dataset={};},
   confirm:()=>consent,window:{addEventListener:(name,fn)=>{events[name]=fn;}}};
 runInNewContext(source.slice(begin,end),ctx);
 const open=()=>{get('pkaiJobAlerts').open=true;ctx.openAlertWorkspace();};
 const save=()=>ctx.saveAlertForm({preventDefault(){}});
 const rows=key=>JSON.parse(storage.get(key)||'[]');
 const allButtons=n=>[...(n.tag==='button'?[n]:[]),...n.children.flatMap(allButtons)];
 const click=(label)=>allButtons(get('pjAlertList')).find(b=>b.textContent===label).onclick();
 open();get('pjAlertKeyword').value='Site Engineer';get('pjAlertIndustry').value='Engineering';assert.equal(save(),true);
 assert.equal(rows(keyA).length,1);assert.equal(rows(keyA)[0].keyword,'Site Engineer');assert.equal(rows(keyA)[0].frequency,'instant');
 assert.equal(ctx.matches(rows(keyA)[0]).length,1);assert.ok(!reads.includes(legacy));assert.deepEqual(writes,[keyA]);
 get('pjAlertKeyword').value='Site Engineer';get('pjAlertIndustry').value='Engineering';assert.equal(save(),false);assert.equal(rows(keyA).length,1);
 click('Edit');assert.equal(get('pjAlertKeyword').value,'Site Engineer');assert.equal(get('pjAlertIndustry').options.length,1);
 get('pjAlertKeyword').value='Senior Engineer';get('pjAlertFrequency').value='weekly';assert.equal(save(),true);
 assert.equal(rows(keyA).length,1);assert.equal(rows(keyA)[0].keyword,'Senior Engineer');assert.equal(get('pjAlertIndustry').options.length,0);
 click('Pause');assert.equal(rows(keyA)[0].paused,true);click('Resume');assert.equal(rows(keyA)[0].paused,false);
 consent=false;click('Delete');assert.equal(rows(keyA).length,1);consent=true;
 const stale=allButtons(get('pjAlertList')).find(b=>b.textContent==='Delete');
 click('Edit');ctx.currentUser={id:ownerB};events['pkaa-business-auth-change']();
 assert.equal(get('pjAlertList').children.length,0);assert.equal(get('pjAlertKeyword').value,'');assert.equal(get('pjAlertIndustry').options.length,0);
 open();assert.equal(rows(keyB).length,0);stale.onclick();assert.equal(rows(keyA).length,1);assert.equal(rows(keyB).length,0);
 get('pjAlertKeyword').value='Accountant';assert.equal(save(),true);assert.equal(rows(keyB).length,1);
 candidate=false;events['pkaa-business-auth-change']();assert.equal(get('pkaiJobAlerts').open,false);assert.equal(save(),false);
 open();assert.equal(get('pjAlertSave').disabled,true);assert.equal(save(),false);candidate=true;
 ctx.currentUser={id:ownerA};open();click('Delete');assert.equal(rows(keyA).length,0);assert.equal(rows(keyB).length,1);
 storage.set(keyA,'{malformed');open();get('pjAlertKeyword').value='Valid';assert.equal(save(),false);assert.equal(storage.get(keyA),'{malformed');
 storage.set(keyA,JSON.stringify([{...rows(keyB)[0],extra:'unapproved'}]));assert.throws(()=>ctx.readAlertRows(ctx.localStorage,keyA));
 storage.set(keyA,JSON.stringify(Array.from({length:31},()=>rows(keyB)[0])));assert.throws(()=>ctx.readAlertRows(ctx.localStorage,keyA));
 events['pkaa-business-reset']();assert.equal(get('pjAlertList').children.length,0);
 assert.ok(storage.has(legacy));assert.ok(!reads.includes(legacy));assert.ok(writes.every(k=>[keyA,keyB].includes(k)));
 console.log('PASS candidate device alerts owner isolation, bounded validation, edit, duplicate rejection, pause/resume, delete, stale action and reset');
}

const engagementStart=source.indexOf('function safeEngagementPhone('),engagementEnd=source.indexOf("fill();document.addEventListener('DOMContentLoaded',fill);",engagementStart);
assert.ok(engagementStart>=0&&engagementEnd>engagementStart);
const engagementNodes={},engagementListeners={},engagementCopied=[],engagementRemoved=[];
function newEngagementNode(){return {value:'',textContent:'',children:[],style:{},isConnected:true,addEventListener(event,fn){this[event]=fn;},setAttribute(){},append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){for(const node of this.children)node.isConnected=false;this.children=nodes;this.textContent='';}};}
const engagementNode=id=>engagementNodes[id]??=newEngagementNode();
const engagementJobs=[{id:1,title:'Sample engineer',company:'Example company',phone:'+855 (12) 345 678',telegram:'@Example_HR'}];
let engagementConsent=false;
const engagementCtx={$:engagementNode,active:()=>engagementJobs,title:j=>j.title,applyFormRevision:1,document:{createElement:()=>newEngagementNode()},navigator:{clipboard:{writeText:async text=>{engagementCopied.push(text);}}},localStorage:{removeItem:key=>engagementRemoved.push(key),setItem(){throw Error('Unexpected private draft persistence');}},quickStore:'pkaaJobsQuickApplicationsV1',confirm:()=>engagementConsent};
runInNewContext(source.slice(engagementStart,engagementEnd),engagementCtx);
assert.equal(engagementCtx.safeEngagementPhone('+855 (12) 345 678'),'+85512345678');
assert.equal(engagementCtx.safeEngagementTelegram('@Example_HR'),'Example_HR');
for(const invalid of ['javascript:alert(1)','https://example.org','+855+12345678','123','1234567890123456',null,123])assert.equal(engagementCtx.safeEngagementPhone(invalid),'');
for(const invalid of ['https://t.me/Example_HR','@valid/other','@valid?x=1','@abc','123456',null,123])assert.equal(engagementCtx.safeEngagementTelegram(invalid),'');
for(const invalid of ['','0','1e0','01',' 1','9007199254740992',1])assert.equal(engagementCtx.engagementJob(invalid),null);
assert.equal(engagementCtx.engagementJob('1'),engagementJobs[0]);
engagementJobs.push({...engagementJobs[0]});assert.equal(engagementCtx.engagementJob('1'),null);engagementJobs.pop();
assert.equal(engagementCtx.quickDraftInput('x'.repeat(121),'Contact',''),null);
assert.equal(engagementCtx.quickDraftInput('Name','Contact','x'.repeat(2001)),null);
assert.equal(engagementCtx.quickDraftInput('Name\nOther','Contact',''),null);
engagementNode('pkaiContactJob').value='1';engagementNode('pkaiShowContact').click();
assert.deepEqual(engagementNode('pkaiContactOutput').children.slice(1).map(node=>node.href),['tel:+85512345678','https://t.me/Example_HR']);
engagementNode('pkaiQuickJob').value='1';engagementNode('pkaiQuickName').value='Synthetic Candidate';engagementNode('pkaiQuickContact').value='Private contact';engagementNode('pkaiQuickIntro').value='Synthetic introduction';
engagementNode('pkaiQuickSubmit').click();
const quickPreview=engagementNode('pkaiQuickOutput'),quickCopy=quickPreview.children[2];
await quickCopy.onclick();assert.equal(engagementCopied.length,1);assert.match(engagementCopied[0],/Private contact/);
engagementCtx.applyFormRevision++;await quickCopy.onclick();assert.equal(engagementCopied.length,1);
engagementNode('pkaiQuickSubmit').click();const freshCopy=quickPreview.children[2];
engagementNode('pkaiQuickContact').value='Changed contact';await freshCopy.onclick();assert.equal(engagementCopied.length,1);
engagementNode('pkaiQuickContact').input();assert.equal(quickPreview.children.length,0);
engagementNode('pkaiClearLegacyQuick').click();assert.equal(engagementRemoved.length,0);
engagementConsent=true;engagementNode('pkaiClearLegacyQuick').click();assert.deepEqual(engagementRemoved,['pkaaJobsQuickApplicationsV1']);
engagementNode('pkaiEngagement').close();assert.equal(engagementNode('pkaiQuickName').value,'');assert.equal(engagementNode('pkaiQuickContact').value,'');assert.equal(engagementNode('pkaiQuickIntro').value,'');
console.log('PASS validated employer contact links, nonpersistent quick drafts, stale clipboard guards and explicit cleanup');

const publishedQuickStart=source.indexOf(' getPublishedQuickOptions=()=>{'),publishedQuickEnd=source.indexOf(' let adminMessageReportRevision=0;',publishedQuickStart);
assert.ok(publishedQuickStart>=0&&publishedQuickEnd>publishedQuickStart);
const quickCloudId=sharedId(7001),quickOtherId=sharedId(7002);
const quickCloudJob={cloudId:quickCloudId,title:'Published engineer',company:'Verified company',location:'Phnom Penh',approved:true,status:'approved',expires_at:null};
let quickAllowed=true,quickActive=true,quickOpened=0,quickChecked=0,quickChosen='';
const quickBridgeFields={pkaiEngagement:{open:true,close(){this.open=false;}},pkaiTools:{open:false,showModal(){this.open=true;quickOpened++;}},smartJob:{focus(){}}};
const quickBridgeCtx={getPublishedQuickOptions:null,openPublishedQuickApply:null,catalog:[quickCloudJob,{...quickCloudJob,cloudId:quickOtherId,status:'pending'},{...quickCloudJob,cloudId:sharedId(7003),expires_at:'2099-02-29T00:00:00Z'},{...quickCloudJob,cloudId:'invalid'},{title:'Local sample'}],currentVacancyExpiry:sharedLoadCtx.currentVacancyExpiry,canApplyAsCandidate:()=>quickAllowed,tr:x=>x,el:id=>quickBridgeFields[id],choose:id=>{quickChosen=id;},openCareerMatch:async(job,button,status,active)=>{quickChecked++;assert.equal(job.id,quickCloudId);return active();}};
runInNewContext(source.slice(publishedQuickStart,publishedQuickEnd),quickBridgeCtx);
assert.deepEqual(Array.from(quickBridgeCtx.getPublishedQuickOptions().items,j=>j.id),[quickCloudId]);
quickBridgeCtx.catalog.push({...quickCloudJob});assert.equal(quickBridgeCtx.getPublishedQuickOptions().items.length,0);quickBridgeCtx.catalog.pop();
const quickBridgeButton={disabled:false},quickBridgeStatus={textContent:''};
quickAllowed=false;assert.equal(await quickBridgeCtx.openPublishedQuickApply(quickCloudId,quickBridgeButton,quickBridgeStatus,()=>quickActive),false);assert.equal(quickChecked,0);
quickAllowed=true;assert.equal(await quickBridgeCtx.openPublishedQuickApply(quickOtherId,quickBridgeButton,quickBridgeStatus,()=>quickActive),false);assert.equal(quickChecked,0);
quickActive=false;assert.equal(await quickBridgeCtx.openPublishedQuickApply(quickCloudId,quickBridgeButton,quickBridgeStatus,()=>quickActive),false);assert.equal(quickChecked,0);
quickActive=true;
quickBridgeCtx.openCareerMatch=async()=>{quickChecked++;quickActive=false;return true;};
assert.equal(await quickBridgeCtx.openPublishedQuickApply(quickCloudId,quickBridgeButton,quickBridgeStatus,()=>quickActive),false);assert.equal(quickOpened,0);
quickActive=true;quickBridgeCtx.openCareerMatch=async()=>{quickChecked++;return true;};
assert.equal(await quickBridgeCtx.openPublishedQuickApply(quickCloudId,quickBridgeButton,quickBridgeStatus,()=>quickActive),true);
assert.equal(quickOpened,1);assert.equal(quickChosen,'smartCV');assert.equal(quickBridgeFields.pkaiEngagement.open,false);
console.log('PASS published Quick Apply eligibility, verified candidate gate, stale panel protection and secure assistant handoff');

const notificationStart=source.indexOf(' let candidateNotificationRevision=0;'),notificationEnd=source.indexOf(' let notificationPreferenceRevision=0,',notificationStart);
assert.ok(notificationStart>=0&&notificationEnd>notificationStart);
const notificationOwner=sharedId(7300),notificationId=sharedId(7301);
const noticeRow={id:notificationId,user_id:notificationOwner,title:'Application update',message:'<script>synthetic fixture</script>',type:'application',read_at:null,created_at:'2026-12-02T08:00:00.123456Z'};
const notificationFields={candidateNotificationRecords:stageNode('div'),candidateNotificationStatus:stageNode('p')};
let notificationAllowed=true,notificationRows=[noticeRow],notificationPatch=[{...noticeRow,read_at:'2026-12-02T08:10:00Z'}],notificationHandler;
const notificationCalls=[];
const notificationCtx={URLSearchParams,account:{user:{id:notificationOwner}},currentUser:{id:notificationOwner},sessionGeneration:1,canApplyAsCandidate:()=>notificationAllowed,el:id=>notificationFields[id],document:{createElement:tag=>({...stageNode(tag),style:{}})},tr:x=>x,locale:'en',vacancyPublicationKey:sharedLoadCtx.vacancyPublicationKey,vacancyAfter:sharedLoadCtx.vacancyAfter,handle:(id,fn)=>{assert.equal(id,'candidateNotificationRefresh');notificationHandler=fn;},api:async(path,method,body,prefer)=>{notificationCalls.push({path,method,body,prefer});if(method==='PATCH'){notificationRows=notificationPatch;return notificationPatch;}return notificationRows;}};
runInNewContext(source.slice(notificationStart,notificationEnd),notificationCtx);
assert.equal(await notificationHandler(),true);
assert.equal(notificationFields.candidateNotificationRecords.children.length,1);
assert.match(notificationFields.candidateNotificationStatus.textContent,/Unread in displayed notifications: 1 \/ 1/);
assert.equal(notificationFields.candidateNotificationRecords.children[0].children[1].textContent,noticeRow.message);
assert.equal(new URLSearchParams(notificationCalls[0].path.split('?')[1]).get('user_id'),'eq.'+notificationOwner);
const notificationReadButton=notificationFields.candidateNotificationRecords.children[0].children[3];
await notificationReadButton.onclick();
const patchCall=notificationCalls.find(call=>call.method==='PATCH');
assert.ok(patchCall);assert.deepEqual(Object.keys(patchCall.body),['read_at']);assert.equal(patchCall.prefer,'return=representation');
const patchQuery=new URLSearchParams(patchCall.path.split('?')[1]);assert.equal(patchQuery.get('user_id'),'eq.'+notificationOwner);assert.equal(patchQuery.get('id'),'eq.'+notificationId);assert.equal(patchQuery.get('read_at'),'is.null');
assert.equal(notificationFields.candidateNotificationRecords.children[0].children.length,3);
assert.match(notificationFields.candidateNotificationStatus.textContent,/Unread in displayed notifications: 0 \/ 1/);
notificationAllowed=false;const noticeCount=notificationCalls.length;assert.equal(await notificationHandler(),false);assert.equal(notificationCalls.length,noticeCount);notificationAllowed=true;
for(const bad of [[{...noticeRow,user_id:sharedId(7302)}],[noticeRow,noticeRow],[{...noticeRow,created_at:'2026-02-30T00:00:00Z'}],[{...noticeRow,read_at:'invalid'}],[{...noticeRow,message:null}]]){
 notificationRows=bad;assert.equal(await notificationHandler(),false);assert.equal(notificationFields.candidateNotificationRecords.children.length,1);assert.equal(notificationFields.candidateNotificationRecords.children[0].textContent,'Retry');
}
const notificationRetry=notificationFields.candidateNotificationRecords.children[0];
notificationRows=[noticeRow];await notificationRetry.onclick();
assert.equal(notificationFields.candidateNotificationRecords.children[0].children[0].textContent,noticeRow.title);
const notificationRetryCalls=notificationCalls.length;await notificationRetry.onclick();assert.equal(notificationCalls.length,notificationRetryCalls);
notificationRows=null;await notificationHandler();
const revokedNotificationRetry=notificationFields.candidateNotificationRecords.children[0];
const revokedNotificationCalls=notificationCalls.length;notificationCtx.sessionGeneration++;await revokedNotificationRetry.onclick();assert.equal(notificationCalls.length,revokedNotificationCalls);
notificationRows=Array.from({length:51},(_,i)=>({...noticeRow,id:sharedId(7400+i)}));
assert.equal(await notificationHandler(),true);assert.equal(notificationFields.candidateNotificationRecords.children.length,50);assert.match(notificationFields.candidateNotificationStatus.textContent,/latest 50/);
assert.match(notificationFields.candidateNotificationStatus.textContent,/50 \/ 50/);
let finishNotification;notificationCtx.api=()=>new Promise(resolve=>finishNotification=resolve);
const pendingNotification=notificationHandler();notificationCtx.sessionGeneration++;finishNotification([noticeRow]);assert.equal(await pendingNotification,false);assert.equal(notificationFields.candidateNotificationRecords.children.length,0);
console.log('PASS private candidate notifications, owner-scoped read confirmation, malformed response and stale session protection');
notificationCtx.api=async(path,method)=>method==='PATCH'?[]:[noticeRow];
assert.equal(await notificationHandler(),true);
const failedRead=notificationFields.candidateNotificationRecords.children[0].children[3];
await failedRead.onclick();assert.equal(failedRead.disabled,false);assert.match(notificationFields.candidateNotificationStatus.textContent,/Read status not confirmed/);
notificationCtx.api=async(path,method)=>method==='PATCH'?notificationPatch:notificationPatch;
await failedRead.onclick();assert.match(notificationFields.candidateNotificationStatus.textContent,/0 \/ 1/);
notificationCtx.api=async()=>[noticeRow];await notificationHandler();
notificationAllowed=false;assert.equal(await notificationHandler(),false);assert.equal(notificationFields.candidateNotificationRecords.children.length,0);assert.equal(notificationFields.candidateNotificationStatus.textContent,'');
notificationAllowed=true;let finishRevokedNotice;
notificationCtx.api=()=>new Promise(resolve=>{finishRevokedNotice=resolve;});
const revokedNoticePending=notificationHandler();notificationAllowed=false;finishRevokedNotice([noticeRow]);assert.equal(await revokedNoticePending,false);assert.equal(notificationFields.candidateNotificationStatus.textContent,'');
notificationAllowed=true;
console.log('PASS candidate notification read retry and revoked access cleanup');


const notificationPrefsStart=source.indexOf(' let notificationPreferenceRevision=0,'),notificationPrefsEnd=source.indexOf(' let employerDashboardRevision=0;',notificationPrefsStart);
assert.ok(notificationPrefsStart>=0&&notificationPrefsEnd>notificationPrefsStart);
const notificationPrefsOwner=sharedId(7701),notificationPrefsRow={user_id:notificationPrefsOwner,email_enabled:true,push_enabled:false,in_app_enabled:true};
const notificationPrefsNodes=Object.fromEntries(['candidateNotificationPreferences','candidateNotificationPreferenceStatus','candidateNotifyEmail','candidateNotifyPush','candidateNotifyInApp'].map(id=>[id,{disabled:true,checked:false,textContent:''}]));
const notificationPrefsCalls=[],notificationPrefsHandlers={};let notificationPrefsAllowed=true,notificationPrefsResponse=[notificationPrefsRow];
const notificationPrefsCtx={URLSearchParams,account:{user:{id:notificationPrefsOwner}},currentUser:{id:notificationPrefsOwner},sessionGeneration:1,canApplyAsCandidate:()=>notificationPrefsAllowed,el:id=>notificationPrefsNodes[id],tr:x=>x,handle:(id,fn)=>notificationPrefsHandlers[id]=fn,api:async(path,method,body,prefer)=>{notificationPrefsCalls.push({path,method,body,prefer});return notificationPrefsResponse;}};
runInNewContext(source.slice(notificationPrefsStart,notificationPrefsEnd),notificationPrefsCtx);
assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsSave(),false);assert.equal(notificationPrefsCalls.length,0);
assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsLoad(),true);assert.equal(notificationPrefsNodes.candidateNotificationPreferences.disabled,false);assert.equal(notificationPrefsNodes.candidateNotifyEmail.checked,true);assert.equal(notificationPrefsNodes.candidateNotifyPush.checked,false);
notificationPrefsNodes.candidateNotifyEmail.checked=false;notificationPrefsNodes.candidateNotifyPush.checked=true;
notificationPrefsResponse=[{...notificationPrefsRow,email_enabled:false,push_enabled:true}];
assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsSave(),true);
const prefsPatch=notificationPrefsCalls.at(-1),prefsParams=new URLSearchParams(prefsPatch.path.split('?')[1]);
assert.equal(prefsPatch.method,'PATCH');assert.equal(prefsPatch.prefer,'return=representation');assert.equal(prefsParams.get('user_id'),'eq.'+notificationPrefsOwner);assert.equal(prefsParams.get('email_enabled'),'eq.true');assert.equal(prefsParams.get('push_enabled'),'eq.false');assert.deepEqual(JSON.parse(JSON.stringify(prefsPatch.body)),{email_enabled:false,push_enabled:true,in_app_enabled:true});
notificationPrefsResponse=[];assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsSave(),false);assert.equal(notificationPrefsNodes.candidateNotificationPreferences.disabled,true);
for(const invalid of [[{...notificationPrefsRow,user_id:sharedId(7702)}],[{...notificationPrefsRow,email_enabled:'true'}],[notificationPrefsRow,notificationPrefsRow]]){notificationPrefsResponse=invalid;assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsLoad(),false);}
notificationPrefsAllowed=false;const prefsCallsBefore=notificationPrefsCalls.length;assert.equal(await notificationPrefsHandlers.candidateNotificationPrefsLoad(),false);assert.equal(notificationPrefsCalls.length,prefsCallsBefore);
notificationPrefsAllowed=true;let finishNotificationPrefs;notificationPrefsCtx.api=()=>new Promise(resolve=>finishNotificationPrefs=resolve);
const pendingPrefs=notificationPrefsHandlers.candidateNotificationPrefsLoad();notificationPrefsCtx.sessionGeneration++;finishNotificationPrefs([notificationPrefsRow]);assert.equal(await pendingPrefs,false);assert.equal(notificationPrefsNodes.candidateNotificationPreferences.disabled,true);
console.log('PASS private notification preferences, owner-scoped compare-and-set, malformed response and stale session protection');

const notificationCleanupStart=source.indexOf(' let notificationCleanupOwner=null,');
const notificationCleanupEnd=source.indexOf(" document.querySelector('a[href=\"#pkaiTools\"]')",notificationCleanupStart);
assert.ok(notificationCleanupStart>=0&&notificationCleanupEnd>notificationCleanupStart);
const notificationCleanupNodes=Object.fromEntries(['candidateNotificationRecords','candidateNotificationStatus','candidateNotificationPreferenceStatus','candidateNotificationPreferences','candidateNotifyEmail','candidateNotifyPush','candidateNotifyInApp'].map(id=>[id,{...stageNode(id),checked:false}]));
const notificationCleanupEvents={},notificationCleanupHandlers={};
let notificationCleanupAllowed=true,notificationCleanupApi=async path=>path.includes('/notification_preferences?')?[notificationPrefsRow]:[{...noticeRow,user_id:notificationPrefsOwner}];
const notificationCleanupCtx={URLSearchParams,account:{user:{id:notificationPrefsOwner}},currentUser:{id:notificationPrefsOwner},sessionGeneration:1,canApplyAsCandidate:()=>notificationCleanupAllowed,el:id=>notificationCleanupNodes[id],document:{createElement:tag=>({...stageNode(tag),style:{}})},tr:x=>x,locale:'en',vacancyPublicationKey:sharedLoadCtx.vacancyPublicationKey,vacancyAfter:sharedLoadCtx.vacancyAfter,handle:(id,fn)=>notificationCleanupHandlers[id]=fn,window:{addEventListener:(id,fn)=>{(notificationCleanupEvents[id]??=[]).push(fn);}},api:(...args)=>notificationCleanupApi(...args)};
runInNewContext(source.slice(notificationStart,notificationPrefsEnd)+'\n'+source.slice(previewActionStart,previewActionEnd)+'\n'+trackerOrderSource+'\n'+source.slice(trackerStart,trackerEnd)+'\n'+source.slice(notificationCleanupStart,notificationCleanupEnd),notificationCleanupCtx);
assert.equal(notificationCleanupEvents['pkaa-business-reset'].length,3);
assert.equal(notificationCleanupEvents['pkaa-business-auth-change'].length,3);
notificationCleanupEvents['pkaa-business-auth-change'].forEach(fn=>fn());
assert.equal(await notificationCleanupHandlers.candidateNotificationRefresh(),true);
assert.equal(await notificationCleanupHandlers.candidateNotificationPrefsLoad(),true);
notificationCleanupEvents['pkaa-business-auth-change'].forEach(fn=>fn());
assert.equal(notificationCleanupNodes.candidateNotificationRecords.children.length,1);
assert.equal(notificationCleanupNodes.candidateNotifyEmail.checked,true);
const cleanupReadButton=notificationCleanupNodes.candidateNotificationRecords.children[0].children[3];
notificationCleanupEvents['pkaa-business-reset'].forEach(fn=>fn());
assert.equal(notificationCleanupNodes.candidateNotificationRecords.children.length,0);
assert.equal(notificationCleanupNodes.candidateNotificationStatus.textContent,'');
assert.equal(notificationCleanupNodes.candidateNotificationPreferenceStatus.textContent,'');
assert.equal(notificationCleanupNodes.candidateNotificationPreferences.disabled,true);
assert.equal(notificationCleanupNodes.candidateNotifyEmail.checked,false);
let cleanupApiCalls=0;
notificationCleanupApi=async()=>{cleanupApiCalls++;return [];};
await cleanupReadButton.onclick();
assert.equal(await notificationCleanupHandlers.candidateNotificationPrefsSave(),false);
assert.equal(cleanupApiCalls,0);
notificationCleanupEvents['pkaa-business-auth-change'].forEach(fn=>fn());
let finishCleanupInbox,finishCleanupPrefs;
notificationCleanupApi=path=>new Promise(resolve=>{if(path.includes('/notification_preferences?'))finishCleanupPrefs=resolve;else finishCleanupInbox=resolve;});
const cleanupInboxPending=notificationCleanupHandlers.candidateNotificationRefresh();
const cleanupPrefsPending=notificationCleanupHandlers.candidateNotificationPrefsLoad();
notificationCleanupEvents['pkaa-business-reset'].forEach(fn=>fn());
finishCleanupInbox([{...noticeRow,user_id:notificationPrefsOwner}]);finishCleanupPrefs([notificationPrefsRow]);
assert.equal(await cleanupInboxPending,false);assert.equal(await cleanupPrefsPending,false);
assert.equal(notificationCleanupNodes.candidateNotificationRecords.children.length,0);
assert.equal(notificationCleanupNodes.candidateNotificationPreferences.disabled,true);
notificationCleanupEvents['pkaa-business-auth-change'].forEach(fn=>fn());
notificationCleanupApi=async()=>[{...noticeRow,user_id:notificationPrefsOwner}];
assert.equal(await notificationCleanupHandlers.candidateNotificationRefresh(),true);
notificationCleanupCtx.account={user:{id:notificationOwner}};notificationCleanupCtx.currentUser={id:notificationOwner};notificationCleanupCtx.sessionGeneration++;
notificationCleanupEvents['pkaa-business-auth-change'].forEach(fn=>fn());
assert.equal(notificationCleanupNodes.candidateNotificationRecords.children.length,0);
assert.equal(notificationCleanupNodes.candidateNotificationStatus.textContent,'');
console.log('PASS candidate notification explicit reset, stale completion and account transition isolation');

const conversationStart=source.indexOf(' const applicationMessagingReleased=false;'),conversationEnd=source.indexOf(' function displayApplication(',conversationStart);
assert.ok(conversationStart>=0&&conversationEnd>conversationStart);
const conversationCandidate=sharedId(7801),conversationEmployer=sharedId(7802),conversationApplication=sharedId(7803);
const conversationRow={id:conversationApplication,applicant_id:conversationCandidate,status:'submitted',jobs:{companies:{owner_id:conversationEmployer}}};
const conversationMessage={id:sharedId(7804),application_id:conversationApplication,sender_id:conversationEmployer,body:'<b>Private fixture</b>',created_at:'2026-12-02T08:00:00Z'};
let conversationAllowed=true,conversationRows=[conversationMessage],conversationCalls=[],conversationCurrent=true;
let conversationBlock=false,conversationReports=[],conversationConsent=true;
const conversationCtx={URLSearchParams,Option:function(text,value){this.text=text;this.value=value;},confirm:()=>conversationConsent,document:{createElement:tag=>({...stageNode(tag),style:{},value:'',open:false})},canApplyAsCandidate:()=>conversationAllowed,canPostAsEmployer:()=>true,tr:x=>x,locale:'en',vacancyPublicationKey:sharedLoadCtx.vacancyPublicationKey,vacancyAfter:sharedLoadCtx.vacancyAfter,api:async(path,method,body,prefer)=>{conversationCalls.push({path,method,body,prefer});if(path.includes('/application_message_blocks?')){const b={application_id:conversationApplication,blocker_id:conversationCandidate};if(method==='POST'){conversationBlock=true;return [b];}if(method==='DELETE'){conversationBlock=false;return [b];}return conversationBlock?[b]:[];}if(path.includes('/application_message_reports?')){conversationReports.push(body);return [{id:sharedId(7807),message_id:body.message_id,reporter_id:conversationCandidate,category:body.category,reason:body.reason,status:'pending'}];}if(method==='POST'){const sent={...conversationMessage,id:sharedId(7805),sender_id:conversationCandidate,body:body.body,created_at:'2026-12-02T08:01:00Z'};conversationRows=[sent,...conversationRows];return [sent];}return conversationRows;}};
runInNewContext(source.slice(conversationStart,conversationEnd),conversationCtx);
assert.equal(conversationCtx.applicationConversation(conversationRow,conversationCandidate,()=>true),null);
assert.equal(conversationCtx.applicationConversation(conversationRow,sharedId(7806),()=>true,true),null);
assert.equal(conversationCtx.applicationConversation({...conversationRow,status:'draft'},conversationCandidate,()=>true,true),null);
const thread=conversationCtx.applicationConversation(conversationRow,conversationCandidate,()=>conversationCurrent,true);
thread.open=true;const [,threadRefresh,threadRecords,threadInput,threadSend,threadNotice]=thread.children;
assert.equal(await threadRefresh.onclick(),true);assert.equal(threadRecords.children.length,1);assert.equal(threadRecords.children[0].children[1].textContent,conversationMessage.body);
const reportPanel=threadRecords.children[0].children[2];
reportPanel.open=true;const [,reportCategory,reportReason,reportSubmit,reportResult]=reportPanel.children;
reportCategory.value='spam';reportReason.value='Synthetic report';
conversationConsent=false;await reportSubmit.onclick();assert.equal(conversationReports.length,0);
conversationConsent=true;await reportSubmit.onclick();assert.equal(conversationReports.length,1);assert.equal(conversationReports[0].message_id,conversationMessage.id);assert.match(reportResult.textContent,/submitted privately/);
const pauseButton=thread.children[6];await pauseButton.onclick();assert.equal(conversationBlock,true);assert.equal(threadSend.disabled,true);assert.match(threadNotice.textContent,/paused/);
await pauseButton.onclick();assert.equal(conversationBlock,false);assert.equal(threadSend.disabled,false);
threadInput.value='Synthetic reply';await threadSend.onclick();assert.equal(threadInput.value,'');assert.equal(threadRecords.children.length,2);
const sendCall=conversationCalls.find(c=>c.method==='POST'&&c.path.includes('/application_messages?'));assert.equal(sendCall.body.application_id,conversationApplication);assert.equal(sendCall.body.body,'Synthetic reply');assert.deepEqual(Object.keys(sendCall.body),['application_id','body']);
conversationRow.status='withdrawn';assert.equal(await threadRefresh.onclick(),true);assert.equal(threadSend.disabled,true);
conversationRows=[{...conversationMessage,sender_id:sharedId(7806)}];assert.equal(await threadRefresh.onclick(),false);assert.equal(threadRecords.children.length,0);assert.match(threadNotice.textContent,/unavailable/);
conversationCurrent=false;const priorConversationCalls=conversationCalls.length;assert.equal(await threadRefresh.onclick(),false);assert.equal(conversationCalls.length,priorConversationCalls);
thread.open=false;threadInput.value='Private unsent text';thread.ontoggle();assert.equal(threadInput.value,'');assert.equal(threadRecords.children.length,0);

 // Closing and reopening during a request must never render stale messages or leave the thread stuck.
 conversationCurrent=true;conversationRow.status='submitted';conversationRows=[conversationMessage];
 const originalConversationApi=conversationCtx.api;
 let releaseOldThread,firstThreadRead=true;
 conversationCtx.api=async(path,method,body,prefer)=>{
   if(firstThreadRead&&path.includes('/application_messages?')&&!method){firstThreadRead=false;return new Promise(resolve=>releaseOldThread=resolve);}
   return originalConversationApi(path,method,body,prefer);
 };
 thread.open=true;const staleThreadLoad=threadRefresh.onclick();
 assert.equal(typeof releaseOldThread,'function');
 thread.open=false;thread.ontoggle();assert.equal(threadRecords.children.length,0);
 thread.open=true;thread.ontoggle();
 releaseOldThread([{...conversationMessage,body:'Stale private message'}]);
 await staleThreadLoad;
 assert.equal(threadRecords.children.length,1);
 assert.equal(threadRecords.children[0].children[1].textContent,conversationMessage.body);
 assert.equal(threadSend.disabled,false);assert.equal(threadRefresh.disabled,false);
 conversationCtx.api=originalConversationApi;
 let releaseSend;const beforeSendApi=conversationCtx.api;
 conversationCtx.api=async(path,method,body,prefer)=>{
   if(method==='POST'&&path.includes('/application_messages?'))return new Promise(resolve=>releaseSend=resolve);
   return beforeSendApi(path,method,body,prefer);
 };
 threadInput.value='Unconfirmed send';const pendingThreadSend=threadSend.onclick();
 assert.equal(typeof releaseSend,'function');assert.equal(pauseButton.disabled,true);
 thread.open=false;thread.ontoggle();thread.open=true;thread.ontoggle();
 releaseSend([{...conversationMessage,sender_id:conversationCandidate,body:'Unconfirmed send'}]);
 await pendingThreadSend;
 assert.equal(threadInput.value,'');assert.equal(threadRecords.children[0].children[1].textContent,conversationMessage.body);
 assert.equal(threadSend.disabled,false);
 conversationCtx.api=beforeSendApi;
 console.log('PASS conversation close/reopen request race and mutually exclusive send/pause controls');
console.log('PASS disabled-by-default conversation gate, participant isolation, private send confirmation and read-only terminal conversations');

const moderationStart=source.indexOf(' let adminMessageReportRevision=0;'),moderationEnd=source.indexOf(" el('adminMessageModeration').hidden=",moderationStart);
assert.ok(moderationStart>=0&&moderationEnd>moderationStart);
const moderationOwner=sharedId(7901),moderationReport={id:sharedId(7902),message_id:sharedId(7903),reporter_id:sharedId(7904),category:'spam',reason:'Synthetic report',status:'pending',created_at:'2026-12-02T08:00:00Z'};
let moderationLocale='en',moderationAllowed=true,moderationRows=[moderationReport],moderationCalls=[],moderationEvidence={report_id:moderationReport.id,message_id:moderationReport.message_id,sender_id:sharedId(7905),body:'<b>Evidence fixture</b>',created_at:'2026-12-02T07:00:00Z'};
const moderationNodes={adminMessageReportRecords:stageNode('div'),adminMessageReportStatus:stageNode('p')};
const moderationCtx={URLSearchParams,tr:(en,km,zh)=>moderationLocale==='km'?km:moderationLocale==='zh-Hans'?zh:en,Option:function(text,value){this.text=text;this.value=value;},applicationMessagingReleased:false,account:{user:{id:moderationOwner}},currentUser:{id:moderationOwner},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&moderationAllowed,el:id=>moderationNodes[id],document:{createElement:tag=>({...stageNode(tag),style:{},value:''})},confirm:()=>true,vacancyPublicationKey:sharedLoadCtx.vacancyPublicationKey,vacancyAfter:sharedLoadCtx.vacancyAfter,api:async(path,method,body)=>{moderationCalls.push({path,method,body});if(path.includes('/rpc/application_message_report_evidence'))return moderationEvidence;if(path.includes('/rpc/resolve_application_message_report')){moderationRows=[];return moderationReport.id;}return moderationRows;}};
runInNewContext(source.slice(moderationStart,moderationEnd),moderationCtx);
assert.equal(await moderationCtx.loadAdminMessageReports('pending'),false);assert.equal(moderationCalls.length,0);
moderationAllowed=false;assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),false);assert.equal(moderationCalls.length,0);moderationAllowed=true;
assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),true);
for(const [language,expected] of [['en','Spam · Pending'],['km','សារឥតបានការ · កំពុងរង់ចាំ'],['zh-Hans','垃圾信息 · 待处理']]){moderationLocale=language;assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),true);assert.equal(moderationNodes.adminMessageReportRecords.children[0].children[0].textContent,expected);}
moderationLocale='en';assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),true);
const modCard=moderationNodes.adminMessageReportRecords.children[0],[,,evidenceButton,evidenceText,decisionSelect,decisionReason,decisionSave]=modCard.children;
decisionSelect.value='resolved';decisionReason.value='Reviewed evidence';const beforeEvidenceDecision=moderationCalls.length;await decisionSave.onclick();assert.equal(moderationCalls.length,beforeEvidenceDecision);
await evidenceButton.onclick();assert.equal(evidenceText.textContent,moderationEvidence.body);await decisionSave.onclick();
assert.equal(moderationCalls.filter(c=>c.path.includes('/rpc/resolve_application_message_report')).length,1);assert.equal(moderationNodes.adminMessageReportStatus.textContent,'No matching reports.');
for(const [language,expected] of [['km','មិនមានរបាយការណ៍ដែលត្រូវគ្នាទេ។'],['zh-Hans','没有匹配的举报。']]){moderationLocale=language;assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),true);assert.equal(moderationNodes.adminMessageReportStatus.textContent,expected);}
moderationLocale='en';
moderationRows=[{...moderationReport,status:'resolved'}];assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),false);
moderationRows=[moderationReport,moderationReport];assert.equal(await moderationCtx.loadAdminMessageReports('pending',[null],true),false);
let finishModeration;moderationCtx.api=()=>new Promise(resolve=>finishModeration=resolve);
const pendingModeration=moderationCtx.loadAdminMessageReports('pending',[null],true);moderationCtx.sessionGeneration++;finishModeration([moderationReport]);assert.equal(await pendingModeration,false);assert.equal(moderationNodes.adminMessageReportRecords.children.length,0);
console.log('PASS gated administrator messaging queue, evidence requirement, moderation decision and stale session guards');


// Exercise the actual import parser/validator from the application, not a duplicate implementation.
{
 const begin=source.indexOf(' function vacancyKey(job)'),end=source.indexOf(' function review(label,items)',begin);
 assert.ok(begin>=0&&end>begin);
 const ctx={};runInNewContext(source.slice(begin,end),ctx);
 const plain=x=>JSON.parse(JSON.stringify(x));
 const csv='title,company,location,source,description\r\n"Site Engineer","Example, Ltd",ភ្នំពេញ,Company website,"Line 1\r\nLine ""2"""\r\n';
 const parsed=plain(ctx.validateVacancyImport(ctx.parseCsv(csv),'example.csv'));
 assert.equal(parsed[0].company,'Example, Ltd');assert.equal(parsed[0].location,'ភ្នំពេញ');assert.equal(parsed[0].description,'Line 1\r\nLine "2"');
 const minimal={title:' 工程师 ',company:'Example',location:'Phnom Penh',cloudId:'forged',approved:true};
 const valid=plain(ctx.validateVacancyImport([minimal],'jobs.json'));
 assert.equal(valid[0].title,'工程师');assert.equal(valid[0].source,'jobs.json');assert.equal('cloudId' in valid[0],false);assert.equal('approved' in valid[0],false);
 assert.equal(ctx.vacancyKey({title:' Site Engineer ',company:'EXAMPLE, Ltd',location:'Phnom Penh'}),ctx.vacancyKey({title:'site engineer',company:'example ltd',location:'phnom penh'}));
 for(const text of ['title,title,location\nA,B,C','title,company,location\nA,B','title,company,location\nA,B,C,D','title,company,location\nA,"B,C','title,company,location\nA,B"x",C','title,company,location\nA,"B"x,C','title,company,unknown\nA,B,C'])assert.throws(()=>ctx.parseCsv(text));
 for(const rows of [[],[null],[{...minimal,title:' '}],[{...minimal,skills:'x'.repeat(1001)}],[{...minimal,description:{x:1}}],[{...minimal,company:'X\u0000Y'}],Array.from({length:101},()=>minimal)])assert.throws(()=>ctx.validateVacancyImport(rows,'jobs.json'));
 assert.throws(()=>ctx.parseCsv('x'.repeat(1048577)));
 assert.throws(()=>ctx.parseCsv('title,company,location\n'+Array.from({length:101},()=> 'A,B,C').join('\n')));

 assert.notEqual(ctx.vacancyKey({...minimal,title:'C# Developer'}),ctx.vacancyKey({...minimal,title:'C Developer'}));
 assert.notEqual(ctx.vacancyKey({...minimal,title:'C++ Developer'}),ctx.vacancyKey({...minimal,title:'C# Developer'}));
 assert.equal(ctx.vacancyKey({...minimal,title:'Ｃ＃ Developer'}),ctx.vacancyKey({...minimal,title:'C# developer'}));
 for(const title of ['---','Engineer\u202E','Engineer\u2066','Engineer\u0085'])assert.throws(()=>ctx.validateVacancyImport([{...minimal,title}],'jobs.json'));
 const savedStart=source.indexOf(' function imported('),savedEnd=source.indexOf(' function loadCatalog()',savedStart);
 assert.ok(savedStart>=0&&savedEnd>savedStart);
 let stored='[]',notice={textContent:''};
 const savedCtx={storageKey:'fixture',localStorage:{getItem:()=>stored},el:()=>notice};
 runInNewContext(source.slice(begin,end)+source.slice(savedStart,savedEnd),savedCtx);
 stored=JSON.stringify([{...minimal,cloudId:'forged',approved:true}]);
 const recovered=plain(savedCtx.imported());
 assert.equal(recovered[0].title,'工程师');assert.equal(recovered[0].source,'Saved browser import');
 assert.equal('cloudId' in recovered[0],false);assert.equal('approved' in recovered[0],false);
 stored=JSON.stringify(Array.from({length:101},()=>minimal));assert.equal(savedCtx.imported(true).length,101);
 for(const bad of ['broken JSON','{}','[null]',JSON.stringify(Array.from({length:1001},()=>minimal))]){
   stored=bad;notice.textContent='';
   assert.equal(savedCtx.imported().length,0);assert.match(notice.textContent,/Shared and built-in vacancies remain available/);
   assert.throws(()=>savedCtx.imported(true),/not overwritten/);assert.equal(stored,bad);
 }
 assert.ok(source.includes('const combined=imported(true).concat(added);'));
 console.log('PASS persisted import trust boundary, corruption isolation, capacity and meaningful title punctuation');
 console.log('PASS bounded CSV/JSON vacancy import, multilingual fields, normalized deduplication and malformed batch rejection');
}


// The legacy shared import RPC is not accepted in the recovered Foundation.
{
 const begin=source.indexOf(' const sharedVacancyImportReleased='),end=source.indexOf('\n',source.indexOf(' function requireSharedVacancyImport(',begin));
 assert.ok(begin>=0&&end>begin);
 const ctx={};runInNewContext(source.slice(begin,end),ctx);
 assert.throws(()=>ctx.requireSharedVacancyImport(),/not released/);
 assert.throws(()=>ctx.requireSharedVacancyImport(false),/not released/);
 assert.throws(()=>ctx.requireSharedVacancyImport('true'),/not released/);
 assert.match(source, /<option\b(?=[^>]*\bvalue="cloud")(?=[^>]*\bdisabled(?:\s|>))[^>]*>Shared review queue \(release verification pending\)<\/option>/);
 const gate=source.indexOf('requireSharedVacancyImport();'),rpc=source.indexOf("api('/rest/v1/rpc/pk_import'",gate);
 assert.ok(gate>0&&rpc>gate&&rpc-gate<300);
 console.log('PASS unreleased shared vacancy import fails closed before remote request');
}


// Advertising draft acceptance: no network or payment side effects.
{
 const begin=source.indexOf('// Advert Form Submit'),end=source.indexOf('// Modal Overlay Click Handler',begin);
 assert.ok(begin>=0&&end>begin);
 const values={adCompany:'Fixture company',adEmail:'fixture@example.invalid',adType:'Homepage banner',adPackage:'Single placement',adPayment:'KHQR',adMessage:'Synthetic enquiry'};
 const nodes=Object.fromEntries(Object.entries(values).map(([id,value])=>[id,{value,tagName:['adType','adPackage','adPayment'].includes(id)?'SELECT':'INPUT',options:[{value}],validity:{valid:true}}]));
 const handlers={};let stored=null,confirmClear=true,resets=0,submissions=0,failWrite=false;
 nodes.advertForm={addEventListener:(event,fn)=>handlers[event]=fn,reset:()=>resets++};
 nodes.adClearDrafts={addEventListener:(event,fn)=>handlers[event]=fn};
 nodes.adEnquiryStatus={textContent:''};
 const ctx={$:id=>nodes[id],checkSubmission:()=>true,recordSubmission:()=>submissions++,confirm:()=>confirmClear,localStorage:{getItem:()=>stored,setItem:(key,value)=>{assert.equal(key,'pkaajobs_enquiries');if(failWrite)throw Error('quota');stored=value;},removeItem:key=>{assert.equal(key,'pkaajobs_enquiries');stored=null;}}};
 runInNewContext(source.slice(begin,end),ctx);
 const submit=()=>handlers.submit({preventDefault(){},currentTarget:nodes.advertForm});
 submit();assert.equal(JSON.parse(stored).length,1);assert.equal(JSON.parse(stored)[0].adPayment,'KHQR');assert.equal(resets,1);assert.equal(submissions,1);assert.match(nodes.adEnquiryStatus.textContent,/Nothing was sent and no payment was collected/);
 const good=stored;nodes.adPayment.value='Forged';submit();assert.equal(stored,good);nodes.adPayment.value='KHQR';
 nodes.adCompany.value=' ';submit();assert.equal(stored,good);nodes.adCompany.value=values.adCompany;
 stored='bad JSON';submit();assert.equal(stored,'bad JSON');
 stored=JSON.stringify(Array.from({length:50},()=>values));const full=stored;submit();assert.equal(stored,full);
 stored=good;failWrite=true;submit();assert.equal(stored,good);assert.equal(resets,1);failWrite=false;
 confirmClear=false;handlers.click();assert.equal(stored,good);
 confirmClear=true;handlers.click();assert.equal(stored,null);
 console.log('PASS bounded local advertising draft storage, explicit no-send status, malformed storage, quota and confirmed deletion');
}


// DEV-088: exercise the native employer vacancy insert adapter with synthetic identities and a mocked Foundation transport.
{
 const begin=source.indexOf('submitCloudVacancy=async function(data,destination=');
 const end=source.indexOf("handle('employerVacanciesRefresh'",begin);
 assert.ok(begin>=0&&end>begin,'native vacancy submission adapter must remain present');
 const owner='10000000-0000-4000-8000-000000000001';
 const company='20000000-0000-4000-8000-000000000002';
 const rowId='30000000-0000-4000-8000-000000000003';
 const data={company_id:company,title:'Synthetic Site Engineer',description:'Synthetic vacancy only',location:'Phnom Penh',employment_type:'Full-time',salary_min:300,salary_max:500,expires_at:'2027-01-31T16:59:59.000Z',job_category:'Engineering',industry:'Construction',discipline:'Civil',career_level:'Mid',experience:'3 years',work_mode:'On-site',qualification:'Degree',skills:'AutoCAD'};
 let allowed=true,calls=[];
 const ctx={
  account:{user:{id:owner}},
  currentUser:{id:owner,ownedCompanies:[{id:company,owner_id:owner}]},
  sessionGeneration:7,
  canPostAsEmployer:()=>allowed,
  crypto:{randomUUID:()=>rowId},
  api:async(path,method,body,prefer)=>{
   calls.push({path,method,body,prefer});
   return [{id:rowId,created_by:owner,company_id:company,status:'draft'}];
  },
  submitCloudVacancy:null
 };
 runInNewContext(source.slice(begin,end),ctx);
 assert.equal(await ctx.submitCloudVacancy(data,'draft'),rowId);
 assert.equal(calls.length,1);
 assert.equal(calls[0].path,'/rest/v1/jobs');
 assert.equal(calls[0].method,'POST');
 assert.equal(calls[0].prefer,'return=representation');
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)),{
  id:rowId,company_id:company,created_by:owner,title:data.title,description:data.description,
  location:data.location,employment_type:data.employment_type,salary_min:300,salary_max:500,
  currency:'USD',expires_at:data.expires_at,status:'draft',job_category:'Engineering',
  industry:'Construction',discipline:'Civil',career_level:'Mid',experience:'3 years',
  work_mode:'On-site',qualification:'Degree',skills:'AutoCAD'
 });
 allowed=false;
 await assert.rejects(ctx.submitCloudVacancy(data,'pending'),/owned company and employer account/);
 assert.equal(calls.length,1,'unauthorized employer must not reach Foundation');
 allowed=true;
 const otherCompany='20000000-0000-4000-8000-000000000099';
 await assert.rejects(ctx.submitCloudVacancy({...data,company_id:otherCompany},'pending'),/owned company and employer account/);
 await assert.rejects(ctx.submitCloudVacancy(data,'approved'),/Invalid vacancy status/);
 assert.equal(calls.length,1,'invalid ownership and status must not reach Foundation');
 console.log('PASS DEV-088 native employer insert payload, owner/company gate and draft/pending-only status boundary');

 const retryId='30000000-0000-4000-8000-000000000004';
 ctx.crypto.randomUUID=()=>retryId;
 calls=[];
 ctx.api=async(path,method,body,prefer)=>{
  calls.push({path,method,body,prefer});
  if(method==='POST')throw Error('synthetic connection reset after request');
  return [{id:retryId,created_by:owner,company_id:company,status:'pending'}];
 };
 assert.equal(await ctx.submitCloudVacancy(data,'pending'),retryId);
 assert.equal(calls.length,2,'ambiguous insert must perform one owner-scoped read-after-write');
 assert.equal(calls[1].method,undefined);
 assert.match(calls[1].path,/id=eq\.30000000-0000-4000-8000-000000000004/);
 assert.match(calls[1].path,/created_by=eq\.10000000-0000-4000-8000-000000000001/);
 console.log('PASS DEV-088 ambiguous insert recovery is scoped to the generated UUID and authenticated owner');

 ctx.crypto.randomUUID=()=>retryId;
 ctx.api=async(path,method)=>{
  if(method==='POST')throw Error('synthetic connection reset');
  return [];
 };
 await assert.rejects(ctx.submitCloudVacancy(data,'pending'),new RegExp('Submission not confirmed.*'+retryId));
 console.log('PASS DEV-088 missing read-after-write confirmation fails closed with the vacancy reference');

 let finishInsert;
 calls=[];
 ctx.api=(...args)=>{calls.push(args);return new Promise(resolve=>{finishInsert=resolve;});};
 const pending=ctx.submitCloudVacancy(data,'draft');
 assert.equal(typeof finishInsert,'function');
 assert.equal(calls.length,1);
 ctx.sessionGeneration++;
 finishInsert([{id:retryId,created_by:owner,company_id:company,status:'draft'}]);
 assert.equal(await pending,null);
 assert.equal(calls.length,1);
 console.log('PASS DEV-088 stale session completion is discarded after the authenticated generation changes');
}


// DEV-088 founder moderation: execute the native pending-queue function with synthetic rows.
{
 const queueStart=source.indexOf('async function loadAdminVacancyPage(term,cursors){');
 const queueEnd=source.indexOf('let vacancyHealthRevision=0;',queueStart);
 assert.ok(queueStart>=0&&queueEnd>queueStart,'Native founder vacancy queue function must remain discoverable');
 const queueSource=source.slice(queueStart,queueEnd);
 class QueueNode{
   constructor(tag){this.tagName=tag;this.children=[];this.style={};this.dataset={};this.value='';this.disabled=false;this.isConnected=true;this.textContent='';}
   append(...nodes){this.children.push(...nodes);}
   replaceChildren(...nodes){this.children=[...nodes];}
   setAttribute(){}
 }
 const founder='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const employer='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const company='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const vacancy='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const updated='2026-12-01T10:00:00.000Z';
 const created='2026-12-01T09:00:00.000Z';
 const fresh=()=>({id:vacancy,title:'Synthetic vacancy',description:'Synthetic description',status:'pending',created_at:created,updated_at:updated,expires_at:new Date(Date.now()+86400000).toISOString(),location:'Phnom Penh',employment_type:'Full-time',company_id:company,created_by:employer,companies:{id:company,name:'Synthetic employer',owner_id:employer,verification_status:'verified'}});
 async function runQueue(row,rpcResult=vacancy){
   const out=new QueueNode('div'),calls=[];
   const ctx={account:{user:{id:founder}},currentUser:{id:founder},sessionGeneration:7,adminVacancyRevision:0,
     hasVerifiedRole:role=>role==='admin',el:()=>out,tr:(en)=>en,locale:'en',
     document:{createElement:tag=>new QueueNode(tag)},confirm:()=>true,
     api:async(path,method,body)=>{calls.push({path,method,body});return method==='POST'?rpcResult:[row];}};
   runInNewContext(queueSource,ctx);
   await ctx.loadAdminVacancyPage('',[null]);
   return {out,calls,ctx};
 }
 let result=await runQueue(fresh());
 assert.match(result.calls[0].path,/status=eq\.pending/);
 assert.equal(result.out.children.length,1);
 let card=result.out.children[0],approve=card.children[5],reject=card.children[6],notice=card.children[7];
 assert.equal(approve.disabled,false,'Verified, unexpired, independently owned vacancy can be approved');
 assert.equal(reject.disabled,false);
 await approve.onclick();
 assert.equal(result.calls.length,2);
 assert.equal(result.calls[1].path,'/rest/v1/rpc/review_pending_vacancy');
 assert.equal(result.calls[1].method,'POST');
 assert.deepEqual(JSON.parse(JSON.stringify(result.calls[1].body)),{
   p_job_id:vacancy,p_expected_updated_at:updated,p_decision:'approved',p_notes:null
 });
 assert.equal(card.textContent,'Vacancy review saved.');
 console.log('PASS DEV-088 founder approval uses expected row revision and confirms the exact vacancy UUID');

 result=await runQueue({...fresh(),created_by:founder,companies:{...fresh().companies,owner_id:founder}});
 card=result.out.children[0];approve=card.children[5];reject=card.children[6];
 assert.equal(approve.disabled,true,'Founder cannot review own vacancy');
 assert.equal(reject.disabled,true,'Founder cannot reject own vacancy');
 await approve.onclick();
 assert.equal(result.calls.length,1,'Self-review must not call the moderation RPC');
 console.log('PASS DEV-088 founder queue blocks self-review before moderation RPC');

 result=await runQueue({...fresh(),expires_at:new Date(Date.now()-86400000).toISOString()});
 card=result.out.children[0];approve=card.children[5];reject=card.children[6];notice=card.children[7];
 assert.equal(approve.disabled,true,'Expired vacancy cannot be approved');
 assert.equal(reject.disabled,false,'An expired pending vacancy can still be rejected');
 await reject.onclick();
 assert.equal(result.calls.length,1,'Rejection without a reason must not call the RPC');
 assert.equal(notice.textContent,'Enter a rejection reason.');
 console.log('PASS DEV-088 expired vacancy is blocked from approval and rejection requires a reason');

 result=await runQueue(fresh(),'not-the-vacancy-id');
 card=result.out.children[0];approve=card.children[5];notice=card.children[7];
 await approve.onclick();
 assert.equal(result.calls.length,2);
 assert.equal(notice.textContent,'Review not confirmed. Refresh the queue before retrying.');
 console.log('PASS DEV-088 moderation fails closed when RPC does not confirm the same vacancy UUID');
}


// DEV-088 public discovery contract: native database search and shared refresh must fail closed.
{
 const searchStart=source.indexOf('async function searchServerVacancies(criteria,page=0){');
 const searchEnd=source.indexOf("el('serverVacancyRetry').onclick",searchStart);
 assert.ok(searchStart>=0&&searchEnd>searchStart,'Native public vacancy search must remain discoverable');
 const searchSource=source.slice(searchStart,searchEnd);
 for(const [label,fragment] of [
   ['verified-company inner join',"companies!inner(id,owner_id,name,logo_url,verification_status)"],
   ['verified company filter',"'companies.verification_status':'eq.verified'"],
   ['approved-only filter',"status:'eq.approved'"],
   ['unexpired-or-no-expiry filter',"'(expires_at.is.null,expires_at.gt.'+cutoff+')'"],
   ['company ownership consistency',"row.companies.owner_id!==row.created_by"],
   ['approved row validation',"row.status!=='approved'"],
   ['expiry validation',"!currentVacancyExpiry(row.expires_at)"]
 ]) assert.ok(searchSource.includes(fragment),'Public search must enforce '+label);
 const refreshStart=source.indexOf('async function refreshShared(){');
 const refreshEnd=source.indexOf('async function recheckCachedVacancies',refreshStart);
 assert.ok(refreshStart>=0&&refreshEnd>refreshStart,'Native shared vacancy refresh must remain discoverable');
 const refreshSource=source.slice(refreshStart,refreshEnd);
 assert.ok(refreshSource.includes('companies.verification_status=eq.verified'));
 assert.ok(refreshSource.includes('status=eq.approved'));
 assert.ok(refreshSource.includes('row.companies.owner_id===row.created_by'));
 assert.ok(refreshSource.includes("row.status==='approved'"));
 assert.ok(refreshSource.includes('currentVacancyExpiry(row.expires_at)'));
 console.log('PASS DEV-088 public database search and shared refresh enforce approved, verified-owner and expiry boundaries');
}


// DEV-088: execute native public vacancy discovery against synthetic Foundation responses.
{
 const searchStart=source.indexOf('async function searchServerVacancies(criteria,page=0){');
 const searchEnd=source.indexOf("el('serverVacancyRetry').onclick",searchStart);
 assert.ok(searchStart>=0&&searchEnd>searchStart,'Native public vacancy search must remain discoverable');
 const searchSource=source.slice(searchStart,searchEnd);
 const helperStart=source.indexOf('function serverVacancyTerm(value){');
 const helperEnd=source.indexOf('async function searchServerVacancies(criteria,page=0){',helperStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart,'Native public vacancy cursor and expiry helpers must remain discoverable');
 const helperSource=source.slice(helperStart,helperEnd);
 const vacancyId='40000000-0000-4000-8000-000000000021';
 const companyId='30000000-0000-4000-8000-000000000021';
 const ownerId='20000000-0000-4000-8000-000000000021';
 const makeRow=(overrides={})=>({
   id:vacancyId,title:'Synthetic Public Engineer',description:'Synthetic public vacancy',
   location:'Phnom Penh',employment_type:'Full-time',company_id:companyId,created_by:ownerId,
   expires_at:new Date(Date.now()+86400000).toISOString(),status:'approved',
   salary_min:300,salary_max:500,currency:'USD',created_at:'2026-12-10T00:00:00Z',
   published_at:'2026-12-11T00:00:00Z',job_category:'Engineering',industry:'Construction',
   discipline:'Civil',career_level:'Mid',experience:'3 years',work_mode:'On-site',
   qualification:'Degree',skills:'AutoCAD',
   companies:{id:companyId,owner_id:ownerId,name:'Synthetic Verified Employer',logo_url:null,verification_status:'verified'},
   ...overrides
 });
 class SearchNode{
   constructor(){this.disabled=false;this.hidden=false;this.textContent='';this.children=[];}
   replaceChildren(...nodes){this.children=[...nodes];}
 }
 async function runSearch({batch=[makeRow()],generationChange=false,accountChange=false,criteria={title:'Engineer',location:'Phnom Penh',sort:'id'},cursor=null}={}){
   const nodes=Object.fromEntries(['serverVacancyStatus','serverVacancyPrev','serverVacancyNext','serverVacancyRetry','serverVacancyCards'].map(id=>[id,new SearchNode()]));
   let resolveApi,requests=[],rendered=null,catalogLoads=0;
   const ctx={
     serverSearchRevision:0,sessionGeneration:12,account:{user:{id:'candidate-a'}},
     serverSearchCursors:[null,cursor],serverSearchRows:[],serverSearchNext:'',serverSearchRetry:null,
     URLSearchParams,Date,Math,Array,Object,String,Number,Boolean,Error,BigInt,
     el:id=>nodes[id],tr:english=>english,configure:()=>{},loadCatalog:()=>{catalogLoads++;},
     renderSharedVacancyCards:(node,rows)=>{rendered=rows;node.replaceChildren(...rows);},
     api:async(path)=>{requests.push(path);return new Promise(resolve=>{resolveApi=resolve;});}
   };
   runInNewContext(helperSource+'\n'+searchSource,ctx);
   const pending=ctx.searchServerVacancies(criteria,cursor?1:0);
   assert.equal(requests.length,1,'Search must make one read request');
   assert.match(requests[0],/^\/rest\/v1\/jobs\?/);
   assert.match(requests[0],/status=eq\.approved/);
   assert.match(requests[0],/companies\.verification_status=eq\.verified/);
   assert.match(requests[0],/companies%21inner/);
   assert.match(requests[0],/expires_at/);
   if(generationChange)ctx.sessionGeneration++;
   if(accountChange)ctx.account={user:{id:'candidate-b'}};
   resolveApi(batch);
   await pending;
   return {ctx,nodes,rendered,requests,catalogLoads};
 }
 let result=await runSearch();
 assert.equal(result.ctx.serverSearchRows.length,1);
 assert.equal(result.ctx.serverSearchRows[0].id,vacancyId);
 assert.equal(result.ctx.serverSearchRows[0].approved,true);
 assert.equal(result.ctx.serverSearchRows[0].verified,true);
 assert.equal(result.ctx.serverSearchRows[0].company,'Synthetic Verified Employer');
 assert.equal(result.nodes.serverVacancyStatus.textContent,'Database results · Page 1');
 assert.equal(result.nodes.serverVacancyPrev.disabled,true);
 assert.equal(result.nodes.serverVacancyNext.disabled,true);
 assert.equal(result.rendered.length,1);
 console.log('PASS DEV-088 native public search returns and renders one valid approved, verified, unexpired synthetic vacancy');

 // Verify the complete native request builder composes multilingual text,
 // exact structured filters, salary/date predicates and any-skill OR clauses.
 result=await runSearch({criteria:{
   title:'R&D Engineer',location:'ភ្នំពេញ',industry:'中文',experience:'1–2 years',
   salary:'$300 - $500',postedFrom:'2026-12-01',
   skills:'C++, C#, ខ្មែរ',skillMode:'any',sort:'id'
 }});
 const integrated=new URLSearchParams(result.requests[0].split('?')[1]);
 assert.equal(integrated.get('title'),'ilike.*R&D Engineer*');
 assert.equal(integrated.get('location'),'ilike.*ភ្នំពេញ*');
 assert.equal(integrated.get('industry'),'eq.中文');
 assert.equal(integrated.get('experience'),'eq.1–2 years');
 assert.equal(integrated.get('currency'),'eq.USD');
 assert.equal(integrated.get('published_at'),'gte.2026-11-30T17:00:00.000Z');
 const integratedAnd=integrated.get('and');
 assert.match(integratedAnd,/salary_min/);
 assert.match(integratedAnd,/skills\\.ilike/);
 assert.match(integratedAnd,/c\\+\\+/);
 assert.match(integratedAnd,/c#/);
 assert.match(integratedAnd,/ខ្មែរ/);
 const roundTrip=new URLSearchParams(integrated.toString());
 assert.equal(roundTrip.get('and'),integratedAnd,'Combined PostgREST expression survives URL encoding');
 console.log('PASS DEV-088 native request composes multilingual text, structured, salary, date and any-skill filters');


 for(const [label,overrides] of [
   ['unverified company',{companies:{id:companyId,owner_id:ownerId,name:'Synthetic Employer',verification_status:'unverified'}}],
   ['company/creator mismatch',{companies:{id:companyId,owner_id:'20000000-0000-4000-8000-000000000099',name:'Synthetic Employer',verification_status:'verified'}}],
   ['pending status',{status:'pending'}],
   ['rejected status',{status:'rejected'}],
   ['expired vacancy',{expires_at:new Date(Date.now()-86400000).toISOString()}],
   ['missing company',{companies:null}],
   ['malformed vacancy id',{id:'not-a-uuid'}]
 ]){
   result=await runSearch({batch:[makeRow(overrides)]});
   assert.equal(result.ctx.serverSearchRows.length,0,label+' must not enter public results');
   assert.equal(result.nodes.serverVacancyCards.children.length,0,label+' must not be rendered');
   assert.equal(result.nodes.serverVacancyNext.disabled,true,label+' must not enable pagination');
   assert.equal(result.nodes.serverVacancyRetry.hidden,false,label+' must fail closed and permit retry');
 }
 console.log('PASS DEV-088 public search rejects unverified, mismatched-owner, pending, rejected, expired and malformed rows');

 result=await runSearch({batch:[makeRow(),makeRow({id:'40000000-0000-4000-8000-000000000022'})]});
 assert.equal(result.ctx.serverSearchRows.length,2);
 assert.equal(result.ctx.serverSearchNext,'','A short page must not advertise another page');
 result=await runSearch({batch:Array.from({length:51},(_,i)=>makeRow({id:'40000000-0000-4000-8000-'+String(i+1).padStart(12,'0')}))});
 assert.equal(result.ctx.serverSearchRows.length,50);
 assert.equal(result.ctx.serverSearchNext,'40000000-0000-4000-8000-000000000050','Next-page cursor must be the final displayed row ID');
 assert.equal(result.nodes.serverVacancyNext.disabled,false);
 result=await runSearch({batch:[makeRow({id:'40000000-0000-4000-8000-000000000022'}),makeRow({id:'40000000-0000-4000-8000-000000000020'})]});
 assert.equal(result.ctx.serverSearchRows.length,0,'Out-of-order IDs must fail native cursor validation');
 assert.equal(result.nodes.serverVacancyCards.children.length,0);
 console.log('PASS DEV-088 native cursor helpers enforce ascending IDs, bounded 50-row pages and exact next-page cursor');

 result=await runSearch({generationChange:true});
 assert.equal(result.ctx.serverSearchRows.length,0,'Stale session generation must discard response');
 assert.equal(result.nodes.serverVacancyCards.children.length,0);
 result=await runSearch({accountChange:true});
 assert.equal(result.ctx.serverSearchRows.length,0,'Changed account identity must discard response');
 assert.equal(result.nodes.serverVacancyCards.children.length,0);

 console.log('PASS DEV-088 public search discards responses after session generation or account identity changes');

 // Execute the actual native publication-time, expiry and cursor helpers independently.
 const helperContext={URLSearchParams,Date,Math,Array,Object,String,Number,Boolean,Error,BigInt};
 runInNewContext(helperSource,helperContext);
 const key=helperContext.vacancyPublicationKey;
 assert.equal(key('2026-12-15T12:00:00.123456Z'),key('2026-12-15T19:00:00.123456+07:00'),'Equivalent timezone offsets must compare equally');
 assert.ok(key('2026-12-15T12:00:00.123457Z')>key('2026-12-15T12:00:00.123456Z'),'Microsecond precision must be retained');
 for(const invalid of ['2026-02-30T12:00:00Z','2026-12-15T25:00:00Z','2026-12-15T12:00:00','not-a-timestamp',42]){
   assert.throws(()=>key(invalid),/Invalid publication timestamp/,'Malformed publication timestamps must fail closed');
 }
 const now=Date.parse('2026-12-15T12:00:00Z');
 assert.equal(helperContext.currentVacancyExpiry('2026-12-15T12:00:00.000001Z',now),true);
 assert.equal(helperContext.currentVacancyExpiry('2026-12-15T12:00:00Z',now),false,'Expiry at the exact current instant is not active');
 assert.equal(helperContext.currentVacancyExpiry('malformed',now),false);
 const earlier={id:'40000000-0000-4000-8000-000000000021',published_at:'2026-12-14T12:00:00Z'};
 const later={id:'40000000-0000-4000-8000-000000000022',published_at:'2026-12-15T12:00:00Z'};
 assert.equal(helperContext.vacancyAfter(null,later,true),true);
 assert.equal(helperContext.vacancyAfter(later,earlier,true),true,'Newest-first cursor accepts older publication timestamps');
 assert.equal(helperContext.vacancyAfter(earlier,later,true),false,'Newest-first cursor rejects newer timestamps after older cursor');
 assert.equal(helperContext.vacancyAfter({...later,id:'40000000-0000-4000-8000-000000000021'},later,true),true,'Equal timestamps use ascending UUID tie-break');
 const newestParams=new URLSearchParams();
 helperContext.addVacancyCursor(newestParams,{id:later.id,published_at:later.published_at},true);
 assert.equal(newestParams.get('order'),'published_at.desc.nullslast,id.asc');
 assert.match(newestParams.get('and'),/published_at\.lt/);
 assert.match(newestParams.get('and'),/published_at\.eq/);
 assert.match(newestParams.get('and'),/published_at\.is\.null/);
 const nullParams=new URLSearchParams();
 helperContext.addVacancyCursor(nullParams,{id:later.id,published_at:null},true);
 assert.equal(nullParams.get('published_at'),'is.null');
 assert.equal(nullParams.get('id'),'gt.'+later.id);
 assert.throws(()=>helperContext.addVacancyCursor(new URLSearchParams(),{id:'bad',published_at:later.published_at},true),/Invalid vacancy cursor/);

 console.log('PASS DEV-088 native publication-time precision, expiry boundaries and newest-first cursor ordering');

 // Native search input validators and filter builders execute without permissive mocks.
 const term=helperContext.serverVacancyTerm,structured=helperContext.serverVacancyStructuredTerm;
 const skillTerms=helperContext.serverVacancySkillTerms,addSkills=helperContext.addServerVacancySkills;
 const addRanges=helperContext.addServerVacancyRangeFilters;
 assert.equal(term('  Civil Engineer  '),'Civil Engineer');
 assert.equal(term('ខ្មែរ'),'ខ្មែរ');
 assert.equal(term('e\u0301'),'é','Search terms normalize Unicode to NFC');
 assert.equal(term('   '),'','An empty trimmed search term is allowed');
 for(const invalid of [42,'a'.repeat(81),'***']){
   assert.throws(()=>term(invalid),/Invalid search term/);
 }
 assert.equal(structured(' Mid-level '),'Mid-level');
 for(const invalid of [42,'x'.repeat(101),'<>']){
   assert.throws(()=>structured(invalid),/Invalid structured filter/);
 }
 assert.deepEqual(Array.from(skillTerms('AutoCAD, Revit; AUTOCAD\nCivil 3D')),['autocad','revit','civil 3d']);
 for(const invalid of [42,'x'.repeat(481),'skill1,skill2,skill3,skill4,skill5,skill6,skill7,skill8,skill9','skill\\\\bad']){
   assert.throws(()=>skillTerms(invalid),/Invalid skills filter/);
 }
 assert.throws(()=>addSkills(new URLSearchParams(),'AutoCAD','sometimes'),/Invalid skill matching mode/);
 const allSkills=new URLSearchParams();addSkills(allSkills,'AutoCAD, Revit','all');
 assert.deepEqual(allSkills.getAll('skills'),['ilike.*autocad*','ilike.*revit*']);
 const anySkills=new URLSearchParams();addSkills(anySkills,'AutoCAD, Revit','any');
 assert.match(anySkills.get('and'),/skills\.ilike/);
 assert.match(anySkills.get('and'),/autocad/);
 assert.match(anySkills.get('and'),/revit/);
 // Validate reserved-but-allowed skill characters and UTF-8/filter expression
 // preservation through the same URLSearchParams encoding used by the native request.
 const unicodeSkills=new URLSearchParams();addSkills(unicodeSkills,'C++, C#, ខ្មែរ','any');
 const decodedSkills=new URLSearchParams(unicodeSkills.toString());
 assert.equal(decodedSkills.get('and'),unicodeSkills.get('and'));
 assert.match(decodedSkills.get('and'),/c\+\+/);
 assert.match(decodedSkills.get('and'),/c#/);
 assert.match(decodedSkills.get('and'),/ខ្មែរ/);
 const ranges=new URLSearchParams();
 addRanges(ranges,{postedFrom:'2026-12-01',postedTo:'2026-12-15',salary:'$300 - $500'});
 assert.equal(ranges.get('published_at'),'gte.2026-11-30T17:00:00.000Z');
 assert.equal(ranges.getAll('published_at')[1],'lt.2026-12-15T17:00:00.000Z');
 assert.equal(ranges.get('currency'),'eq.USD');
 assert.match(ranges.get('and'),/salary_min/);
 // The production search applies date/salary ranges before skill matching; verify
 // that the any-skill OR clause composes with, rather than replaces, salary predicates.
 const combined=new URLSearchParams();
 addRanges(combined,{postedFrom:'2026-12-01',salary:'$500 - $1,000'});
 addSkills(combined,'AutoCAD, Revit','any');
 assert.match(combined.get('and'),/salary_min/);
 assert.match(combined.get('and'),/skills\.ilike/);
 assert.match(combined.get('and'),/autocad/);
 assert.match(combined.get('and'),/revit/);
 assert.equal(combined.getAll('published_at').length,1);
 const salaryBands=[
   ['Under $300','salary_max.gt.0','salary_min.lt.300'],
   ['$300 - $500','salary_max.gte.300','salary_min.lt.500'],
   ['$500 - $1,000','salary_max.gte.500','salary_min.lt.1000'],
   ['$1,000 - $2,000','salary_max.gte.1000','salary_min.lt.2000'],
   ['$2,000+','salary_max.gte.2000',null]
 ];
 for(const [label,lower,upper] of salaryBands){
   const p=new URLSearchParams();addRanges(p,{salary:label});
   assert.equal(p.get('currency'),'eq.USD');
   assert.ok(p.get('and').includes(lower),label+' lower-bound overlap condition');
   if(upper)assert.ok(p.get('and').includes(upper),label+' upper-bound overlap condition');
 }
 const fromOnly=new URLSearchParams();addRanges(fromOnly,{postedFrom:'2026-12-01'});
 assert.equal(fromOnly.get('published_at'),'gte.2026-11-30T17:00:00.000Z');
 const toOnly=new URLSearchParams();addRanges(toOnly,{postedTo:'2026-12-15'});
 assert.equal(toOnly.get('published_at'),'lt.2026-12-15T17:00:00.000Z');
 assert.throws(()=>addRanges(new URLSearchParams(),{postedFrom:'2026-02-30'}),/Invalid publication date/);
 assert.throws(()=>addRanges(new URLSearchParams(),{postedFrom:'2026-12-16',postedTo:'2026-12-15'}),/Invalid publication range/);
 assert.throws(()=>addRanges(new URLSearchParams(),{salary:'Negotiable'}),/Negotiable salary/);
 assert.throws(()=>addRanges(new URLSearchParams(),{salary:'$999'}),/Invalid salary filter/);
 console.log('PASS DEV-088 native multilingual search validation, skill modes, Cambodia date ranges and salary filters');
}
