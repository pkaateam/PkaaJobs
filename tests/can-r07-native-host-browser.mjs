// Disposable full-page host boundary test. No network, credentials or database.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const source=await readFile('index.html','utf8');
const gate='const candidateCloudAlertsReleased=false;';
assert.equal(source.split(gate).length,2,'Expected exact closed release gate');
const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true});
try{
 for(const enabled of [false,true]){
  for(const [locale,width] of [['en',1280],['km',320],['zh-Hans',390]]){
   const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
   const alertRequests=[];
   try{
    // Intercept every request before navigation; never contact a hosted service.
    await page.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.pathname.includes('/candidate_job_alerts'))alertRequests.push(url.pathname);
     if(url.origin!==origin)return route.abort();
     if(route.request().method()!=='GET')return route.abort();
     if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:enabled?source.replace(gate,'const candidateCloudAlertsReleased=true;'):source});
     if(/^\/client\/proposals\/[a-z0-9-]+\.mjs$/.test(url.pathname)){
      try{return await route.fulfill({contentType:'text/javascript',body:await readFile('.'+url.pathname)});}catch{return route.abort();}
     }
     return route.abort();
    });
    await page.addInitScript(value=>localStorage.setItem('pkaajobs_locale',JSON.stringify(value)),locale);
    await page.goto(origin+'/',{waitUntil:'load'});
    // The same native Smart Tools dialog and account controls used in production.
    await page.waitForFunction(()=>typeof setLocale==='function'&&document.getElementById('candidateDashboard')&&document.getElementById('cloudLogin'));
    if(enabled)await page.locator('#candidateCloudAlertRoot').waitFor({state:'attached'});
    await page.evaluate(()=>{
     const dialog=document.getElementById('pkaiTools');
     if(!dialog.open)dialog.showModal();
     document.getElementById('cloudSettings').open=true;
     document.getElementById('candidateDashboard').open=true;
    });
    // Flush native toggle events before checking the guest boundary.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const root=page.locator('#candidateCloudAlertRoot');
    assert.equal(await root.count(),enabled?1:0);
    if(enabled){
     assert.equal(await root.evaluate(node=>node.hidden),true);
     assert.equal(await root.locator('button,input,select').count(),0);
    }
    await page.evaluate(value=>setLocale(value),locale==='km'?'zh-Hans':'km');
    await page.evaluate(()=>document.getElementById('pkaiTools').close());
    if(enabled)assert.equal(await root.evaluate(node=>node.hidden&&node.childElementCount===0),true);
    assert.deepEqual(alertRequests,[],'Guest must not request cloud alerts');
    console.log('PASS native host guest boundary '+locale+' '+width+' gate='+enabled);
   }finally{await page.close();}
  }
 }
}finally{await browser.close();}
