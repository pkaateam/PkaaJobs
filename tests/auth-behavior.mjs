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

const restoreStart=source.indexOf('async function restoreSession(){');
const restoreEnd=source.indexOf('async function ensureSession(){',restoreStart);
assert.ok(restoreStart>=0&&restoreEnd>restoreStart);
let finishRestore, persisted=0, shown=0;
const restoredAccount={user:{id:'old-user'},access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600};
const restoration={sessionGeneration:0,account:null,sessionKey:'test',sessionStorage:{getItem:()=>JSON.stringify({refresh_token:'mock'})},configure:()=>{},project:'https://example.invalid',clientKey:'mock',fetch:()=>new Promise(resolve=>{finishRestore=resolve}),persistSession:()=>{persisted++},showAuthenticated:()=>{shown++},syncAccountRoles:async()=>{},syncAccountProfile:async()=>{},syncOwnedCompanies:async()=>{},syncPublishedBookmarks:async()=>{},status:()=>{}};
runInNewContext(source.slice(restoreStart,restoreEnd),restoration);
let restoring=restoration.restoreSession();
restoration.sessionGeneration++;
const newer={user:{id:'new-user'}};
restoration.account=newer;
finishRestore({ok:true,json:async()=>restoredAccount});
await restoring;
assert.equal(restoration.account,newer);assert.equal(persisted,0);assert.equal(shown,0);
restoring=restoration.restoreSession();
restoration.sessionGeneration++;
finishRestore({ok:false});
await restoring;assert.equal(restoration.account,newer);assert.equal(persisted,0);
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>restoredAccount});
await restoring;assert.equal(restoration.account.user.id,'old-user');assert.equal(persisted,1);assert.equal(shown,1);
restoring=restoration.restoreSession();
finishRestore({ok:true,json:async()=>({user:{id:'invalid'}})});
await restoring;assert.equal(restoration.account,null);assert.equal(persisted,2);assert.equal(shown,1);
console.log('PASS session restoration race and invalid response guards');

const roleStart=source.indexOf('async function syncAccountRoles(){');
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
console.log('PASS role allowlist, deduplication, failure and stale response guards');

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
const actionContext={el:()=>actionButton,status:message=>{actionNotice=message}};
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

const completenessStart=source.indexOf('function updateProfileCompleteness(){');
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
const cvEnd=source.indexOf('let candidateCvBusy=false;',cvStart);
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
const catalogCtx={catalog:[],jobs:[],serverSearchRows:[],sharedJobs:[catalogJob],imported:()=>[],isExpired:()=>false,el:id=>catalogFields[id],Option:function(label,value){this.label=label;this.value=value;}};
runInNewContext(source.slice(catalogStart,catalogEnd),catalogCtx);
catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Keep my unsaved message';catalogFields.smartDraftBox.hidden=false;catalogFields.smartMatch.textContent='Match';
catalogCtx.sharedJobs=[catalogOther,{...catalogJob}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartJob.value,'1');assert.equal(catalogFields.smartDraft.value,'Keep my unsaved message');assert.equal(catalogFields.smartDraftBox.hidden,false);
catalogCtx.sharedJobs=[catalogOther,{...catalogJob,description:'Changed'}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'');assert.equal(catalogFields.smartDraftBox.hidden,true);assert.equal(catalogFields.smartMatch.textContent,'');
catalogCtx.sharedJobs=[catalogJob];catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Unsaved';catalogCtx.sharedJobs=[catalogJob,{...catalogJob}];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'');
catalogCtx.sharedJobs=[catalogJob];catalogCtx.loadCatalog();
catalogFields.smartDraft.value='Unsaved';catalogCtx.sharedJobs=[catalogOther];catalogCtx.loadCatalog();
assert.equal(catalogFields.smartDraft.value,'');
console.log('PASS catalog refresh retains only unique unchanged vacancy editor context');

