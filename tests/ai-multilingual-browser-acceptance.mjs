// AI-R05-C: exact committed phrase component, original translation markup and native tab hook in a disposable browser shell.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {Script} from 'node:vm';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.PK_AI_MULTILINGUAL_BROWSER_OPT_IN,'disposable-multilingual-component-only');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('index.html'),patch=JSON.parse(read('docs/ai-r05-b-index-extension.json')).index;
assert.equal(html.split(patch.anchor+patch.addition).length,2);
const sectionStart=html.indexOf('<section id="smartTranslate" hidden>'),sectionEnd=html.indexOf('</section>',sectionStart)+10;
assert.ok(sectionStart>=0&&sectionEnd>sectionStart);
const section=html.slice(sectionStart,sectionEnd);
const chooseStart=html.indexOf(" function choose(id){if(id!=='smartCV')localPreparation?.reset();"),chooseEnd=html.indexOf(patch.anchor,chooseStart)+patch.anchor.length;
assert.ok(chooseStart>=0&&chooseEnd>chooseStart);
const tabWiring=html.slice(chooseStart,chooseEnd);
const modules=new Map(['ai-multilingual-foundation.mjs','ai-multilingual-workspace.mjs'].map(p=>['/client/proposals/'+p,read('client/proposals/'+p)]));
const generated="\nconst el=id=>document.getElementById(id);\nlet locale='en',localPreparation=null;\nconst buttons=[...el('smartOptions').querySelectorAll('button')];\n__TAB_WIRING__\n__WIRING__\nconst dialog=el('pkaiTools'),panel=el('smartTranslate');\nconst originalFetch=window.fetch.bind(window),originalOpen=XMLHttpRequest.prototype.open;\nconst check=v=>{if(!v)throw Error('Multilingual component assertion');};\nconst tick=()=>new Promise(r=>setTimeout(r,60));\nlet stage='mount';\n(async()=>{\n for(let i=0;i<100&&!el('localRecruitmentPhrase');i++)await new Promise(r=>setTimeout(r,25));\n const at=s=>el('localRecruitmentPhrase'+s);\n const root=at(''),phrase=at('Choice'),from=at('From'),to=at('To'),consent=at('Consent'),run=at('Run'),clear=at('Clear'),out=at('Result');\n check(root&&phrase&&from&&to&&consent&&run&&clear&&out);\n const withdrawn=()=>check(!consent.checked&&run.disabled&&!out.textContent);\n const reset=()=>{withdrawn();check(!phrase.value&&!from.value&&!to.value);};\n const choose=(id,a,b)=>{for(const [field,value] of [[phrase,id],[from,a],[to,b]]){field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));}};\n const generate=()=>{choose('confirm-interview','en','km');consent.click();check(!run.disabled);run.click();check(Boolean(out.textContent));};\n const language=value=>{locale=value;document.documentElement.lang=value;window.dispatchEvent(new Event('pkaa-auth-locale'));};\n const open=async()=>{if(!dialog.open)dialog.showModal();buttons[1].click();await tick();reset();};\n el('smartText').value='SYNTHETIC_PRIVATE_FREE_TEXT';el('smartResume').value='SYNTHETIC_PRIVATE_CV';\n const snapshot=()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie,el('smartText').value,el('smartFrom').value,el('smartTo').value,el('smartTranslation').textContent,el('smartOnline').getAttribute('href'),el('smartResume').value]);\n const before=snapshot();let requests=0,submissions=0;\n window.fetch=()=>{requests++;throw Error('Unexpected guidance request');};\n XMLHttpRequest.prototype.open=function(){requests++;throw Error('Unexpected guidance XHR');};\n document.addEventListener('submit',e=>{e.preventDefault();submissions++;});\n try{\n  reset();check(panel.hidden);\n  choose('confirm-interview','en','km');consent.click();withdrawn();\n  await open();\n  stage='language pairs and responsive layout';\n  const expected={\n   'confirm-requirements':{en:'Please confirm the job requirements before applying.',km:'សូមផ្ទៀងផ្ទាត់តម្រូវការការងារមុនដាក់ពាក្យ។',zh:'请在申请前确认职位要求。'},\n   'confirm-interview':{en:'Please confirm the interview date and time.',km:'សូមបញ្ជាក់កាលបរិច្ឆេទ និងម៉ោងសម្ភាសន៍។',zh:'请确认面试日期和时间。'},\n   'confirm-conditions':{en:'Please confirm the working hours, location and employment conditions.',km:'សូមបញ្ជាក់ម៉ោងធ្វើការ ទីតាំង និងលក្ខខណ្ឌការងារ។',zh:'请确认工作时间、地点和雇佣条件。'}\n  };\n  const locales=['en','km','zh-Hans'];let cases=0;\n  for(const id of Object.keys(expected))for(const a of ['en','km','zh'])for(const b of ['en','km','zh']){\n   if(a===b)continue;\n   const lang=locales[cases%3];language(lang);reset();\n   const title=root.querySelector('legend').textContent;\n   check(title===({en:'Local recruitment phrases',km:'ឃ្លាសម្រាប់ការជ្រើសរើសបុគ្គលិក','zh-Hans':'本地招聘短语'})[lang]);\n   choose(id,a,b);withdrawn();run.click();check(!out.textContent);\n   consent.click();check(!run.disabled);run.focus();check(document.activeElement===run);run.click();\n   const output=out.textContent.split('\\n');\n   check(output.length===2&&output[0].endsWith(expected[id][a])&&output[1].endsWith(expected[id][b]));\n   check(phrase.labels.length===1&&from.labels.length===1&&to.labels.length===1&&consent.labels.length===1);\n   check(run.type==='button'&&clear.type==='button'&&out.getAttribute('role')==='status'&&out.getAttribute('aria-live')==='polite');\n   check(dialog.scrollWidth<=dialog.clientWidth+1&&panel.scrollWidth<=panel.clientWidth+1&&root.scrollWidth<=root.clientWidth+1);\n   cases++;\n  }\n  check(cases===18);\n  stage='consent';\n  language('en');generate();consent.click();withdrawn();generate();clear.click();reset();\n  generate();to.value='zh';run.click();withdrawn();\n  choose('confirm-interview','en','en');consent.click();withdrawn();\n  for(const field of [phrase,from,to]){generate();field.dispatchEvent(new Event('change',{bubbles:true}));withdrawn();}\n  stage='lifecycle';\n  for(const event of ['pkaa-business-reset','pkaa-business-auth-change','pkaa-local-preparation-session-refresh','pagehide','pkaa-auth-locale']){generate();window.dispatchEvent(new Event(event));reset();}\n  generate();buttons[0].click();await tick();reset();check(panel.hidden);\n  await open();generate();panel.hidden=true;await tick();reset();await open();\n  generate();dialog.close();await tick();reset();await open();generate();\n  stage='privacy';check(!out.textContent.includes('SYNTHETIC_PRIVATE')&&requests===0&&submissions===0&&snapshot()===before);\n  await originalFetch('/result',{method:'POST',body:JSON.stringify({ok:true,width:innerWidth,cases}),credentials:'omit'});\n }finally{window.fetch=originalFetch;XMLHttpRequest.prototype.open=originalOpen;}\n})().catch(async()=>{await originalFetch('/result',{method:'POST',body:JSON.stringify({ok:false,width:innerWidth,stage}),credentials:'omit'});});\n".replace('__TAB_WIRING__',()=>tabWiring).replace('__WIRING__',()=>patch.addition);
new Script(generated,{filename:'multilingual-component-scenario.js'});
console.log('PASS generated multilingual browser scenario syntax');
const expected=new Set([1440,390,320]),seen=new Set();
const dir=mkdtempSync(join(tmpdir(),'pkaa-multilingual-browser-'));
let resolveResult,rejectResult;const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
const stages=['mount','language pairs and responsive layout','consent','lifecycle','privacy'];
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 const host='127.0.0.1:'+server.address().port;
 if(req.headers.host!==host){res.statusCode=403;res.end();return;}
 if(req.method==='GET'&&req.url==='/'){
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><body style="margin:0">'+[...expected].map(w=>'<iframe title="Multilingual component" src="/fixture" style="display:block;border:0;width:'+w+'px;height:844px"></iframe>').join(''));return;
 }
 if(req.method==='GET'&&req.url==='/fixture'){
  res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'");
  res.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>*{box-sizing:border-box}body{margin:8px;font:16px system-ui}dialog{width:calc(100% - 24px);max-width:720px;padding:12px;overflow-wrap:anywhere}fieldset{min-width:0;max-width:100%}select,button,textarea{max-width:100%}button{min-height:44px;white-space:normal}button:focus-visible{outline:2px solid}</style><dialog id=\"pkaiTools\"><nav id=\"smartOptions\"><button type=\"button\" data-tool=\"smartCV\">Candidate</button><button type=\"button\" data-tool=\"smartTranslate\">Translate</button></nav><section id=\"smartCV\"><textarea id=\"smartResume\" hidden></textarea></section><form>"+section+"</form></dialog><script type=\"module\" src=\"/scenario.js\"></script></html>");return;
 }
 if(req.method==='GET'&&req.url==='/scenario.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(generated);return;}
 if(req.method==='GET'&&modules.has(req.url)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(modules.get(req.url));return;}
 if(req.method!=='POST'||req.url!=='/result'){res.statusCode=404;res.end();return;}
 if(req.headers.origin!=='http://'+host){res.statusCode=403;res.end();return;}
 try{
  let body='';for await(const chunk of req){body+=chunk;if(body.length>256)throw Error('Oversized report');}
  const data=JSON.parse(body);res.end('ok');
  if(data.ok!==true||data.cases!==18||!expected.has(data.width)||seen.has(data.width)){const stage=stages.includes(data.stage)?data.stage:'unclassified';throw Error('Multilingual component assertion failed: '+stage);}
  seen.add(data.width);console.log('PASS multilingual browser viewport '+data.width+' px: 18 directed phrase-language cases');
  if(seen.size===expected.size)resolveResult();
 }catch(e){if(!res.headersSent)res.statusCode=500;res.end();rejectResult(Error(stages.some(s=>e.message==='Multilingual component assertion failed: '+s)?e.message:'Multilingual component report rejected'));}
});
let chrome,timer,closed;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1500,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true,env:{PATH:process.env.PATH,HOME:process.env.HOME}});
 closed=new Promise(resolve=>chrome.once('close',resolve));chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited')));
 timer=setTimeout(()=>rejectResult(Error('Multilingual browser timeout; completed viewports '+seen.size)),45000);
 await result;
 console.log('PASS multilingual Chromium 54 directed phrase-language combinations, localized labels, consent, actual hook lifecycle, responsive layout, privacy and no submission or storage');
}finally{
 clearTimeout(timer);
 if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
 server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
}
