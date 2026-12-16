// Offline public-homepage regression. No hosted requests or account state.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const temp=mkdtempSync(join(tmpdir(),'pkaa-homepage-smart-'));
const pre=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; frame-src about: blob:; connect-src 'none'; font-src data:">
<script>
window.__homepageErrors=[];
window.addEventListener('error',e=>{if(e.message)window.__homepageErrors.push(e.message);});
window.addEventListener('unhandledrejection',e=>window.__homepageErrors.push(String(e.reason)));
window.fetch=async(input,init={})=>{
  if((init.method||'GET').toUpperCase()!=='GET')throw Error('Offline fixture prohibits backend writes');
  return new Response('[]',{status:200,headers:{'Content-Type':'application/json'}});
};
</script>`;
const checks=`<script>
window.addEventListener('load',()=>{
 const get=id=>document.getElementById(id);
 const check=(ok,label)=>{if(!ok)throw Error(label);};
 const type=get('heroSearchType'),keyword=get('heroSearchKeyword'),location=get('heroSearchLocation'),feedback=get('aiSearchFeedback');
 const input=()=>keyword.dispatchEvent(new Event('input',{bubbles:true}));
 const submit=()=>get('heroSearchForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 try{
   check(!!get('pkaajobs-smart-homepage'),'Homepage stylesheet');
   check(getComputedStyle(document.querySelector('.hero')).backgroundImage.includes('gradient'),'Public gradient');
   check(type.labels.length===1&&type.labels[0].textContent.trim(),'Accessible job type label');
   check(type.getBoundingClientRect().height>=44&&get('heroClearSearch').getBoundingClientRect().height>=44,'Touch targets');
   check(Array.from(type.options).map(x=>x.value).join(',')===',Full-time,Part-time,Contract,Temporary,Internship,Freelance','Canonical employment values');
   for(const lang of ['en','km','zh-Hans']){
     setLocale(lang);
     get('heroClearSearch').click();
     get('heroSampleSearch').click();
     check(keyword.value.length>0&&document.activeElement===keyword,'Sample fills and focuses search '+lang);
     check(location.value===''&&type.value==='','Sample does not retain previous type or location '+lang);
     const intent=parseLocalJobIntent(keyword.value);
     check(intent.valid&&intent.type==='Part-time'&&intent.location==='Sen Sok'&&intent.keyword,'Localized sample recognized '+lang);
     get('aiParseSearch').click();
     check(type.value==='Part-time'&&location.value==='Sen Sok'&&keyword.value===intent.keyword,'Smart filters displayed '+lang);
     check(get('searchType').value==='Part-time'&&appliedSearch.type==='Part-time','Local search uses parsed type '+lang);
     check(feedback.textContent.includes('Sen Sok'),'Review feedback '+lang);
     submit();
     check(type.value==='Part-time'&&get('searchType').value==='Part-time'&&appliedSearch.type==='Part-time','Ordinary search preserves smart type '+lang);
     type.value='Full-time';type.dispatchEvent(new Event('change',{bubbles:true}));
     check(appliedSearch.type==='Full-time'&&feedback.textContent==='','Manual type applies and clears stale feedback '+lang);
     keyword.value='sales';input();
     check(appliedSearch.keyword==='sales'&&appliedSearch.type==='Full-time','Keyword edit preserves visible type '+lang);
     get('heroClearSearch').click();
     check(!keyword.value&&!location.value&&!type.value&&!get('searchType').value&&!appliedSearch.type&&!feedback.textContent,'Clear search restores all filters '+lang);
     check(document.activeElement===keyword,'Clear restores keyboard focus '+lang);
     check(document.documentElement.scrollWidth<=innerWidth+1,'No page overflow '+lang);
   }
   setLocale('en');keyword.value='part-time full-time cashier';input();
   get('aiParseSearch').click();
   check(feedback.textContent.includes('Multiple')&&!type.value&&!location.value,'Ambiguous intent stays uncommitted');
   check(window.__homepageErrors.length===0,'Page exceptions: '+window.__homepageErrors.join('; '));
   document.documentElement.dataset.homepageSmart='passed';
 }catch(error){
   document.documentElement.dataset.homepageSmart='failed';
   const result=document.createElement('pre');result.id='homepage-smart-error';result.textContent=String(error);document.body.append(result);
 }
});
</script>`;
try{
 const html=source.replace(/<head(?:\s[^>]*)?>/i,m=>m+pre).replace(/<\/body>\s*<\/html>\s*$/i,m=>checks+m);
 assert.ok(html.includes(pre)&&html.includes(checks),'Fixture insertion');
 const file=join(temp,'fixture.html');writeFileSync(file,html);
 for(const [name,size] of [['desktop','1440,900'],['mobile','390,844']]){
  const dom=execFileSync(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--disable-background-networking','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND','--no-sandbox','--user-data-dir='+join(temp,name),'--window-size='+size,'--virtual-time-budget=5000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:90000,maxBuffer:12*1024*1024,stdio:['ignore','pipe','ignore']});
  const error=dom.match(/<pre id="homepage-smart-error">([\s\S]*?)<\/pre>/)?.[1];
  assert.ok(/<html\b[^>]*data-homepage-smart="passed"/i.test(dom),name+': '+(error||'missing success marker'));
  console.log('PASS smart homepage '+name+': 3 locales, sample, filters, clear, ambiguity, touch and reflow');
 }
}finally{rmSync(temp,{recursive:true,force:true});}