const clearDraftStart=source.indexOf(' function clearDraft()'),clearDraftEnd=source.indexOf(' function savedRecommendationSkills(',clearDraftStart);
assert.ok(clearDraftStart>=0&&clearDraftEnd>clearDraftStart);
const clearDraftFields={smartResume:{},smartJob:{},smartDraft:{value:'Prior vacancy content'},smartDraftBox:{hidden:false},smartMatch:{textContent:'Old match'}};
runInNewContext(source.slice(clearDraftStart,clearDraftEnd),{el:id=>clearDraftFields[id]});
for(const [field,event] of [['smartResume','oninput'],['smartJob','onchange']]){
 clearDraftFields.smartDraft.value='Previous message';clearDraftFields.smartDraftBox.hidden=false;clearDraftFields.smartMatch.textContent='Previous match';
 clearDraftFields[field][event]();
 assert.equal(clearDraftFields.smartDraft.value,'');assert.equal(clearDraftFields.smartDraftBox.hidden,true);assert.equal(clearDraftFields.smartMatch.textContent,'');
}
console.log('PASS stale application message cleanup when CV or vacancy changes');
const translateStart=source.indexOf(' let revision=0;\n function updateTranslation()'),translateEnd=source.indexOf(' const buttons=[...el(\'smartOptions\')',translateStart);
assert.ok(translateStart>=0&&translateEnd>translateStart);
const translateFields={smartText:{value:'Private fixture',addEventListener(){}},smartFrom:{value:'en',addEventListener(){}},smartTo:{value:'km',addEventListener(){}},smartOnline:{},smartTranslation:{textContent:''},smartLocal:{}};
let translateRelease,translateDestroyed=0;
const translateContext={URL,URLSearchParams,el:id=>translateFields[id],sessionGeneration:1,applyFormRevision:1,Translator:{availability:async()=> 'available',create:async()=>({translate:()=>new Promise(resolve=>{translateRelease=resolve;}),destroy:()=>{translateDestroyed++;}})}};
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

