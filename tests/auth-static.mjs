import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const line=source.split('\n').find(x=>x.startsWith('const accountPage = '));
assert.ok(line,'Embedded account page exists');
const account=JSON.parse(line.slice('const accountPage = '.length).replace(/;$/,''));
const checks=[
['Foundation',source.includes('https://oqpnpmlhmkrdrncczjgp.supabase.co')],
['Login',source.includes('/auth/v1/token?grant_type=password')],
['Signup',source.includes('/auth/v1/signup')],
['Recovery',source.includes('/auth/v1/recover')],
['Reset',source.includes('/auth/v1/user')],
['CAPTCHA payload',source.includes('gotrue_meta_security')],
['No simulated CAPTCHA',!account.includes('Math.random')],
['Localization',account.includes('authTranslations')],
['Message source check',source.includes("event.source!==$('accountFrame').contentWindow")],
['Refresh',source.includes('grant_type=refresh_token')]
];
checks.push(...[["Session restoration","async function restoreSession()"],["Session removal","sessionStorage.removeItem(sessionKey)"],["Signup confirmation","body.password!==el('cloudSignupConfirm').value"],["Profile update allowlist","await persistAccountProfile({full_name:name,phone,location,bio,discipline,experience,education,employment_history,skills,qualifications,job_preferences});"],["Profile identity retained","currentUser={...currentUser,name:"],["Email locked","$('profEmail').readOnly=true"],["Role locked","$('profRole').disabled=true"],["Authentication response validation","!signedIn?.user?.id||!signedIn.access_token||!signedIn.refresh_token"],["Cloud translations","const cloudAuthTranslations="]].map(([name,anchor])=>[name,source.includes(anchor)]));
for(const [name,ok] of checks){assert.ok(ok,name);console.log('PASS '+name);}
for(const [name,html] of [['main',source],['account',account]]){
 let count=0;
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=|type\s*=\s*["'](?:application\/|text\/plain|module)/i.test(m[1]))continue;
  new Script(m[2],{filename:name+'-'+(++count)+'.js'});
 }
 assert.ok(count>0,name+' scripts found');
 console.log('PASS '+name+' inline JavaScript syntax ('+count+')');
}
console.log('Static checks only. Live authentication remains unverified.');

for(const id of ['profileCompleteness','prof_education','prof_employment_history','prof_skills','prof_qualifications','prof_job_preferences']){
  const label=source.match(new RegExp('<label for="'+id+'" data-profile-en="[^"]+" data-profile-km="[^"]+" data-profile-zh="[^"]+">'));
  assert.ok(label,'Missing three-language profile label: '+id);
}
assert.ok(source.includes('tr(label.dataset.profileEn,label.dataset.profileKm,label.dataset.profileZh)'));
console.log('PASS extended profile three-language labels and locale refresh');

for (const id of ['homeSharedHeading','homeSharedRefresh','homeSharedStatus','homeSharedVacancyCards']) {
 assert.equal([...source.matchAll(new RegExp('id="'+id+'"','g'))].length,1,'Unique homepage catalog element: '+id);
}
assert.ok(source.includes("renderSharedVacancyCards(el('homeSharedVacancyCards'))"),'Homepage uses shared renderer');
assert.ok(source.includes("el('homeSharedRefresh').onclick=refreshHomeShared"),'Homepage refresh handler');
assert.ok(source.includes("if(!row.verified||!company?.owner_id||company.id!==row.company_id"),'Company logo trust gate');
assert.ok(source.includes("resetSharedVacancies=()=>{sharedRefreshRevision++;sharedJobs=[];resetServerVacancySearch();loadCatalog();renderSharedVacancyCards();renderSharedVacancyCards(el('homeSharedVacancyCards'));};"),'Both catalog views clear and in-flight requests invalidate on account reset');
console.log('PASS homepage published vacancy static integration');

assert.ok(/await restoreSession\(\);\s*window\.addEventListener\('hashchange',openSignupRoute\);\s*openSignupRoute\(\);\s*await refreshHomeShared\(\);/.test(source),'Automatic catalog load follows session restoration');
assert.ok(source.includes('revision!==sharedRefreshRevision||generation!==sessionGeneration||owner!==account?.user?.id'),'Catalog rejects stale account responses');
assert.ok(source.includes("cutoff+')&order=id.asc&limit=250'+(cursor?'&id=gt.'+cursor:'')"),'Consistent pagination cutoff and keyset cursor');
console.log('PASS automatic published catalog wiring');

assert.ok(source.includes('function matchingJobs(source=jobs,search=appliedSearch)'),'Shared search accepts explicit dataset');
assert.ok(source.includes('matchingJobs(eligible.map(sharedSearchRecord)'),'Homepage published vacancies use search');
assert.ok(source.includes('rows.slice(start,start+100)'),'Published pagination');
assert.ok(source.includes("row.status==='approved'&&(!row.expires_at||Date.parse(row.expires_at)>Date.now())"),'Expired or unapproved vacancies excluded');
console.log('PASS homepage published search static wiring');

