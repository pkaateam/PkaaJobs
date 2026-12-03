// Independent guest layout gate. Exact CSS viewport via iframe, no CDP or hosted requests.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const checks=['language','skip link target','skip link translation','skip link focus','skip link activation','viewport','overflow','labels','touch targets','keyboard eligibility','discovery controls','discovery touch targets','administrator audit controls','focus','focus indicator','reduced motion','live region','unexpected exception'];
async function verify(width,height){
 const dir=mkdtempSync(join(tmpdir(),'pkaa-layout-'));
 const route='/result/'+randomUUID();
 const pre='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; frame-src about: blob:; connect-src \'self\'; form-action \'none\'; base-uri \'none\'">'+
 '<script>const layoutReport=fetch.bind(window);window.fetch=async(input,init={})=>{if((init.method||"GET").toUpperCase()!=="GET")throw Error("Offline layout fixture prohibits writes");return new Response("[]",{status:200,headers:{"Content-Type":"application/json"}});};</script>';
 const script='<script>window.addEventListener("load",async()=>{let failed="unexpected exception",diagnostic=[];const check=(ok,label)=>{if(!ok){failed=label;throw Error(label);}};try{'+
 'for(const lang of ["km","zh-Hans","en"]){setLocale(lang);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));check(document.documentElement.lang===lang,"language");'+
 'check(innerWidth==='+width+'&&innerHeight==='+height+',"viewport");if(document.documentElement.scrollWidth>innerWidth+1){diagnostic=[...document.querySelectorAll("body *")].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&!n.closest("#industryGrid");}).slice(0,12).map(n=>({tag:n.tagName,id:n.id,cls:typeof n.className==="string"?n.className.split(" ").slice(0,3).join(" "):"",right:Math.round(n.getBoundingClientRect().right)}));}check(document.documentElement.scrollWidth<=innerWidth+1,"overflow");'+
 'const skip=document.getElementById("pkaaSkipLink"),main=document.getElementById("pkaa-main-content");check(skip&&main&&skip.hash==="#"+main.id&&main.tagName==="MAIN"&&main.tabIndex===-1,"skip link target");const key=lang==="km"?"profileKm":lang==="zh-Hans"?"profileZh":"profileEn";check(skip.textContent===skip.dataset[key],"skip link translation");window.focus();skip.focus({preventScroll:true});await new Promise(r=>requestAnimationFrame(r));const sr=skip.getBoundingClientRect(),ss=getComputedStyle(skip);check(document.activeElement===skip&&sr.top>=0&&sr.right<=innerWidth&&sr.height>=44&&ss.outlineStyle!=="none","skip link focus");skip.click();await new Promise(r=>requestAnimationFrame(r));check(document.activeElement===main,"skip link activation");'+
 'for(const id of ["heroSearchKeyword","heroSearchLocation"]){const node=document.getElementById(id);check(node.labels?.length>0&&[...node.labels].some(x=>x.textContent.trim()),"labels");check(node.getBoundingClientRect().height>=44,"touch targets");check(node.tabIndex>=0&&!node.disabled,"keyboard eligibility");window.focus();node.focus({preventScroll:true});await new Promise(r=>requestAnimationFrame(r));check(document.activeElement===node,"focus");const style=getComputedStyle(node);if(style.outlineStyle==="none"||parseFloat(style.outlineWidth)<2){diagnostic=[{id:node.id,active:document.hasFocus(),matchesFocus:node.matches(":focus"),outline:style.outlineStyle,width:style.outlineWidth}];}check(style.outlineStyle!=="none"&&parseFloat(style.outlineWidth)>=2,"focus indicator");}'+
 'for(const id of ["adminAuditFrom","adminAuditTo"]){const nodes=document.querySelectorAll("#"+id),node=nodes[0];check(nodes.length===1&&node.type==="date"&&node.labels.length===1&&node.labels[0].textContent.trim().length>0,"administrator audit controls");}'+
 'for(const id of ["browsePrev","browseNext","postedFrom","postedTo"]){const node=document.getElementById(id);check(!!node,"discovery controls");const computed=getComputedStyle(node);check(parseFloat(computed.minHeight)>=44,"discovery touch targets");if(node.getClientRects().length){check(node.getBoundingClientRect().height>=44,"discovery touch targets");check(node.getBoundingClientRect().width>=44,"discovery touch targets");}}'+
 '}check(matchMedia("(prefers-reduced-motion: reduce)").matches,"reduced motion");check(document.getElementById("jobList").getAttribute("aria-live")==="polite","live region");await layoutReport('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok:true})});}catch{await layoutReport('+JSON.stringify(route)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ok:false,check:failed,diagnostic})});}});</script>';
 const html=source.replace(/<head(?:\s[^>]*)?>/i,m=>m+pre).replace(/<\/body>\s*<\/html>\s*$/i,m=>script+m);
 assert.ok(html.includes(pre)&&html.includes(script),'Layout fixture insertion failed');
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});result.catch(()=>{});
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\';frame-src \'self\';style-src \'unsafe-inline\'"></head><body style="margin:0"><iframe title="Exact viewport fixture" src="/fixture" style="display:block;border:0;width:'+width+'px;height:'+height+'px"></iframe></body></html>');return;}
  if(req.method==='GET'&&req.url==='/fixture'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(req.method==='POST'&&req.url===route){let body='';req.on('data',b=>{body+=b;if(body.length>4096)req.destroy();});req.on('end',()=>{res.end('ok');try{const r=JSON.parse(body);if(r.ok===true)resolveResult();else {if(r.check==='focus indicator'&&Array.isArray(r.diagnostic))console.log('Offline focus diagnostic '+JSON.stringify(r.diagnostic.slice(0,2).map(x=>({id:['heroSearchKeyword','heroSearchLocation'].includes(x.id)?x.id:'unknown',active:x.active===true,matchesFocus:x.matchesFocus===true,outline:['none','solid','auto','dotted','dashed','double'].includes(x.outline)?x.outline:'other',width:parseFloat(x.width)}))));if(r.check==='overflow'&&Array.isArray(r.diagnostic))console.log('Offline layout overflow geometry '+JSON.stringify(r.diagnostic.slice(0,12).map(x=>({tag:String(x.tag).replace(/[^A-Za-z0-9-]/g,'').slice(0,30),id:String(x.id).replace(/[^A-Za-z0-9_-]/g,'').slice(0,50),cls:String(x.cls).replace(/[^A-Za-z0-9_ -]/g,'').slice(0,80),right:Number(x.right)}))));rejectResult(Error('Layout assertion: '+(checks.includes(r.check)?r.check:'unclassified')));}}catch{rejectResult(Error('Invalid layout report'));}});return;}
  res.statusCode=404;res.end();
 });
 let chrome,timer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-sandbox','--no-first-run','--no-proxy-server','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-prefers-reduced-motion','--user-data-dir='+dir,'--window-size=1440,900','http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore',detached:true});
  chrome.once('error',()=>rejectResult(Error('Chrome unavailable')));chrome.once('exit',()=>rejectResult(Error('Chrome exited before report')));
  timer=setTimeout(()=>rejectResult(Error('Layout test timed out')),45000);
  await result;console.log('PASS exact guest CSS viewport '+width+'x'+height+' in three locales; layout, focus and motion checks');
 }finally{clearTimeout(timer);if(chrome&&chrome.pid){const exited=chrome.exitCode!==null||chrome.signalCode!==null?Promise.resolve():new Promise(r=>chrome.once('exit',r));try{process.kill(-chrome.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}await Promise.race([exited,new Promise(r=>setTimeout(r,2000))]);try{process.kill(-chrome.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}await exited;}server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});}
}
assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable CI only');
let failed=false;
for(const width of [1440,390,320]){try{await verify(width,844);}catch(e){failed=true;console.error('FAIL exact guest CSS viewport '+width+': '+e.message);}}
if(failed)process.exitCode=1;
