// INT-R03-C15: unmodified application host, offline guest acceptance.
// No Auth substitution, release-flag changes, hosted calls or real records.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const root=new URL('../',import.meta.url);
const html=await readFile(new URL('index.html',root),'utf8');
const paths=['ai-candidate-workspace','ai-candidate-preparation','ai-employer-workspace','ai-employer-preparation','ai-multilingual-workspace','ai-multilingual-foundation'];
const modules=new Map(await Promise.all(paths.map(async name=>{
 const path='client/proposals/'+name+'.mjs';
 return ['/'+path,await readFile(new URL(path,root),'utf8')];
})));
const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined});
try{
 for(const width of [320,390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  try{
   let nonRead=0,networkAttempts=0;
   const served=new Set();
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET'){nonRead++;return route.abort();}
    if(url.origin!==origin){networkAttempts++;return route.abort();}
    if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(modules.has(url.pathname)){served.add(url.pathname);return route.fulfill({contentType:'text/javascript; charset=utf-8',body:modules.get(url.pathname)});}
    return route.abort();
   });
   const page=await context.newPage();
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await page.locator('#localRecruitmentPhrase').waitFor({state:'attached'});
   await page.locator('#localEmployerPreparation').waitFor({state:'attached'});
   await page.waitForFunction(()=>!document.querySelector('#smartLocalPreparation').hidden);
   const dialog=page.locator('#pkaiTools'),candidate=page.locator('#smartLocalPreparation');
   const output=page.locator('#smartLocalPreparationResult'),run=page.locator('#smartLocalPreparationRun');
   const reset=async()=>{
    assert.equal(await output.textContent(),'');
    assert.equal(await page.locator('#smartLocalPreparationGoal').inputValue(),'');
    assert.equal(await page.locator('#smartLocalPreparationConsent').isChecked(),false);
    assert.equal(await run.isDisabled(),true);
   };
   const closedGates=async()=>{
    assert.equal(await page.locator('#candidateCloudAlertRoot').count(),0);
    for(const selector of ['#candidateDashboard','#employerVacancies','#localEmployerPreparation']){
     assert.equal(await page.locator(selector).isVisible(),false,selector);
    }
   };
   const results=new Set();
   for(const locale of ['en','km','zh-Hans']){
    await page.locator('#localeSelect').evaluate((node,value)=>{node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));},locale);
    assert.equal(await page.locator('#localeSelect').inputValue(),locale);
    await dialog.evaluate(n=>{if(!n.open)n.showModal();});
    await page.locator('#smartOptions [data-tool="smartCV"]').click();
    await candidate.waitFor({state:'visible'});
    await reset();await closedGates();
    await page.locator('#smartLocalPreparationGoal').selectOption('evidence');
    assert.equal(await run.isDisabled(),true);
    await page.locator('#smartLocalPreparationConsent').check();
    await run.click();
    const text=(await output.textContent()).trim();
    assert.ok(text.length>0);results.add(text);
    const box=await dialog.boundingBox();
    assert.ok(box&&box.x>=-1&&box.x+box.width<=width+1,'Smart Tools dialog exceeds viewport');
    await page.locator('#smartOptions [data-tool="smartTranslate"]').click();
    await reset();
    await page.locator('#localRecruitmentPhraseChoice').selectOption('confirm-interview');
    await page.locator('#localRecruitmentPhraseFrom').selectOption('en');
    await page.locator('#localRecruitmentPhraseTo').selectOption('km');
    const phraseRun=page.locator('#localRecruitmentPhraseRun');
    assert.equal(await phraseRun.isDisabled(),true);
    await page.locator('#localRecruitmentPhraseConsent').check();
    await phraseRun.click();
    assert.match(await page.locator('#localRecruitmentPhraseResult').textContent(),/Please confirm the interview date and time\./);
    await page.locator('#smartOptions [data-tool="smartCV"]').click();
    await reset();
    assert.equal(await page.locator('#localRecruitmentPhraseResult').textContent(),'');
    await dialog.evaluate(n=>n.close());
    await closedGates();
    console.log('PASS native offline guest '+locale+' '+width);
   }
   assert.equal(results.size,3,'Candidate guidance did not vary across supported languages');
   assert.equal(served.size,modules.size,'Expected native module imports');
   assert.equal(nonRead,0,'No write request is allowed');
   console.log('PASS external GET attempts blocked: '+networkAttempts);
  }finally{await context.close();}
 }
}finally{await browser.close();}
