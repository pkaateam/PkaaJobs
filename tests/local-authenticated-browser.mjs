// Proven top-level browser acceptance (runtime 47085071352). Exact CSS width checks belong to independent layout CI.
// Browser acceptance fixture ONLY. Never serve or deploy the transformed document.
// Real local Auth and REST; production CAPTCHA and hosted configuration untouched.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {acceptanceOrigin,assertPublishableKey} from './acceptance-origin.mjs';
const source=()=>readFileSync(new URL('../index.html',import.meta.url),'utf8');
function once(text,needle,replacement){
 assert.equal(text.split(needle).length,2,'Browser fixture source anchor changed');
 return text.replace(needle,()=>replacement);
}
const literal=value=>JSON.stringify(value).replaceAll('<','\\u003c');
// One fixed allowlist for both browser and receiver; never report arbitrary error text.
const browserAssertionLabels=Object.freeze(["cloud alert guest boundary","cloud alert browser login","cloud alert workspace mounted","cloud alert explicit load","cloud alert owner isolation","cloud alert review without write","cloud alert create confirmed","cloud alert independent browser persistence","cloud alert locale","cloud alert responsive controls","cloud alert workspace width","cloud alert workspace overflow","cloud alert control width","cloud alert touch target","cloud alert mobile inline margin","cloud alert keyboard focus","cloud alert resume confirmed","cloud alert delete cancelled","cloud alert delete confirmed","cloud alert close cleanup","cloud alert logout cleanup","AI external translation cancellation","AI external translation stale consent","AI external translation exact consent","AI external translation private data boundary","AI account switch request intercepted","AI second candidate authenticated","AI second candidate workspace isolated","candidate switch first populated workspace","candidate switch guest workspace cleanup","candidate switch second profile isolation","candidate switch second bookmark isolation","candidate switch second application isolation","candidate switch foreign provider denial","AI old candidate response discarded","AI second candidate signed out","AI private workspace marker seeded","AI private workspace login isolation","AI private workspace logout isolation","native communication workspace navigation","native communication restored authentication","native communication no private DOM before fresh retrieval","native communication safety status available","native communication safety status confirmed","native communication terminal composer unavailable","native communication explicit read marker available","native communication explicit read confirmed","native communication parent dialog cleanup","native communication parent dialog reopened","native communication active composer available","native communication active send confirmed","native communication guest baseline","native communication inbox mounted","native communication scoped directory","native communication real thread displayed","native communication cross-role isolation","native communication logout cleanup","native communication closed panel cleanup","native communication reopened panel","candidate published vacancy discovery","candidate published vacancy assistant selection","candidate AI assistant browser consent","candidate positive PDF submission","candidate dashboard profile navigation","candidate saved completeness summary","candidate published bookmark persistence","candidate saved dashboard navigation","candidate populated dashboard history","AI submission consent network boundary","AI submission exact private transfer","AI duplicate submission no private transfer","candidate duplicate PDF submission denied","candidate submitted application history","candidate notification history navigation","candidate notification read persistence","candidate notification second account isolation","candidate multilingual published recommendation","candidate stale recommendation browser rejection","administrator verified company pending vacancy stays private","administrator published vacancy public boundary","administrator vacancy publication cancellation","administrator confirmed vacancy publication","administrator published vacancy leaves pending queue","administrator confirmed company approval","administrator approved request leaves pending queue","administrator verified company publication eligible","administrator private PDF bytes verified","administrator approval enabled after review","administrator reviewed company approval cancelled","administrator populated company review queue","administrator private document review required","administrator blank company rejection denied","administrator populated vacancy review queue","administrator unverified vacancy publication denied","administrator blank vacancy rejection denied","browser vacancy confirmed submission","browser vacancy pending persistence","browser edited vacancy submission consent","browser edited vacancy submission cancelled","browser cancelled vacancy remains private draft","browser vacancy draft invalid edit denied","browser vacancy draft edit saved","browser vacancy draft edit restored","browser vacancy draft saved","browser vacancy draft listed","browser vacancy draft restored","browser vacancy owned company binding","browser vacancy valid form","browser vacancy cancellation","browser vacancy foreign company denied","browser vacancy no records after denial","identity","role","candidate capability","employer capability","admin visibility","employer visibility","protected operations disabled","document language","localized admin entry","role survives locale","touch target","candidate profile label","candidate CV control layout","private preview isolation attributes","employer company field label","employer company control sizing","employer action sizing","private verification file type","admin navigation","admin navigation target","admin control sizing","protected admin controls remain disabled","result announcement","navigation timing available","restored role","logout completion","logout state","private CV hidden","guest initial","login completion","password clearing and session persistence","unexpected browser exception","workspace role visibility","administrator access denial","cross-role recruitment entry denied","administrator entry opens","administrator heading focus","administrator dialog closes","administrator filter validation","administrator filtered queues loaded","administrator verification filter rejected","administrator vacancy filter rejected","administrator audit filter rejected","administrator verification queue empty","administrator vacancy queue empty","administrator audit queue empty","administrator filter cleared stale records","administrator filter locale English","administrator filter handler available","administrator overview loaded","administrator audit date controls","administrator audit date range rejected","administrator audit date range loaded","administrator audit action filter rejected","administrator audit action filter loaded","administrator role directory invalid user","administrator role directory own assignment","administrator role directory empty filter","administrator vacancy health loaded","administrator role target protected","administrator role target inspection invalidated","administrator role target stale response discarded","administrator role target reinspection","administrator incident filter rejected","administrator incident filter empty","administrator incident summary loaded","administrator activity monitoring loaded","administrator integrity overview loaded","administrator evidence filter rejected","administrator evidence filter empty","administrator integrated audit filter rejected","administrator integrated audit filter empty","administrator activity request intercepted","administrator logout discards in-flight activity","candidate profile loaded","candidate profile opens","candidate identity fields locked","candidate profile closes","candidate applications opens","candidate applications closes","logout private workspaces hidden","logout private records cleared","logout private dialogs closed","logout guest access denied","candidate profile saved","candidate profile reopened","candidate account metrics loaded","candidate notification inbox loaded","candidate notification accessible heading","candidate dashboard responsive layout","candidate dashboard keyboard focus","candidate notification preferences persisted","candidate profile persisted after reload","candidate CV invalid file rejected","candidate CV uploaded","candidate CV preview opened","candidate CV preview closed","candidate CV deletion cancelled","candidate CV deleted","candidate CV absent after deletion","sample application opened","sample application saved CV selected","sample application saved locally","sample application attachment retained","sample application restored","sample application withdrawal cancelled","sample application withdrawn","sample application attachment removed","employer owned company baseline","employer company list loaded","employer vacancy list loaded","employer recruitment reports loaded","employer empty metrics accurate","employer recruitment reports restored","employer posting requires owned company","employer company validation","browser company owner loaded","browser company restored ownership","browser company restored fields","browser company created","browser company created ownership","browser company updated","browser company reloaded","browser company logo fallback","browser company verification history","browser company verification restored","browser company invalid PDF","browser company consent","browser company cancelled","browser company verification submitted","browser company duplicate verification denied","employer verification requires saved company","shared notification role isolation","shared notification real empty inbox","shared notification shortcut navigation","shared notification responsive layout","shared notification preferences saved","shared notification preferences load ready","shared notification preferences load result","shared notification preferences loaded","shared notification preferences edit ready","shared notification preferences review ready","shared notification preferences confirm ready","shared notification preferences save result","shared notification preferences reload ready","shared notification preferences reload result","shared notification preferences reloaded","shared notification locale","shared notification logout cleanup","shared notification inbox baseline","shared notification populated records","shared notification fixture titles","shared notification single read","shared notification bulk cancellation","shared notification bulk read","shared notification unread filter","administrator stale activity positive control","recruitment dashboard stale response positive control","recruitment dashboard request intercepted","recruitment dashboard logout discards stale response","pkaacv file preview","pkaacv cancellation resets consent","pkaacv reopened review fresh consent","pkaacv auth change resets review","pkaacv form edit fails closed","pkaacv expired review fails closed","pkaacv selected fields applied once","pkaacv native save persistence"]);
export function fixtureHtml(html,{key,identity,report,populated=false,reviewFixture=null,candidateVacancy=null,nativeCommunication=null,secondCandidate=null,cloudAlerts=null,pkaaCvImport=false,profileOverride=null}){
 if(cloudAlerts!==null){assert.ok(["create","verify"].includes(cloudAlerts));assert.equal(identity.role,"candidate");assert.match(identity.email,/^pkaajobs-storage-test-storage-other-[0-9a-f-]{36}@example\.invalid$/);assert.ok(!populated&&!reviewFixture&&!candidateVacancy&&!nativeCommunication&&!secondCandidate);}
 if(nativeCommunication!==null){
  assert.ok(['candidate','employer'].includes(identity.role)&&!populated&&reviewFixture===null&&candidateVacancy===null);
  assert.ok(fixtureUUID(nativeCommunication.applicationId));
  for(const value of [nativeCommunication.title,nativeCommunication.body])assert.ok(typeof value==='string'&&value.startsWith('Synthetic ')&&value.length<=2000);
 }
 if(secondCandidate!==null){
  assert.equal(identity.role,'candidate');assert.ok(candidateVacancy!==null&&nativeCommunication===null);
  assert.equal(secondCandidate.role,'candidate');assert.ok(fixtureUUID(secondCandidate.id)&&secondCandidate.id!==identity.id);
  assert.match(secondCandidate.email,/^pkaajobs-admin-test-candidate-[0-9a-f-]{36}@example\.invalid$/);
  assert.notEqual(secondCandidate.email,identity.email);assert.ok(secondCandidate.password.length>=32&&secondCandidate.password!==identity.password);
 }
 if(candidateVacancy!==null){assert.equal(identity.role,'candidate');assert.match(candidateVacancy.owner,/^[0-9a-f-]{36}$/i);}
 if(reviewFixture!==null){assert.equal(identity.role,'admin');for(const id of [reviewFixture.company,reviewFixture.owner,reviewFixture.request])assert.match(id,/^[0-9a-f-]{36}$/i);if(reviewFixture.publishVacancy===true)assert.match(reviewFixture.job,/^[0-9a-f-]{36}$/i);}
 assert.equal(typeof populated,'boolean');assert.ok(!populated||['candidate','employer'].includes(identity.role));
 assertPublishableKey(key);
 if(nativeCommunication?.sendBody){
  assert.equal(identity.role,'candidate');
  assert.match(identity.email,/^pkaajobs-storage-test-storage-owner-[0-9a-f-]{36}@example\.invalid$/);
  assert.equal(nativeCommunication.sendBody,'Synthetic native active message candidate');
  assert.equal(nativeCommunication.confirmRead,false);
 }else if(cloudAlerts===null){
  assert.match(identity.email,/^pkaajobs-admin-test-(admin|candidate|employer)-[0-9a-f-]{36}@example\.invalid$/);
  assert.ok(['admin','candidate','employer'].includes(identity.role)&&identity.email.startsWith('pkaajobs-admin-test-'+identity.role+'-'));
 }
 assert.match(identity.id,/^[0-9a-f-]{36}$/i);
 assert.ok(identity.password.length>=32);
 assert.match(report,/^\/result\/[0-9a-f-]{36}$/);
 html=once(html,"if(url.protocol!=='https:'||!/^[-a-z0-9]+\\.supabase\\.co$/.test(url.host))","if(url.origin!=='http://127.0.0.1:54321')");
 html=once(html,"if(!/^sb_publishable_[\\w-]+$/.test(key))","if(key!=="+literal(key)+")");
 html=once(html,"el('cloudUrl').value='https://oqpnpmlhmkrdrncczjgp.supabase.co';el('cloudKey').value='sb_publishable_2Sn2WF5avI9QO7lKWSapzQ_CRDaxjYn';","el('cloudUrl').value='http://127.0.0.1:54321';el('cloudKey').value="+literal(key)+";");
 html=once(html,'document.head.append(captchaScript);',"captchaToken='disposable-browser-fixture-only';");
 // Enable only the shared notification gate in the disposable in-memory document.
 if(cloudAlerts===null)html=once(html,'const sharedNotificationCenterReleased=false;','const sharedNotificationCenterReleased=true;');
 else html=once(html,'const candidateCloudAlertsReleased=false;','const candidateCloudAlertsReleased=true;');
 if(nativeCommunication!==null){
  html=once(html,'const integratedCommunicationReleased=false;','const integratedCommunicationReleased=true;');
  html=once(html,'const integratedInboxDashboardReleased=false;','const integratedInboxDashboardReleased=true;');
  // Keep the real client's HTTPS validation; translate its exact review URL
  // to an isolated same-origin route, never to a network-accessible backend.
  const transport="origin:'https://review.example.invalid',fetchImpl:(url,options)=>{const u=new URL(url);if(u.origin!=='https://review.example.invalid'||u.search||u.hash||!u.pathname.startsWith('/communication/'))throw Error('Unexpected fixture communication URL');return window.fetch('/native-communication'+u.pathname,options);}";
  for(const needle of [
   "origin:window.location.origin,document,root,applicationId:row.id,getSession,ensureSession,getLocale:()=>locale",
   "origin:window.location.origin,document,root:roots[role],getSession:()=>sessionFor(role),ensureSession,getLocale:()=>locale,loadDirectory:loadInboxDirectory"
  ])html=once(html,needle,needle.replace('origin:window.location.origin',transport));
 }
 // Test-only lexical bridge inside the existing closure; no production export or credential access.
 if(candidateVacancy!==null)html=once(html,"function selectedCloudJob(){","window.__pkaaBrowserVacancyId=()=>selectedCloudJob().cloudId;window.__pkaaBrowserOwnApplications=jobId=>{if(!fixtureUUIDForBrowser(jobId)||!canApplyAsCandidate())throw Error('Invalid candidate fixture');return api('/rest/v1/applications?select=id&job_id=eq.'+encodeURIComponent(jobId)+'&applicant_id=eq.'+encodeURIComponent(currentUser.id)+'&limit=1');};function fixtureUUIDForBrowser(id){return typeof id==='string'&&id.length===36&&/^[0-9a-f-]+$/i.test(id);} function selectedCloudJob(){");
 if(secondCandidate!==null)html=once(html,"async function manageCloudCareer(action){","window.__pkaaBrowserCareerRestore=()=>manageCloudCareer('restore');window.__pkaaBrowserForeignFixtureDenied=async(job,application)=>{const first="+JSON.stringify(identity.id)+",second="+JSON.stringify(secondCandidate.id)+";if(currentUser?.id!==second||account?.user?.id!==second||!canApplyAsCandidate()||!fixtureUUIDForBrowser(job)||!fixtureUUIDForBrowser(application))return false;const generation=sessionGeneration;const same=()=>generation===sessionGeneration&&currentUser?.id===second&&account?.user?.id===second;const applications=await api('/rest/v1/applications?select=id&applicant_id=eq.'+first+'&id=eq.'+application);const bookmarks=await api('/rest/v1/saved_jobs?select=user_id,job_id&user_id=eq.'+first+'&job_id=eq.'+job);if(!same()||!Array.isArray(applications)||applications.length||!Array.isArray(bookmarks)||bookmarks.length)return false;const response=await fetch(project+'/storage/v1/object/authenticated/application-documents/'+first+'/'+application+'/cv.pdf',{headers:{apikey:clientKey,Authorization:'Bearer '+account.access_token}});await response.body?.cancel();return same()&&[400,403,404].includes(response.status);};async function manageCloudCareer(action){");
 const csp='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; frame-src about: blob:; connect-src \'self\' http://127.0.0.1:54321; font-src data:; base-uri \'none\'; form-action \'none\'">';
 html=once(html,'<head>','<head>'+csp+'<script>fetch('+literal(report)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stage:"boot"})}).catch(()=>{});</script>');
 const script=`<script>window.addEventListener("load",async()=>{const fixture=${literal(identity)},report=${literal(report)},populated=${literal(populated)},reviewFixture=${literal(reviewFixture)},candidateVacancy=${literal(candidateVacancy)},nativeCommunication=${literal(nativeCommunication)},secondCandidate=${literal(secondCandidate)},cloudAlerts=${literal(cloudAlerts)},pkaaCvImport=${literal(pkaaCvImport)},profileOverride=${literal(profileOverride)};
 const el=id=>document.getElementById(id),check=(ok,label)=>{if(!ok)throw Error(label);};
 const allowedAssertions=${literal(browserAssertionLabels)};
 const persistedCvExpectation=(()=>{try{return JSON.parse(sessionStorage.getItem("pkaaCvImportExpected")||"null");}catch{return null;}})();
 const profileFields=profileOverride??persistedCvExpectation??{profName:"Synthetic browser candidate "+report.slice(-8),profLocation:"Phnom Penh",prof_skills:"Synthetic browser skills "+report.slice(-8)};
 const profileFieldsMatch=()=>Object.entries(profileFields).every(([id,value])=>el(id).value===value);

 async function verifyPkaaCvImport(){
  const root=el("pkaateamCvImport");
  await until(()=>root?.querySelector("#pkaateamCvFile")&&root.querySelector('[role="status"]'),"pkaacv file preview");
  const {buildCvHandoff}=await import("/integrations/pkaateam/handoff-v1.mjs");
  const suffix=fixture.id.slice(-8);
  const imported={fullName:"Synthetic PkaaCV Candidate "+suffix,headline:"Synthetic handoff engineer",email:"pkaacv-source@example.invalid",phone:"099000111",location:"Kampong Cham",summary:"Synthetic imported biography",skills:"Synthetic PkaaCV skills "+suffix,experiences:[{title:"QA Engineer",company:"Example Labs",period:"2024–2026",details:"Synthetic handoff experience"}],education:[{qualification:"BSc",institution:"Example College",year:"2023"}]};
  const fileInput=root.querySelector("#pkaateamCvFile"),approval=root.querySelector("#pkaateamCvConfirm");
  const apply=[...root.querySelectorAll("button")].find(node=>node.textContent==="Add selected fields to form");
  const clear=[...root.querySelectorAll("button")].find(node=>node.textContent==="Clear import review");
  check(Boolean(fileInput&&approval&&apply&&clear),"pkaacv file preview");
  const selectFile=async file=>{
   const transfer=new DataTransfer();transfer.items.add(file);fileInput.files=transfer.files;
   fileInput.dispatchEvent(new Event("change",{bubbles:true}));
   await until(()=>root.querySelectorAll("pre").length>0,"pkaacv file preview");
  };
  const makeFile=(now)=>{
   const handoff=buildCvHandoff({profile:imported,consentConfirmed:true,now});
   return {handoff,file:new File([JSON.stringify(handoff)],"synthetic-pkaacv-handoff.json",{type:"application/json"})};
  };
  const fresh=makeFile(new Date());
  await selectFile(fresh.file);
  check(root.querySelector("pre")?.textContent===imported.fullName,"pkaacv file preview");
  approval.checked=true;approval.dispatchEvent(new Event("change",{bubbles:true}));
  check(!apply.disabled,"pkaacv file preview");
  clear.click();
  check(root.querySelectorAll("pre").length===0&&!approval.checked&&apply.disabled,"pkaacv cancellation resets consent");
  await selectFile(fresh.file);
  check(!approval.checked&&apply.disabled,"pkaacv reopened review fresh consent");
  approval.checked=true;approval.dispatchEvent(new Event("change",{bubbles:true}));
  check(!apply.disabled,"pkaacv auth change resets review");
  window.dispatchEvent(new Event("pkaa-business-auth-change"));
  check(root.querySelectorAll("pre").length===0&&!approval.checked&&apply.disabled&&fileInput.value==="","pkaacv auth change resets review");

  // A native edit after preview invalidates the review and must survive.
  await selectFile(fresh.file);
  const oldPhone=el("profPhone").value;
  approval.checked=true;approval.dispatchEvent(new Event("change",{bubbles:true}));
  el("profPhone").value="Synthetic candidate edit after preview";
  apply.click();
  await until(()=>root.querySelector('[role="status"]')?.textContent.includes("Import was not applied"),"pkaacv form edit fails closed");
  check(el("profName").value===profileFields.profName&&el("profPhone").value==="Synthetic candidate edit after preview","pkaacv form edit fails closed");
  el("profPhone").value=oldPhone;

  // Freeze the browser clock only during this isolated import review to prove
  // that expiry is checked again at apply, not only when the file is opened.
  const NativeDate=window.Date;let fakeNow=NativeDate.now();
  window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[fakeNow]));}static now(){return fakeNow;}};
  try{
   const issued=makeFile(new window.Date(fakeNow));
   await selectFile(issued.file);
   fakeNow=Date.parse(issued.handoff.expiresAt)+1;
   approval.checked=true;approval.dispatchEvent(new Event("change",{bubbles:true}));
   const before=el("profName").value;
   apply.click();
   await until(()=>root.querySelector('[role="status"]')?.textContent.includes("Import was not applied"),"pkaacv expired review fails closed");
   check(el("profName").value===before&&el("profPhone").value===oldPhone,"pkaacv expired review fails closed");
  }finally{window.Date=NativeDate;}

  // Apply only two selected fields, then persist them through the native
  // Save Profile form. The handoff adapter itself never writes to storage.
  const accepted=makeFile(new Date());
  await selectFile(accepted.file);
  for(const box of root.querySelectorAll('input[type="checkbox"]')){
   if(box.id!=="pkaateamCvConfirm")box.checked=box.value==="full_name"||box.value==="skills";
  }
  approval.checked=true;approval.dispatchEvent(new Event("change",{bubbles:true}));
  check(!apply.disabled,"pkaacv file preview");
  apply.click();
  await until(()=>root.querySelector('[role="status"]')?.textContent.includes("Selected fields added to the form"),"pkaacv selected fields applied once");
  check(el("profName").value===imported.fullName&&el("prof_skills").value===imported.skills&&el("profPhone").value===oldPhone&&el("profEmail").value===fixture.email&&el("profRole").value==="candidate","pkaacv selected fields applied once");
  check(apply.disabled&&root.querySelectorAll("pre").length===0,"pkaacv selected fields applied once");
  profileFields.profName=imported.fullName;profileFields.prof_skills=imported.skills;
  sessionStorage.setItem("pkaaCvImportExpected",JSON.stringify(profileFields));
  el("profileForm").requestSubmit();
  await until(()=>!el("profileModal").classList.contains("open")&&currentUser?.name===imported.fullName&&currentUser?.skills===imported.skills,"pkaacv native save persistence");
  check(currentUser?.location===profileFields.profLocation,"pkaacv native save persistence");
 }

 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 async function until(test,label){for(let i=0;i<160;i++){if(test())return;await pause(150);}throw Error(label);}
 async function notify(stage){await fetch(report,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stage}),signal:AbortSignal.timeout(5000)});}
 async function finish(ok,stage,assertion){await fetch(report,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok,stage,assertion}),signal:AbortSignal.timeout(5000)});}
 function verify(){check(currentUser?.id===fixture.id,"identity");check(currentUser?.rolesVerified===true&&currentUser.verifiedRoles.length===1&&hasVerifiedRole(fixture.role),"role");check(canApplyAsCandidate()===(fixture.role==="candidate"),"candidate capability");check(canPostAsEmployer()===(fixture.role==="employer"),"employer capability");check(el("adminMenuEntry").hidden===(fixture.role!=="admin"),"admin visibility");check(el("employerDashboard").hidden===(fixture.role!=="employer"),"employer visibility");check(el("adminAccountSuspend").matches(":disabled")&&el("adminAccountRestore").matches(":disabled"),"protected operations disabled");}
 function verifyLocaleAndAccessibility(){
 for(const [lang,key] of [["km","profileKm"],["zh-Hans","profileZh"],["en","profileEn"]]){
  setLocale(lang);check(document.documentElement.lang===lang,"document language");
  const entry=el("adminMenuEntry");check(entry.dataset[key]&&entry.textContent===entry.dataset[key],"localized admin entry");
  check(currentUser?.rolesVerified===true&&hasVerifiedRole(fixture.role),"role survives locale");
 }
 for(const id of ["heroSearchKeyword","heroSearchLocation"]){
  const node=el(id);check(node.getBoundingClientRect().height>=44,"touch target");
 }

 if(fixture.role==="candidate"){
  for(const id of ["profName","profEmail","profPhone","profRole","profDiscipline","profExp"]){
   const node=el(id);check(node&&node.labels?.length>0&&[...node.labels].some(label=>label.htmlFor===id&&label.textContent.trim()),"candidate profile label");
  }
  for(const id of ["candidateCvUpload","candidateCvDownload","candidateCvDelete","candidateCvPreview"]){
   const node=el(id);check(node&&node.closest(".candidate-cv-actions")&&parseFloat(getComputedStyle(node).minHeight)>=44,"candidate CV control layout");
  }
  check(el("candidateCvFrame").getAttribute("sandbox")===""&&el("candidateCvFrame").getAttribute("referrerpolicy")==="no-referrer","private preview isolation attributes");
 }

 if(fixture.role==="employer"){
  for(const id of ["companySelect","companyName","companyDescription","companyIndustry","companyAddress","companyWebsite","companyLogoFile","companyVerificationFile"]){
   const node=el(id);check(node&&node.labels?.length>0&&[...node.labels].some(label=>label.htmlFor===id&&label.textContent.trim()),"employer company field label");
   check(parseFloat(getComputedStyle(node).minHeight)>=44,"employer company control sizing");
  }
  for(const id of ["recruitmentWorkspaceRefresh","recruitmentWorkspaceExport","employerVacanciesRefresh","companyVerificationSubmit","companySave"]){
   const node=el(id);check(node&&parseFloat(getComputedStyle(node).minHeight)>=44,"employer action sizing");
  }
  check(el("companyVerificationFile").accept==="application/pdf","private verification file type");
 }

 if(fixture.role==="admin"){
  const center=el("adminControlCenter"),nav=center.querySelector("nav");
  check(nav&&nav.querySelectorAll("a").length>=10,"admin navigation");
  for(const link of nav.querySelectorAll("a")){
   check(link.hash&&el(link.hash.slice(1))&&parseFloat(getComputedStyle(link).minHeight)>=44,"admin navigation target");
  }
  for(const id of ["adminOverviewRefresh","adminIntegratedRefresh","adminIncidentRefresh","adminVerificationRefresh","adminVacancyRefresh"]){
   const node=el(id);check(node&&parseFloat(getComputedStyle(node).minHeight)>=44,"admin control sizing");
  }
 }
 for(const id of ["adminAccountSuspend","adminAccountRestore","adminReconciliationLookup"]){
  check(el(id)?.matches(":disabled"),"protected admin controls remain disabled");
 }
 check(el("jobList").getAttribute("aria-live")==="polite","result announcement");
 const nav=performance.getEntriesByType("navigation")[0];
 check(nav&&Number.isFinite(nav.domContentLoadedEventEnd)&&nav.domContentLoadedEventEnd>=0,"navigation timing available");
 }

 function verifyRecruitmentEntryBoundaries(activeRole){
  const sample=jobs.find(job=>Number.isSafeInteger(job.id)&&!isExpired(job));
  check(Boolean(sample),"cross-role recruitment entry denied");
  if(activeRole!=="candidate"){
   openApply(sample.id);
   check(!el("applyModal").classList.contains("open"),"cross-role recruitment entry denied");
  }
  if(activeRole!=="employer"){
   handlePostJobNav();
   check(!el("postModal").classList.contains("open"),"cross-role recruitment entry denied");
  }
 }
 function verifyWorkspaceVisibility(activeRole){
  for(const [id,role] of [["candidateDashboard","candidate"],["employerDashboard","employer"],["companyWorkspace","employer"],["employerVacancies","employer"],["adminControlCenter","admin"],["adminVerificationWorkspace","admin"],["adminVacancyWorkspace","admin"]]){
   check(el(id).hidden===(activeRole!==role),"workspace role visibility");
  }
 }
 function syntheticCv(){
  const nl=String.fromCharCode(10),objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"];
  let pdf="%PDF-1.4"+nl+"% Synthetic acceptance only "+report.slice(-8)+nl;
  const offsets=[];
  for(const [i,body] of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+" 0 obj"+nl+body+nl+"endobj"+nl;}
  const xref=pdf.length;
  pdf+="xref"+nl+"0 4"+nl+"0000000000 65535 f "+nl+offsets.map(offset=>String(offset).padStart(10,"0")+" 00000 n "+nl).join("")+"trailer"+nl+"<< /Size 4 /Root 1 0 R >>"+nl+"startxref"+nl+xref+nl+"%%EOF"+nl;
  return pdf;
 }
 function selectCv(bytes){
  const transfer=new DataTransfer();
  transfer.items.add(new File([bytes],"synthetic-acceptance.pdf",{type:"application/pdf"}));
  el("candidateCvFile").files=transfer.files;
 }
 async function verifyCvUpload(){
  selectCv("not a PDF");el("candidateCvUpload").click();
  await until(()=>!el("candidateCvUpload").disabled&&el("candidateCvStatus").textContent==="Invalid PDF signature.","candidate CV invalid file rejected");
  selectCv(syntheticCv());el("candidateCvUpload").click();
  await until(()=>!el("candidateCvUpload").disabled&&el("candidateCvStatus").textContent==="CV saved."&&el("candidateCvFile").files.length===0,"candidate CV uploaded");
 }
 async function verifyCvPreview(){
  el("candidateCvPreview").click();
  await until(()=>!el("candidateCvPreview").disabled&&!el("candidateCvPreviewPanel").hidden&&el("candidateCvFrame").getAttribute("src")?.startsWith("blob:"),"candidate CV preview opened");
  el("candidateCvClosePreview").click();
  check(el("candidateCvPreviewPanel").hidden&&!el("candidateCvFrame").hasAttribute("src"),"candidate CV preview closed");
 }
 async function verifyCvDeletion(){
  // A bounded confirmation stub exists only in the disposable browser fixture.
  const original=window.confirm;
  let prompts=0;
  try{
   window.confirm=message=>{check(message==="Delete your private CV?","candidate CV deletion cancelled");prompts++;return false;};
   el("candidateCvDelete").click();
   await until(()=>!el("candidateCvDelete").disabled,"candidate CV deletion cancelled");
   check(prompts===1,"candidate CV deletion cancelled");
   await verifyCvPreview();
   window.confirm=message=>{check(message==="Delete your private CV?","candidate CV deleted");prompts++;return true;};
   el("candidateCvDelete").click();
   await until(()=>!el("candidateCvDelete").disabled&&el("candidateCvStatus").textContent==="CV deleted.","candidate CV deleted");
   check(prompts===2,"candidate CV deleted");
  }finally{window.confirm=original;}
  el("candidateCvPreview").click();
  await until(()=>!el("candidateCvPreview").disabled&&el("candidateCvStatus").textContent==="CV operation failed. Sign in again or retry.","candidate CV absent after deletion");
  check(el("candidateCvPreviewPanel").hidden&&!el("candidateCvFrame").hasAttribute("src"),"candidate CV absent after deletion");
 }
 // CAN-R05-I-C03: use synthetic markers only, never report their contents.
 function seedAiPrivacyWorkspace(){
  for(const id of ["smartResume","smartDraft","smartText","smartPreferLocation","smartPreferIndustry","smartPreferLevel"])el(id).value="Synthetic private workspace marker";
  el("smartPreferType").value="Full-time";el("smartPreferMode").value="Remote";
  el("smartCareerAlerts").checked=true;
  for(const id of ["smartRecommendResults","smartCareerResults","smartCareerStatus","smartRecommendStatus","smartMatch","smartTranslation","smartPreparationText"])el(id).textContent="Synthetic private workspace marker";
  el("smartDraftBox").hidden=false;el("smartPreparation").hidden=false;el("smartPreparation").open=true;
  el("smartOnline").hidden=false;el("smartOnline").setAttribute("href","https://example.invalid/");
  check(el("smartResume").value!==""&&el("smartDraft").value!==""&&el("smartText").value!==""&&el("smartCareerResults").textContent!==""&&el("smartRecommendResults").textContent!==""&&el("smartCareerAlerts").checked&&el("smartOnline").hasAttribute("href"),"AI private workspace marker seeded");
 }
 function verifyAiPrivacyWorkspace(label){
  check(["smartResume","smartDraft","smartText","smartPreferLocation","smartPreferType","smartPreferMode","smartPreferIndustry","smartPreferLevel"].every(id=>el(id).value==="")&&["smartRecommendResults","smartCareerResults","smartCareerStatus","smartRecommendStatus","smartMatch","smartTranslation","smartPreparationText"].every(id=>el(id).textContent==="")&&!el("smartCareerAlerts").checked&&el("smartDraftBox").hidden&&el("smartPreparation").hidden&&!el("smartPreparation").open&&el("smartOnline").hidden&&!el("smartOnline").hasAttribute("href"),label);
 }
 // CAN-R05-I-C-FINAL: exercise the real translation handler in the same
 // authenticated browser as the private application and account-switch journey.
 // Intercept the navigation only; no external provider receives fixture text.
 function verifyExternalTranslationConsent(){
  const confirm=window.confirm,open=window.open,originalLocale=document.documentElement.lang;
  const resume=el("smartResume"),draft=el("smartDraft"),input=el("smartText"),from=el("smartFrom"),to=el("smartTo"),link=el("smartOnline");
  const previous=[resume.value,draft.value,input.value,from.value,to.value];
  const update=()=>input.dispatchEvent(new Event("input"));
  let prompts=0;const navigations=[];
  try{
   window.open=(...args)=>{navigations.push(args);return null;};
   resume.value="Synthetic private CV boundary";draft.value="Synthetic private draft boundary";
   for(const [language,text] of [["en","Synthetic public translation"],["km","សួស្តី"],["zh-Hans","你好"]]){
    setLocale(language);from.value=language==="km"?"km":language==="zh-Hans"?"zh-CN":"en";to.value=language==="en"?"km":"en";input.value=text;update();
    check(!link.hidden&&link.getAttribute("href")==="https://translate.google.com/","AI external translation private data boundary");
    const before=navigations.length,priorPrompts=prompts;
    window.confirm=()=>{prompts++;return false;};link.click();
    check(prompts===priorPrompts+1&&navigations.length===before,"AI external translation cancellation");
    window.confirm=()=>{prompts++;input.value=text+" changed";update();return true;};link.click();
    check(prompts===priorPrompts+2&&navigations.length===before,"AI external translation stale consent");
    input.value=text;update();
    window.confirm=()=>{prompts++;return true;};link.click();
    check(prompts===priorPrompts+3&&navigations.length===before+1,"AI external translation exact consent");
    const [target,windowTarget,features]=navigations[before],url=new URL(target);
    check(url.origin==="https://translate.google.com"&&url.pathname==="/"&&url.searchParams.get("text")===text&&url.searchParams.get("sl")===from.value&&url.searchParams.get("tl")===to.value&&url.searchParams.get("op")==="translate"&&windowTarget==="_blank"&&features==="noopener,noreferrer","AI external translation exact consent");
    check(!url.href.includes(encodeURIComponent(resume.value))&&!url.href.includes(encodeURIComponent(draft.value))&&link.getAttribute("href")==="https://translate.google.com/","AI external translation private data boundary");
   }
  }finally{
   window.confirm=confirm;window.open=open;setLocale(originalLocale);
   [resume.value,draft.value,input.value,from.value,to.value]=previous;update();
  }
 }
 // CAN-R05-I-C-FINAL: observe actual fetch operations without retaining headers,
 // bodies, raw URLs, identifiers or credentials. Never alter provider responses.
 function observeApplicationTransfer(){
  const original=window.fetch,events=[];
  window.fetch=function(input,init){
   const url=new URL(typeof input==="string"||input instanceof URL?input:input.url,location.href);
   const method=(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
   if(url.origin==="http://127.0.0.1:54321"){
    const p=url.pathname;
    if(p.startsWith("/storage/v1/object/authenticated/candidate-cvs/")&&method==="GET")events.push("private-read");
    else if(p.startsWith("/storage/v1/object/application-documents/")&&method==="POST")events.push("attachment-write");
    else if(p==="/rest/v1/rpc/submit_application_with_cv_verified"&&method==="POST")events.push("application-submit");
    else if(p==="/rest/v1/applications"&&method==="GET"&&url.searchParams.get("select")==="id"&&url.searchParams.has("job_id")&&url.searchParams.has("applicant_id"))events.push("duplicate-check");
   }
   return original.apply(this,arguments);
  };
  return {events,restore:()=>{window.fetch=original;}};
 }
 // CAN-R06: exercise actual dashboard navigation across modal boundaries.
 function openCandidateDashboard(){
  const dialog=el("pkaiTools");if(!dialog.open)dialog.showModal();
  el("cloudSettings").open=true;el("candidateDashboard").open=true;
 }
 function verifyProfileDashboardLink(){
  const label="candidate dashboard profile navigation",summary="candidate saved completeness summary";
  openCandidateDashboard();
  const out=el("candidateProfileCompleteness"),button=out.querySelector("button");
  check(button?.textContent==="Edit profile"&&button.getClientRects().length>0,label);
  button.click();
  check(!el("pkaiTools").open&&el("profileModal").classList.contains("open")&&document.activeElement===el("profName")&&profileFieldsMatch(),label);
  const fields=["profName","profPhone","profLocation","profBio","profDiscipline","profExp","prof_education","prof_employment_history","prof_skills","prof_qualifications","prof_job_preferences"];
  const expected=Math.round(fields.filter(id=>el(id).value.trim()).length*100/11);
  check(Number(el("profileCompleteness").value)===expected&&out.querySelector("p")?.textContent==="Saved profile completeness — "+expected+"%",summary);
  const saved=el("profBio").value;el("profBio").value=saved?"":"Synthetic unsaved profile edit";el("profBio").dispatchEvent(new Event("input",{bubbles:true}));
  check(out.querySelector("p")?.textContent==="Saved profile completeness — "+expected+"%",summary);
  el("profBio").value=saved;el("profBio").dispatchEvent(new Event("input",{bubbles:true}));
  closeModal("profileModal");
 }
 async function verifyPublishedBookmark(restored=false){
  const label="candidate published bookmark persistence",navigation="candidate saved dashboard navigation";
  const title="Synthetic browser vacancy "+candidateVacancy.owner,out=el("homeSharedVacancyCards"),sync=el("savedCloudRefresh");
  resetJobs();sync.click();
  const card=()=>[...out.querySelectorAll("article")].find(a=>a.querySelector("h3")?.textContent===title);
  const bookmark=()=>card()?.querySelector("button.btn-bookmark");
  await until(()=>!sync.disabled&&Boolean(bookmark())&&el("savedCloudStatus").textContent.includes("Saved vacancies synchronized."),label);
  check(bookmark().getAttribute("aria-pressed")===String(restored),label);
  if(!restored){
   bookmark().click();
   await until(()=>bookmark()?.getAttribute("aria-pressed")==="true"&&el("savedCloudStatus").textContent==="Bookmark synchronized.",label);
  }
  openCandidateDashboard();
  const summary=el("candidateSavedJobsSummary"),link=summary.querySelector("button");
  check(summary.querySelector("p")?.textContent==="Saved bookmark records (device and account) — 1"&&link?.getClientRects().length>0,navigation);
  link.click();
  check(!el("pkaiTools").open&&document.activeElement===el("jobsSectionHeading")&&showingOnlySaved&&card()&&bookmark()?.getAttribute("aria-pressed")==="true",navigation);
  if(restored){
   bookmark().click();
   await until(()=>!card()&&el("savedCloudStatus").textContent==="Bookmark synchronized.",label);
   check(summary.querySelector("p")?.textContent==="Saved bookmark records (device and account) — 0",label);
  }
  resetJobs();
 }
 async function verifyCandidatePublishedVacancy(){
  stage="candidate-discovery";await notify(stage);
  const title="Synthetic browser vacancy "+candidateVacancy.owner,company="Synthetic browser company "+candidateVacancy.owner;
  const refresh=el("homeSharedRefresh"),out=el("homeSharedVacancyCards");
  refresh.click();
  const find=()=>[...out.querySelectorAll("article")].filter(a=>a.querySelector("h3")?.textContent===title);
  await until(()=>!refresh.disabled&&find().length===1,"candidate published vacancy discovery");
  const card=find()[0];
  check(card.textContent.includes(company)&&card.textContent.includes("Phnom Penh")&&card.textContent.includes("Verified employer"),"candidate published vacancy discovery");
  const open=[...card.querySelectorAll("button")].find(b=>b.textContent==="Open application assistant");
  check(Boolean(open)&&!open.disabled,"candidate published vacancy assistant selection");
  open.click();
  check(el("pkaiTools").open&&el("smartJob").selectedOptions[0]?.textContent==="[Shared] "+title+" — "+company+" · Phnom Penh","candidate published vacancy assistant selection");
  const aiLabel="candidate AI assistant browser consent";
  el("smartResume").value="";el("smartResume").dispatchEvent(new Event("input"));
  el("smartUseProfileSkills").click();
  check(el("smartResume").value===profileFields.prof_skills,aiLabel);
  el("smartRecommend").click();
  check(el("smartRecommendStatus").textContent.includes("Loaded published vacancies checked"),aiLabel);
  // CAN-R05-I-C03: match the real employer-created, administrator-approved vacancy.
  const matchLabel="candidate multilingual published recommendation";
  const staleLabel="candidate stale recommendation browser rejection";
  stage="candidate-matching";await notify(stage);
  const target=window.__pkaaBrowserVacancyId();
  for(const [language,skills] of [["en","Project Management"],["km","ការគ្រប់គ្រងគម្រោង"],["zh-Hans","项目管理"]]){
   setLocale(language);
   el("smartResume").value=skills;el("smartResume").dispatchEvent(new Event("input"));
   el("smartRecommend").click();
   const match=()=>[...el("smartRecommendResults").querySelectorAll("article button")].find(b=>b.textContent.startsWith(title+" — "+company+" · 1/1"));
   check(Boolean(match()),matchLabel);
   const stale=match();
   el("smartResume").value="Unrelated synthetic skill";el("smartResume").dispatchEvent(new Event("input"));
   check(!stale.isConnected,staleLabel);
   const previous=el("smartJob").value;await stale.onclick();
   check(el("smartJob").value===previous&&!el("smartDraft").value,staleLabel);
   el("smartResume").value=skills;el("smartResume").dispatchEvent(new Event("input"));
   el("smartRecommend").click();
   const choice=match();check(Boolean(choice),matchLabel);
   check(await choice.onclick()===true&&window.__pkaaBrowserVacancyId()===target,matchLabel);
  }
  setLocale("en");el("smartResume").value="";el("smartResume").dispatchEvent(new Event("input"));
  el("smartUseProfileSkills").click();
  check(el("smartResume").value===profileFields.prof_skills,aiLabel);

  stage="candidate-consent";await notify(stage);
  const priorConfirm=window.confirm,transfer=observeApplicationTransfer();let prompts=0;
  try{
   window.confirm=()=>{prompts++;return false;};
   for(const language of ["en","km","zh-Hans"]){
    setLocale(language);
    el("smartDraft").value="";
    el("smartCompare").click();
    check(!el("smartDraftBox").hidden&&el("smartDraft").value.includes(title)&&!el("smartDraft").value.includes(profileFields.prof_skills),aiLabel);
   }
   setLocale("en");el("smartDraft").value="";el("smartCompare").click();
   el("cloudSubmit").click();
   await until(()=>!el("cloudSubmit").disabled&&el("cloudStatus").textContent.includes("Replace the application message placeholders"),aiLabel);
   check(prompts===0,aiLabel);
   check(transfer.events.length===0,"AI submission consent network boundary");
   el("smartDraft").value="Synthetic candidate AI browser consent cancellation";
   el("cloudSubmit").click();
   await until(()=>!el("cloudSubmit").disabled&&prompts===1,aiLabel);
   check(el("smartDraft").value==="Synthetic candidate AI browser consent cancellation",aiLabel);
   check(transfer.events.length===0,"AI submission consent network boundary");
   const existing=await window.__pkaaBrowserOwnApplications(target);
   check(Array.isArray(existing)&&existing.length===0,aiLabel);
  }finally{transfer.restore();window.confirm=priorConfirm;setLocale("en");el("smartResume").value="";el("smartResume").dispatchEvent(new Event("input"));}
  verifyExternalTranslationConsent();
  el("pkaiTools").close();
 }
 let firstCandidateApplication=null,staleNoticeAction=null;
 async function verifyPositiveCandidateApplication(){
  stage="candidate-positive-submission";await notify(stage);
  const label="candidate positive PDF submission",duplicate="candidate duplicate PDF submission denied",history="candidate submitted application history";
  const title="Synthetic browser vacancy "+candidateVacancy.owner,company="Synthetic browser company "+candidateVacancy.owner;
  const refresh=el("homeSharedRefresh"),out=el("homeSharedVacancyCards");
  refresh.click();
  const card=()=>[...out.querySelectorAll("article")].find(a=>a.querySelector("h3")?.textContent===title);
  await until(()=>!refresh.disabled&&Boolean(card()),label);
  const open=[...card().querySelectorAll("button")].find(b=>b.textContent==="Open application assistant");
  check(Boolean(open)&&!open.disabled,label);open.click();
  const target=window.__pkaaBrowserVacancyId();
  check(el("pkaiTools").open&&el("smartJob").selectedOptions[0]?.textContent==="[Shared] "+title+" — "+company+" · Phnom Penh",label);
  check((await window.__pkaaBrowserOwnApplications(target)).length===0,label);
  el("smartDraft").value="Synthetic candidate AI browser positive submission";
  const original=window.confirm,transfer=observeApplicationTransfer();let prompts=0;
  try{
   window.confirm=message=>{check(message==="Submit your saved private PDF CV and application message to "+company+"? A separate copy will be shared.",label);check(transfer.events.length===0,"AI submission consent network boundary");prompts++;return true;};
   el("cloudSubmit").click();
   const success="Application submitted to "+company+". Reference: ";
   await until(()=>!el("cloudSubmit").disabled&&el("cloudStatus").textContent.startsWith(success),label);
   const id=el("cloudStatus").textContent.slice(success.length);
   firstCandidateApplication={id,job:target};
   check(transfer.events.join("|")==="duplicate-check|private-read|attachment-write|application-submit","AI submission exact private transfer");
   const rows=await window.__pkaaBrowserOwnApplications(target);
   check(prompts===1&&rows.length===1&&rows[0].id===id,label);
   transfer.events.length=0;
   el("cloudSubmit").click();
   await until(()=>!el("cloudSubmit").disabled&&el("cloudStatus").textContent.includes("Application already exists or could not be checked."),duplicate);
   check(transfer.events.join("|")==="duplicate-check","AI duplicate submission no private transfer");
   const after=await window.__pkaaBrowserOwnApplications(target);
   check(prompts===2&&after.length===1&&after[0].id===id,duplicate);
   stage="candidate-positive-history";await notify(stage);
   const noticeLabel="candidate notification history navigation",readLabel="candidate notification read persistence";
   const inbox=el("sharedCandidateNotificationRoot"),badge=el("sharedNotificationHeaderBadge");
   const findButton=(root,label)=>[...root.querySelectorAll("button")].find(b=>b.textContent===label);
   const notice=()=>[...inbox.querySelectorAll("li")].find(n=>n.querySelector("strong")?.textContent==="Application submitted");
   const ready=()=>findButton(inbox,"Refresh")&&!findButton(inbox,"Refresh").disabled;
   await until(ready,noticeLabel);findButton(inbox,"Refresh").click();
   await until(()=>ready()&&notice()&&badge.textContent==="1"&&inbox.textContent.includes("Unread in account: 1"),noticeLabel);
   check(inbox.querySelectorAll("li").length===1&&notice().textContent.includes(title),noticeLabel);
   const openNotice=findButton(notice(),"View my applications");check(Boolean(openNotice),noticeLabel);
   openNotice.click();
   await until(()=>el("cloudRecords").textContent.includes(id)&&el("cloudRecords").textContent.includes("My own applications only")&&document.activeElement===el("cloudRecords"),noticeLabel);
   check(badge.textContent==="1"&&Boolean(findButton(notice(),"Mark as read")),readLabel);
   findButton(notice(),"Mark as read").click();
   await until(()=>ready()&&notice()&&badge.hidden&&inbox.textContent.includes("Unread in account: 0")&&!findButton(notice(),"Mark as read"),readLabel);
   findButton(inbox,"Refresh").click();await until(()=>ready()&&notice()&&badge.hidden&&!findButton(notice(),"Mark as read"),readLabel);
   staleNoticeAction=findButton(notice(),"View my applications");
   el("candidateNotificationRefresh").click();
   const legacy=el("candidateNotificationRecords");
   await until(()=>!el("candidateNotificationRefresh").disabled&&Boolean(findButton(legacy,"View my applications")),noticeLabel);
   findButton(legacy,"View my applications").click();
   await until(()=>el("cloudRecords").textContent.includes(id)&&el("cloudRecords").textContent.includes("My own applications only")&&document.activeElement===el("cloudRecords"),noticeLabel);
   el("cloudHistory").click();
   await until(()=>el("cloudRecords").textContent.includes(id)&&el("cloudRecords").textContent.includes(title)&&el("cloudRecords").textContent.includes("Submitted"),history);
   stage="candidate-dashboard-populated";await notify(stage);
   const metricLabel="candidate populated dashboard history",metrics=el("candidateDashboardMetrics");
   openCandidateDashboard();
   el("candidateDashboardRefresh").click();
   const cards=()=>[...metrics.querySelectorAll("article")];
   await until(()=>!el("candidateDashboardRefresh").disabled&&cards().length===10&&cards()[0].querySelector("strong")?.textContent==="1",metricLabel);
   check(cards().slice(0,9).map(c=>c.querySelector("strong")?.textContent).join("|")==="1|0|1|0|0|0|0|0|0"&&cards()[9].textContent.includes("In progress: 1")&&cards()[9].textContent.includes("Closed: 0"),metricLabel);
   cards()[2].querySelector("button").click();
   await until(()=>el("cloudRecords").textContent.includes("My own applications only")&&el("cloudRecords").textContent.includes(id)&&el("cloudRecords").querySelector("select")?.value==="submitted",metricLabel);
   cards()[7].querySelector("button").click();
   await until(()=>el("cloudRecords").textContent.includes("No applications on this page.")&&el("cloudRecords").querySelector("select")?.value==="rejected"&&!el("cloudRecords").textContent.includes(id),metricLabel);
  }finally{transfer.restore();window.confirm=original;el("smartResume").value="";el("smartResume").dispatchEvent(new Event("input"));if(el("pkaiTools").open)el("pkaiTools").close();}
 }
 async function verifySampleApplication(){
  const sample=jobs.find(job=>Number.isSafeInteger(job.id)&&!isExpired(job));
  check(sample&&myApplications.length===0,"sample application opened");
  openApply(sample.id);
  check(el("applyModal").classList.contains("open")&&el("candidateEmail").readOnly&&el("candidateEmail").value===fixture.email&&el("candidateName").value===profileFields.profName,"sample application opened");
  el("candidatePhone").value="000000000";el("candidateMessage").value="Synthetic browser acceptance only";
  el("applySavedCv").click();
  await until(()=>!el("applySavedCv").disabled&&el("candidateCV").files.length===1,"sample application saved CV selected");
  check(await el("candidateCV").files[0].text()===syntheticCv()&&el("applySavedCvStatus").textContent.includes("not sent to the employer"),"sample application saved CV selected");
  el("applyForm").requestSubmit();
  await until(()=>!el("applyModal").classList.contains("open")&&myApplications.length===1,"sample application saved locally");
  const record=myApplications[0],stored=JSON.parse(localStorage.getItem(applicationStorageKey(fixture.id))||"[]");
  check(record.applicantId===fixture.id&&record.jobId===sample.id&&record.candidateEmail===fixture.email&&stored.length===1&&stored[0].reference===record.reference&&el("toast").textContent.includes("not sent to the employer"),"sample application saved locally");
  const docs=await documentStore("get",record.reference);
  check(docs?.length===1&&await docs[0].text()===syntheticCv(),"sample application attachment retained");
  check(/^PJ-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/.test(record.reference),"sample application saved locally");
  openApply(sample.id);
  check(el("candidateMessage").value===""&&el("candidateCV").files.length===0&&el("candidateEmail").value===fixture.email,"sample application opened");
  el("candidatePhone").value="000000000";
  // The persisted duplicate check must remain effective even if the local in-memory list is stale.
  const originalRows=myApplications;
  try{
   myApplications=[];
   // Preserve the actual rate limiter: wait for its normal interval before the duplicate attempt.
   await until(()=>Date.now()-Math.max(submissionTimes.get(el("applyForm").id)||0,readLocal("pkaajobs_rate_"+el("applyForm").id,0)||0)>=15000,"sample application saved locally");
   el("applyForm").requestSubmit();
   await until(()=>!el("applyForm").querySelector("[type=submit]").disabled&&el("toast").textContent.includes("Could not save the application in this browser."),"sample application saved locally");
   check(JSON.parse(localStorage.getItem(applicationStorageKey(fixture.id))||"[]").length===1&&el("applyModal").classList.contains("open"),"sample application saved locally");
   const retained=await documentStore("get",record.reference);
   check(retained?.length===1&&await retained[0].text()===syntheticCv(),"sample application attachment retained");
  }finally{myApplications=originalRows;closeModal("applyModal");}
  sessionStorage.setItem("pkaaSampleAcceptanceReference",record.reference);
 }
 async function verifySampleWithdrawal(){
  const reference=sessionStorage.getItem("pkaaSampleAcceptanceReference");
  check(reference&&myApplications.length===1&&myApplications[0].reference===reference&&myApplications[0].applicantId===fixture.id,"sample application restored");
  openApplicationsModal();check(el("applicationsList").textContent.includes(reference),"sample application restored");
  const docs=await documentStore("get",reference);
  check(docs?.length===1&&await docs[0].text()===syntheticCv(),"sample application attachment retained");
  const button=()=>el("applicationsList").querySelector("button[data-local-remove]");
  const original=window.confirm;let prompts=0;
  try{
   window.confirm=()=>{prompts++;return false;};
   const stale=button();
   check(stale,"sample application withdrawal cancelled");
   // Reopening replaces the rendered controls. A detached control must never
   // prompt, mutate the persisted application, or remove its attachment.
   openApplicationsModal();
   check(button()&&button()!==stale&&!stale.isConnected,"sample application withdrawal cancelled");
   stale.click();
   check(prompts===0&&myApplications.length===1&&JSON.parse(localStorage.getItem(applicationStorageKey(fixture.id))||"[]").length===1,"sample application withdrawal cancelled");
   const retained=await documentStore("get",reference);
   check(retained?.length===1&&await retained[0].text()===syntheticCv(),"sample application attachment retained");
   button().click();
   check(prompts===1&&myApplications.length===1&&el("applicationsList").textContent.includes(reference),"sample application withdrawal cancelled");
   window.confirm=()=>{prompts++;return true;};button().click();
   await until(()=>myApplications.length===0&&!el("applicationsList").textContent.includes(reference),"sample application withdrawn");
   check(prompts===2&&JSON.parse(localStorage.getItem(applicationStorageKey(fixture.id))||"[]").length===0,"sample application withdrawn");
  }finally{window.confirm=original;}
  for(let i=0;i<160&&await documentStore("get",reference)!==undefined;i++)await pause(150);
  check(await documentStore("get",reference)===undefined&&JSON.parse(localStorage.getItem(applicationStorageKey(fixture.id))||"[]").length===0,"sample application attachment removed");
  closeModal("applicationsModal");sessionStorage.removeItem("pkaaSampleAcceptanceReference");
 }
 async function verifyBrowserCompanyRequest(restored=false){
  const results=el("companyVerificationResults"),file=el("companyVerificationFile"),submit=el("companyVerificationSubmit"),refresh=el("companyVerificationRefresh");
  const select=bytes=>{const transfer=new DataTransfer();transfer.items.add(new File([bytes],"synthetic-company.pdf",{type:"application/pdf"}));file.files=transfer.files;};
  const history=async expected=>{
   refresh.click();
   await until(()=>!refresh.disabled&&(expected?results.querySelectorAll("p").length===1&&results.textContent.startsWith("Pending · ")&&results.textContent.endsWith(expected):results.textContent==="No verification requests."),"browser company verification history");
  };
  if(restored){const id=sessionStorage.getItem("pkaaBrowserVerificationId");check(Boolean(id),"browser company verification restored");await history(id);sessionStorage.removeItem("pkaaBrowserVerificationId");return;}
  await history(null);
  select("invalid PDF");submit.click();
  await until(()=>!submit.disabled&&el("cloudStatus").textContent==="Choose a valid PDF up to 10 MiB.","browser company invalid PDF");
  select(syntheticCv());
  const original=window.confirm;let prompts=0;
  try{
   window.confirm=message=>{check(message==="Share this confidential business PDF with authorized administrators for verification?","browser company consent");prompts++;return false;};
   submit.click();await until(()=>!submit.disabled,"browser company consent");
   check(prompts===1&&file.files.length===1,"browser company cancelled");
   await history(null);
   window.confirm=()=>{prompts++;return true;};
   submit.click();
   await until(()=>!submit.disabled&&results.textContent.startsWith("Verification request submitted. Reference: ")&&file.files.length===0,"browser company verification submitted");
   const id=results.textContent.slice("Verification request submitted. Reference: ".length);
   check(prompts===2&&id.length===36,"browser company verification submitted");
   await history(id);
   select(syntheticCv());submit.click();
   await until(()=>!submit.disabled&&el("cloudStatus").textContent==="A pending request exists or its status cannot be checked.","browser company duplicate verification denied");
   await history(id);file.value="";
   sessionStorage.setItem("pkaaBrowserVerificationId",id);
  }finally{window.confirm=original;}
 }
 async function verifyBrowserCompany(restored=false){
  const name="Synthetic browser company "+fixture.id;
  const fields={companyName:name,companyDescription:"Disposable employer profile updated",companyIndustry:"Engineering",companyAddress:"Phnom Penh",companyWebsite:"https://example.invalid"};
  const matches=()=>Object.entries(fields).every(([id,value])=>el(id).value===value);
  await until(()=>currentUser?.companiesLoaded===true,"browser company owner loaded");
  if(restored){
   const id=sessionStorage.getItem("pkaaBrowserCompanyId");
   check(id&&currentUser.ownedCompanies.length===1&&currentUser.ownedCompanies.some(c=>c.id===id&&c.owner_id===fixture.id&&c.name===name),"browser company restored ownership");
   el("companyRefresh").click();
   await until(()=>!el("companyRefresh").disabled&&[...el("companySelect").options].some(o=>o.value===id),"browser company restored ownership");
   el("companySelect").value=id;el("companySelect").dispatchEvent(new Event("change"));
   check(matches(),"browser company restored fields");
   await verifyBrowserCompanyRequest(true);await verifyBrowserVacancyDraft(true);sessionStorage.removeItem("pkaaBrowserCompanyId");return;
  }
  el("companySelect").value="";el("companySelect").dispatchEvent(new Event("change"));
  for(const [id,value] of Object.entries({...fields,companyDescription:"Disposable employer profile initial"}))el(id).value=value;
  el("companySave").click();
  await until(()=>!el("companySave").disabled&&el("companyWorkspaceStatus").textContent==="Company profile saved."&&Boolean(el("companySelect").value),"browser company created");
  const id=el("companySelect").value;
  check(currentUser.ownedCompanies.length===1&&currentUser.ownedCompanies.some(c=>c.id===id&&c.owner_id===fixture.id&&c.name===name),"browser company created ownership");
  el("companyDescription").value=fields.companyDescription;el("companyWorkspaceStatus").textContent="";
  el("companySave").click();
  await until(()=>!el("companySave").disabled&&el("companyWorkspaceStatus").textContent==="Company profile saved."&&el("companySelect").value===id&&matches(),"browser company updated");
  el("companyRefresh").click();
  await until(()=>!el("companyRefresh").disabled&&[...el("companySelect").options].some(o=>o.value===id),"browser company reloaded");
  el("companySelect").value=id;el("companySelect").dispatchEvent(new Event("change"));
  check(matches(),"browser company reloaded");
  check(el("companyLogoPreview").hidden&&!el("companyLogoPreview").hasAttribute("src")&&el("companyLogoInitials").textContent==="SB","browser company logo fallback");
  sessionStorage.setItem("pkaaBrowserCompanyId",id);
  await verifyBrowserCompanyRequest();
  // Exercise the real posting form with an owned company, without creating
  // a vacancy until the cross-role publication fixture can verify and clean it.
  handlePostJobNav();
  const form=el("postForm"),company=el("postOwnedCompany"),pending=form.querySelector('button[value="pending"]');
  check(el("postModal").classList.contains("open")&&company.options.length===2&&company.value===id&&el("employerCompany").value===name,"browser vacancy owned company binding");
  for(const field of ["postIndustry","postingGroup"]){
   const select=el(field),option=[...select.options].find(o=>o.value&&!o.disabled);
   check(Boolean(option),"browser vacancy valid form");select.value=option.value;select.dispatchEvent(new Event("change",{bubbles:true}));
  }
  for(const [field,value] of Object.entries({newJobTitle:"Synthetic browser vacancy "+fixture.id,newJobCategory:"Engineering",jobBase:"Phnom Penh",newJobDescription:"Disposable vacancy form acceptance only",preferred:"Project Management"}))el(field).value=value;
  check(form.checkValidity()&&Boolean(pending),"browser vacancy valid form");
  const originalConfirm=window.confirm;let prompts=0;
  try{
   window.confirm=()=>{prompts++;return false;};
   form.requestSubmit(pending);
   check(prompts===1&&el("postModal").classList.contains("open")&&!pending.disabled,"browser vacancy cancellation");
   const foreign=new Option("Disposable unowned company",crypto.randomUUID());company.append(foreign);company.value=foreign.value;
   form.requestSubmit(pending);
   check(prompts===1&&el("toast").textContent==="Select an owned company."&&!pending.disabled,"browser vacancy foreign company denied");
   foreign.remove();company.value=id;
  }finally{window.confirm=originalConfirm;closeModal("postModal");form.reset();}
  el("employerVacanciesRefresh").click();
  await until(()=>!el("employerVacanciesRefresh").disabled&&el("employerVacanciesRecords").textContent==="No vacancies yet.","browser vacancy no records after denial");
  handlePostJobNav();
  for(const field of ["postIndustry","postingGroup"]){
   const select=el(field),option=[...select.options].find(o=>o.value&&!o.disabled);
   check(Boolean(option),"browser vacancy valid form");select.value=option.value;select.dispatchEvent(new Event("change",{bubbles:true}));
  }
  for(const [field,value] of Object.entries({newJobTitle:"Synthetic browser vacancy "+fixture.id,newJobCategory:"Engineering",jobBase:"Phnom Penh",newJobDescription:"Disposable vacancy form acceptance only",preferred:"Project Management"}))el(field).value=value;
  check(form.checkValidity(),"browser vacancy valid form");
  form.requestSubmit(el("postSaveDraft"));
  await until(()=>!el("postSaveDraft").disabled&&!el("postModal").classList.contains("open")&&el("toast").textContent.startsWith("Vacancy draft saved. Reference: "),"browser vacancy draft saved");
  const draftId=el("toast").textContent.slice("Vacancy draft saved. Reference: ".length);
  check(draftId.length===36,"browser vacancy draft saved");
  sessionStorage.setItem("pkaaBrowserVacancyId",draftId);
  await verifyBrowserVacancyDraft();
 }
 async function verifyBrowserVacancyDraft(restored=false){
  const out=el("employerVacanciesRecords"),refresh=el("employerVacanciesRefresh"),title="Synthetic browser vacancy "+fixture.id;
  refresh.click();
  await until(()=>!refresh.disabled&&out.querySelectorAll("article").length===1&&out.querySelector("article strong").textContent===title,restored?"browser vacancy draft restored":"browser vacancy draft listed");
  const card=out.querySelector("article");
  check(card.querySelector("p").textContent==="Synthetic browser company "+fixture.id+" · Draft · Phnom Penh"&&card.querySelector("textarea").value.startsWith("Disposable vacancy form acceptance only"),restored?"browser vacancy draft restored":"browser vacancy draft listed");
  check(Boolean(sessionStorage.getItem("pkaaBrowserVacancyId")),restored?"browser vacancy draft restored":"browser vacancy draft listed");
  const description=card.querySelector("textarea"),save=[...card.querySelectorAll("button")].find(b=>b.textContent==="Save draft"),suffix=" — edited in authenticated browser";
  if(restored){
   check(description.value.endsWith(suffix),"browser vacancy draft edit restored");
   const submit=[...card.querySelectorAll("button")].find(b=>b.textContent==="Submit for approval");
   check(Boolean(submit)&&!submit.disabled,"browser vacancy confirmed submission");
   const originalConfirm=window.confirm;let prompts=0;
   try{
    window.confirm=message=>{check(message==="Submit the updated vacancy for approval?","browser vacancy confirmed submission");prompts++;return true;};
    submit.click();
    await until(()=>!submit.disabled&&card.querySelector('[role="status"]')?.textContent==="Vacancy submitted for review. Publication requires approval."&&card.querySelector("p").textContent==="Synthetic browser company "+fixture.id+" · Awaiting approval · Phnom Penh","browser vacancy confirmed submission");
    check(prompts===1,"browser vacancy confirmed submission");
   }finally{window.confirm=originalConfirm;}
   refresh.click();
   await until(()=>!refresh.disabled&&out.querySelectorAll("article").length===1&&out.querySelector("article p").textContent==="Synthetic browser company "+fixture.id+" · Awaiting approval · Phnom Penh"&&out.querySelector("textarea")?.value.endsWith(suffix),"browser vacancy pending persistence");
   sessionStorage.removeItem("pkaaBrowserVacancyId");return;
  }
  const initial=description.value;
  check(Boolean(save)&&!save.disabled,"browser vacancy draft edit saved");
  description.value="";save.click();
  check(!save.disabled&&card.textContent.includes("Enter valid vacancy details."),"browser vacancy draft invalid edit denied");
  description.value=initial+suffix;save.click();
  await until(()=>!save.disabled&&card.querySelector('[role="status"]')?.textContent==="Vacancy saved as draft.","browser vacancy draft edit saved");
  refresh.click();
  await until(()=>!refresh.disabled&&out.querySelectorAll("article").length===1&&out.querySelector("textarea")?.value===initial+suffix,"browser vacancy draft edit saved");
  const editedCard=out.querySelector("article"),submit=[...editedCard.querySelectorAll("button")].find(b=>b.textContent==="Submit for approval");
  check(Boolean(submit)&&!submit.disabled,"browser edited vacancy submission consent");
  const originalConfirm=window.confirm;let prompts=0;
  try{
   window.confirm=message=>{check(message==="Submit the updated vacancy for approval?","browser edited vacancy submission consent");prompts++;return false;};
   submit.click();
   check(prompts===1&&!submit.disabled&&editedCard.querySelector("p").textContent==="Synthetic browser company "+fixture.id+" · Draft · Phnom Penh","browser edited vacancy submission cancelled");
  }finally{window.confirm=originalConfirm;}
  refresh.click();
  await until(()=>!refresh.disabled&&out.querySelectorAll("article").length===1&&out.querySelector("article p").textContent==="Synthetic browser company "+fixture.id+" · Draft · Phnom Penh"&&out.querySelector("textarea")?.value===initial+suffix,"browser cancelled vacancy remains private draft");
 }
 async function verifyEmployerWorkspace(restored=false){
  await until(()=>currentUser?.companiesLoaded===true,"employer owned company baseline");
  check(Array.isArray(currentUser.ownedCompanies)&&currentUser.ownedCompanies.length===0,"employer owned company baseline");
  // Newly provisioned employer; business fixtures are created later by the REST suite.
  el("companyName").value="unsaved synthetic marker";
  el("companyRefresh").click();
  await until(()=>!el("companyRefresh").disabled&&el("companyName").value===""&&el("companySelect").options.length===1&&el("companySelect").value==="","employer company list loaded");
  check(el("companyLogoPreview").hidden&&!el("companyLogoPreview").hasAttribute("src"),"employer company list loaded");
  handlePostJobNav();
  check(!el("postModal").classList.contains("open")&&el("toast").textContent==="Create or load an owned company profile before posting.","employer posting requires owned company");
  el("companyName").value="";
  el("companySave").click();
  await until(()=>!el("companySave").disabled&&el("cloudStatus").textContent==="Invalid company profile.","employer company validation");
  el("companyName").value="Synthetic invalid website";
  el("companyWebsite").value="http://example.invalid";
  el("companySave").click();
  await until(()=>!el("companySave").disabled&&el("cloudStatus").textContent==="Enter a valid HTTPS website.","employer company validation");
  el("companyName").value="";el("companyWebsite").value="";
  for(const id of ["companyVerificationRefresh","companyVerificationSubmit"]){
   el("cloudStatus").textContent="";
   el(id).click();
   await until(()=>!el(id).disabled&&el("cloudStatus").textContent==="Select a saved company first.","employer verification requires saved company");
  }
  check(el("companySelect").options.length===1&&el("companySelect").value===""&&currentUser.ownedCompanies.length===0,"employer company validation");
  el("employerVacanciesRefresh").click();
  await until(()=>!el("employerVacanciesRefresh").disabled&&el("employerVacanciesRecords").textContent==="No vacancies yet.","employer vacancy list loaded");
  el("recruitmentWorkspaceRefresh").click();
  await until(()=>!el("recruitmentWorkspaceRefresh").disabled&&el("recruitmentWorkspaceStatus").textContent==="All reports refreshed.",restored?"employer recruitment reports restored":"employer recruitment reports loaded");
  const counts=[...el("employerDashboardMetrics").querySelectorAll("article > strong")].slice(0,13);
  check(counts.length===13&&counts.every(node=>node.textContent==="0"),"employer empty metrics accurate");
  check(el("recruitmentActivityMetrics").childElementCount>0&&el("recruitmentConversionMetrics").childElementCount>0,"employer recruitment reports loaded");
 }
 async function verifyPopulatedAdminReview(restored=false){
  const companyName="Synthetic browser company "+reviewFixture.owner,jobTitle="Synthetic browser vacancy "+reviewFixture.owner;
  const approveNow=restored&&reviewFixture.approveCompany===true;
  const company=el("adminVerificationCompany"),records=el("adminVerificationRecords"),refresh=el("adminVerificationRefresh");
  company.value=reviewFixture.company;refresh.click();
  await until(()=>!refresh.disabled&&records.querySelectorAll("article").length===1&&records.querySelector("strong")?.textContent===companyName,"administrator populated company review queue");
  const card=records.querySelector("article"),button=(root,label)=>[...root.querySelectorAll("button")].find(b=>b.textContent===label);
  check(card.querySelector("p").textContent.startsWith(reviewFixture.request+" · "),"administrator populated company review queue");
  check(button(card,"Download private verification PDF")&&!button(card,"Download private verification PDF").disabled&&button(card,"Approve")?.disabled,"administrator private document review required");
  el("cloudStatus").textContent="";button(card,"Reject").click();
  check(el("cloudStatus").textContent==="Enter a rejection reason."&&card.isConnected,"administrator blank company rejection denied");
  const download=button(card,"Download private verification PDF"),approve=button(card,"Approve");
  // Capture only the disposable downloaded blob; do not write private PDFs to disk.
  const originalURL=URL.createObjectURL,originalClick=HTMLAnchorElement.prototype.click,originalConfirm=window.confirm;
  let blob=null,downloadName="",prompts=0;
  try{
   URL.createObjectURL=function(value){blob=value;return originalURL.call(URL,value);};
   HTMLAnchorElement.prototype.click=function(){if(this.download==="PkaaJobs-verification.pdf"){downloadName=this.download;return;}return originalClick.call(this);};
   download.click();
   await until(()=>!download.disabled&&!approve.disabled&&Boolean(blob),"administrator approval enabled after review");
   check(blob instanceof Blob&&blob.size<=10485760&&downloadName==="PkaaJobs-verification.pdf","administrator private PDF bytes verified");
   const bytes=await blob.text();
   check(bytes.startsWith("%PDF-1.4")&&bytes.includes("Synthetic acceptance only"),"administrator private PDF bytes verified");
   window.confirm=message=>{check(message==="Approve this verification request?","administrator reviewed company approval cancelled");prompts++;return false;};
   approve.click();
   check(prompts===1&&!approve.disabled&&card.isConnected,"administrator reviewed company approval cancelled");
   if(approveNow){
    card.querySelector("textarea").value="Synthetic browser company approval";
    window.confirm=message=>{check(message==="Approve this verification request?","administrator confirmed company approval");prompts++;return true;};
    approve.click();
    await until(()=>card.textContent==="Review saved.","administrator confirmed company approval");
    check(prompts===2,"administrator confirmed company approval");
    refresh.click();
    await until(()=>!refresh.disabled&&records.textContent==="No pending requests on this page.","administrator approved request leaves pending queue");
   }
  }finally{URL.createObjectURL=originalURL;HTMLAnchorElement.prototype.click=originalClick;window.confirm=originalConfirm;}
  company.value="";records.replaceChildren();
  const search=el("adminVacancySearch"),vacancies=el("adminVacancyRecords"),reload=el("adminVacancyRefresh");
  search.value=jobTitle;reload.click();
  await until(()=>!reload.disabled&&vacancies.querySelectorAll("article").length===1&&vacancies.querySelector("strong")?.textContent===jobTitle,"administrator populated vacancy review queue");
  const job=vacancies.querySelector("article");
  check(job.textContent.includes(companyName)&&job.textContent.includes("edited in authenticated browser"),"administrator populated vacancy review queue");
  if(approveNow)check(button(job,"Approve and publish")&&!button(job,"Approve and publish").disabled,"administrator verified company publication eligible");
  else check(button(job,"Approve and publish")?.disabled,"administrator unverified vacancy publication denied");
  button(job,"Reject").click();
  check(job.textContent.includes("Enter a rejection reason.")&&job.isConnected,"administrator blank vacancy rejection denied");
  if(approveNow){
   const publish=button(job,"Approve and publish"),originalConfirm=window.confirm;let prompts=0;
   try{
    window.confirm=message=>{check(message==="Approve and publish this vacancy?","administrator vacancy publication cancellation");prompts++;return false;};
    publish.click();
    check(prompts===1&&!publish.disabled&&job.isConnected,"administrator vacancy publication cancellation");
    if(reviewFixture.publishVacancy===true){
     const publicPath="http://127.0.0.1:54321/rest/v1/jobs?id=eq."+reviewFixture.job+"&select=id,title,status";
     const readPublic=()=>fetch(publicPath,{headers:{apikey:el("cloudKey").value},credentials:"omit",redirect:"error",cache:"no-store"});
     const before=await readPublic();
     check(before.status===200&&JSON.stringify(await before.json())==="[]","administrator verified company pending vacancy stays private");
     job.querySelector("textarea").value="Synthetic browser vacancy approval";
     window.confirm=message=>{check(message==="Approve and publish this vacancy?","administrator confirmed vacancy publication");prompts++;return true;};
     publish.click();
     await until(()=>job.textContent==="Vacancy review saved.","administrator confirmed vacancy publication");
     check(prompts===2,"administrator confirmed vacancy publication");
     const after=await readPublic();
     check(after.status===200,"administrator published vacancy public boundary");
     const rows=await after.json();
     check(Array.isArray(rows)&&rows.length===1&&rows[0].id===reviewFixture.job&&rows[0].title===jobTitle&&rows[0].status==="approved","administrator published vacancy public boundary");
     reload.click();
     await until(()=>!reload.disabled&&vacancies.textContent==="No pending vacancies on this page.","administrator published vacancy leaves pending queue");
    }
   }finally{window.confirm=originalConfirm;}
  }
  search.value="";vacancies.replaceChildren();
 }
 async function verifyAdminReadWorkspaces(){
  const queries=[
   ["adminVerificationCompany","adminVerificationRefresh","adminVerificationRecords","not-a-uuid","Enter a valid company ID.",crypto.randomUUID(),"No pending requests on this page."],
   ["adminVacancySearch","adminVacancyRefresh","adminVacancyRecords","*","Enter a valid vacancy title (up to 80 characters).","Synthetic absent "+report.slice(-8),"No pending vacancies on this page."],
   ["adminAuditJob","adminAuditRefresh","adminAuditRecords","not-a-uuid","Invalid audit filters.",crypto.randomUUID(),"No audit events on this page."]
  ];
  const validationLabels=["administrator verification filter rejected","administrator vacancy filter rejected","administrator audit filter rejected"];
  const emptyLabels=["administrator verification queue empty","administrator vacancy queue empty","administrator audit queue empty"];
  check(document.documentElement.lang==="en","administrator filter locale English");
  for(const [index,[field,button,records,invalid,error,valid,empty]] of queries.entries()){
   check(typeof el(button).onclick==="function"&&!el(button).disabled,"administrator filter handler available");
   // Seed a harmless marker so rejection must demonstrably clear old results.
   el(records).textContent="Disposable stale result";
   el(field).value=invalid;el("cloudStatus").textContent="";
   check(el(field).value===invalid,validationLabels[index]);
   // Await the actual async click handler instead of polling a shared status while it is running.
   await el(button).onclick();
   check(!el(button).disabled&&el("cloudStatus").textContent===error,validationLabels[index]);
   check(el(records).childElementCount===0&&el(records).textContent==="","administrator filter cleared stale records");
   el(field).value=valid;el("cloudStatus").textContent="";
   el(button).click();
   await until(()=>!el(button).disabled&&el(records).textContent===empty,emptyLabels[index]);
   el(field).value="";
  }
  for(const id of ["adminAuditFrom","adminAuditTo"]){
   check(document.querySelectorAll("#"+id).length===1&&el(id).type==="date"&&document.querySelector('label[for="'+id+'"]')!==null,"administrator audit date controls");
  }
  el("adminAuditFrom").value="2026-12-02";el("adminAuditTo").value="2026-12-01";
  el("adminAuditRecords").textContent="Disposable stale date result";el("cloudStatus").textContent="";
  await el("adminAuditRefresh").onclick();
  check(!el("adminAuditRefresh").disabled&&el("cloudStatus").textContent==="Invalid audit filters."&&el("adminAuditRecords").textContent==="","administrator audit date range rejected");
  el("adminAuditJob").value=crypto.randomUUID();el("adminAuditFrom").value="2026-12-01";el("adminAuditTo").value="2026-12-02";
  el("cloudStatus").textContent="";el("adminAuditRefresh").click();
  await until(()=>!el("adminAuditRefresh").disabled&&el("adminAuditRecords").textContent==="No audit events on this page.","administrator audit date range loaded");
  for(const id of ["adminAuditJob","adminAuditFrom","adminAuditTo"])el(id).value="";
  // Exercise the actual audit action selector, including a tampered option.
  const action=el("adminAuditAction"),invalidAction=document.createElement("option");
  invalidAction.value="synthetic-invalid-action";invalidAction.textContent="Disposable invalid action";action.append(invalidAction);action.value=invalidAction.value;
  el("adminAuditRecords").textContent="Disposable stale action result";el("cloudStatus").textContent="";
  try{
   await el("adminAuditRefresh").onclick();
   check(!el("adminAuditRefresh").disabled&&el("cloudStatus").textContent==="Invalid audit filters."&&el("adminAuditRecords").textContent==="","administrator audit action filter rejected");
  }finally{invalidAction.remove();action.value="";}
  el("adminAuditJob").value=crypto.randomUUID();action.value="approved";
  check(action.value==="approved","administrator audit action filter loaded");
  el("adminAuditRefresh").click();
  await until(()=>!el("adminAuditRefresh").disabled&&el("adminAuditRecords").textContent==="No audit events on this page.","administrator audit action filter loaded");
  action.value="";el("adminAuditJob").value="";
  el("adminOverviewRefresh").click();
  await until(()=>!el("adminOverviewRefresh").disabled&&el("adminOverviewStatus").textContent.startsWith("Snapshot: "),"administrator overview loaded");
  check([...el("adminOverviewMetrics").children].findIndex(n=>n.tagName==="H4")===17&&el("adminOverviewMetrics").querySelector('[data-admin-advisory-scope="overview"]')!==null,"administrator overview loaded");
  // Read-only role directory acceptance using the authenticated synthetic administrator.
  const roleField=el("adminRoleFilter"),userField=el("adminRoleUser"),roleRecords=el("adminRoleRecords"),roleRefresh=el("adminRoleRefresh");
  roleField.value="";userField.value="not-a-uuid";roleRecords.textContent="Disposable stale role result";el("cloudStatus").textContent="";
  await roleRefresh.onclick();
  check(!roleRefresh.disabled&&el("cloudStatus").textContent==="Invalid role directory filter."&&roleRecords.textContent==="","administrator role directory invalid user");
  roleField.value="admin";userField.value=currentUser.id;
  roleRefresh.click();
  await until(()=>!roleRefresh.disabled&&roleRecords.querySelectorAll("article").length===1,"administrator role directory own assignment");
  check(roleRecords.querySelector("article strong").textContent==="Administrator"&&roleRecords.querySelector("article p").textContent.startsWith(currentUser.id+" · "),"administrator role directory own assignment");
  userField.value=crypto.randomUUID();roleRefresh.click();
  await until(()=>!roleRefresh.disabled&&roleRecords.textContent==="No role assignments on this page.","administrator role directory empty filter");
  roleField.value="";userField.value="";
  // Protected self-inspection is read-only. Changing and restoring the target
  // must not resurrect previously rendered records or an in-flight response.
  const target=el("adminRoleTarget"),targetRecords=el("adminRoleTargetRecords"),inspect=el("adminRoleTargetLoad"),ownId=currentUser.id;
  const setTarget=value=>{target.value=value;target.dispatchEvent(new Event("input",{bubbles:true}));};
  const protectedTarget=()=>targetRecords.textContent.includes(ownId+" · admin")&&targetRecords.textContent.includes("This account is protected from role changes.")&&targetRecords.querySelectorAll("button,textarea").length===0;
  setTarget(ownId);inspect.click();
  await until(()=>!inspect.disabled&&protectedTarget(),"administrator role target protected");
  setTarget(crypto.randomUUID());
  check(targetRecords.childElementCount===0&&targetRecords.textContent==="","administrator role target inspection invalidated");
  setTarget(ownId);
  check(targetRecords.childElementCount===0,"administrator role target inspection invalidated");
  const pending=inspect.onclick();
  setTarget(crypto.randomUUID());setTarget(ownId);
  await pending;
  check(!inspect.disabled&&targetRecords.childElementCount===0&&targetRecords.textContent==="","administrator role target stale response discarded");
  inspect.click();
  await until(()=>!inspect.disabled&&protectedTarget(),"administrator role target reinspection");
  setTarget("");
  check(targetRecords.childElementCount===0,"administrator role target inspection invalidated");
  el("adminVacancyHealthRefresh").click();
  await until(()=>!el("adminVacancyHealthRefresh").disabled&&el("adminVacancyHealthStatus").textContent.startsWith("Snapshot: "),"administrator vacancy health loaded");
  check(el("adminVacancyHealthMetrics").querySelectorAll("p").length===8,"administrator vacancy health loaded");
  // Read-only incident acceptance: malformed identifiers and each forged enum
  // must clear stale results and fail before exposing any incident records.
  const incidentRecords=el("adminIncidentRecords"),incidentRefresh=el("adminIncidentRefresh"),incidentId=el("adminIncidentIdFilter");
  const incidentFilters=[el("adminIncidentFilter"),el("adminIncidentSeverityFilter"),el("adminIncidentCategoryFilter")];
  for(const field of incidentFilters)field.value="";
  const rejectIncident=async()=>{
   incidentRecords.textContent="Disposable stale incident result";el("cloudStatus").textContent="";
   await incidentRefresh.onclick();
   check(!incidentRefresh.disabled&&el("cloudStatus").textContent==="Invalid incident filter."&&incidentRecords.childElementCount===0&&incidentRecords.textContent==="","administrator incident filter rejected");
  };
  incidentId.value="not-a-uuid";await rejectIncident();incidentId.value="";
  for(const field of incidentFilters){
   const forged=document.createElement("option");forged.value="synthetic-invalid-filter";field.append(forged);field.value=forged.value;
   try{await rejectIncident();}finally{forged.remove();field.value="";}
  }
  incidentId.value=crypto.randomUUID();
  incidentFilters[0].value="open";incidentFilters[1].value="high";incidentFilters[2].value="authorization";
  check(incidentFilters.map(field=>field.value).join(",")==="open,high,authorization","administrator incident filter empty");
  incidentRefresh.click();
  await until(()=>!incidentRefresh.disabled&&el("adminIncidentStatus").textContent==="Incidents on page: 0"&&incidentRecords.childElementCount===0,"administrator incident filter empty");
  incidentId.value="";for(const field of incidentFilters)field.value="";
  el("adminIncidentSummaryRefresh").click();
  await until(()=>!el("adminIncidentSummaryRefresh").disabled&&el("adminIncidentSummaryStatus").textContent.includes("Snapshot: "),"administrator incident summary loaded");
  const incidentPanel=el("adminIncidentSummaryMetrics");
  check(incidentPanel.querySelector('[data-admin-advisory-scope="security"]')!==null&&incidentPanel.querySelector('[data-admin-advisory-control]')?.disabled===true,"administrator incident summary loaded");
  const incidentCounts=[...incidentPanel.children].slice(0,7).filter(n=>n.tagName==="P");
  check(incidentCounts.length===7&&incidentCounts.every(p=>Number.isSafeInteger(Number(p.textContent.split(": ").at(-1)))&&Number(p.textContent.split(": ").at(-1))>=0),"administrator incident summary loaded");
  // Read-only audit governance: real activity and integrity RPCs and filtered
  // evidence/history reads. No role changes, incident writes or exports.
  el("adminActivityRefresh").click();
  await until(()=>!el("adminActivityRefresh").disabled&&el("adminActivityStatus").textContent.startsWith("Snapshot: "),"administrator activity monitoring loaded");
  const activityRows=[...el("adminActivityMetrics").querySelectorAll("p")];
  const activityCounts=activityRows.map(p=>p.textContent.split(": ").at(-1).split(" · ").map(part=>Number(part.split(" ").at(-1))));
  check([5,6].includes(activityRows.length)&&activityCounts.every(row=>row.length===3&&row.every(n=>Number.isSafeInteger(n)&&n>=0)&&row[0]<=row[1]&&row[1]<=row[2])&&[0,1,2].every(i=>activityCounts.slice(0,-1).reduce((sum,row)=>sum+row[i],0)===activityCounts.at(-1)[i]),"administrator activity monitoring loaded");
  el("adminIntegrityRefresh").click();
  await until(()=>!el("adminIntegrityRefresh").disabled&&el("adminIntegrityStatus").textContent.includes("Snapshot: "),"administrator integrity overview loaded");
  const counts=[...el("adminIntegrityMetrics").querySelectorAll("p")].map(p=>Number(p.textContent.split(": ").at(-1)));
  check(counts.length===5&&counts.every(n=>Number.isSafeInteger(n)&&n>=0)&&counts[0]-counts[2]===counts[1]-counts[3]&&counts[4]<=counts[0]-counts[2],"administrator integrity overview loaded");
  const evidenceId=el("adminEvidenceEvent"),evidenceRecords=el("adminEvidenceRecords"),evidenceRefresh=el("adminEvidenceRefresh");
  evidenceId.value="not-a-uuid";evidenceRecords.textContent="Disposable stale evidence";el("cloudStatus").textContent="";
  await evidenceRefresh.onclick();
  check(!evidenceRefresh.disabled&&el("cloudStatus").textContent==="Invalid evidence filters or cursor."&&evidenceRecords.textContent==="","administrator evidence filter rejected");
  evidenceId.value=crypto.randomUUID();evidenceRefresh.click();
  await until(()=>!evidenceRefresh.disabled&&evidenceRecords.textContent==="No matching evidence records.","administrator evidence filter empty");
  evidenceId.value="";
  const auditActor=el("adminIntegratedActor"),auditRecords=el("adminIntegratedRecords"),auditRefresh=el("adminIntegratedRefresh");
  auditActor.value="not-a-uuid";auditRecords.textContent="Disposable stale integrated audit";el("cloudStatus").textContent="";
  await auditRefresh.onclick();
  check(!auditRefresh.disabled&&el("cloudStatus").textContent==="Invalid audit filters."&&auditRecords.textContent==="","administrator integrated audit filter rejected");
  auditActor.value=crypto.randomUUID();auditRefresh.click();
  await until(()=>!auditRefresh.disabled&&auditRecords.textContent==="No audit events on this page.","administrator integrated audit filter empty");
  auditActor.value="";



 }
 async function verifyCandidateAccountDashboard(restored=false){
  el("candidateDashboardRefresh").click();
  await until(()=>!el("candidateDashboardRefresh").disabled&&el("candidateDashboardMetrics").querySelectorAll("article").length===10,"candidate account metrics loaded");
  const cards=[...el("candidateDashboardMetrics").querySelectorAll("article")];
  check(cards.slice(0,9).every(card=>card.querySelector("strong")?.textContent==="0"&&card.querySelector("button")?.textContent==="View applications"),"candidate account metrics loaded");
  const summary=cards[9];
  check(summary.querySelector("strong")?.textContent==="Application progress"&&[...summary.querySelectorAll("p")].map(node=>node.textContent).join("|")==="Drafts: 0|In progress: 0|Closed: 0|Current cloud application counts only; browser-only records and historical conversion rates are excluded.","candidate account metrics loaded");
  el("candidateNotificationRefresh").click();
  await until(()=>!el("candidateNotificationRefresh").disabled&&(populated?el("candidateNotificationRecords").querySelectorAll("article").length===3&&el("candidateNotificationStatus").textContent==="Unread in displayed notifications: "+[...el("candidateNotificationRecords").querySelectorAll("article")].filter(card=>card.querySelector("button")?.textContent==="Mark as read").length+" / 3":el("candidateNotificationStatus").textContent==="No notifications."),"candidate notification inbox loaded");
  const panel=el("candidateNotificationPreferences"),field=el("candidateNotifyInApp"),status=el("candidateNotificationPreferenceStatus");
  const load=async()=>{
   el("candidateNotificationPrefsLoad").click();
   await until(()=>!el("candidateNotificationPrefsLoad").disabled&&!panel.disabled&&status.textContent==="Saved account preferences loaded.","candidate notification preferences persisted");
  };
  const save=async()=>{
   el("candidateNotificationPrefsSave").click();
   await until(()=>!el("candidateNotificationPrefsSave").disabled&&!panel.disabled&&status.textContent==="Account preferences saved. Delivery availability is unchanged.","candidate notification preferences persisted");
  };
  await load();
  const dashboard=el("candidateDashboard"),settings=el("cloudSettings"),dialog=el("pkaiTools"),heading=el("candidateNotificationHeading");
  const wasOpen=[dialog.open,settings.open,dashboard.open];
  try{
   if(!dialog.open)dialog.showModal();settings.open=true;dashboard.open=true;
   check(heading.closest("section").getAttribute("aria-labelledby")===heading.id&&["en","km","zh"].every(lang=>heading.hasAttribute("data-profile-"+lang)),"candidate notification accessible heading");
   check(dashboard.clientWidth>0&&dashboard.scrollWidth<=dashboard.clientWidth+2,"candidate dashboard responsive layout");
   const visibleButtons=[...dashboard.querySelectorAll("button:not(:disabled)")].filter(button=>button.getClientRects().length>0&&getComputedStyle(button).visibility==="visible");
   check(visibleButtons.includes(el("candidateDashboardRefresh")),"candidate dashboard responsive layout");
   for(const button of visibleButtons){
    check(button.getBoundingClientRect().height>=44&&button.getBoundingClientRect().width<=dashboard.clientWidth+2,"candidate dashboard responsive layout");
   }
   const refresh=el("candidateDashboardRefresh");refresh.focus();
   check(document.activeElement===refresh,"candidate dashboard keyboard focus");
  }finally{dashboard.open=wasOpen[2];settings.open=wasOpen[1];if(!wasOpen[0])dialog.close();}
  const original=field.checked,channels=[el("candidateNotifyEmail").checked,el("candidateNotifyPush").checked];
  const snapshot=JSON.stringify([...channels,original]);
  if(restored){
   check(sessionStorage.getItem("pkaaBrowserNotificationPreferences")===snapshot,"candidate notification preferences persisted");
   sessionStorage.removeItem("pkaaBrowserNotificationPreferences");
   return;
  }
  sessionStorage.setItem("pkaaBrowserNotificationPreferences",snapshot);
  field.checked=!original;await save();await load();
  check(field.checked===!original&&el("candidateNotifyEmail").checked===channels[0]&&el("candidateNotifyPush").checked===channels[1],"candidate notification preferences persisted");
  field.checked=original;await save();await load();
  check(field.checked===original,"candidate notification preferences persisted");
 }
 async function verifySharedNotifications(){
  const candidate=el("sharedCandidateNotificationRoot"),employer=el("sharedEmployerNotificationRoot"),badge=el("sharedNotificationHeaderBadge");
  await until(()=>el("sharedCandidateNotificationRoot")&&el("sharedEmployerNotificationRoot"),"shared notification role isolation");
  if(fixture.role==="admin"){
   check(el("sharedCandidateNotificationRoot").hidden&&el("sharedEmployerNotificationRoot").hidden&&badge.hidden,"shared notification role isolation");return;
  }
  const root=()=>el(fixture.role==="candidate"?"sharedCandidateNotificationRoot":"sharedEmployerNotificationRoot");
  const opposite=()=>el(fixture.role==="candidate"?"sharedEmployerNotificationRoot":"sharedCandidateNotificationRoot");
  const button=label=>[...root().querySelectorAll("button")].find(b=>b.textContent===label);
  const status=text=>[...root().querySelectorAll("[role=status]")].some(p=>p.textContent===text);
  const input=label=>[...root().querySelectorAll("label")].find(n=>n.textContent===label)?.querySelector("input");
  await until(()=>!root().hidden&&(populated?status("Unread on this page: 3")&&root().textContent.includes("Unread in account: 3")&&!badge.hidden&&badge.textContent==="3":status("No notifications.")&&root().textContent.includes("Unread in account: 0")&&badge.hidden),"shared notification inbox baseline");
  check(opposite().hidden&&opposite().childElementCount===0,"shared notification role isolation");
  el("sharedNotificationShortcut").click();
  const panel=el(fixture.role==="candidate"?"candidateDashboard":"employerDashboard");
  check(el("pkaiTools").open&&el("cloudSettings").open&&panel.open,"shared notification shortcut navigation");
  await until(()=>button("Refresh")&&!button("Refresh").disabled,"shared notification real empty inbox");
  check(button("Refresh").getBoundingClientRect().height>=44&&root().scrollWidth<=root().clientWidth+2,"shared notification responsive layout");
  if(populated){
   // Opening details can schedule another refresh after the first readiness check.
   // Require the complete, settled page and its exact fixture titles before acting.
   await until(()=>button("Refresh")&&!button("Refresh").disabled&&status("Unread on this page: 3")&&root().querySelectorAll("li").length===3,"shared notification populated records");
   const titles=[...root().querySelectorAll("li > strong")].map(n=>n.textContent).sort();
   check(JSON.stringify(titles)===JSON.stringify([1,2,3].map(n=>"Synthetic browser notice "+n)),"shared notification fixture titles");
   button("Mark as read").click();
   await until(()=>status("Unread on this page: 2")&&badge.textContent==="2"&&!button("Refresh").disabled,"shared notification single read");
   button("Mark visible notifications as read").click();button("Cancel").click();
   check(badge.textContent==="2"&&status("Unread on this page: 2"),"shared notification bulk cancellation");
   button("Mark visible notifications as read").click();button("Confirm marking visible notifications as read").click();
   await until(()=>status("Unread on this page: 0")&&badge.hidden&&root().querySelectorAll("li").length===3&&!button("Refresh").disabled,"shared notification bulk read");
   const unreadOnly=input("Unread only");check(Boolean(unreadOnly),"shared notification unread filter");
   unreadOnly.click();await until(()=>status("No notifications.")&&badge.hidden&&!button("Refresh").disabled,"shared notification unread filter");
   unreadOnly.click();await until(()=>status("Unread on this page: 0")&&root().querySelectorAll("li").length===3&&!button("Refresh").disabled,"shared notification unread filter");
  }
  await until(()=>button("Load preferences")&&!button("Load preferences").disabled,"shared notification preferences load ready");
  button("Load preferences").click();
  await until(()=>status("Preferences loaded.")&&input("In-app notifications")&&!input("In-app notifications").disabled||status("Preferences not confirmed. Load again before saving."),"shared notification preferences load result");
  check(status("Preferences loaded.")&&!input("In-app notifications").disabled,"shared notification preferences loaded");
  const field=input("In-app notifications"),original=field.checked,email=input("Email preference").checked,push=input("Push preference").checked;
  const save=async value=>{
   const choice=input("In-app notifications");check(!choice.disabled,"shared notification preferences edit ready");
   if(choice.checked!==value)choice.click();
   check(choice.checked===value,"shared notification preferences edit ready");
   await until(()=>button("Review preference changes")&&!button("Review preference changes").disabled,"shared notification preferences review ready");
   button("Review preference changes").click();
   await until(()=>button("Confirm preference changes")&&!button("Confirm preference changes").disabled,"shared notification preferences confirm ready");
   button("Confirm preference changes").click();
   await until(()=>status("Preferences saved.")&&!button("Load preferences").disabled||status("Preferences not confirmed. Load again before saving."),"shared notification preferences save result");
   check(status("Preferences saved."),"shared notification preferences saved");
   await until(()=>button("Load preferences")&&!button("Load preferences").disabled,"shared notification preferences reload ready");
   button("Load preferences").click();
   await until(()=>status("Preferences loaded.")&&!button("Load preferences").disabled||status("Preferences not confirmed. Load again before saving."),"shared notification preferences reload result");
   check(status("Preferences loaded."),"shared notification preferences reloaded");
   check(input("In-app notifications").checked===value&&input("Email preference").checked===email&&input("Push preference").checked===push,"shared notification preferences saved");
  };
  await save(!original);await save(original);
  for(const [lang,title] of [["km","ការជូនដំណឹង"],["zh-Hans","通知"],["en","Notifications"]]){
   setLocale(lang);
   await until(()=>root().querySelector("h2")?.textContent===title&&root().querySelector("section")?.lang===lang,"shared notification locale");
  }
  el("pkaiTools").close();
 }
 async function verifyWorkspaceNavigation(){
  verifyWorkspaceVisibility(fixture.role);verifyRecruitmentEntryBoundaries(fixture.role);
  await verifySharedNotifications();
  if(fixture.role==="employer"){await verifyEmployerWorkspace();if(populated)await verifyBrowserCompany();}
  if(fixture.role==="admin"){
   check(openAdministratorCenter()===true&&el("pkaiTools").open,"administrator entry opens");
   check(document.activeElement===el("adminCenterHeading"),"administrator heading focus");
   await verifyAdminReadWorkspaces();
   if(reviewFixture)await verifyPopulatedAdminReview();
   el("pkaiTools").close();check(!el("pkaiTools").open,"administrator dialog closes");
  }else{
   check(openAdministratorCenter()===false&&!el("pkaiTools").open,"administrator access denial");
  }
  if(fixture.role==="candidate"){
   await verifyCandidateAccountDashboard();
   await until(()=>currentUser?.profileLoaded===true,"candidate profile loaded");
   openProfileModal();check(el("profileModal").classList.contains("open"),"candidate profile opens");
   check(el("profEmail").readOnly&&el("profRole").disabled&&el("profEmail").value===fixture.email,"candidate identity fields locked");
   for(const [id,value] of Object.entries(profileFields))el(id).value=value;
   el("profileForm").requestSubmit();
   await until(()=>!el("profileModal").classList.contains("open")&&currentUser?.name===profileFields.profName&&currentUser?.location===profileFields.profLocation&&currentUser?.skills===profileFields.prof_skills,"candidate profile saved");
   openProfileModal();check(el("profileModal").classList.contains("open")&&profileFieldsMatch(),"candidate profile reopened");
   if(pkaaCvImport)await verifyPkaaCvImport();
   openProfileModal();check(el("profileModal").classList.contains("open")&&profileFieldsMatch(),"candidate profile reopened");
   await verifyCvUpload();await verifyCvPreview();
   closeModal("profileModal");check(!el("profileModal").classList.contains("open")&&el("candidateCvPreviewPanel").hidden,"candidate profile closes");
   verifyProfileDashboardLink();
   if(candidateVacancy){stage="candidate-vacancy";await notify(stage);await verifyCandidatePublishedVacancy();stage="candidate-bookmark";await notify(stage);await verifyPublishedBookmark();stage="candidate-sample";await notify(stage);}
   await verifySampleApplication();
   openApplicationsModal();check(el("applicationsModal").classList.contains("open"),"candidate applications opens");
   closeModal("applicationsModal");check(!el("applicationsModal").classList.contains("open"),"candidate applications closes");
  }
 }
 let stage="initial";
 try{
 await notify("loaded");setLocale("en");
 if(cloudAlerts){
  const root=()=>el("candidateCloudAlertRoot"),keyword="Synthetic cloud alert Engineer",foreign="Synthetic foreign owner alert";
  const button=(name,scope=root())=>[...scope.querySelectorAll("button")].find(n=>n.textContent===name&&!n.disabled);
  const click=(name,scope=root())=>{const n=button(name,scope);check(Boolean(n),"cloud alert workspace mounted");n.click();};
  const status=()=>root()?.querySelector("[role=status]")?.textContent;
  let writes=0,reads=0;
  const originalFetch=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
   const url=new URL(input instanceof Request?input.url:String(input),location.href);
   if(url.origin==="http://127.0.0.1:54321"&&url.pathname==="/rest/v1/candidate_job_alerts"){
    const method=init?.method||"GET";
    if(method==="GET")reads++;else writes++;
   }
   return originalFetch(input,init);
  };
  try{
   await until(()=>root()!==null,"cloud alert guest boundary");
   check(!currentUser&&root().hidden&&root().childElementCount===0&&reads===0&&writes===0,"cloud alert guest boundary");
   stage="login";await notify(stage);el("cloudEmail").value=fixture.email;el("cloudPassword").value=fixture.password;el("cloudLogin").click();
   await until(()=>!el("cloudLogin").disabled&&currentUser?.rolesVerified===true,"cloud alert browser login");
   verify();openCandidateDashboard();
   await until(()=>!root().hidden&&Boolean(button("Load / refresh alerts")),"cloud alert workspace mounted");
   check(reads===0&&writes===0&&el("pjAlertForm")!==null,"cloud alert explicit load");
   for(const [lang,label] of [["km","ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព"],["zh-Hans","加载 / 刷新提醒"],["en","Load / refresh alerts"]]){
    setLocale(lang);await until(()=>root().querySelector("section")?.lang===lang&&Boolean(button(label)),"cloud alert locale");
   }
   click("Load / refresh alerts");
   await until(()=>Boolean(button("Create paused alert")),"cloud alert explicit load");
   check(!root().textContent.includes(foreign)&&reads===1&&writes===0,"cloud alert owner isolation");
   const checkLayout=()=>{
    const panel=el("candidateDashboard");
    check(root().clientWidth>0&&root().clientWidth<=panel.clientWidth+2,"cloud alert workspace width");
    check(root().scrollWidth<=root().clientWidth+2,"cloud alert workspace overflow");
    const boundary=root().getBoundingClientRect();
    for(const n of root().querySelectorAll("input,select,button")){
     const rect=n.getBoundingClientRect();
     check(rect.width>0&&rect.width<=root().clientWidth+2&&rect.left>=boundary.left-2&&rect.right<=boundary.right+2,"cloud alert control width");
     check(rect.height>=44,"cloud alert touch target");
     if(matchMedia("(max-width:600px)").matches&&n.tagName==="BUTTON"){
      const style=getComputedStyle(n);
      check(parseFloat(style.marginLeft)===0&&parseFloat(style.marginRight)===0,"cloud alert mobile inline margin");
     }
    }
    const refresh=button("Load / refresh alerts");refresh.focus();check(document.activeElement===refresh,"cloud alert keyboard focus");
   };
   checkLayout();
   const refresh=async()=>{click("Load / refresh alerts");await until(()=>Boolean(button("Create paused alert")),"cloud alert explicit load");};
   const confirm=async(label)=>{click("Confirm change");await until(()=>status()==="Change confirmed. Refresh to continue.",label);check(!button("Create paused alert"),label);};
   if(cloudAlerts==="create"){
    check(root().querySelectorAll("article").length===0,"cloud alert owner isolation");
    root().querySelector("input").value=keyword;
    click("Create paused alert");check(writes===0&&Boolean(button("Confirm change")),"cloud alert review without write");
    click("Cancel");check(writes===0,"cloud alert review without write");
    root().querySelector("input").value=keyword;
    click("Create paused alert");await confirm("cloud alert create confirmed");
    check(writes===1,"cloud alert create confirmed");
    await refresh();check(root().querySelector("article")?.querySelector("h3")?.textContent===keyword&&Boolean(button("Resume")),"cloud alert create confirmed");checkLayout();
   }else{
    check(root().querySelectorAll("article").length===1&&root().querySelector("article h3")?.textContent===keyword&&Boolean(button("Resume")),"cloud alert independent browser persistence");
    click("Resume");check(writes===0,"cloud alert review without write");await confirm("cloud alert resume confirmed");
    await refresh();check(Boolean(button("Pause"))&&writes===1,"cloud alert resume confirmed");checkLayout();
    const article=root().querySelector("article");article.querySelector("input").value=keyword+" edited";
    click("Review edit",article);check(writes===1,"cloud alert review without write");await confirm("cloud alert resume confirmed");
    await refresh();check(root().querySelector("article h3")?.textContent===keyword+" edited","cloud alert independent browser persistence");
    click("Delete");click("Cancel");check(writes===2&&root().querySelectorAll("article").length===1,"cloud alert delete cancelled");
    click("Delete");await confirm("cloud alert delete confirmed");await refresh();check(writes===3&&root().querySelectorAll("article").length===0,"cloud alert delete confirmed");
   }
   const stale=button("Load / refresh alerts");
   el("pkaiTools").close();await until(()=>root().hidden&&root().childElementCount===0,"cloud alert close cleanup");
   const before=reads;stale.click();check(reads===before,"cloud alert close cleanup");
   openCandidateDashboard();await until(()=>!root().hidden&&Boolean(button("Load / refresh alerts")),"cloud alert workspace mounted");
   check(!root().querySelector("article")&&reads===before,"cloud alert close cleanup");
   stage="logout";await notify(stage);el("cloudLogout").click();await until(()=>!currentUser&&!el("cloudLogout").disabled,"logout completion");
   check(root().hidden&&root().childElementCount===0&&!sessionStorage.getItem("pkaaAuthSession"),"cloud alert logout cleanup");
   await finish(true,"complete");return;
  }finally{window.fetch=originalFetch;}
 }
 if(nativeCommunication){
  const restored=sessionStorage.getItem("pkaaNativeCommunicationStage")==="restore";
  if(restored){
   stage="restore";await notify(stage);
   await until(()=>currentUser?.rolesVerified===true,"native communication restored authentication");
   verify();
   // The injected fixture script itself contains the synthetic expectation.
   // Inspect only the actual rendered communication roots, not script text.
   check([...document.querySelectorAll(".communication-inbox-root")].every(n=>!n.textContent.includes(nativeCommunication.body)),"native communication no private DOM before fresh retrieval");
  }else{
   check(!currentUser,"native communication guest baseline");
   stage="login";await notify(stage);el("cloudEmail").value=fixture.email;el("cloudPassword").value=fixture.password;el("cloudLogin").click();
   await until(()=>!el("cloudLogin").disabled&&currentUser?.rolesVerified===true,"login completion");verify();
  }
  const panel=el(fixture.role==="candidate"?"candidateDashboard":"employerDashboard"),otherPanel=el(fixture.role==="candidate"?"employerDashboard":"candidateDashboard");
  // Use the normal authenticated navigation, not a hidden DOM-only panel.
  await until(()=>!el("sharedNotificationShortcut").hidden&&!el("sharedNotificationShortcut").disabled,"native communication workspace navigation");
  el("sharedNotificationShortcut").click();
  check(el("pkaiTools").open&&el("cloudSettings").open&&panel.open&&!panel.hidden,"native communication workspace navigation");
  const root=()=>panel.querySelector(".communication-inbox-root"),other=()=>otherPanel.querySelector(".communication-inbox-root");
  const visible=n=>Boolean(n&&n.getClientRects().length&&n.getBoundingClientRect().height>0);
  const button=label=>[...(root()?.querySelectorAll("button")||[])].find(b=>b.textContent===label&&!b.disabled);
  await until(()=>root()&&!root().hidden&&visible(button("Load conversations")),"native communication inbox mounted");
  check(other()?.hidden&&other().childElementCount===0,"native communication cross-role isolation");
  button("Load conversations").click();
  await until(()=>button(nativeCommunication.title),"native communication scoped directory");
  button(nativeCommunication.title).click();
  await until(()=>visible(root())&&root().textContent.includes(nativeCommunication.body),"native communication real thread displayed");
  check(!other().textContent.includes(nativeCommunication.body),"native communication cross-role isolation");
  await until(()=>button("Check block status"),"native communication safety status available");
  button("Check block status").click();
  await until(()=>root().textContent.includes("Operation confirmed")&&(button("Block conversation")||button("Unblock conversation")),"native communication safety status confirmed");
  if(nativeCommunication.sendBody){
   await until(()=>root().querySelector('textarea[aria-label="Write a message"]')&&button("Record message"),"native communication active composer available");
   if(!restored){
    const composer=root().querySelector('textarea[aria-label="Write a message"]');
    composer.value=nativeCommunication.sendBody;button("Record message").click();
   }
   await until(()=>root().textContent.includes(nativeCommunication.sendBody)&&root().textContent.includes("Conversation loaded."),"native communication active send confirmed");
  }else check(!root().querySelector('textarea[aria-label="Write a message"]'),"native communication terminal composer unavailable");
  if(nativeCommunication.confirmRead){
   await until(()=>button("Mark displayed messages as read"),"native communication explicit read marker available");
   button("Mark displayed messages as read").click();
   await until(()=>button("Mark displayed messages as read")&&root().textContent.includes("Operation confirmed")&&root().textContent.includes("Unread on this page: 0"),"native communication explicit read confirmed");
  }
  // Closing the authorized dashboard must destroy the mounted conversation.
  // Reopening must not restore private DOM from the previous mount.
  panel.open=false;
  await until(()=>root().hidden&&root().childElementCount===0,"native communication closed panel cleanup");
  panel.open=true;
  await until(()=>!root().hidden&&button("Load conversations"),"native communication reopened panel");
  check(!root().textContent.includes(nativeCommunication.body),"native communication reopened panel");
  button("Load conversations").click();
  await until(()=>button(nativeCommunication.title),"native communication scoped directory");
  button(nativeCommunication.title).click();
  await until(()=>visible(root())&&root().textContent.includes(nativeCommunication.body),"native communication real thread displayed");
  check(other().hidden&&other().childElementCount===0,"native communication cross-role isolation");
  // Closing the parent dialog must clear an open conversation even when
  // the nested details element retains its open state.
  el("pkaiTools").close();
  await until(()=>root().hidden&&root().childElementCount===0,"native communication parent dialog cleanup");
  el("sharedNotificationShortcut").click();
  await until(()=>!root().hidden&&visible(button("Load conversations")),"native communication parent dialog reopened");
  check(!root().textContent.includes(nativeCommunication.body),"native communication parent dialog reopened");
  button("Load conversations").click();
  await until(()=>button(nativeCommunication.title),"native communication scoped directory");
  button(nativeCommunication.title).click();
  await until(()=>visible(root())&&root().textContent.includes(nativeCommunication.body),"native communication real thread displayed");
  if(!restored){
   sessionStorage.setItem("pkaaNativeCommunicationStage","restore");
   location.reload();return;
  }
  sessionStorage.removeItem("pkaaNativeCommunicationStage");
  stage="logout";await notify(stage);el("cloudLogout").click();
  await until(()=>!currentUser&&!el("cloudLogout").disabled,"logout completion");
  check(root().hidden&&root().childElementCount===0&&other().hidden&&other().childElementCount===0,"native communication logout cleanup");
  check(!sessionStorage.getItem("pkaaAuthSession"),"logout state");
  await finish(true,"complete");return;
 }
 if(sessionStorage.getItem("pkaaBrowserStage")==="restore"){
 stage="restore";await notify(stage);await until(()=>currentUser?.rolesVerified===true,"restored role");verify();verifyWorkspaceVisibility(fixture.role);verifyRecruitmentEntryBoundaries(fixture.role);
 if(fixture.role==="employer"){if(populated)await verifyBrowserCompany(true);else await verifyEmployerWorkspace(true);}
 if(fixture.role==="admin"){
   check(openAdministratorCenter()===true&&el("pkaiTools").open,"administrator entry opens");
   await verifyAdminReadWorkspaces();
   if(reviewFixture)await verifyPopulatedAdminReview(true);
   el("pkaiTools").close();check(!el("pkaiTools").open,"administrator dialog closes");
 }
 if(fixture.role==="candidate"){
   await verifyCandidateAccountDashboard(true);
   await until(()=>currentUser?.profileLoaded===true,"candidate profile loaded");
   openProfileModal();check(el("profileModal").classList.contains("open")&&profileFieldsMatch()&&el("profEmail").value===fixture.email,"candidate profile persisted after reload");
   if(sessionStorage.getItem("pkaaCvImportExpected")){check(profileFieldsMatch(),"pkaacv native save persistence");sessionStorage.removeItem("pkaaCvImportExpected");}
   await verifyCvPreview();
   if(candidateVacancy){
    closeModal("profileModal");
    verifyProfileDashboardLink();
    stage="candidate-bookmark-restore";await notify(stage);await verifyPublishedBookmark(true);
    await verifySampleWithdrawal();
    await verifyPositiveCandidateApplication();
    openProfileModal();
    check(el("profileModal").classList.contains("open"),"candidate profile opens");
    await verifyCvDeletion();closeModal("profileModal");
   }else{
    await verifyCvDeletion();closeModal("profileModal");
    await verifySampleWithdrawal();
   }
 }
 if(secondCandidate){
  stage="candidate-switch-first";await notify(stage);
  check(Boolean(firstCandidateApplication),"candidate switch first populated workspace");
  // Leave an actual owner-scoped published bookmark and submitted application
  // in place while the second account signs in. The disposable runner verifies
  // both owners independently and removes the exact fixture bookmark.
  await verifyPublishedBookmark();
  check(savedJobIds.includes("cloud:"+firstCandidateApplication.job)&&currentUser?.id===fixture.id,"candidate switch first populated workspace");
  openCandidateDashboard();el("candidateDashboardRefresh").click();
  await until(()=>!el("candidateDashboardRefresh").disabled&&el("candidateDashboardMetrics").querySelector("article > strong")?.textContent==="1","candidate switch first populated workspace");
  el("candidateDashboardMetrics").querySelector("article button").click();
  await until(()=>el("cloudRecords").textContent.includes(firstCandidateApplication.id),"candidate switch first populated workspace");
 }
 stage="logout";await notify(stage);
 // Plant disposable DOM markers to exercise account cleanup independently of fixture row counts.
 const privateRecords=["applicationsList",...({
  admin:["adminAuditRecords","adminVerificationRecords","adminVacancyRecords","adminOverviewMetrics","adminRoleRecords","adminIntegratedRecords","adminMessageReportRecords","adminMessageReportStatus","adminRoleTargetRecords","adminRoleEvents","adminIncidentRecords","adminIncidentStatus","adminIncidentSummaryMetrics","adminIncidentSummaryStatus","adminActivityMetrics","adminActivityStatus","adminEvidenceRecords","adminIntegrityMetrics","adminIntegrityStatus","adminVacancyHealthMetrics","adminVacancyHealthStatus","adminCompanyHistoryRecords","adminRevocationCompanies","adminRevocationEvents","adminRevocationStatus","adminOverviewStatus"],
  candidate:["candidateDashboardMetrics","candidateNotificationRecords","candidateNotificationStatus","candidateNotificationPreferenceStatus"],
  employer:["employerVacanciesRecords","employerDashboardMetrics","recruitmentActivityMetrics","recruitmentConversionMetrics","companyVerificationResults"]
 })[fixture.role]];
 if(fixture.role==="candidate"){
  el("candidateNotificationPreferences").disabled=false;
  for(const id of ["candidateNotifyEmail","candidateNotifyPush","candidateNotifyInApp"])el(id).checked=true;
  seedAiPrivacyWorkspace();
 }
 if(fixture.role==="admin"){
  for(const id of ["adminVerificationCompany","adminAuditJob","adminAccountAccessTarget","adminRoleUser","adminRoleTarget","adminIncidentTitle","adminIncidentReason","adminIncidentIdFilter","adminEvidenceEvent","adminIntegratedActor","adminIntegratedSubject","adminVacancySearch"])el(id).value="synthetic logout marker";
  for(const [id,value] of Object.entries({"adminRoleFilter":"admin","adminIncidentFilter":"open","adminIncidentSeverityFilter":"high","adminIncidentCategoryFilter":"authorization","adminEvidenceSource":"vacancy","adminEvidenceState":"matched","adminIntegratedSource":"vacancy","adminIntegratedAction":"approved","adminAuditAction":"approved","adminCompanyHistoryStatus":"approved","adminAuditFrom":"2026-12-01","adminAuditTo":"2026-12-02","adminIntegratedFrom":"2026-12-01","adminIntegratedTo":"2026-12-02"})){el(id).value=value;check(el(id).value===value,"logout private records cleared");}
  el("adminMessageReportFilter").value="resolved";
  el("adminMessageModeration").open=true;
 }
 if(fixture.role==="employer")el("companyName").value="synthetic logout marker";
 for(const id of privateRecords){const marker=document.createElement("span");marker.dataset.acceptancePrivate="true";el(id).append(marker);}
 let releaseStaleActivity=null,pendingStaleActivity=null;
 if(fixture.role==="admin"){
  check(openAdministratorCenter()===true,"administrator entry opens");
  const originalFetch=window.fetch.bind(window);let intercepted=0,release;
  const gate=new Promise(resolve=>release=resolve);
  window.fetch=async(input,init)=>{
   const url=input instanceof Request?input.url:String(input);
   if(url.includes("/rest/v1/rpc/admin_audit_activity_summary")){
    intercepted++;
    if(intercepted>1)await gate;
    const sources=Object.fromEntries(["vacancy","company_review","company_revocation","account_role"].map(key=>[key,{last_24h:1,last_7d:2,last_30d:3}]));
    return new Response(JSON.stringify({as_of:"2026-12-04T00:00:00.000Z",sources,total:{last_24h:4,last_7d:8,last_30d:12}}),{status:200,headers:{"Content-Type":"application/json"}});
   }
   return originalFetch(input,init);
  };
  try{
   // Positive control: the exact synthetic payload must render while authorized.
   await el("adminActivityRefresh").onclick();
   const rows=el("adminActivityMetrics").querySelectorAll("p");
   check(intercepted===1&&rows.length===5&&rows[4].textContent==="Total: 24h 4 · 7d 8 · 30d 12"&&el("adminActivityStatus").textContent.startsWith("Snapshot: "),"administrator stale activity positive control");
   pendingStaleActivity=el("adminActivityRefresh").onclick();
   await until(()=>intercepted===2,"administrator activity request intercepted");
  }catch(error){release();throw error;}
  finally{window.fetch=originalFetch;}
  releaseStaleActivity=release;
 }
 let delayedDashboard=null;
 if(fixture.role==="candidate"||fixture.role==="employer"){
  const candidate=fixture.role==="candidate",prefix=candidate?"candidate":"employer";
  const out=el(prefix+"DashboardMetrics"),button=el(prefix+"DashboardRefresh");
  const originalFetch=window.fetch.bind(window);
  const endpoint="/rest/v1/rpc/my_"+prefix+"_dashboard";
  const payload={applications:7,submitted:7,reviewing:0,shortlisted:0,interview:0,hired:0,rejected:0,withdrawn:0,...(candidate?{draft:0}:{companies:1,verified_companies:1,active_vacancies:1,pending_vacancies:0,draft_vacancies:0})};
  let calls=0,release;
  const gate=new Promise(resolve=>release=resolve);
  window.fetch=async(input,init)=>{
   const url=input instanceof Request?input.url:String(input);
   if(new URL(url,location.href).pathname===endpoint){
    calls++;if(calls>1)await gate;
    return new Response(JSON.stringify(payload),{status:200,headers:{"Content-Type":"application/json"}});
   }
   return originalFetch(input,init);
  };
  try{
   await button.onclick();
   const counts=out.querySelectorAll("article > strong");
   check(calls===1&&counts.length===(candidate?10:14)&&counts[candidate?0:5].textContent==="7","recruitment dashboard stale response positive control");
   if(candidate){
    const summary=out.querySelectorAll("article")[9];
    check(counts[9].textContent==="Application progress"&&[...summary.querySelectorAll("p")].map(node=>node.textContent).join("|")==="Drafts: 0|In progress: 7|Closed: 0|Current cloud application counts only; browser-only records and historical conversion rates are excluded.","recruitment dashboard stale response positive control");
   }
   const pending=button.onclick();
   await until(()=>calls===2,"recruitment dashboard request intercepted");
   delayedDashboard={out,release,pending};
  }catch(error){release();throw error;}
  finally{window.fetch=originalFetch;}
 }
 let delayedCareer=null;
 if(secondCandidate){
  const originalFetch=window.fetch.bind(window);let release,calls=0;
  const gate=new Promise(resolve=>release=resolve);
  window.fetch=async(input,init)=>{
   const url=new URL(input instanceof Request?input.url:String(input),location.href);
   if(url.pathname==="/rest/v1/candidate_career_preferences"&&url.searchParams.get("user_id")==="eq."+fixture.id){
    calls++;await gate;
    return new Response(JSON.stringify([{user_id:fixture.id,location:"Synthetic old candidate location",employment_type:"Full-time",work_mode:"Remote",alerts_enabled:false}]),{status:200,headers:{"Content-Type":"application/json"}});
   }
   return originalFetch(input,init);
  };
  try{
   const pending=window.__pkaaBrowserCareerRestore();
   await until(()=>calls===1,"AI account switch request intercepted");
   delayedCareer={pending,release};
  }catch(error){release();throw error;}
  finally{window.fetch=originalFetch;}
 }
 try{el("cloudLogout").click();await until(()=>!currentUser&&!el("cloudLogout").disabled,"logout completion");}
 catch(error){if(delayedCareer)delayedCareer.release();throw error;}
 finally{if(delayedDashboard)delayedDashboard.release();if(releaseStaleActivity)releaseStaleActivity();}
 if(delayedDashboard){
  await delayedDashboard.pending;
  check(delayedDashboard.out.childElementCount===0&&delayedDashboard.out.textContent==="","recruitment dashboard logout discards stale response");
 }
 if(fixture.role==="admin"){
  await pendingStaleActivity;
  check(el("adminActivityMetrics").childElementCount===0&&el("adminActivityStatus").textContent==="","administrator logout discards in-flight activity");
 }
 check(el("sharedCandidateNotificationRoot").hidden&&el("sharedEmployerNotificationRoot").hidden&&el("sharedCandidateNotificationRoot").childElementCount===0&&el("sharedEmployerNotificationRoot").childElementCount===0&&el("sharedNotificationHeaderBadge").hidden,"shared notification logout cleanup");
 check(!sessionStorage.getItem("pkaaAuthSession")&&el("cloudAccount").hidden&&el("adminMenuEntry").hidden&&!canApplyAsCandidate()&&!canPostAsEmployer(),"logout state");check(el("candidateCvPreviewPanel").hidden,"private CV hidden");
 check(["candidateDashboard","employerDashboard","companyWorkspace","employerVacancies","adminControlCenter","adminVerificationWorkspace","adminVacancyWorkspace"].every(id=>el(id).hidden),"logout private workspaces hidden");
 check(privateRecords.every(id=>!el(id).querySelector("[data-acceptance-private]")),"logout private records cleared");
 if(fixture.role==="candidate")check(el("candidateNotificationPreferences").disabled&&["candidateNotifyEmail","candidateNotifyPush","candidateNotifyInApp"].every(id=>!el(id).checked),"logout private records cleared");
 if(fixture.role==="candidate")check(el("smartResume").value===""&&el("smartDraft").value===""&&el("smartPreparationText").textContent===""&&el("smartPreparation").hidden&&!el("smartPreparation").open,"logout private records cleared");
 if(fixture.role==="candidate")verifyAiPrivacyWorkspace("AI private workspace logout isolation");
 if(fixture.role==="admin")check(["adminVerificationCompany","adminAuditJob","adminAccountAccessTarget","adminRoleUser","adminRoleTarget","adminIncidentTitle","adminIncidentReason","adminIncidentIdFilter","adminEvidenceEvent","adminIntegratedActor","adminIntegratedSubject","adminVacancySearch"].every(id=>el(id).value===""),"logout private records cleared");
 if(fixture.role==="admin")check(["adminRoleFilter","adminIncidentFilter","adminIncidentSeverityFilter","adminIncidentCategoryFilter","adminEvidenceSource","adminEvidenceState","adminIntegratedSource","adminIntegratedAction","adminAuditAction","adminCompanyHistoryStatus","adminAuditFrom","adminAuditTo","adminIntegratedFrom","adminIntegratedTo"].every(id=>el(id).value===""),"logout private records cleared");
 if(fixture.role==="admin")check(el("adminMessageReportFilter").value==="pending"&&!el("adminMessageModeration").open&&el("adminMessageModeration").hidden&&el("adminMessageReportStatus").textContent==="","logout private records cleared");
 if(fixture.role==="employer")check(el("companyName").value===""&&el("companySelect").value===""&&!el("companyLogoPreview").hasAttribute("src"),"logout private records cleared");
 check(["profileModal","applicationsModal","applyModal","postModal"].every(id=>!el(id).classList.contains("open")),"logout private dialogs closed");
 openProfileModal();openApplicationsModal();
 check(!el("profileModal").classList.contains("open")&&!el("applicationsModal").classList.contains("open")&&openAdministratorCenter()===false,"logout guest access denied");
 verifyRecruitmentEntryBoundaries(null);
 if(secondCandidate){
  check(!savedJobIds.length&&!myApplications.length&&el("candidateSavedJobsSummary").childElementCount===0&&el("candidateProfileCompleteness").childElementCount===0&&el("cloudRecords").childElementCount===0&&el("candidateDashboardMetrics").childElementCount===0,"candidate switch guest workspace cleanup");
 }
 if(secondCandidate){
  try{
   stage="candidate-switch";await notify(stage);
   el("cloudEmail").value=secondCandidate.email;el("cloudPassword").value=secondCandidate.password;el("cloudLogin").click();
   await until(()=>!el("cloudLogin").disabled&&currentUser?.rolesVerified===true,"AI second candidate authenticated");
   check(currentUser?.id===secondCandidate.id&&canApplyAsCandidate()&&!canPostAsEmployer()&&el("cloudPassword").value==="","AI second candidate authenticated");
   verifyAiPrivacyWorkspace("AI second candidate workspace isolated");
   stage="candidate-switch-second";await notify(stage);
   const profileLabel="candidate switch second profile isolation",bookmarkLabel="candidate switch second bookmark isolation",applicationLabel="candidate switch second application isolation";
   await until(()=>currentUser?.profileLoaded===true,profileLabel);
   if(el("pkaiTools").open)el("pkaiTools").close();
   openProfileModal();
   check(el("profileModal").classList.contains("open")&&el("profEmail").value===secondCandidate.email&&el("profName").value!==profileFields.profName&&el("prof_skills").value===""&&el("profLocation").value===""&&el("candidateCvPreviewPanel").hidden&&!el("candidateCvFrame").hasAttribute("src"),profileLabel);
   closeModal("profileModal");
   resetJobs();el("savedCloudRefresh").click();
   const title="Synthetic browser vacancy "+candidateVacancy.owner;
   const vacancy=()=>[...el("homeSharedVacancyCards").querySelectorAll("article")].find(a=>a.querySelector("h3")?.textContent===title);
   await until(()=>!el("savedCloudRefresh").disabled&&vacancy()?.querySelector("button.btn-bookmark")?.getAttribute("aria-pressed")==="false"&&el("savedCloudStatus").textContent.includes("Saved vacancies synchronized."),bookmarkLabel);
   check(!savedJobIds.length&&el("candidateSavedJobsSummary").querySelector("p")?.textContent==="Saved bookmark records (device and account) — 0",bookmarkLabel);
   openCandidateDashboard();
   el("candidateDashboardRefresh").click();
   const metrics=el("candidateDashboardMetrics");
   await until(()=>!el("candidateDashboardRefresh").disabled&&metrics.querySelectorAll("article").length===10,applicationLabel);
   check([...metrics.querySelectorAll("article > strong")].slice(0,9).every(node=>node.textContent==="0"),applicationLabel);
   metrics.querySelector("article button").click();
   await until(()=>el("cloudRecords").textContent.includes("No applications on this page.")&&el("cloudRecords").textContent.includes("My own applications only"),applicationLabel);
   check(!el("cloudRecords").textContent.includes(firstCandidateApplication.id)&&!myApplications.length&&(await window.__pkaaBrowserOwnApplications(firstCandidateApplication.job)).length===0,applicationLabel);
   check(await window.__pkaaBrowserForeignFixtureDenied(firstCandidateApplication.job,firstCandidateApplication.id),"candidate switch foreign provider denial");
   const secondInbox=el("sharedCandidateNotificationRoot"),secondBadge=el("sharedNotificationHeaderBadge");
   await until(()=>secondInbox.textContent.includes("No notifications.")&&secondBadge.hidden,"candidate notification second account isolation");
   check(staleNoticeAction&&!staleNoticeAction.isConnected,"candidate notification second account isolation");
   const beforeNotice=el("cloudRecords").textContent;staleNoticeAction.click();
   check(el("cloudRecords").textContent===beforeNotice&&!secondInbox.textContent.includes("Application submitted"),"candidate notification second account isolation");
   verifyExternalTranslationConsent();
   el("smartResume").value="Synthetic second candidate skills";el("smartResume").dispatchEvent(new Event("input"));
   el("smartPreferLocation").value="Phnom Penh";
   delayedCareer.release();
   check(await delayedCareer.pending===false&&currentUser?.id===secondCandidate.id&&el("smartResume").value==="Synthetic second candidate skills"&&el("smartPreferLocation").value==="Phnom Penh"&&el("smartCareerStatus").textContent===""&&el("smartCareerResults").textContent==="","AI old candidate response discarded");
   el("cloudLogout").click();await until(()=>!currentUser&&!el("cloudLogout").disabled,"AI second candidate signed out");
   verifyAiPrivacyWorkspace("AI second candidate signed out");
  }finally{delayedCareer.release();}
 }
 sessionStorage.removeItem("pkaaBrowserStage");await finish(true,"complete");return;
 }
 check(!currentUser,"guest initial");verifyWorkspaceVisibility(null);verifyRecruitmentEntryBoundaries(null);check(openAdministratorCenter()===false,"administrator access denial");stage="login";await notify(stage);if(fixture.role==="candidate")seedAiPrivacyWorkspace();el("cloudEmail").value=fixture.email;el("cloudPassword").value=fixture.password;el("cloudLogin").click();
 await until(()=>!el("cloudLogin").disabled&&currentUser?.rolesVerified===true,"login completion");if(fixture.role==="candidate")verifyAiPrivacyWorkspace("AI private workspace login isolation");verify();verifyLocaleAndAccessibility();await verifyWorkspaceNavigation();
 check(el("cloudPassword").value===""&&sessionStorage.getItem("pkaaAuthSession"),"password clearing and session persistence");
 sessionStorage.setItem("pkaaBrowserStage","restore");location.reload();
 }catch(error){await finish(false,stage,allowedAssertions.includes(error?.message)?error.message:"unexpected browser exception");}
 });</script>`;
 assert.match(html,/<\/body>\s*<\/html>\s*$/i);
 return html.replace(/<\/body>\s*<\/html>\s*$/i,m=>script+m);
}
// CI-only adapter for the next native website communication journey. The
// reviewed HTTPS router remains unchanged; loopback HTTP is never trusted by
// production code. Initial bridge intentionally permits only scoped reads.
const nativeReadPaths=new Set(['/communication/application-inbox','/communication/application-thread','/communication/application-safety']);
const fixtureUUID=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export function createNativeCommunicationReadBridge({localOrigin,owner,applicationId,verifyCredential,communication,incomingMessageIds=[],sendBody=null}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'].includes(process.env.GITHUB_REF) || (
   process.env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs' &&
   process.env.GITHUB_EVENT_NAME==='push' &&
   process.env.GITHUB_REF==='refs/heads/staging/unified-acceptance' &&
   process.env.GITHUB_WORKFLOW_REF==='pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@refs/heads/staging/unified-acceptance' &&
   process.env.GITHUB_JOB==='runtime'
 ),'Unapproved disposable browser branch');
 assert.match(localOrigin,/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/);
 assert.ok(fixtureUUID(owner)&&fixtureUUID(applicationId));assert.equal(typeof verifyCredential,'function');assert.equal(typeof communication,'function');
 assert.ok(Array.isArray(incomingMessageIds)&&incomingMessageIds.length<=25&&Array.from(incomingMessageIds).every(fixtureUUID)&&new Set(incomingMessageIds).size===incomingMessageIds.length);
 const allowedReadIds=new Set(incomingMessageIds);
 assert.ok(sendBody===null||typeof sendBody==='string'&&/^Synthetic native active message [a-z0-9-]{1,40}$/.test(sendBody));
 let sendAttempted=false;
 const target='https://review.example.invalid';
 const reply=(status,label)=>new Response(JSON.stringify({status:label}),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 return async request=>{
  const url=new URL(request.url);
  if(url.origin!==localOrigin||request.headers.get('origin')!==localOrigin)return reply(403,'denied');
  if(request.method!=='POST'||url.search||!url.pathname.startsWith('/native-communication/'))return reply(404,'not_found');
  const path=url.pathname.slice('/native-communication'.length);
  const explicitRead=path==='/communication/application-read'&&allowedReadIds.size>0;
  const explicitSend=path==='/communication/application-messages'&&sendBody!==null;
  if(!nativeReadPaths.has(path)&&!explicitRead&&!explicitSend)return reply(404,'not_found');
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,'invalid_request');
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,'unauthorized');
  try{
   const claims=await verifyCredential(token);
   if(claims?.sub!==owner||claims.role!=='authenticated'||claims.is_anonymous!==false||!fixtureUUID(claims.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp<=Date.now()/1000)return reply(403,'denied');
   if(!request.body)return reply(400,'invalid_request');
   const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch{await reader.cancel().catch(()=>{});return reply(400,'invalid_request');}finally{reader.releaseLock();}
   let body;try{body=JSON.parse(raw);}catch{return reply(400,'invalid_request');}
   if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,'invalid_request');
   if(path!=='/communication/application-inbox'&&body.applicationId!==applicationId||path.endsWith('/application-safety')&&body.action!=='status')return reply(403,'denied');
   if(explicitRead&&(Object.keys(body).sort().join(',')!=='applicationId,messageIds'||!Array.isArray(body.messageIds)||body.messageIds.length===0||body.messageIds.length>allowedReadIds.size||new Set(body.messageIds).size!==body.messageIds.length||!Array.from(body.messageIds).every(id=>allowedReadIds.has(id))))return reply(403,'denied');
   if(explicitSend){
    if(Object.keys(body).sort().join(',')!=='applicationId,body,requestId'||!fixtureUUID(body.requestId)||body.body!==sendBody||sendAttempted)return reply(403,'denied');
    // Reserve once before awaiting the actual handler. An uncertain outcome
    // never authorizes another submission through this disposable bridge.
    sendAttempted=true;
   }
   const response=await communication(new Request(target+path,{method:'POST',headers:{origin:target,authorization:'Bearer '+token,'content-type':'application/json'},body:raw}));
   // The synthetic account must have only the expected application in this
   // read-only fixture; never expose a different directory through the bridge.
   if(response.status===200&&path.endsWith('/application-inbox')){
    const data=await response.clone().json();
    if(!Array.isArray(data?.rows)||data.rows.some(row=>row?.application_id!==applicationId)){await response.body?.cancel();return reply(403,'denied');}
   }
   return response;
  }catch{return reply(503,'unavailable');}
 };
}
async function verifyNativeCommunicationReadBridge(){
 const owner='00000000-0000-4000-8000-000000000001',applicationId='00000000-0000-4000-8000-000000000002',sessionId='00000000-0000-4000-8000-000000000003',localOrigin='http://127.0.0.1:12345';
 let calls=0,other=false;
 const bridge=createNativeCommunicationReadBridge({localOrigin,owner,applicationId,verifyCredential:async token=>({sub:token==='synthetic.fixture.token'?owner:applicationId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60}),communication:async req=>{
  calls++;assert.equal(new URL(req.url).origin,'https://review.example.invalid');assert.equal(req.headers.get('origin'),'https://review.example.invalid');assert.equal(req.headers.get('authorization'),'Bearer synthetic.fixture.token');
  return new Response(JSON.stringify({status:'ok',rows:[{application_id:other?sessionId:applicationId}]}),{status:200,headers:{'content-type':'application/json'}});
 }});
 const request=(path,body,headers={})=>bridge(new Request(localOrigin+'/native-communication'+path,{method:'POST',headers:{origin:localOrigin,authorization:'Bearer synthetic.fixture.token','content-type':'application/json',...headers},body:JSON.stringify(body)}));
 assert.equal((await request('/communication/application-inbox',{before:null,limit:25})).status,200);
 assert.equal((await request('/communication/application-thread',{applicationId,before:null,limit:25})).status,200);
 assert.equal((await request('/communication/application-safety',{applicationId,action:'status'})).status,200);
 for(const [path,body,headers,status] of [
  ['/communication/application-inbox',{}, {origin:'https://foreign.example.invalid'},403],
  ['/communication/application-inbox',{}, {authorization:'Bearer foreign.fixture.token'},403],
  ['/communication/application-thread',{applicationId:sessionId},{},403],
  ['/communication/application-safety',{applicationId,action:'block'},{},403],
  ['/communication/application-messages',{applicationId},{},404],
  ['/communication/application-read',{applicationId},{},404],
  ['/communication-admin/reports',{}, {},404],
  ['/communication/application-inbox',{}, {'content-type':'text/plain'},400]
 ])assert.equal((await request(path,body,headers)).status,status);
 // Reject malformed transport requests before the downstream handler sees them.
 const inbox=localOrigin+'/native-communication/communication/application-inbox';
 const baseHeaders={origin:localOrigin,authorization:'Bearer synthetic.fixture.token','content-type':'application/json'};
 for(const [url,init,status] of [
  [inbox,{method:'GET',headers:baseHeaders},404],
  [inbox+'?limit=1',{method:'POST',headers:baseHeaders,body:'{}'},404],
  [inbox,{method:'POST',headers:{authorization:baseHeaders.authorization,'content-type':'application/json'},body:'{}'},403],
  [inbox,{method:'POST',headers:{...baseHeaders,authorization:'Bearer invalid'},body:'{}'},401],
  [inbox,{method:'POST',headers:baseHeaders},400],
  [inbox,{method:'POST',headers:baseHeaders,body:'{'},400],
  [inbox,{method:'POST',headers:baseHeaders,body:'null'},400],
  [inbox,{method:'POST',headers:baseHeaders,body:'[]'},400],
  [inbox,{method:'POST',headers:baseHeaders,body:JSON.stringify({padding:'x'.repeat(8192)})},400],
  [inbox,{method:'POST',headers:baseHeaders,body:new Uint8Array([0xff])},400]
 ])assert.equal((await bridge(new Request(url,init))).status,status);
 assert.equal(calls,3,'Rejected fixture requests must not reach communication handlers');
 other=true;assert.equal((await request('/communication/application-inbox',{before:null,limit:25})).status,403);
 assert.equal(calls,4);
 // Explicit read markers are opt-in and scoped to known incoming message IDs.
 const readBridge=createNativeCommunicationReadBridge({localOrigin,owner,applicationId,incomingMessageIds:[sessionId],verifyCredential:async token=>{
  const claims={sub:owner,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60};
  switch(token){
   case 'foreign.fixture.token': return {...claims,sub:applicationId};
   case 'anonymous.fixture.token': return {...claims,is_anonymous:true};
   case 'expired.fixture.token': return {...claims,exp:Math.floor(Date.now()/1000)-60};
   case 'privileged.fixture.token': return {...claims,role:'service_role'};
   case 'invalidsession.fixture.token': return {...claims,session_id:'invalid'};
   case 'synthetic.fixture.token': return claims;
   default: throw Error('Invalid fixture token');
  }
 },communication:async req=>{
  calls++;assert.equal(new URL(req.url).pathname,'/communication/application-read');assert.deepEqual(await req.json(),{applicationId,messageIds:[sessionId]});
  return new Response(JSON.stringify({status:'recorded',applicationId,marked:0}),{status:200,headers:{'content-type':'application/json'}});
 }});
 const mark=(body,headers={})=>readBridge(new Request(localOrigin+'/native-communication/communication/application-read',{method:'POST',headers:{...baseHeaders,...headers},body:JSON.stringify(body)}));
 // Opting in to explicit reads must not relax authentication or origin checks.
 for(const token of ['foreign','anonymous','expired','privileged','invalidsession'])assert.equal((await mark({applicationId,messageIds:[sessionId]},{authorization:'Bearer '+token+'.fixture.token'})).status,403);
 assert.equal((await mark({applicationId,messageIds:[sessionId]},{origin:'https://foreign.example.invalid'})).status,403);
 assert.equal((await mark({applicationId,messageIds:[sessionId]},{authorization:'Bearer invalid'})).status,401);
 for(const body of [{applicationId,messageIds:[]},{applicationId,messageIds:[owner]},{applicationId,messageIds:[sessionId,sessionId]},{applicationId:owner,messageIds:[sessionId]},{applicationId},{applicationId,messageIds:null},{applicationId,messageIds:sessionId},{applicationId,messageIds:{0:sessionId}},{applicationId,messageIds:[null]},{applicationId,messageIds:[{id:sessionId}]},{applicationId,messageIds:[sessionId],action:'send'},{applicationId,messageIds:[sessionId],owner}])assert.equal((await mark(body)).status,403);
 // Enabled read markers still require valid bounded JSON transport.
 const readUrl=localOrigin+'/native-communication/communication/application-read';
 for(const [body,status] of [['{',400],['null',400],['[]',400],[JSON.stringify({applicationId,messageIds:[sessionId],padding:'x'.repeat(8192)}),400]])assert.equal((await readBridge(new Request(readUrl,{method:'POST',headers:baseHeaders,body}))).status,status);
 assert.equal(calls,4);
 assert.equal((await mark({applicationId,messageIds:[sessionId]})).status,200);assert.equal(calls,5);
 // The opt-in send bridge accepts precisely one known synthetic message.
 const syntheticBody='Synthetic native active message candidate',requestId='00000000-0000-4000-8000-000000000004';
 let writes=0;
 const writeBridge=createNativeCommunicationReadBridge({localOrigin,owner,applicationId,sendBody:syntheticBody,verifyCredential:async token=>({sub:token==='synthetic.fixture.token'?owner:sessionId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60}),communication:async req=>{
  writes++;assert.equal(new URL(req.url).pathname,'/communication/application-messages');assert.deepEqual(await req.json(),{applicationId,requestId,body:syntheticBody});
  return new Response(JSON.stringify({status:'recorded'}),{status:201,headers:{'content-type':'application/json'}});
 }});
 const send=(body,headers={})=>writeBridge(new Request(localOrigin+'/native-communication/communication/application-messages',{method:'POST',headers:{...baseHeaders,...headers},body:JSON.stringify(body)}));
 const exact={applicationId,requestId,body:syntheticBody};
 for(const bad of [{...exact,applicationId:owner},{...exact,requestId:'bad'},{...exact,body:'different'},{...exact,role:'admin'}])assert.equal((await send(bad)).status,403);
 assert.equal((await send(exact,{authorization:'Bearer foreign.fixture.token'})).status,403);
 assert.equal((await send(exact,{origin:'https://foreign.example.invalid'})).status,403);
 // Invalid transport must neither reach the handler nor consume the valid send attempt.
 const sendUrl=localOrigin+'/native-communication/communication/application-messages';
 for(const [body,status] of [['{',400],['null',400],['[]',400],[JSON.stringify({...exact,body:'x'.repeat(8192)}),400]]){
  assert.equal((await writeBridge(new Request(sendUrl,{method:'POST',headers:baseHeaders,body}))).status,status);
 }
 assert.equal((await send(exact,{'content-type':'text/plain'})).status,400);
 assert.equal((await send(exact,{authorization:'Bearer invalid'})).status,401);
 assert.equal(writes,0);
 const results=await Promise.all([send(exact),send(exact)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[201,403]);
 assert.equal(writes,1);assert.equal((await send({...exact,requestId:sessionId})).status,403);
 // An ambiguous downstream result must also consume the fixture's sole attempt.
 for(const failure of ['throw','unavailable']){
  let attempts=0;
  const uncertainBridge=createNativeCommunicationReadBridge({localOrigin,owner,applicationId,sendBody:syntheticBody,verifyCredential:async()=>({sub:owner,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:Math.floor(Date.now()/1000)+60}),communication:async()=>{
   attempts++;if(failure==='throw')throw Error('Synthetic uncertain outcome');
   return new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'content-type':'application/json'}});
  }});
  const attempt=body=>uncertainBridge(new Request(localOrigin+'/native-communication/communication/application-messages',{method:'POST',headers:baseHeaders,body:JSON.stringify(body)}));
  assert.equal((await attempt(exact)).status,503);
  assert.equal((await attempt(exact)).status,403);
  assert.equal((await attempt({...exact,requestId:sessionId})).status,403);
  assert.equal(attempts,1);
 }
 console.log('PASS opt-in native fixture send boundary: exact body, identity, origin, application and one attempt');
 console.log('PASS native website read bridge boundary: synthetic owner scope, HTTPS router forwarding, foreign row and mutation denial');
}
export async function runAuthenticatedBrowser({env,identity,viewport,populated=false,reviewFixture=null,candidateVacancy=null,nativeCommunication=null,secondCandidate=null,seedApplicationNotice=null,cloudAlerts=null,pkaaCvImport=false,profileOverride=null}){
 if(seedApplicationNotice!==null){assert.equal(typeof seedApplicationNotice,'function');assert.ok(candidateVacancy&&secondCandidate&&identity.role==='candidate');}
 if(nativeCommunication!==null){
  assert.equal(typeof nativeCommunication.verifyCredential,'function');assert.equal(typeof nativeCommunication.communication,'function');
 }
 assert.equal(acceptanceOrigin(env).origin,'http://127.0.0.1:54321');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'].includes(process.env.GITHUB_REF) || (
   process.env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs' &&
   process.env.GITHUB_EVENT_NAME==='push' &&
   process.env.GITHUB_REF==='refs/heads/staging/unified-acceptance' &&
   process.env.GITHUB_WORKFLOW_REF==='pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@refs/heads/staging/unified-acceptance' &&
   process.env.GITHUB_JOB==='runtime'
 ),'Unapproved disposable browser branch');
 assert.ok(['1440,900','390,844'].includes(viewport));
 await verifyNativeCommunicationReadBridge();
 console.log('Browser fixture preparing '+identity.role+' '+viewport);
 const route='/result/'+randomUUID();
 let page,dir;
 const nativeData=nativeCommunication===null?null:{applicationId:nativeCommunication.applicationId,title:nativeCommunication.title,body:nativeCommunication.body,confirmRead:(nativeCommunication.incomingMessageIds?.length??0)>0,sendBody:nativeCommunication.sendBody??null};
 try{page=fixtureHtml(source(),{key:env.PK_TEST_PUBLISHABLE_KEY,identity,report:route,populated,reviewFixture,candidateVacancy,nativeCommunication:nativeData,secondCandidate,cloudAlerts,pkaaCvImport,profileOverride});}catch{console.error('FAIL browser fixture transformation '+identity.role+' '+viewport);throw Error('Browser fixture transformation failed');}
 try{dir=mkdtempSync(join(tmpdir(),'pkaa-auth-browser-'));}catch{console.error('FAIL browser profile creation '+identity.role+' '+viewport);throw Error('Browser profile creation failed');}
 let resolveResult,rejectResult,lastStage='not-requested',noticeSeeded=false;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});
 let nativeBridge=null;
 const nativeModules=new Set(['application-inbox-dashboard','application-inbox-client','application-inbox-view','application-communication-mount','application-messaging-client','application-messaging-controller','application-messaging-workspace','application-messaging-view','application-safety-client','application-safety-controls'].map(name=>'/client/proposals/'+name+'.mjs'));
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host){res.statusCode=403;res.end();return;}

  if(nativeBridge&&req.method==='GET'&&nativeModules.has(req.url)){
   res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;
  }
  if(nativeBridge&&req.url?.startsWith('/native-communication/')){
   if(req.method!=='POST'){res.statusCode=404;res.end();return;}
   if(req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
   try{
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192)throw Error('Too large');chunks.push(chunk);}
    const headers=new Headers();for(const k of ['origin','authorization','content-type'])if(typeof req.headers[k]==='string')headers.set(k,req.headers[k]);
    const response=await nativeBridge(new Request('http://'+host+req.url,{method:'POST',headers,body:Buffer.concat(chunks)}));
    res.statusCode=response.status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(await response.text());
   }catch{if(!res.headersSent)res.statusCode=503;res.end();}
   return;
  }
  if(cloudAlerts!==null&&req.method==='GET'&&['/client/proposals/candidate-alert-workspace.mjs','/client/proposals/candidate-alert-cloud-client.mjs'].includes(req.url)){
   res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;
  }
  // Serve only exact reviewed modules, not arbitrary repository paths.
  // Vacancy creation now imports the existing same-page retry identity module.
  // Serve this single reviewed static module in the disposable browser only.
  if(req.method==='GET'&&req.url==='/client/vacancy-submission-idempotency.mjs'){
   res.setHeader('Content-Type','text/javascript; charset=utf-8');
   res.end(readFileSync(new URL('../client/vacancy-submission-idempotency.mjs',import.meta.url),'utf8'));return;
  }
  if(req.method==='GET'&&['/client/pkaateam-cv-import.mjs','/integrations/pkaateam/handoff-v1.mjs'].includes(req.url)){
   res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;
  }
  if(req.method==='GET'&&['/client/proposals/notification-dashboard.mjs','/client/proposals/notification-inbox-client.mjs','/client/proposals/notification-inbox-view.mjs','/client/proposals/notification-localization.mjs'].includes(req.url)){
   res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(new URL('..'+req.url,import.meta.url),'utf8'));return;
  }
  if(req.method==='GET'&&req.url==='/'){lastStage='page-served';console.log('Browser fixture page served '+identity.role+' '+viewport);res.setHeader('Content-Type','text/html; charset=utf-8');res.end(page);return;}
  if(req.method==='POST'&&req.url===route){
   if(req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
   if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')){res.statusCode=400;res.end();return;}
   let body='';req.on('data',b=>{body+=b;if(body.length>1024)req.destroy();});req.on('end',async()=>{try{const r=JSON.parse(body);const allowed=['boot','loaded','initial','login','restore','logout','complete','candidate-vacancy','candidate-discovery','candidate-matching','candidate-consent','candidate-sample','candidate-positive-submission','candidate-positive-history','candidate-switch','candidate-bookmark','candidate-bookmark-restore','candidate-dashboard-populated','candidate-switch-first','candidate-switch-second'];assert.ok(allowed.includes(r.stage));if(seedApplicationNotice&&r.stage==='candidate-positive-history'&&r.ok===undefined){assert.equal(noticeSeeded,false);noticeSeeded=true;await seedApplicationNotice();}res.end('ok');lastStage=r.stage;console.log('Browser fixture stage '+identity.role+' '+viewport+' '+lastStage);if(r.ok===undefined)return;if(r.ok===true&&r.stage==='complete')resolveResult();else {console.error('Browser assertion: '+(browserAssertionLabels.includes(r.assertion)?r.assertion:'unclassified'));rejectResult(Error('Browser acceptance failed at '+lastStage));}}catch{if(!res.headersSent)res.statusCode=500;res.end();rejectResult(Error('Invalid browser acceptance report or scoped notification fixture'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer,chromeClosed;
 try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 // Reject spoofed reports before launching the browser. Never expose fixture
 // credentials or accept reports from a foreign origin or a missing origin.
 const localOrigin='http://127.0.0.1:'+server.address().port;
 if(nativeCommunication!==null)nativeBridge=createNativeCommunicationReadBridge({localOrigin,owner:identity.id,applicationId:nativeData.applicationId,verifyCredential:nativeCommunication.verifyCredential,communication:nativeCommunication.communication,incomingMessageIds:nativeCommunication.incomingMessageIds??[],sendBody:nativeCommunication.sendBody??null});
 for(const headers of [{origin:'https://foreign.example.invalid','content-type':'application/json'},{'content-type':'application/json'}]){
  const rejected=await fetch(localOrigin+route,{method:'POST',headers,body:JSON.stringify({stage:'complete',ok:true}),redirect:'error'});
  assert.equal(rejected.status,403);await rejected.body?.cancel();
 }
 const malformed=await fetch(localOrigin+route,{method:'POST',headers:{origin:localOrigin,'content-type':'text/plain'},body:'{}',redirect:'error'});
 assert.equal(malformed.status,400);await malformed.body?.cancel();
 console.log('PASS authenticated browser fixture origin boundary and report content-type refusal');
 // Verify the exact real module over the same loopback transport used by
 // dynamic imports, before a native browser starts a vacancy journey.
 const modulePath='/client/vacancy-submission-idempotency.mjs';
 const moduleResponse=await fetch(localOrigin+modulePath,{redirect:'error'});
 assert.equal(moduleResponse.status,200);
 assert.equal(moduleResponse.headers.get('content-type'),'text/javascript; charset=utf-8');
 assert.equal(await moduleResponse.text(),readFileSync(new URL('../client/vacancy-submission-idempotency.mjs',import.meta.url),'utf8'));
 for(const [url,method] of [[modulePath+'?fixture=unknown','GET'],[modulePath,'POST'],['/client/unknown-fixture-module.mjs','GET']]){
  const denied=await fetch(localOrigin+url,{method,redirect:'error'});
  assert.equal(denied.status,404);await denied.body?.cancel();
 }
 console.log('PASS exact vacancy retry module fixture serving and unlisted module refusal');

 // Check the actual module routes before authenticated forms need them.
 const requiredModulePaths=['/client/pkaateam-cv-import.mjs','/integrations/pkaateam/handoff-v1.mjs'];
 for(const path of requiredModulePaths){
  const module=await fetch(localOrigin+path,{redirect:'error'});
  assert.equal(module.status,200,'Required module must be available to the browser');
  assert.equal(module.headers.get('content-type'),'text/javascript; charset=utf-8');
  assert.equal(await module.text(),readFileSync(new URL('..'+path,import.meta.url),'utf8'));
  for(const [method,rejectedPath] of [['POST',path],['GET',path+'?raw=1']]){
   const rejected=await fetch(localOrigin+rejectedPath,{method,redirect:'error'});
   assert.equal(rejected.status,404,'Fixture module route must stay exact and read-only');await rejected.body?.cancel();
  }
 }
 const unreviewedModule=await fetch(localOrigin+'/tests/local-authenticated-browser.mjs',{redirect:'error'});
 assert.equal(unreviewedModule.status,404);await unreviewedModule.body?.cancel();
 console.log('PASS authenticated browser module content and exact route boundary');

 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-proxy-server','--no-sandbox','--no-first-run','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size='+viewport,'http://127.0.0.1:'+server.address().port+'/'],{detached:true,stdio:'ignore',env:{PATH:process.env.PATH,HOME:process.env.HOME}});
 chromeClosed=new Promise(resolve=>chrome.once('close',resolve));
 chrome.once('error',()=>rejectResult(Error('Browser unavailable')));
 chrome.once('exit',()=>rejectResult(Error('Browser exited before acceptance')));
 timer=setTimeout(()=>rejectResult(Error('Browser acceptance timed out')),90000);
 try{await result;}catch{console.error('FAIL real browser '+identity.role+' '+viewport+' last safe stage '+lastStage);throw Error('Browser acceptance did not complete');}
 }catch{console.error('FAIL browser setup or execution '+identity.role+' '+viewport+' stage='+lastStage);throw Error('Browser setup or execution failed');}
 finally{
 clearTimeout(timer);
 // A successful browser report may arrive before Chrome has released its profile.
 // Wait for the child process to close before removing the disposable directory.
 let cleanupTimer,closed=true;
 try{
  if(chrome){
   // Chrome creates helper processes; terminate the isolated process group, not just its leader.
   if(Number.isSafeInteger(chrome.pid)&&chrome.pid>1){
    try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e?.code!=='ESRCH')throw Error('Browser process group termination failed');}
   }
   closed=await Promise.race([chromeClosed.then(()=>true),new Promise(resolve=>{cleanupTimer=setTimeout(()=>resolve(false),10000);})]);
  }
 }finally{
  clearTimeout(cleanupTimer);server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  if(closed){
   try{rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:150});}
   catch{console.error('FAIL browser profile removal '+identity.role+' '+viewport);throw Error('Browser profile removal unconfirmed');}
  }
 }
 if(!closed){console.error('FAIL browser process teardown '+identity.role+' '+viewport);throw Error('Browser process teardown unconfirmed');}
 }
 console.log('PASS real browser '+identity.role+' '+viewport+' login, reload, logout and profile cleanup');
}