const salaryStart=source.indexOf('function sharedSalaryMatches('),salaryEnd=source.indexOf('function sharedSearchRecord(',salaryStart);
assert.ok(salaryStart>=0&&salaryEnd>salaryStart);
const salaryMatch=new Script('('+source.slice(salaryStart,salaryEnd).trim()+')').runInNewContext();
assert.equal(salaryMatch({currency:'USD',salary_min:350,salary_max:450},'$300 - $500'),true);
assert.equal(salaryMatch({currency:'USD',salary_min:350,salary_max:450},'Under $300'),false);
assert.equal(salaryMatch({currency:'KHR',salary_min:350,salary_max:450},'$300 - $500'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:null,salary_max:450},'$300 - $500'),true);
assert.equal(salaryMatch({currency:'USD',salary_min:null,salary_max:300},'Under $300'),true);
assert.equal(salaryMatch({currency:'USD',salary_min:null,salary_max:300},'$300 - $500'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:2000,salary_max:null},'$2,000+'),true);
assert.equal(salaryMatch({currency:'USD',salary_min:2000,salary_max:null},'$1,000 - $2,000'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:null,salary_max:null},'$2,000+'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:-1,salary_max:null},'$2,000+'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:100,salary_max:'invalid'},'Under $300'),false);
assert.equal(salaryMatch({currency:'USD',salary_min:450,salary_max:350},'$300 - $500'),false);
assert.equal(salaryMatch({},''),true);
console.log('PASS published salary range behavior');

const dateStart=source.indexOf('function sharedPublishedDate('),dateEnd=source.indexOf('function sharedSalaryMatches(',dateStart);
assert.ok(dateStart>=0&&dateEnd>dateStart);
const publication=new Script(source.slice(dateStart,dateEnd)+';sharedPublicationMatches').runInNewContext();
assert.equal(publication({published_at:'2026-12-01T17:00:00Z'},'2026-12-02','2026-12-02'),true);
assert.equal(publication({published_at:'2026-12-01T16:59:59Z'},'2026-12-02','2026-12-02'),false);
assert.equal(publication({published_at:null},'2026-12-01',''),false);
assert.equal(publication({published_at:'invalid'},'','2026-12-02'),false);
assert.equal(publication({published_at:null},'',''),true);
assert.equal(publication({published_at:'2026-12-02T00:00:00Z'},'2026-12-03','2026-12-01'),false);
assert.ok(source.includes('sharedPublicationMatches(row,from,to)'));
console.log('PASS publication date boundaries and unknown timestamps');

const metadataStart=source.indexOf('function sharedSearchRecord('),metadataEnd=source.indexOf('function renderSharedVacancyCards(',metadataStart);
assert.ok(metadataStart>=0&&metadataEnd>metadataStart);
const metadata=new Script('('+source.slice(metadataStart,metadataEnd).trim()+')').runInNewContext({occupations:[['Engineering']],industries:[['Construction']]});
const parsed=metadata({description:'Vacancy\n\nCategory: Engineering\n\nIndustry: Construction\n\nField: Civil Engineering',employment_type:'Full-time'});
assert.equal(parsed.jobGroup,'Engineering');assert.equal(parsed.industry,'Construction');assert.equal(parsed.discipline,'Civil Engineering');assert.equal(parsed.type,'Full-time');
assert.equal(metadata({description:'Category: Engineering\n\nCategory: Other'}).jobGroup,undefined);
assert.equal(metadata({description:'Industry: Unknown'}).industry,undefined);
console.log('PASS shared vacancy metadata validation');

const structured=metadata({description:'Category: Other\n\nIndustry: Unknown\n\nField: Legacy',job_category:'Engineering',industry:'Construction',discipline:'Structural Engineering',career_level:'Senior',experience:'3 - 5 Years',work_mode:'On-site',qualification:'Degree',skills:'ETABS'});
assert.equal(structured.jobGroup,'Engineering');
assert.equal(structured.industry,'Construction');
assert.equal(structured.discipline,'Structural Engineering');
assert.equal(structured.level,'Senior');
assert.equal(structured.experience,'3 - 5 Years');
assert.equal(structured.workMode,'On-site');
assert.equal(structured.qualification,'Degree');
assert.equal(structured.skills,'ETABS');
assert.equal(metadata({job_category:'Unknown',description:'Category: Engineering'}).jobGroup,undefined);
console.log('PASS structured metadata takes precedence over legacy description');


 // Administrator markup acceptance: static controls, accessible labels and localization.
 const adminMarkupStart=source.indexOf('<section id="adminControlCenter"'),adminVacancyMarkupStart=source.indexOf('<section id="adminVacancyWorkspace"'),adminMarkupEnd=source.indexOf('</section>',adminVacancyMarkupStart)+10;
 assert.ok(adminMarkupStart>=0&&adminVacancyMarkupStart>adminMarkupStart&&adminMarkupEnd>adminVacancyMarkupStart);
 const adminMarkup=source.slice(adminMarkupStart,adminMarkupEnd);
 const adminIds=[...adminMarkup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(adminIds).size,adminIds.length,'Duplicate admin markup IDs');
 const adminLabels=new Set([...adminMarkup.matchAll(/<label\b[^>]*for="([^"]+)"/g)].map(m=>m[1]));
 for(const [tag] of adminMarkup.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)){
   const id=tag.match(/\bid="([^"]+)"/)?.[1];
   assert.ok(id&&(adminLabels.has(id)||/\baria-label="[^"]+"/.test(tag)),'Unlabelled admin form control: '+tag);
 }
 for(const [tag] of adminMarkup.matchAll(/<(?:option|button|label|h[34])\b[^>]*>[^<]*<\/(?:option|button|label|h[34])>/g)){
   for(const lang of ['en','km','zh'])assert.ok(new RegExp('data-profile-'+lang+'="[^"]+"').test(tag),'Missing administrator locale '+lang+': '+tag);
 }
 for(const [,target] of adminMarkup.matchAll(/href="#([^"]+)"/g))assert.ok(adminIds.includes(target),'Missing administrator navigation target: '+target);
 console.log('PASS administrator markup IDs, form labels, navigation targets and three-language static labels');


