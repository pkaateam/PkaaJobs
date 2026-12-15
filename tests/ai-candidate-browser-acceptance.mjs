// AI-R03-C: disposable browser acceptance of exact committed component markup and wiring.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {Script} from 'node:vm';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_BROWSER_OPT_IN,'disposable-candidate-component-only');
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html=read('index.html');
const start=html.indexOf('<fieldset id="smartLocalPreparation"'),end=html.indexOf('</fieldset>',start)+11;
assert.ok(start>=0&&end>start);
const panel=html.slice(start,end);
const wiringStart=html.indexOf(' let localPreparation=null;'),wiringEnd=html.indexOf(' buttons.forEach(b=>b.onclick=()=>choose(b.dataset.tool));',wiringStart);
assert.ok(wiringStart>=0&&wiringEnd>wiringStart);
const wiring=html.slice(wiringStart,wiringEnd)+' buttons.forEach(b=>b.onclick=()=>choose(b.dataset.tool));';
const localeLine="document.querySelectorAll('[data-profile-en]').forEach(label=>{label.textContent=tr(label.dataset.profileEn,label.dataset.profileKm,label.dataset.profileZh);});";
assert.ok(html.includes(localeLine));
const modules=new Map(['ai-candidate-preparation.mjs','ai-candidate-workspace.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const scenario=String.raw`
const el=id=>document.getElementById(id);
let locale='en';
const buttons=[...el('smartOptions').querySelectorAll('button')];
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
function language(value){locale=value;window.dispatchEvent(new Event('pkaa-auth-locale'));document.documentElement.lang=locale;__LOCALE__}
__WIRING__
const check=(v,stage)=>{if(!v)throw Error(stage);};
const tick=()=>new Promise(r=>setTimeout(r,0));
const root=el('smartLocalPreparation'),dialog=el('pkaiTools');
const goal=el('smartLocalPreparationGoal'),consent=el('smartLocalPreparationConsent'),run=el('smartLocalPreparationRun'),clear=el('smartLocalPreparationClear'),out=el('smartLocalPreparationResult');
const resetCheck=()=>check(!goal.value&&!consent.checked&&run.disabled&&!out.textContent,'reset');
const chooseGoal=(value)=>{goal.value=value;goal.dispatchEvent(new Event('change',{bubbles:true}));};
const generate=()=>{chooseGoal('requirements');consent.click();check(!run.disabled,'consent');run.click();check(Boolean(out.textContent),'guidance');};
let stage='mount';
(async()=>{
 for(let i=0;i<100&&root.hidden;i++)await new Promise(r=>setTimeout(r,25));
 check(!root.hidden,'module loaded');
 dialog.showModal();buttons[0].click();resetCheck();
 const before=JSON.stringify({local:Object.entries(localStorage),session:Object.entries(sessionStorage),cookie:document.cookie});
 let network=0,submissions=0;
 const originalFetch=window.fetch.bind(window);
 window.fetch=()=>{network++;throw Error('Unexpected request');};
 const originalOpen=XMLHttpRequest.prototype.open;
 XMLHttpRequest.prototype.open=function(){network++;throw Error('Unexpected XHR');};
 dialog.addEventListener('submit',e=>{e.preventDefault();submissions++;});
 try{
  stage='three locales and goals';
  for(const lang of ['en','km','zh-Hans']){
   language(lang);resetCheck();const texts=[];
   check(root.querySelector('legend').textContent===tr('Local AI preparation guidance','ការណែនាំត្រៀមដោយ AI លើឧបករណ៍','本地 AI 求职准备指导'),'localized label');
   for(const value of ['requirements','evidence','practice']){
    chooseGoal(value);check(run.disabled,'no consent');
    run.click();check(!out.textContent,'no preconsent output');
    consent.click();check(!run.disabled,'consent enabled');
    run.focus();check(document.activeElement===run,'keyboard focus target');
    run.click();texts.push(out.textContent);check(out.textContent.length>0,'nonempty guidance');
    check(out.getAttribute('role')==='status'&&out.getAttribute('aria-live')==='polite','accessible status');
   }
   check(new Set(texts).size===3,'distinct goals');
   check(lang==='en'?/Review the vacancy/.test(texts[0]):lang==='km'?/\p{Script=Khmer}/u.test(texts[0]):/\p{Script=Han}/u.test(texts[0]),'output locale');
   check(dialog.scrollWidth<=dialog.clientWidth+1,'dialog horizontal overflow');
  }
  stage='withdrawal and clear';
  language('en');generate();consent.click();check(!out.textContent&&!consent.checked&&run.disabled,'withdraw');
  generate();clear.click();resetCheck();
  stage='actual source lifecycle handlers';
  for(const action of [()=>window.dispatchEvent(new Event('pkaa-business-reset')),()=>language('km'),()=>el('smartJob').dispatchEvent(new Event('change')),()=>buttons[1].click(),()=>window.dispatchEvent(new Event('pagehide'))]){
   language('en');buttons[0].click();generate();action();resetCheck();
  }
  buttons[0].click();generate();dialog.close();await tick();await new Promise(r=>setTimeout(r,50));resetCheck();
  dialog.showModal();buttons[0].click();resetCheck();
  stage='privacy and existing field isolation';
  generate();check(el('smartResume').value==='SYNTHETIC_PRIVATE_CV'&&el('smartDraft').value==='SYNTHETIC_PRIVATE_DRAFT','existing fields unchanged');
  check(!out.textContent.includes('SYNTHETIC_PRIVATE'),'no private output');
  check(network===0&&submissions===0,'no network or submission');
  check(before===JSON.stringify({local:Object.entries(localStorage),session:Object.entries(sessionStorage),cookie:document.cookie}),'no persisted state');
  await originalFetch('/result',{method:'POST',body:JSON.stringify({ok:true,width:innerWidth})});
 }finally{window.fetch=originalFetch;XMLHttpRequest.prototype.open=originalOpen;}
})().catch(async()=>{await fetch('/result',{method:'POST',body:JSON.stringify({ok:false,width:innerWidth,stage})});});
`;
const generatedScenario=scenario.replace('__LOCALE__',()=>localeLine).replace('__WIRING__',()=>wiring);
// Parse the actual emitted JavaScript before Chromium launch; do not execute it here.
new Script(generatedScenario,{filename:'candidate-component-scenario.js'});
console.log('PASS generated candidate browser scenario syntax');
const expected=new Set([1440,390,320]),seen=new Set();
const dir=mkdtempSync(join(tmpdir(),'pkaa-candidate-ai-browser-'));
let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
const server=createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&req.url==='/'){
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><body style="margin:0">'+[...expected].map(w=>'<iframe title="Candidate component" src="/fixture" style="display:block;border:0;width:'+w+'px;height:844px"></iframe>').join(''));return;
 }
 if(req.method==='GET'&&req.url==='/fixture'){
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}dialog{width:calc(100% - 24px);max-width:720px;padding:12px;overflow-wrap:anywhere}fieldset{min-width:0;max-width:100%}select,button,textarea{max-width:100%}button{min-height:44px;white-space:normal}button:focus-visible{outline:2px solid}</style><dialog id="pkaiTools"><nav id="smartOptions"><button type="button" data-tool="smartCV">Candidate</button><button type="button" data-tool="smartOther">Other</button></nav><section id="smartCV"><select id="smartJob"><option>Fixture vacancy</option></select><textarea id="smartResume" hidden>SYNTHETIC_PRIVATE_CV</textarea><textarea id="smartDraft" hidden>SYNTHETIC_PRIVATE_DRAFT</textarea>'+panel+'</section><section id="smartOther" hidden>Other workspace</section></dialog><script type="module" src="/scenario.js"></script></html>');return;
 }
 if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(generatedScenario);return;}
 if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
 if(req.method==='POST'&&req.url==='/result'){
  let body='';req.on('data',d=>{body+=d;if(body.length>256)req.destroy();});req.on('end',()=>{
   res.end('ok');try{const x=JSON.parse(body);if(x.ok!==true||!expected.has(x.width))throw Error('fixture failed at '+(['mount','three locales and goals','withdrawal and clear','actual source lifecycle handlers','privacy and existing field isolation'].includes(x.stage)?x.stage:'unknown'));seen.add(x.width);console.log('PASS candidate browser viewport '+x.width+' px');if(seen.size===expected.size)resolveResult();}catch(e){rejectResult(Error('Candidate component assertion failed: '+e.message));}});return;
 }
 res.statusCode=404;res.end();
});
let chrome,timer;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1500,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
 chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
 timer=setTimeout(()=>rejectResult(Error('Candidate browser timeout; completed viewport count '+seen.size+' of '+expected.size)),45000);
 await result;console.log('PASS candidate Chromium component at 1440, 390, 320 pixels; actual markup/wiring, three locales, nine goal-language cases per width, consent withdrawal, lifecycle reset, private-field isolation and no runtime requests or storage');
}finally{
 clearTimeout(timer);
 if(chrome?.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}
 server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
}