const draftStart=source.indexOf(' function draftContext()'),draftEnd=source.indexOf(" handle('cloudSubmit'",draftStart);
assert.ok(draftStart>=0&&draftEnd>draftStart);
const draftFields={smartResume:{value:'Original CV'},smartDraft:{value:'Original message'},smartDraftBox:{hidden:true}};
let draftJob={cloudId:'job-1'},draftHandlers={},draftCalls=[],draftStatuses=[],draftMutation=()=>{},draftRows=[{cv:'Restored CV',message:'Restored message'}];
const draftCtx={tr:english=>english,selectedCloudJob:()=>draftJob,account:{user:{id:'owner'}},currentUser:{id:'owner'},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>draftFields[id],handle:(id,fn)=>{draftHandlers[id]=fn;},status:m=>draftStatuses.push(m),api:async(...args)=>{draftCalls.push(args);draftMutation();return draftRows;}};
runInNewContext(source.slice(draftStart,draftEnd),draftCtx);
await draftHandlers.cloudLoad();
assert.equal(draftFields.smartResume.value,'Restored CV');
assert.equal(draftFields.smartDraft.value,'Restored message');
assert.match(draftCalls[0][0],/owner_id=eq.owner/);
for(const changed of ['account','vacancy','vacancy-details','edit','role']){
 draftFields.smartResume.value='Original CV';draftFields.smartDraft.value='Original message';draftFields.smartDraftBox.hidden=true;draftStatuses=[];
 draftMutation=()=>{if(changed==='account')draftCtx.sessionGeneration++;if(changed==='vacancy')draftJob={cloudId:'job-2'};if(changed==='vacancy-details')draftJob={cloudId:'job-1',title:'Changed vacancy'};if(changed==='edit')draftFields.smartDraft.value='New edit';if(changed==='role')draftCtx.canApplyAsCandidate=()=>false;};
 await draftHandlers.cloudLoad();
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
const cloudCvJob={cloudId:'job-1',company_id:'company-1',company:'QA Company',companies:{name:'QA Company'}};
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
runInNewContext(source.slice(liveCheckStart,liveCheckEnd)+'\n'+source.slice(cloudCvSubmitStart,cloudCvSubmitEnd),cloudCvContext);
cloudCvConsent=false;await cloudCvHandler();assert.equal(cloudCvCalls.length,0);assert.equal(cloudCvReadCount,0);
cloudCvConsent=true;cloudCvDuplicate=true;await assert.rejects(cloudCvHandler(),/already exists/);assert.equal(cloudCvReadCount,0);
cloudCvDuplicate=false;
const approvedVacancy=liveVacancy;
for(const fixture of [null,{...approvedVacancy,status:'pending'},{...approvedVacancy,expires_at:'2000-01-01T00:00:00Z'},{...approvedVacancy,company_id:'changed'},{...approvedVacancy,companies:{id:'company-1',name:'Changed'}},{...approvedVacancy,companies:{...approvedVacancy.companies,verification_status:'rejected'}},{...approvedVacancy,created_by:'other'},{...approvedVacancy,expires_at:'invalid'}]){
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
runInNewContext(source.slice(trackerStart,trackerEnd),trackerCtx);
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


console.log('PASS hiring stage role and exact response validation');

const previewStart=source.indexOf('let candidateCvPreviewUrl=null');
const previewEnd=source.indexOf('function toast(msg)',previewStart);
const previewActionStart=source.indexOf('async function candidateCvAction(action)');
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
const candidateDashboardStart=source.indexOf('let candidateDashboardRevision=0;');
const candidateDashboardEnd=source.indexOf('let employerDashboardRevision=0;',candidateDashboardStart);
assert.ok(candidateDashboardStart>=0&&candidateDashboardEnd>candidateDashboardStart);
const candidateDashboardOutput=stageNode('div');
let candidateDashboardHandler,candidateDashboardAllowed=true,candidateDashboardCalls=0;
const candidateDashboardData={applications:3,draft:1,submitted:1,reviewing:0,shortlisted:0,interview:1,hired:0,rejected:0,withdrawn:0};
let candidateDashboardResponse={...candidateDashboardData};
const candidateDashboardLinks=[];
const candidateDashboardContext={openApplicationHistory:(...args)=>candidateDashboardLinks.push(args),account:{user:{id:'candidate'}},currentUser:{id:'candidate'},sessionGeneration:1,canApplyAsCandidate:()=>candidateDashboardAllowed,el:()=>candidateDashboardOutput,locale:'en',tr:x=>x,applicationStageLabel:x=>x,document:{createElement:stageNode},handle:(id,fn)=>{assert.equal(id,'candidateDashboardRefresh');candidateDashboardHandler=fn;},api:async(path,method)=>{assert.equal(path,'/rest/v1/rpc/my_candidate_dashboard');assert.equal(method,'POST');candidateDashboardCalls++;return candidateDashboardResponse;}};
runInNewContext(source.slice(candidateDashboardStart,candidateDashboardEnd),candidateDashboardContext);
await candidateDashboardHandler();assert.equal(candidateDashboardOutput.children.length,9);
assert.equal(candidateDashboardOutput.children[0].children[0].textContent,'3');
candidateDashboardOutput.children[0].children[2].onclick();
candidateDashboardOutput.children[2].children[2].onclick();
assert.deepEqual(candidateDashboardLinks,[['','mine'],['submitted','mine']]);
candidateDashboardOutput.children[2].isConnected=false;
candidateDashboardOutput.children[2].children[2].onclick();assert.equal(candidateDashboardLinks.length,2);
candidateDashboardAllowed=false;await candidateDashboardHandler();assert.equal(candidateDashboardCalls,1);
candidateDashboardAllowed=true;
for(const bad of [null,{...candidateDashboardData,draft:-1},{...candidateDashboardData,applications:4},{...candidateDashboardData,interview:'1'}]){
 candidateDashboardOutput.replaceChildren();candidateDashboardResponse=bad;await candidateDashboardHandler();
 assert.equal(candidateDashboardOutput.children.length,0);assert.match(candidateDashboardOutput.textContent,/Statistics unavailable/);
}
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
let candidateRefreshes=0,employerRefreshes=0,employerRoleAllowed=true;
const refreshPanels={candidateDashboard:{hidden:false,open:true},employerDashboard:{hidden:false,open:false},candidateDashboardMetrics:stageNode('div'),employerDashboardMetrics:stageNode('div')};
refreshPanels.employerDashboardMetrics.append(stageNode('article'));
const refreshDashCtx={el:id=>refreshPanels[id],canApplyAsCandidate:()=>true,canPostAsEmployer:()=>employerRoleAllowed,refreshCandidateDashboard:async()=>{candidateRefreshes++;},refreshRecruitmentWorkspace:async()=>{employerRefreshes++;},candidateDashboardRevision:0,employerDashboardRevision:0,recruitmentActivityRevision:0,recruitmentConversionRevision:0,recruitmentWorkspaceRevision:0};
runInNewContext(source.slice(refreshDashStart,refreshDashEnd),refreshDashCtx);
refreshDashCtx.refreshApplicationDashboards();
assert.equal(candidateRefreshes,1);assert.equal(employerRefreshes,0);assert.equal(refreshPanels.employerDashboardMetrics.children.length,0);assert.equal(refreshDashCtx.employerDashboardRevision,1);
refreshPanels.employerDashboard.open=true;refreshPanels.candidateDashboard.hidden=true;
refreshDashCtx.refreshApplicationDashboards();assert.equal(candidateRefreshes,1);assert.equal(employerRefreshes,1);
employerRoleAllowed=false;refreshDashCtx.refreshApplicationDashboards();assert.equal(employerRefreshes,1);
assert.ok(applicationDashboardRefreshes>0);
console.log('PASS dashboard refresh, stale response protection and role-gated invalidation');

const selectionStart=source.indexOf('select.onclick=()=>{\n       if(!card.isConnected)');
const selectionEnd=source.indexOf("const bookmark=document.createElement('button')",selectionStart);
assert.ok(selectionStart>=0&&selectionEnd>selectionStart);
let opened=0,focused=0,rerendered=0,chosen='';
const selectionElements={pkaiTools:{open:false,showModal(){opened++;this.open=true;}},smartJob:{value:'',focus(){focused++;}},smartDraft:{value:'Previous vacancy message'},smartDraftBox:{hidden:false},smartMatch:{textContent:'Old match'}};
const selectionContext={serverRows:null,select:{},card:{isConnected:true},row:{id:'job-a'},sharedJobs:[{id:'job-a',status:'approved',expires_at:null}],catalog:[{cloudId:'job-b'},{cloudId:'job-a'}],el:id=>selectionElements[id],choose:id=>{chosen=id;},renderSharedVacancyCards:()=>{rerendered++;},out:{}};
runInNewContext(source.slice(selectionStart,selectionEnd),selectionContext);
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
for(const available of [10000,10001]){
 let requests=0;
 sharedLoadCtx.api=async()=>{const first=requests++*250+1;return Array.from({length:Math.max(0,Math.min(250,available-first+1))},(_,i)=>sharedFixture(first+i));};
 await sharedLoadCtx.refreshShared();
 assert.equal(sharedLoadCtx.sharedJobs.length,10000);
 assert.equal(requests,41);
 assert.equal(sharedLoadCtx.sharedJobs[9999].id,sharedId(10000));
 assert.equal(sharedElements.homeSharedStatus.textContent,available===10000?'':'Showing up to 10,000 published vacancies. Search covers loaded vacancies only.');
}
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
const coverageCtx={};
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

const rankingStart=source.indexOf(' function explicitSkillCoverage('),rankingEnd=source.indexOf(' function clearDraft()',rankingStart);
const rankingCtx={};runInNewContext(source.slice(rankingStart,rankingEnd),rankingCtx);
const published=(id,skills,extra={})=>({cloudId:id,skills,approved:true,status:'approved',expires_at:null,...extra});
const ranked=rankingCtx.rankPublishedSkills('AutoCAD and Excel',[published('a','AutoCAD, Revit'),published('b','Excel'),published('c','AutoCAD, Excel'),published('d','AutoCAD',{status:'draft'}),published('e','Excel',{expires_at:'2020-01-01T00:00:00Z'}),published('f','Revit'),published('g','AutoCAD'),published('g','Excel'),{skills:'AutoCAD'}],Date.parse('2026-12-02T00:00:00Z'));
assert.deepEqual(Array.from(ranked.items,x=>x.job.cloudId),['c','b','a']);
assert.equal(ranked.scanned,4);
assert.equal(rankingCtx.rankPublishedSkills('',[]).invalid,true);
assert.equal(rankingCtx.rankPublishedSkills('a'.repeat(10001),[]).invalid,true);
const largeRanking=rankingCtx.rankPublishedSkills('Excel',Array.from({length:1001},(_,i)=>published(String(i).padStart(4,'0'),'Excel')));
assert.equal(largeRanking.scanned,1000);assert.equal(largeRanking.truncated,true);assert.equal(largeRanking.items.length,10);
console.log('PASS local vacancy recommendation ranking, eligibility, duplicate exclusion and bounded results');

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
const careerCtx={account:{user:{id:careerOwner}},currentUser:{id:careerOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>careerNodes[id],tr:x=>x,document:{createElement:stageNode},recommendationPreferences:rankingCtx.recommendationPreferences,currentRecommendationPreferences:()=>({location:careerNodes.smartPreferLocation.value,type:careerNodes.smartPreferType.value,mode:careerNodes.smartPreferMode.value}),api:async(...args)=>{careerRequests.push(args);return [careerRecord];}};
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

const careerOpenNodes={smartCareerStatus:{textContent:''},smartDraft:{value:''},smartResume:{value:'Excel'},smartJob:{value:'0'},smartCompare:{focus(){this.focused=true;}}};
const openOwner=sharedId(900),openJob={cloudId:sharedId(1),status:'approved',approved:true,expires_at:null,title:'Engineer'};
const careerOpenStart=source.indexOf(' async function openCareerMatch('),careerOpenEnd=source.indexOf(' async function manageCloudCareer(',careerOpenStart);
assert.ok(careerOpenStart>=0&&careerOpenEnd>careerOpenStart);
let verifies=0,clears=0;
const openCtx={account:{user:{id:openOwner}},currentUser:{id:openOwner},sessionGeneration:1,canApplyAsCandidate:()=>true,el:id=>careerOpenNodes[id],tr:x=>x,catalog:[{cloudId:sharedId(2)},openJob],verifyApplicationVacancy:async()=>{verifies++;},refreshShared:async()=>{},clearDraft:()=>{clears++;}};
runInNewContext(source.slice(careerOpenStart,careerOpenEnd),openCtx);
const feedButton={isConnected:true,disabled:false},feedJob={id:openJob.cloudId};
assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),true);assert.equal(careerOpenNodes.smartJob.value,'1');assert.equal(verifies,1);assert.equal(clears,1);
careerOpenNodes.smartDraft.value='Unsaved draft';assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),false);assert.equal(verifies,1);assert.equal(careerOpenNodes.smartDraft.value,'Unsaved draft');
careerOpenNodes.smartDraft.value='';openCtx.catalog=[openJob,openJob];assert.equal(await openCtx.openCareerMatch(feedJob,feedButton),false);assert.equal(verifies,1);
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
console.log('PASS binary request MIME and bucket guards, PDF byte preservation and stale response body cancellation');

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
const adminSearch={value:''};
const adminCtx={Blob,locale:'en',tr:x=>x,account:{user:{id:adminId}},currentUser:{id:adminId},sessionGeneration:1,hasVerifiedRole:r=>r==='admin'&&adminRole,el:id=>id==='adminVacancySearch'?adminSearch:id==='adminVerificationRecords'?adminVerifyOutput:adminVacancyOutput,document:{createElement:tag=>({...stageNode(tag),style:{},value:''})},handle:(id,fn)=>adminHandlers[id]=fn,status:x=>adminNotices.push(x),confirm:()=>true,downloadFile:()=>{adminDownloads++;},api:async(path,method,body)=>{
 adminRequests.push({path,method,body});
 if(path.startsWith('/rest/v1/employer_verifications?'))return verifyQueue;
 if(path.startsWith('/rest/v1/jobs?'))return vacancyQueue;
 if(path.startsWith('/storage/'))return adminPdf;
 if(path.endsWith('/review_employer_verification'))return adminRequest;
 if(path.endsWith('/review_pending_vacancy'))return adminJob;
 throw Error('Unexpected mock request');
}};
for(const [begin,end] of [[" handle('adminVerificationRefresh',async()=>{"," function adminRevocationSession("],[" let adminVacancyRevision=0;"," let vacancyHealthRevision=0;"]]){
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

const revocationStart=source.indexOf(' function adminRevocationSession('),revocationEnd=source.indexOf(' let candidateDashboardRevision',revocationStart);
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

const healthStart=source.indexOf(' let vacancyHealthRevision=0;'),healthEnd=source.indexOf(' async function openApplicationHistory',healthStart);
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
