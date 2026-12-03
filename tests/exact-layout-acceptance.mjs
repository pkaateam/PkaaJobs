// Independent guest layout gate. Exact CSS viewport via iframe, no CDP or hosted requests.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const checks=['language','viewport','overflow','labels','touch targets','keyboard eligibility','focus','focus indicator','reduced motion','live region','unexpected exception'];
async function verify(width,height){
 const dir=mkdtempSync(join(tmpdir(),'pkaa-layout-'));
 const route='/result/'+randomUUID();
 const pre='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; frame-src about: blob:; connect-src \'self\'; form-action \'none\'; base-uri \'none\'">'+
 '<script>const layoutReport=fetch.bind(window);window.fetch=async(input,init={})=>{if((init.method||"GET").toUpperCase()!=="GET")throw Error("Offline layout fixture prohibits writes");return new Response("[]",{status:200,headers:{"Content-Type":"application/json"}});};</script>';
 const script='<script>window.addEventListener("load",async()=>{let failed="unexpected exception";const check=(ok,label)=>{if(!ok){failed=label;throw Error(label);}};try{'+
 'for(const lang of ["km","zh-Hans","en"]){setLocale(lang);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check(document.documentElement.lang===lang,"language");'+
 'check(innerWidth==='+width+'&&innerHeight==='+height+',"viewport");check(document.documentElement.scrollWidth<=innerWidth+1,"overflow");'+
 'for(const id of ["heroSearchKeyword","heroSearchLocation"]){const node=document.getElementById(id);check(node.labels?.length>0&&[...node.labels].some(x=>x.textContent.trim()),"labels");check(node.getBoundingClientRect().height>=44,"touch targets");check(node.tabIndex>=0&&!node.disabled,"keyboard eligibility");node.focus({preventScroll:true});check(document.activeElement===node,"focus");const style=getComputedStyle(node);check(style.outlineStyle!=="none"&&parseFloat(style.outlineWidth)>=2,"focus indicator");}'+
 '}check(matchMedia("(prefers-reduced-motion: reduce)").matches,"reduced motion");check(document.getElementById("jobList").getAttribute("aria-live")==="polite","live region");await layoutReport('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok:true})});}catch{await layoutReport('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok:false,check:failed})});}});</script>';
 const html=source.replace(/<head(?:\s[^>]*)?>/i,m=>m+pre).replace(/<\/body>\s*<\/html>\s*$/i,m=>script+m);
 assert.ok(html.includes(pre)&&html.includes(script),'Layout fixture insertion failed');
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\';frame-src \'self\';style-src \'unsafe-inline\'"></head><body style="margin:0"><iframe title="Exact viewport fixture" src="/fixture" style="display:block;border:0;width:'+width+'px;height:'+height+'px"></iframe></body></html>');return;}
  if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',b=>{body+=b;if(body.length>512)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);if(r.ok===true)resolveResult();else rejectResult(Error('Layout assertion: '+(checks.includes(r.check)?r.check:'unclassified')));}catch{rejectResult(Error('Invalid layout report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-prefers-reduced-motion','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore'});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited before report')));
  timer=setTimeout(()=>rejectResult(Error('Layout test timed out')),45000);
  await result;console.log('PASS exact guest CSS viewport '+width+'x'+height+' in three locales; layout, focus and motion checks');
 }finally{clearTimeout(timer);if(chrome&&!chrome.killed){const exited=new Promise(r=>chrome.once('exit',r));chrome.kill('SIGKILL');await Promise.race([exited,new Promise(r=>setTimeout(r,3000))]);}server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
}
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
let failed=false;
for(const width of [1440,390,320]){try{await verify(width,844);}catch(e){failed=true;console.error('FAIL exact guest CSS viewport '+width+': '+e.message);}}
if(failed)process.exitCode=1;
