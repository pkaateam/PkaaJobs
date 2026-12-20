// Browser smoke check: local fixture only, no live account, credentials or backend writes.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const temp=mkdtempSync(join(tmpdir(),'pkaajobs-browser-'));
const harness=String.raw`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; frame-src about: blob:; connect-src 'none'; font-src data:">
<script>
window.__browserFailures=[];
window.addEventListener('error',event=>{if(event.message)window.__browserFailures.push(event.message);});
window.addEventListener('unhandledrejection',event=>window.__browserFailures.push(String(event.reason)));
window.fetch=async(input,init={})=>{
  if((init.method||'GET').toUpperCase()!=='GET')throw Error('Fixture prohibits backend writes');
  return new Response('[]',{status:200,headers:{'Content-Type':'application/json'}});
};
</script>`;
const checks=String.raw`<script>
window.addEventListener('load',()=>{
 const byId=id=>document.getElementById(id);
 const check=(pass,label)=>{if(!pass)throw Error(label);};
 try{
   check(typeof renderJobs==='function','Vacancy renderer available');
   check(byId('jobList')&&byId('jobCount'),'Vacancy results exist');
   check(Boolean(byId('pkaajobs-public-interface')),'UI-02 public stylesheet integrated');
   check(byId('heroSearchKeyword').getBoundingClientRect().height>=44,'Hero keyword touch target');
   check(byId('heroSearchLocation').getBoundingClientRect().height>=44,'Hero location touch target');
   if(innerWidth<=600){
     const keyword=byId('heroSearchKeyword').getBoundingClientRect(), location=byId('heroSearchLocation').getBoundingClientRect();
     check(location.top>=keyword.bottom,'Mobile hero search stacks controls');
   }
   check(byId('employerDashboard').hidden&&byId('companyWorkspace').hidden,'Guest employer controls hidden');
   const promotionControls=['employerEntitlementControls','employerEntitlementRequest','employerEntitlementTarget','employerEntitlementLoad'];
   const verifyClosedPromotion=label=>{
     for(const id of promotionControls)check(byId(id)&&byId(id).matches(':disabled'),label+' Closed employer promotion controls '+id);
     check(byId('employerEntitlementStatus').textContent.trim()==='',label+' No historical promotion evidence');
   };
   verifyClosedPromotion('Guest');
   const historicalInputs=['Controls','Start','End','Period','Load','Compare','Export','ComparisonExport'];
   const historicalOutputs=['Status','Summary','Comparison','Intelligence','Chart','Table'];
   const historical=suffix=>byId('adminQuotationTrends'+suffix);
   const verifyClosedHistoricalReporting=label=>{
     for(const suffix of historicalInputs){
       const node=historical(suffix);
       check(node&&node.disabled&&node.matches(':disabled'),label+' Historical reporting remains closed '+suffix);
     }
     for(const suffix of historicalOutputs)check(historical(suffix)&&historical(suffix).textContent.trim()==='',label+' No historical report evidence '+suffix);
     for(const suffix of ['Load','Compare','Export','ComparisonExport']){
       const action=historical(suffix);
       check(!action.onclick&&!action.hasAttribute('onclick'),label+' No inline reporting handler '+suffix);
       action.click();
     }
     for(const suffix of historicalOutputs)check(historical(suffix).textContent.trim()==='',label+' Disabled actions disclose no report '+suffix);
   };
   verifyClosedHistoricalReporting('Guest');
   check(historical('Preview').getAttribute('aria-labelledby')==='adminQuotationTrendsHeading','Historical section accessible name');
   for(const suffix of ['Start','End','Period'])check(Boolean(document.querySelector('label[for="adminQuotationTrends'+suffix+'"]')),suffix+' historical filter accessible label');
   for(const suffix of ['Start','End'])check(historical(suffix).type==='date'&&historical(suffix).min==='2000-01-01'&&historical(suffix).max==='2099-12-31',suffix+' canonical calendar control');
   check(Array.from(historical('Period').options).map(n=>n.value).join(',')==='day,week,month,year','Historical period inventory');
   for(const suffix of ['Status','Comparison','Intelligence'])check(historical(suffix).getAttribute('aria-live')==='polite',suffix+' reporting announcement');
   for(const suffix of ['Comparison','Table'])check(historical(suffix).tabIndex===0&&historical(suffix).getAttribute('role')==='region',suffix+' keyboard-accessible report region');

   for(const id of ['employerEntitlementRequest','employerEntitlementTarget'])check(Boolean(document.querySelector('label[for="'+id+'"]')),id+' accessible label');
   check(byId('employerEntitlementStatus').getAttribute('aria-live')==='polite','Employer promotion status announcement');
   check(byId('employerEntitlementTarget').maxLength===36,'Employer promotion target ID length');

   check(byId('adminVerificationWorkspace').hidden&&byId('adminVacancyWorkspace').hidden,'Guest administrator controls hidden');
   check(byId('adminMenuEntry').hidden&&getComputedStyle(byId('adminMenuEntry')).display==='none','Guest administrator menu hidden');
   check(openAdministratorCenter()===false&&!byId('pkaiTools').open,'Guest direct administrator navigation denied');
   check(byId('candidateCvPreviewPanel').hidden&&!byId('candidateCvFrame').hasAttribute('src'),'Private CV preview initially closed');
   check(!canApplyAsCandidate()&&!canPostAsEmployer()&&!canManageRecruitment(),'Guest has no authenticated workflow capability');
   for(const id of ['adminAccountSuspend','adminAccountRestore','adminReconciliationLookup'])check(byId(id).matches(':disabled'),id+' disabled for guest');
   for(const lang of ['km','zh-Hans','en']){
     setLocale(lang);
     check(JSON.parse(localStorage.getItem('pkaajobs_locale'))===lang,'Locale switch '+lang);
   }
   check(document.documentElement.lang==='en','Document language follows selection');
   for(const [lang,key] of [['km','profileKm'],['zh-Hans','profileZh'],['en','profileEn']]){
     setLocale(lang);
     const button=byId('employerEntitlementLoad');
     check(Boolean(button.dataset[key])&&button.textContent===button.dataset[key],'Employer promotion action localized '+lang);
     verifyClosedPromotion(lang);
     verifyClosedHistoricalReporting(lang);
     for(const suffix of ['Heading','Load','Compare','Export','ComparisonExport']){
       const el=historical(suffix);check(Boolean(el.dataset[key])&&el.textContent===el.dataset[key],suffix+' historical reporting localization '+lang);
     }
     for(const option of historical('Period').options)check(Boolean(option.dataset[key])&&option.textContent===option.dataset[key],'Historical period localized '+lang);

   }

   const careerControls=['smartUseProfileSkills','smartCompare','smartPreferLocation','smartPreferType','smartPreferMode','smartSavePreferences','smartRestorePreferences','smartDeletePreferences','smartCareerAlerts','smartCloudPrefSave','smartCloudPrefRestore','smartCloudPrefDelete','smartCareerRefresh','smartRecommend'];
   for(const id of careerControls)check(Boolean(byId(id)),id+' exists');
   for(const [lang,key] of [['km','profileKm'],['zh-Hans','profileZh'],['en','profileEn']]){
     setLocale(lang);
     for(const id of ['smartUseProfileSkills','smartCloudPrefSave','smartCareerRefresh','smartRecommend'])check(byId(id).textContent===byId(id).dataset[key],id+' localized '+lang);
   }
   byId('smartUseProfileSkills').click();
   check(byId('smartResume').value===''&&byId('smartRecommendStatus').textContent.includes('verified candidate'),'Guest profile access blocked');
   byId('smartSavePreferences').click();
   check(byId('smartRecommendStatus').textContent.includes('verified candidate'),'Guest device preference save blocked');
   byId('smartCloudPrefSave').click();
   check(byId('smartCareerStatus').textContent.includes('Verified candidate'),'Guest cloud save blocked');
   byId('smartCareerRefresh').click();
   check(byId('smartCareerStatus').textContent.includes('Verified candidate'),'Guest career feed blocked');
   byId('smartResume').value='Excel';
   byId('smartRecommend').click();
   check(byId('smartRecommendStatus').textContent.includes('No recorded skill matches'),'Empty published catalog recommendation handled');
   byId('smartPreferLocation').value='Phnom Penh';
   byId('smartPreferLocation').dispatchEvent(new Event('input'));
   check(byId('smartRecommendStatus').textContent===''&&byId('smartRecommendResults').children.length===0,'Preference change clears stale recommendations');
   byId('smartResume').value='';
   byId('smartResume').dispatchEvent(new Event('input'));
   byId('smartRecommend').click();
   check(byId('smartRecommendStatus').textContent.includes('Enter CV text or skills'),'Empty CV recommendation validation');

   const fixture=jobs.find(job=>!isExpired(job));
   check(Boolean(fixture),'Active vacancy fixture available');
   showDetails(fixture.id);
   check(byId('jobDetail').open,'Vacancy detail opens');
   check(byId('jobDetail').getBoundingClientRect().width<=innerWidth,'Vacancy dialog fits viewport');
   check(byId('detailBody').textContent.includes(fixture.company),'Vacancy detail shows selected employer');
   byId('jobDetail').close();
   openApply(fixture.id);
   check(!byId('applyModal').classList.contains('open'),'Guest cannot open application form');
   const originalUser=currentUser;
   try{
     for(const [name,roles,verified,employer,admin,candidate] of [
       ['candidate',['candidate'],true,false,false,true],
       ['employer',['employer'],true,true,false,false],
       ['administrator',['admin'],true,false,true,false],
       ['unverified',['candidate','employer','admin'],false,false,false,false],
       ['dual role',['candidate','employer'],true,true,false,true]
     ]){
       currentUser={id:'browser-fixture',name:'Offline Test',email:'test@example.invalid',verifiedRoles:roles,rolesVerified:verified};
       updateAuthUI();
       verifyClosedPromotion(name);
       verifyClosedHistoricalReporting(name);
       for(const id of ['employerDashboard','companyWorkspace','employerVacancies'])check(byId(id).hidden===!employer,name+' employer visibility '+id);
       for(const id of ['adminControlCenter','adminVerificationWorkspace','adminVacancyWorkspace'])check(byId(id).hidden===!admin,name+' administrator visibility '+id);
       check(byId('adminMenuEntry').hidden===!admin,name+' administrator shortcut visibility');
       if(!admin)check(openAdministratorCenter()===false,name+' direct administrator navigation denied');
       check(canApplyAsCandidate()===candidate,name+' candidate capability');
       check(canPostAsEmployer()===employer,name+' employer capability');
       check(!canManageRecruitment(),name+' delegated recruiter capability remains disabled');
     }
     currentUser={id:'browser-fixture',name:'Offline Administrator',email:'admin@example.invalid',verifiedRoles:['admin'],rolesVerified:true};
     updateAuthUI();
     // Model the authenticated shell opened by the real sign-in flow, then use the actual menu entry.
     check(openAdministratorCenter()===false,'Administrator cannot open before authenticated shell is ready');
     byId('cloudAccount').hidden=false;
     byId('userDropdownCard').classList.add('show');
     byId('adminMenuEntry').click();
     check(byId('pkaiTools').open&&byId('cloudSettings').open&&!byId('userDropdownCard').classList.contains('show'),'Administrator shortcut opens account workspace');
     check(document.activeElement===byId('adminCenterHeading'),'Administrator shortcut focuses heading');
     const adminSections=['adminControlCenter','adminVerificationWorkspace','adminVacancyWorkspace'];
     const adminControls=['adminOverviewRefresh','adminRoleRefresh','adminRoleTargetLoad','adminVerificationRefresh','adminCompanyHistoryRefresh','adminRevocationRefresh','adminVacancyRefresh','adminVacancyHealthRefresh','adminAuditRefresh','adminIntegratedRefresh','adminIntegrityRefresh','adminEvidenceRefresh','adminActivityRefresh','adminIncidentCreate','adminIncidentRefresh','adminIncidentSummaryRefresh'];
     const privateAdminOutputs=['adminReconciliationRecords','adminOverviewMetrics','adminRoleRecords','adminRoleTargetRecords','adminRoleEvents','adminVerificationRecords','adminCompanyHistoryRecords','adminRevocationCompanies','adminRevocationEvents','adminVacancyRecords','adminVacancyHealthMetrics','adminAuditRecords','adminIntegratedRecords','adminIntegrityMetrics','adminEvidenceRecords','adminActivityMetrics','adminIncidentRecords','adminIncidentSummaryMetrics','adminIncidentStatus'];
     const privateAdminInputs=['adminReconciliationRequest','adminAccountAccessTarget','adminAccountAccessReason','adminRoleUser','adminRoleTarget','adminVerificationCompany','adminVacancySearch','adminAuditJob','adminIntegratedActor','adminIntegratedSubject','adminEvidenceEvent','adminIncidentTitle','adminIncidentReason','adminIncidentIdFilter'];
     for(const [lang,key] of [['km','profileKm'],['zh-Hans','profileZh'],['en','profileEn']]){
       setLocale(lang);
       check(byId('adminMenuEntry').textContent===byId('adminMenuEntry').dataset[key],'Administrator shortcut localized '+lang);
       for(const id of ['adminAccountAccessHeading','adminAccountSuspend','adminAccountRestore']){const node=byId(id);check(node.dataset[key]&&node.textContent===node.dataset[key],id+' account access localization '+lang);}
       check(byId('adminAccountAccessControls').disabled,'Account access fieldset disabled');
       for(const id of ['adminReconciliationHeading','adminReconciliationNotice','adminReconciliationLookup']){const node=byId(id);check(node.dataset[key]&&node.textContent===node.dataset[key],id+' reconciliation localization '+lang);}
       for(const id of ['adminReconciliationControls','adminReconciliationRequest','adminReconciliationLookup'])check(byId(id).disabled&&byId(id).matches(':disabled'),id+' remains disabled');
       check(!byId('adminReconciliationLookup').onclick&&!byId('adminReconciliationLookup').hasAttribute('onclick'),'No reconciliation request handler before acceptance');
       for(const id of ['adminAccountAccessTarget','adminAccountAccessReason','adminAccountSuspend','adminAccountRestore'])check(byId(id).disabled&&byId(id).matches(':disabled'),id+' remains disabled');
       for(const id of ['adminAccountSuspend','adminAccountRestore'])check(!byId(id).onclick&&!byId(id).hasAttribute('onclick'),id+' has no mutation handler');
       for(const id of adminControls){const node=byId(id);check(node&&node.dataset[key]&&node.textContent===node.dataset[key],id+' administrator localization '+lang);}
       for(const id of adminSections)check(!byId(id).hidden,id+' visible to verified admin '+lang);
       for(const link of byId('adminControlCenter').querySelectorAll('nav a[href^="#"]')){const target=byId(link.getAttribute('href').slice(1));check(target&&!target.closest('[hidden]')&&target.getClientRects().length>0,'Admin navigation target visible '+link.getAttribute('href'));}
     }
     for(const id of privateAdminOutputs)byId(id).textContent='Synthetic confidential administrator data';
     for(const id of privateAdminInputs)byId(id).value='Synthetic private value';
     currentUser={...currentUser,verifiedRoles:['candidate'],rolesVerified:true};updateAuthUI();
     check(byId('adminMenuEntry').hidden&&getComputedStyle(byId('adminMenuEntry')).display==='none'&&openAdministratorCenter()===false,'Administrator shortcut denied on role loss');
     for(const id of adminSections)check(byId(id).hidden,id+' hidden after role loss');
     for(const id of privateAdminOutputs)check(byId(id).textContent==='',id+' cleared after role loss');
     for(const id of privateAdminInputs)check(byId(id).value==='',id+' cleared after role loss');
     currentUser={...currentUser,verifiedRoles:['admin'],rolesVerified:true};updateAuthUI();
     for(const id of privateAdminOutputs)byId(id).textContent='Synthetic prior account data';
     for(const id of privateAdminInputs)byId(id).value='Synthetic prior account value';
     currentUser=null;clearAccountApplications();
     byId('cloudAccount').hidden=true;
     byId('cloudSettings').open=false;
     byId('pkaiTools').close();
     check(byId('adminMenuEntry').hidden&&openAdministratorCenter()===false,'Administrator shortcut denied on account reset');
     for(const id of adminSections)check(byId(id).hidden,id+' hidden on account reset');
     for(const id of privateAdminOutputs)check(byId(id).textContent==='',id+' cleared on account reset');
     for(const id of privateAdminInputs)check(byId(id).value==='',id+' cleared on account reset');
     currentUser={id:'browser-fixture',name:'Offline Candidate',email:'candidate@example.invalid',phone:'012345678',verifiedRoles:['candidate'],rolesVerified:true};
     updateAuthUI();
     openApply(fixture.id);
     check(byId('applyModal').classList.contains('open'),'Verified candidate opens application');
     check(byId('applyJob').value===String(fixture.id),'Application targets selected vacancy');
     check(byId('candidateName').value==='Offline Candidate','Candidate name autofilled');
     check(byId('candidateEmail').value==='candidate@example.invalid'&&byId('candidateEmail').readOnly,'Candidate email locked to account');
     check(byId('candidateCV').files.length===0&&byId('candidateCertificates').files.length===0,'No previous files retained');
     closeModal('applyModal');
     handlePostJobNav();
     check(!byId('postModal').classList.contains('open'),'Candidate cannot open employer form');
     currentUser={id:'browser-fixture',name:'Offline Employer',email:'employer@example.invalid',verifiedRoles:['employer'],rolesVerified:true,companiesLoaded:true,ownedCompanies:[{id:'owned-company',owner_id:'browser-fixture',name:'Fixture Employer'},{id:'foreign-company',owner_id:'unrelated',name:'Unrelated Employer'}]};
     updateAuthUI();
     openApply(fixture.id);
     check(!byId('applyModal').classList.contains('open'),'Employer-only account cannot open candidate form');
     handlePostJobNav();
     check(byId('postModal').classList.contains('open'),'Verified employer opens posting form');
     check(byId('postOwnedCompany').value==='owned-company','Owned company selected');
     check(!Array.from(byId('postOwnedCompany').options).some(option=>option.value==='foreign-company'),'Foreign company excluded');
     check(byId('employerCompany').value==='Fixture Employer','Employer identity populated');
     check(byId('employerEmail').disabled&&byId('extra_logo').disabled,'Legacy identity fields disabled');
     closeModal('postModal');
     currentUser.ownedCompanies=[];
     handlePostJobNav();
     check(!byId('postModal').classList.contains('open'),'Employer without company cannot post');
     for(const id of ['smartResume','smartDraft','smartText'])byId(id).value='Private offline fixture';
     byId('smartDraftBox').hidden=false;
     byId('smartMatch').textContent='Private match';
     byId('smartTranslation').textContent='Private translation';
     byId('smartOnline').href='https://example.invalid/private';
     byId('smartOnline').hidden=false;
     byId('cloudRecords').textContent='Previous account records';
     byId('candidateName').value='Previous candidate';
     byId('smartPreferLocation').value='Phnom Penh';
     byId('smartPreferType').value='Full-time';
     byId('smartPreferMode').value='Hybrid';
     byId('smartCareerAlerts').checked=true;
     for(const id of ['smartRecommendResults','smartCareerResults','smartRecommendStatus','smartCareerStatus'])byId(id).textContent='Private career fixture';
     currentUser=null;
     clearAccountApplications();
     for(const id of ['smartPreferLocation','smartPreferType','smartPreferMode'])check(byId(id).value==='',id+' cleared on account reset');
     check(!byId('smartCareerAlerts').checked,'Career feed opt-in reset');
     for(const id of ['smartRecommendResults','smartCareerResults','smartRecommendStatus','smartCareerStatus'])check(byId(id).textContent==='',id+' cleared on account reset');

     for(const id of ['smartResume','smartDraft','smartText','candidateName'])check(byId(id).value==='',id+' cleared on account reset');
     check(byId('smartDraftBox').hidden&&byId('smartMatch').textContent==='','Private draft hidden and match cleared');
     check(byId('smartTranslation').textContent===''&&byId('smartOnline').hidden&&!byId('smartOnline').hasAttribute('href'),'Private translation cleared');
     check(byId('postOwnedCompany').options.length===1&&byId('postOwnedCompany').onchange===null,'Previous employer selection and handler cleared');
     check(byId('cloudRecords').textContent==='','Previous application records cleared');
   }finally{closeModal('applyModal');closeModal('postModal');currentUser=originalUser;updateAuthUI();}
   verifyClosedHistoricalReporting('Guest restored');
   check(byId('employerDashboard').hidden&&byId('adminVerificationWorkspace').hidden,'Guest controls restored after role fixture');
   byId('openProductRoadmap').click();
   check(byId('productRoadmap').open,'Roadmap dialog opens');
   check(byId('roadmapStages').children.length===10,'Roadmap stages present');
   byId('productRoadmap').close();
   check(!byId('productRoadmap').open,'Roadmap dialog closes');
   check(window.__browserFailures.length===0,'Page exceptions: '+window.__browserFailures.join('; '));
   document.documentElement.dataset.browserSmoke='passed';
 }catch(error){
   document.documentElement.dataset.browserSmoke='failed';
   const result=document.createElement('pre');result.id='browser-smoke-error';result.textContent=String(error);document.body.append(result);
 }
});
</script>`;
try{
 assert.match(source,/<head(?:\s[^>]*)?>/i);
 assert.match(source,/<\/body>/i);
 // Account iframe templates contain literal closing body tags; only inject at the outer document end.
 const html=source.replace(/<head(?:\s[^>]*)?>/i,match=>match+harness).replace(/<\/body>\s*<\/html>\s*$/i,match=>checks+match);
 const file=join(temp,'fixture.html');
 writeFileSync(file,html);
 const chrome=process.env.CHROME_BIN||'google-chrome';
 for(const [name,size] of [['desktop','1440,900'],['mobile','390,844']]){
   let dom;
   if(process.env.PKAA_SMOKE_IN_MEMORY==='1'){
     // For managed browsers that prohibit file URLs. Never forward requests.
     const {chromium}=await import('playwright');
     const browser=await chromium.launch({executablePath:chrome});
     try{
       const [width,height]=size.split(',').map(Number);
       const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
       const url='http://127.0.0.1:4173/';
       await page.context().route('**/*',route=>route.request().url()===url&&route.request().method()==='GET'
         ?route.fulfill({contentType:'text/html; charset=utf-8',body:html})
         :route.abort());
       await page.goto(url);
       await page.waitForSelector('html[data-browser-smoke],#browser-smoke-error',{state:'attached',timeout:15000});
       dom=await page.content();
     }finally{await browser.close();}
   }else{
     dom=execFileSync(chrome,['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND','--no-sandbox','--user-data-dir='+join(temp,name),'--window-size='+size,'--virtual-time-budget=5000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:90000,maxBuffer:12*1024*1024,stdio:['ignore','pipe','ignore']});
   }
   const error=dom.match(/<pre id="browser-smoke-error">([\s\S]*?)<\/pre>/)?.[1];
   assert.ok(/<html\b[^>]*data-browser-smoke="passed"/i.test(dom),name+': '+(error||'missing success marker'));
   console.log('PASS browser smoke '+name);
 }
}finally{rmSync(temp,{recursive:true,force:true});}
