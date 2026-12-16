// UI-10: real Chromium on a disposable loopback server. Synthetic preview only.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const base=new URL('../previews/',import.meta.url);
const html=readFileSync(new URL('telegram-mini-app.html',base),'utf8');
const modules=new Map(['telegram-mini-app-preview.mjs','telegram-mini-app-model.mjs'].map(name=>['/'+name,readFileSync(new URL(name,base),'utf8')]));
const originalLogo=readFileSync(new URL('PkaaChaan-flower.png',base));
const labels=['brand','viewport','initial results','locale','translated label','overflow','touch targets','labels','focus','keyword search','location search','empty results','reset results','preview privacy','unexpected exception'];
async function verify(width){
 const dir=mkdtempSync(join(tmpdir(),'pkaa-mini-preview-')),route='/result/'+randomUUID();
 const testCode=`
const el=id=>document.getElementById(id);
let failure="unexpected exception";
const check=(ok,label)=>{if(!ok){failure=label;throw Error(label)}};
const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
function submit(){el("searchForm").requestSubmit()}
try{
 await frame();
 check(innerWidth===${width},"viewport");
 check(document.querySelector(".brand-name").textContent==="PkaaJobs Mini App","brand");
 const mark=document.querySelector(".brand-mark");await mark.decode();
 check(mark.naturalWidth===377&&mark.naturalHeight===366,"brand");
 check(el("results").querySelectorAll("article").length===3,"initial results");
 for(const [lang,title] of [["km","ស្វែងរកការងារបន្ទាប់របស់អ្នក"],["zh-Hans","寻找您的下一份工作"],["en","Find your next job"]]){
  el("language").value=lang;el("language").dispatchEvent(new Event("change"));
  await frame();
  check(document.documentElement.lang===lang,"locale");
  check(el("searchHeading").textContent===title,"translated label");
  check(document.documentElement.scrollWidth<=innerWidth+1,"overflow");
  for(const id of ["language","query","location","searchButton"]){
   const node=el(id);check(node.getBoundingClientRect().height>=44,"touch targets");
   if(id!=="searchButton")check(node.labels?.length&&[...node.labels].some(l=>l.textContent.trim()),"labels");
  }
 }
 el("query").focus({preventScroll:true});await frame();
 check(document.activeElement===el("query"),"focus");
 el("query").value="Engineer";submit();
 check(el("results").querySelectorAll("article").length===1&&el("results").textContent.includes("Site Engineer"),"keyword search");
 el("query").value="";el("location").value="Battambang";submit();
 check(el("results").querySelectorAll("article").length===1&&el("results").textContent.includes("Accounting Assistant"),"location search");
 el("query").value="unmatched synthetic";submit();
 check(el("results").children.length===0&&el("resultsStatus").textContent==="No sample jobs match your search.","empty results");
 el("query").value="";el("location").value="";submit();
 check(el("results").children.length===3,"reset results");
 check(!document.querySelector('input[type=password],input[type=file]')&&el("previewNotice").textContent.includes("Live job search and account features are not connected.")&&el("resultsStatus").getAttribute("aria-live")==="polite","preview privacy");
 await fetch(${JSON.stringify(route)},{method:"POST",body:JSON.stringify({ok:true})});
}catch{await fetch(${JSON.stringify(route)},{method:"POST",body:JSON.stringify({ok:false,failure})});}
`;
 let settle,reject;const done=new Promise((resolve,fail)=>{settle=resolve;reject=fail});done.catch(()=>{});
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><body style="margin:0"><iframe title="Exact Mini App preview" src="/fixture" style="border:0;display:block;width:'+width+'px;height:844px"></iframe></body></html>');return;}
  if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html.replace('</body>','<script type="module" src="/fixture-check.mjs"></script></body>'));return;}
  if(req.method==='GET'&&req.url==='/PkaaChaan-flower.png'){res.setHeader('Content-Type','image/png');res.end(originalLogo);return;}
  if(req.method==='GET'&&(modules.has(req.url)||req.url==='/fixture-check.mjs')){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(req.url==='/fixture-check.mjs'?testCode:modules.get(req.url));return;}
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',b=>{body+=b;if(body.length>512)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);if(r.ok===true)settle();else reject(Error(labels.includes(r.failure)?r.failure:'unclassified'));}catch{reject(Error('Invalid report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer,closed;
 try{
  await new Promise((resolve,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',resolve)});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
  closed=new Promise(resolve=>chrome.once('close',resolve));
  chrome.once('error',()=>reject(Error('Chrome unavailable')));chrome.once('exit',()=>reject(Error('Chrome exited before report')));
  timer=setTimeout(()=>reject(Error('Mini App preview timed out')),30000);
  await done;console.log('PASS offline Mini App Chromium '+width+'px: three locales, search, reflow and privacy notice');
 }finally{
  clearTimeout(timer);
  if(chrome?.pid){try{process.kill(-chrome.pid,'SIGKILL')}catch(e){if(e.code!=='ESRCH')throw e;}await closed;}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
for(const width of [320,390,1440])await verify(width);