// Installability foundation: same-origin manifest and existing brand artwork, no private caching.
{
 const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
 assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
 assert.equal(manifest.display,'standalone');assert.equal(manifest.short_name,'PkaaJobs');
 assert.ok(source.includes('<link rel="manifest" href="./manifest.webmanifest">'));
 assert.ok(source.includes('<meta name="robots" content="noindex">'),'Keep launch barrier until official acceptance');
 const expectedIcon={src:'./pkaajobs-app-icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'};
 const expectedMask={src:'./pkaajobs-maskable-icon.svg',sizes:'any',type:'image/svg+xml',purpose:'maskable'};
 assert.deepEqual(manifest.icons,[expectedIcon,expectedMask]);
 const icon=readFileSync(new URL('../pkaajobs-app-icon.svg',import.meta.url),'utf8');
 const original=source.match(/<link rel="icon" href="(data:image\/png;base64,[A-Za-z0-9+/=]+)">/)[1];
 assert.ok(icon.includes('href="'+original+'"'),'App icon must preserve current brand artwork');
 const maskable=readFileSync(new URL('../pkaajobs-maskable-icon.svg',import.meta.url),'utf8');
 assert.ok(maskable.includes('href="'+original+'"'),'Maskable icon must preserve original brand artwork');
 assert.ok(maskable.includes('<rect width="512" height="512" fill="#ffffff"/>'),'Maskable icon must have full opaque background');
 assert.ok(maskable.includes('x="112" y="112" width="288" height="288"'),'Keep artwork within the central mask safe zone');
 assert.ok(Math.hypot(144,144)<=512*0.4,'Maskable artwork corners must fit the 40% radius safe zone');
 assert.ok(!/navigator\.serviceWorker\.register\(/.test(source),'No unreviewed service worker caching');
 console.log('PASS PWA manifest foundation, same-origin scope, existing artwork and pre-release indexing barrier');
}


// Static host deployment security contract. Hosted response verification remains mandatory.
{
 const raw=readFileSync(new URL('../_headers',import.meta.url),'utf8');
 const scopes=new Map();let scope;
 for(const line of raw.split(/\r?\n/)){
  if(!line.trim()||line.trim().startsWith('#'))continue;
  if(!/^\s/.test(line)){scope=line.trim();assert.ok(!scopes.has(scope));scopes.set(scope,new Map());continue;}
  assert.ok(scope);const i=line.indexOf(':');assert.ok(i>0);const name=line.slice(0,i).trim().toLowerCase(),value=line.slice(i+1).trim();assert.ok(!scopes.get(scope).has(name));scopes.get(scope).set(name,value);
 }
 const baseline=scopes.get('/*');
 assert.equal(baseline.get('x-content-type-options'),'nosniff');
 assert.equal(baseline.get('x-frame-options'),'DENY');
 assert.equal(baseline.get('referrer-policy'),'no-referrer');
 assert.equal(baseline.get('x-robots-tag'),'noindex');
 for(const feature of ['camera','microphone','geolocation','payment','usb'])assert.ok(baseline.get('permissions-policy').includes(feature+'=()'));
 for(const route of ['/','/index.html'])assert.equal(scopes.get(route).get('cache-control'),'no-store');
 assert.equal(scopes.get('/manifest.webmanifest').get('content-type'),'application/manifest+json');
 console.log('PASS static deployment header contract and pre-release indexing barrier; hosted verification required');
}


// Keep development privacy disclosures aligned with the hybrid data architecture.
{
 const start=source.indexOf('<section aria-labelledby="supportDataTitle">'),end=source.indexOf('</section>',start);
 assert.ok(start>=0&&end>start);
 const notice=source.slice(start,end);
 for(const line of ['Cloud accounts use Supabase','Submitting a cloud application with a CV','does not erase cloud records','Official privacy terms, retention periods and the verified privacy contact are not yet published.'])assert.ok(notice.includes(line));
 assert.ok(!source.includes('Your data stays in this browser.'));
 const elements=[...notice.matchAll(/<(?:h3|p)\b[^>]*data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g)];
 assert.equal(elements.length,4);
 for(const [,en,km,zh] of elements){assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));}
 console.log('PASS multilingual hybrid-data development notice and cloud deletion disclosure');
}


// Business preview is deliberately non-operational and inside the verified admin workspace.
{
 const start=source.indexOf('<section id="adminBusinessPreview"'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),next=source.indexOf('<section id="adminVacancyWorkspace"');
 assert.ok(admin>=0&&start>admin&&end>start&&next>end);
 const preview=source.slice(start,end);
 assert.ok(source.includes('href="#adminBusinessHeading"'));
 for(const label of ['Free employer','Single placement','Weekly featured jobs','Monthly sponsorship','Live totals are unavailable','not proof of bank settlement'])assert.ok(preview.includes(label));
 assert.ok(!/<(?:button|input|form|select|textarea)\b/i.test(preview),'No commercial actions in preview');
 for(const [,en,km,zh] of preview.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g))assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.equal((preview.match(/<dt\b/g)||[]).length,4);
 console.log('PASS administrator business preview, multilingual service catalog, no invented totals or payment controls');
}


// The new business review panels remain non-operational until hosted acceptance.
{
 const start=source.indexOf('<section id="adminBusinessDirectoryPreview"'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),next=source.indexOf('<section id="adminVacancyWorkspace"');
 assert.ok(admin>=0&&start>admin&&end>start&&next>end);
 const panel=source.slice(start,end);
 for(const id of ['adminBusinessServiceControls','adminBusinessAuditControls','adminBusinessExportControls','adminBusinessCancellationControls','adminBusinessPeriodControls'])assert.ok(panel.includes('<fieldset id="'+id+'" disabled>'));
 const controls=[...panel.matchAll(/<(?:input|select|button)\b[^>]*>/g)];
 const periodIds=['adminBusinessPeriodGranularity','adminBusinessPeriodLoad','adminBusinessPeriodPrevious','adminBusinessPeriodNext','adminBusinessPeriodExport'];
 const controlIds=controls.map(([tag])=>tag.match(/\bid="([^"]+)"/)?.[1]);
 for(const id of periodIds)assert.ok(controlIds.includes(id),id);
 const periodStart=panel.indexOf('<fieldset id="adminBusinessPeriodControls" disabled>'),periodEnd=panel.indexOf('</fieldset>',periodStart);
 assert.ok(periodStart>=0&&periodEnd>periodStart);
 const periodPanel=panel.slice(periodStart,periodEnd);
 const periodControls=[...periodPanel.matchAll(/<(?:select|button|input|textarea)\b[^>]*>/g)];
 assert.deepEqual(periodControls.map(([tag])=>tag.match(/\bid="([^"]+)"/)?.[1]),periodIds);
 assert.deepEqual([...periodPanel.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),['day','month','year']);
 assert.ok(periodPanel.includes('<label for="adminBusinessPeriodGranularity"'));
 assert.ok(panel.includes('id="adminBusinessPeriodStatus" aria-live="polite"'));
 assert.ok(panel.includes('id="adminBusinessPeriodRecords"'));

 assert.equal(controlIds.filter(id=>!periodIds.includes(id)).length,14);
 assert.equal(new Set(controlIds).size,controls.length);
 for(const [tag] of controls)assert.match(tag,/\bdisabled\b/);
 assert.ok(panel.includes('Not connected. No live records'));
 for(const value of ['quote_review','cancelled','acknowledged','investigate','request_evidence'])assert.ok(panel.includes('value="'+value+'"'));
 for(const [,en,km,zh] of panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g))assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.ok(!/<form\b/.test(panel));
 console.log('PASS multilingual business review panels and disabled release controls');
}


// Business bootstrap is wired to auth/locale lifecycle but remains release-gated.
{
 assert.ok(source.includes('const businessAdministrationReleased=false;'));
 const start=source.indexOf('if(businessAdministrationReleased===true){');
 const end=source.indexOf(" const sessionKey=",start);
 assert.ok(start>=0&&end>start);
 const gate=source.slice(start,end);
 for(const token of ["import('./client/proposals/business-admin-bootstrap.mjs')","getSession:businessAdminSession","origin:window.location.origin","ensureSession","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","businessAdminView?.reset()"])assert.ok(gate.includes(token));
 assert.ok(source.includes("function updateAuthUI() {\n  window.dispatchEvent(new Event('pkaa-business-auth-change'));"));
 assert.ok(source.includes("function clearAccountApplications(){window.dispatchEvent(new Event('pkaa-business-reset'));"));
 console.log('PASS closed business UI bootstrap release gate and auth lifecycle wiring');
}

// Executive business analytics is a separate, read-only release gate.
{
 const start=source.indexOf('<section id="adminBusinessPerformancePreview"'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),next=source.indexOf('<section id="adminVacancyWorkspace"');
 assert.ok(admin>=0&&start>admin&&end>start&&next>end);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('<fieldset id="adminBusinessPerformanceControls" disabled>'));
 const controls=[...panel.matchAll(/<(?:button|input|select|textarea)\b[^>]*>/g)];
 assert.equal(controls.length,1);
 assert.match(controls[0][0],/id="adminBusinessPerformanceLoad"/);
 assert.match(controls[0][0],/\bdisabled\b/);
 assert.ok(!/<form\b/.test(panel));
 for(const id of ['adminBusinessPerformanceStatus','adminBusinessPerformanceSummary','adminBusinessPerformanceServices','adminBusinessPerformanceRecurring'])assert.ok(panel.includes('id="'+id+'"'));
 assert.ok(panel.includes('id="adminBusinessPerformanceStatus" aria-live="polite"'));
 const labels=[...panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g)];
 assert.equal(labels.length,3);
 for(const [,en,km,zh] of labels)assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.ok(source.includes('const businessPerformanceReleased=false;'));
 const gateStart=source.indexOf('if(businessAdministrationReleased===true&&businessPerformanceReleased===true){'),gateEnd=source.indexOf('// Native recruitment host:',gateStart);
 assert.ok(gateStart>=0&&gateEnd>gateStart);
 const gate=source.slice(gateStart,gateEnd);
 for(const token of ["import('./client/proposals/business-performance-view.mjs')","getSession:businessPerformanceSession","ensureSession","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","businessPerformanceReset=true","businessPerformanceView?.destroy()"])assert.ok(gate.includes(token));
 assert.ok(source.includes('return businessPerformanceReset?{...session,verifiedAdmin:false,accessToken:undefined}:session;'));
 console.log('PASS executive business performance preview, trilingual read-only controls and closed session lifecycle gate');
}

// Historical quotation reporting is read-only and follows Cambodia's calendar.
{
 const start=source.indexOf('<section id="adminQuotationTrendsPreview"'),end=source.indexOf('</section>',start);
 assert.ok(start>=0&&end>start);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('<fieldset id="adminQuotationTrendsControls" disabled>'));
 const controls=[...panel.matchAll(/<(?:input|select|button|textarea)\b[^>]*>/g)];
 assert.deepEqual(controls.map(([tag])=>tag.match(/\bid="([^"]+)"/)?.[1]),['adminQuotationTrendsStart','adminQuotationTrendsEnd','adminQuotationTrendsPeriod','adminQuotationTrendsLoad','adminQuotationTrendsExport','adminQuotationTrendsComparisonExport','adminQuotationTrendsCompare']);
 for(const [tag] of controls)assert.match(tag,/\bdisabled\b/);
 for(const [tag] of controls.slice(0,2))assert.match(tag,/type="date" min="2000-01-01" max="2099-12-31"/);
 assert.deepEqual([...panel.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),['day','week','month','year']);
 assert.ok(panel.includes('<option value="month" selected'));
 assert.ok(panel.includes('Start date (inclusive)')&&panel.includes('End date (exclusive)')&&panel.includes('UTC+7'));
 assert.ok(panel.includes('id="adminQuotationTrendsStatus" aria-live="polite"'));
 for(const id of ['adminQuotationTrendsSummary','adminQuotationTrendsChart','adminQuotationTrendsTable','adminQuotationTrendsComparison','adminQuotationTrendsIntelligence'])assert.ok(panel.includes('id="'+id+'"'));
 assert.match(panel,/<div id="adminQuotationTrendsTable"[^>]*tabindex="0" role="region" aria-labelledby="adminQuotationTrendsHeading"/);
 const labels=[...panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g)];
 assert.equal(labels.length,13);
 for(const [,en,km,zh] of labels)assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 const gateStart=source.indexOf('let quotationTrendsView=null;'),gateEnd=source.indexOf('// Native recruitment host:',gateStart);
 assert.ok(gateStart>=0&&gateEnd>gateStart);
 const gate=source.slice(gateStart,gateEnd);
 for(const token of ['if(businessAdministrationReleased===true&&businessPerformanceReleased===true)',"import('./client/proposals/business-quotation-trends-view.mjs')",'getSession:businessPerformanceSession','pkaa-business-auth-change','pkaa-auth-locale','pkaa-business-reset','quotationTrendsView?.destroy()'])assert.ok(gate.includes(token));
 console.log('PASS historical quotation trends preview, Cambodia calendar, trilingual accessibility and closed release gate');
}


// Employer commercial preview is scoped to the verified employer dashboard.
{
 const start=source.indexOf('<section id="employerCommercialPreview"'),end=source.indexOf('</section>',start);
 const owner=source.indexOf('<details id="employerDashboard" hidden>'),ownerEnd=source.indexOf('</details>',owner);
 assert.ok(owner>=0&&start>owner&&end>start&&end<ownerEnd);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('<fieldset id="employerCommercialControls" disabled>'));
 const controls=[...panel.matchAll(/<(?:select|button)\b[^>]*>/g)];
 assert.equal(controls.length,4);
 for(const id of ['employerCommercialCompany','employerCommercialPlan','employerCommercialRefresh','employerCommercialRequest'])assert.ok(controls.some(([tag])=>tag.includes('id="'+id+'"')));
 for(const [tag] of controls)assert.match(tag,/\bdisabled\b/);
 for(const plan of ['free-employer','featured-single','featured-weekly','sponsorship-monthly'])assert.ok(panel.includes('value="'+plan+'"'));
 for(const [,en,km,zh] of panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g))assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.ok(panel.includes('Not connected. Quotation requests, payments and service activation are unavailable.'));
 assert.ok(!/<form\b/.test(panel));
 console.log('PASS employer commercial preview, locale labels and closed quotation release controls');
}

// Historical entitlement status is separate from commercial activation.
{
 const start=source.indexOf('<fieldset id="employerEntitlementControls" disabled>'),end=source.indexOf('</fieldset>',start);
 const owner=source.indexOf('<details id="employerDashboard" hidden>'),ownerEnd=source.indexOf('</details>',owner);
 assert.ok(owner>=0&&start>owner&&end>start&&end<ownerEnd);
 const history=source.indexOf('<section id="employerHistoryPreview"'),historyEnd=source.indexOf('</section>',history);
 assert.ok(history>owner&&start>history&&end<historyEnd&&historyEnd<ownerEnd);
 const panel=source.slice(start,end);
 const controls=[...panel.matchAll(/<(?:select|input|button|textarea)\b[^>]*>/g)];
 assert.deepEqual(controls.map(([tag])=>tag.match(/\bid="([^"]+)"/)?.[1]),['employerEntitlementRequest','employerEntitlementTarget','employerEntitlementLoad','employerEntitlementNoticeDays','employerEntitlementLifecycle']);
 for(const [tag] of controls)assert.match(tag,/\bdisabled\b/);
 for(const id of ['employerEntitlementRequest','employerEntitlementTarget','employerEntitlementNoticeDays'])assert.ok(panel.includes('<label for="'+id+'"'));
 assert.ok(panel.includes('maxlength="36" autocomplete="off" disabled'));
 assert.match(controls[3][0],/type="number" min="1" max="30" step="1" value="7" disabled/);
 assert.ok(source.slice(end,historyEnd).includes('id="employerEntitlementLifecycleResult" aria-live="polite"'));
 assert.ok(panel.includes('This is historical review only, not activation.'));
 assert.ok(source.slice(end,historyEnd).includes('id="employerEntitlementStatus" aria-live="polite"'));
 const labels=[...panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g)];
 assert.equal(labels.length,7);
 for(const [,en,km,zh] of labels)assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 console.log('PASS employer historical entitlement preview, accessible trilingual labels and closed release controls');
}


// Privacy workspace remains a disabled preview inside the verified admin center.
{
 const start=source.indexOf('<section id="adminPrivacyPreview"'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),next=source.indexOf('<section id="adminVacancyWorkspace"');
 assert.ok(admin>=0&&start>admin&&end>start&&next>end);
 const panel=source.slice(start,end);
 assert.ok(source.includes('href="#adminPrivacyHeading"'));
 assert.ok(panel.includes('id="adminPrivacyDashboardRoot"'));
 assert.ok(panel.includes('No account deletion is enabled.'));
 assert.ok(!/<(?:form|button|input|select|textarea)\b/.test(panel));
 for(const [,en,km,zh] of panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g))assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.ok(source.includes('const privacyAdministrationReleased=false;'));
 const gateStart=source.indexOf('if(privacyAdministrationReleased===true){'),gateEnd=source.indexOf(" const sessionKey=",gateStart);
 assert.ok(gateStart>=0&&gateEnd>gateStart);
 const gate=source.slice(gateStart,gateEnd);
 for(const token of ["import('./client/proposals/privacy-admin-view.mjs')","getSession:businessAdminSession","origin:window.location.origin","ensureSession","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","privacyAdminView?.reset()"])assert.ok(gate.includes(token));
 console.log('PASS privacy administrator preview, locale labels and disabled session-bound bootstrap');
}


// Commercial bootstrap must remain closed and use only verified owned-company data.
{
 assert.ok(source.includes('const employerCommercialReleased=false;'));
 const start=source.indexOf('function employerCommercialSession(){');
 const end=source.indexOf('const privacyAdministrationReleased=',start);
 assert.ok(start>=0&&end>start);
 const block=source.slice(start,end);
 for(const token of ["currentUser?.id===owner","canPostAsEmployer()","currentUser.companiesLoaded===true","currentUser.ownedCompanies","verifiedEmployer?account?.access_token:undefined","if(employerCommercialReleased===true)","import('./client/proposals/employer-service-view.mjs')","getSession:employerCommercialSession","ensureSession","origin:window.location.origin","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","pkaa-employer-companies-change","employerCommercialReset=true"])assert.ok(block.includes(token),token);
 const companyStart=source.indexOf('async function syncOwnedCompanies()'),companyEnd=source.indexOf('async function syncAccountProfile()',companyStart);
 assert.ok(companyStart>=0&&companyEnd>companyStart);
 const companySync=source.slice(companyStart,companyEnd);
 assert.equal((companySync.match(/pkaa-employer-companies-change/g)||[]).length,2);
 assert.ok(companySync.includes('generation===sessionGeneration&&account?.user?.id===userId&&currentUser?.id===userId'));
 console.log('PASS gated employer commercial lifecycle, verified company scope and reset hooks');
}


// Founder pricing stays inactive until an explicitly configured founder identity and release gate exist.
{
 assert.ok(source.includes('const founderPricingReleased=false;'));
 assert.ok(source.includes('const configuredFounderPricingId=null;'));
 assert.ok(source.includes('<label for="founderPricingConfirm"><input id="founderPricingConfirm"'));
 const start=source.indexOf('function founderPricingSession(){');
 const end=source.indexOf('const employerCommercialReleased=',start);
 assert.ok(start>=0&&end>start);
 const gate=source.slice(start,end);
 for(const token of ["businessAdminSession()","session.verifiedAdmin","session.owner===configuredFounderPricingId","verifiedAdmin?session.accessToken:undefined","founderPricingReleased===true","typeof configuredFounderPricingId==='string'","import('./client/proposals/founder-pricing-view.mjs')","founderId:configuredFounderPricingId","getSession:founderPricingSession","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","founderPricingReset=true"])assert.ok(gate.includes(token),token);
 const panelStart=source.indexOf('<section id="founderPricingPreview"'),panelEnd=source.indexOf('</section>',panelStart);
 assert.ok(panelStart>=0&&panelEnd>panelStart);
 const panel=source.slice(panelStart,panelEnd);
 for(const [tag] of panel.matchAll(/<(?:input|select|button)\b[^>]*>/g))assert.match(tag,/\bdisabled\b/);
 assert.ok(panel.includes('Recording a revision does not publish a price.'));
 console.log('PASS private founder pricing lifecycle, explicit identity and closed release gate');
}


// Shared signed-in workspace: preview only, no automatic privacy activation.
{
 const start=source.indexOf('<section id="userPrivacyPreview"'),end=source.indexOf('</section>',start);
 const account=source.indexOf('<div id="cloudAccount" hidden>'),candidate=source.indexOf('<details id="candidateDashboard" hidden>');
 assert.ok(account>=0&&start>account&&end>start&&candidate>end);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('id="userPrivacyRoot"'));
 assert.ok(panel.includes('No automatic account deletion is enabled.'));
 assert.ok(!/<(?:form|button|input|select|textarea)\b/.test(panel));
 for(const [,en,km,zh] of panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g))assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 assert.ok(source.includes('const userPrivacyReleased=false;'));
 const gateStart=source.indexOf('function userPrivacySession()'),gateEnd=source.indexOf(" const sessionKey=",gateStart);
 assert.ok(gateStart>=0&&gateEnd>gateStart);
 const gate=source.slice(gateStart,gateEnd);
 for(const token of ["currentUser?.id===owner","hasVerifiedRole('candidate')","hasVerifiedRole('employer')","if(userPrivacyReleased===true)","import('./client/proposals/user-privacy-view.mjs')","getSession:userPrivacySession","ensureSession","pkaa-business-auth-change","pkaa-auth-locale","pkaa-business-reset","userPrivacyView?.reset()"])assert.ok(gate.includes(token));
 console.log('PASS inactive shared user privacy center, candidate/employer guard and lifecycle wiring');
}


// Fail fast on the administrator audit DOM contract, before the costly runtime suite.
{
 const markup=source.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
 const tags=[...markup.matchAll(/<(?:input|select|button|div)\b[^>]*>/gi)].map(m=>m[0]);
 for(const [id,tag,type,label] of [
  ['adminAuditAction','select',null,true],
  ['adminAuditJob','input','search',true],
  ['adminAuditFrom','input','date',true],
  ['adminAuditTo','input','date',true],
  ['adminAuditRefresh','button','button',false],
  ['adminAuditRecords','div',null,false]
 ]){
  const matches=tags.filter(value=>value.includes('id="'+id+'"'));
  assert.equal(matches.length,1,'Unique administrator audit element required: '+id);
  assert.ok(matches[0].startsWith('<'+tag+' '),'Incorrect administrator audit element type: '+id);
  if(type)assert.ok(matches[0].includes('type="'+type+'"'),'Incorrect administrator audit input type: '+id);
  if(label)assert.match(markup,new RegExp('<label\\s+for="'+id+'"[^>]*>[^<]+</label>'),'Missing administrator audit label: '+id);
 }
 console.log('PASS administrator audit DOM contract');
}


// Account workspace direct DOM references must resolve before runtime acceptance.
// Restrict to literal, unguarded el(...) property accesses in these account namespaces;
// dynamically generated IDs and optional lookups are outside this static contract.
{
 const markup=source.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
 const counts=new Map();
 for(const match of markup.matchAll(/\bid\s*=\s*["']([A-Za-z][\w:-]*)["']/g))counts.set(match[1],(counts.get(match[1])||0)+1);
 const refs=new Set([...source.matchAll(/\bel\(['"]((?:admin|candidate|company|employer|recruitment)[A-Za-z0-9]+)['"]\)(?:\.|\[)/g)].map(match=>match[1]));
 assert.ok(refs.size>=50,'Account workspace direct DOM reference inventory unexpectedly small');
 for(const id of refs)assert.equal(counts.get(id),1,'Missing or duplicate account workspace control: '+id);
 console.log('PASS Account workspace direct DOM references: '+refs.size);
}


// Catch missing or duplicate static DOM targets used by role workspaces and registered handlers.
{
 const markup=source.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
 const counts=new Map();
 for(const [,id] of markup.matchAll(/\bid="([^"]+)"/g))counts.set(id,(counts.get(id)||0)+1);
 const roleIds=new Set([...source.matchAll(/\b(?:el|\$)\(['"]((?:admin|company|employer|candidate)[A-Za-z0-9]+)['"]\)/g)].map(m=>m[1]));
 const handlerIds=new Set([...source.matchAll(/\bhandle\(['"]([^'"]+)['"],/g)].map(m=>m[1]));
 assert.ok(roleIds.size>=89&&handlerIds.size>=52,'Unexpected static workspace coverage reduction');
 for(const id of new Set([...roleIds,...handlerIds]))assert.equal(counts.get(id),1,'Missing or duplicate workspace DOM target: '+id);
 console.log('PASS unique role workspace and registered handler DOM targets ('+roleIds.size+' role controls, '+handlerIds.size+' handlers)');
}

// Founder retention is an inactive, hidden, read-only mount.
{
 const start=source.indexOf('<section id="founderRetentionPreview" hidden'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),pricing=source.indexOf('<section id="founderPricingPreview"');
 assert.ok(admin>=0&&start>admin&&end>start&&pricing>end);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('id="founderRetentionRoot"'));
 assert.ok(panel.includes('No deletion is enabled.'));
 assert.ok(!/<(?:form|button|input|select|textarea)\b/.test(panel));
 const translations=[...panel.matchAll(/data-profile-en="([^"]+)" data-profile-km="([^"]+)" data-profile-zh="([^"]+)"/g)];
 assert.equal(translations.length,2);
 for(const [,en,km,zh] of translations)assert.ok(en.trim()&&/\p{Script=Khmer}/u.test(km)&&/\p{Script=Han}/u.test(zh));
 const gate=source.slice(source.indexOf('const founderRetentionReleased='),source.indexOf('const founderPublicationReleased='));
 for(const token of ['const founderRetentionReleased=false;','const configuredFounderPricingId=null;','!founderRetentionReset&&session.verifiedAdmin&&session.owner===configuredFounderPricingId','verifiedAdmin?session.accessToken:undefined','founderRetentionReleased===true','import(\'./client/proposals/founder-retention-view.mjs\')','import(\'./client/proposals/founder-retention-client.mjs\')','getSession:founderRetentionSession','pkaa-business-auth-change','pkaa-auth-locale','pkaa-business-reset','founderRetentionReset=true','founderRetentionView?.reset()'])assert.ok(gate.includes(token),token);
 console.log('PASS founder retention main website mount');
}

// Founder financial review must remain hidden and inaccessible until independently released.
{
 const start=source.indexOf('<section id="executiveFinancialPreview" hidden'),end=source.indexOf('</section>',start);
 const admin=source.indexOf('<section id="adminControlCenter"'),overview=source.indexOf('<section id="founderGovernancePreview"');
 assert.ok(admin>=0&&start>admin&&end>start&&overview>end);
 const panel=source.slice(start,end);
 assert.ok(panel.includes('id="executiveFinancialRoot"'));assert.ok(!/<(?:form|button|input|select|textarea)\b/.test(panel));
 assert.match(panel,/data-profile-en="[^"]+" data-profile-km="[^"]+" data-profile-zh="[^"]+"/);
 const gate=source.slice(source.indexOf('const executiveFinancialReleased='),source.indexOf('const founderGovernanceReleased='));
 for(const token of ['const executiveFinancialReleased=false;','!executiveFinancialReset&&session.verifiedAdmin&&session.owner===configuredFounderPricingId','verifiedAdmin?session.accessToken:undefined','executiveFinancialReleased===true','import(\'./client/proposals/executive-financial-client.mjs\')','import(\'./client/proposals/executive-financial-view.mjs\')','getSession:executiveFinancialSession','pkaa-business-auth-change','pkaa-auth-locale','pkaa-business-reset','executiveFinancialReset=true','executiveFinancialView?.reset()','text/csv;charset=utf-8'])assert.ok(gate.includes(token),token);
 assert.ok(source.includes('executiveFinancial:executiveFinancialReleased'));
 console.log('PASS executive financial website mount');
}
