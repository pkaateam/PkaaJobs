import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const html=await readFile('index.html','utf8');
// Preserve the original contiguous CSS, including the forced-colors media wrapper.
// Selector-only line filtering incorrectly applied its declarations in normal mode.
const cssStart='#candidateCloudAlertRoot{min-width:0;max-width:100%;overflow-wrap:anywhere}';
const cssEnd='#candidateDashboard summary{';
const start=html.indexOf(cssStart),end=html.indexOf(cssEnd,start);
assert.ok(start>=0&&end>start,'Expected contiguous host alert styling');
const css=html.slice(start,end);
assert.match(css,/@media\(forced-colors:active\)\s*\{/);
const fixture='<meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div id="candidateCloudAlertRoot"></div>';
const server=createServer(async(req,res)=>{try{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(fixture);return;}if(!['/client/proposals/candidate-alert-workspace.mjs','/client/proposals/candidate-alert-cloud-client.mjs'].includes(req.url)){res.writeHead(404).end();return;}res.setHeader('Content-Type','text/javascript');res.end(await readFile('.'+req.url));}catch{res.writeHead(500).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({headless:true});
 for(const [locale,label] of [['en','Load / refresh alerts'],['km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព'],['zh-Hans','加载 / 刷新提醒']]){
  for(const width of [320,390,768,1280]){
  const page=await browser.newPage({viewport:{width,height:800}});
  try{
   await page.goto('http://127.0.0.1:'+server.address().port);
   await page.evaluate(async locale=>{
    const {createCandidateAlertWorkspace}=await import('/client/proposals/candidate-alert-workspace.mjs');
    const owner='97000000-0000-4000-8000-000000000001';
    let session={owner,generation:1,role:'candidate',verified:true};
    window.calls=0; window.writes=0; window.loseReply=false; let rows=[];
    const workspace=createCandidateAlertWorkspace({enabled:true,document,root:document.querySelector('#candidateCloudAlertRoot'),getSession:()=>session,newId:()=>owner,request:async(path,method,body)=>{window.calls++;const q=new URLSearchParams(path.split('?')[1]);const who=q.get('user_id').slice(3);if(method==='GET')return rows.filter(r=>r.user_id===who);window.writes++;if(method==='POST'){rows.push(body);if(window.loseReply){window.loseReply=false;throw Error('Synthetic lost response');}return [body];}const id=q.get('id').slice(3);const i=rows.findIndex(r=>r.id===id&&r.user_id===who);if(i<0)return [];if(method==='DELETE')return rows.splice(i,1);rows[i]={...rows[i],...body};return [rows[i]];}});
    window.expire=()=>{session={...session,verified:false};workspace.sync(locale);};
    window.signout=()=>{session=null;workspace.sync(locale);};
    window.switchAccount=()=>{session={owner:'97000000-0000-4000-8000-000000000099',generation:2,role:'candidate',verified:true};workspace.sync(locale);};
    workspace.sync(locale);
   },locale);
   await page.getByRole('button',{name:label,exact:true}).click();
   await page.locator('input').first().waitFor();
   assert.equal(await page.evaluate(()=>window.calls),1);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const selected=page.locator('#candidateCloudAlertRoot button[aria-pressed="true"]');
   assert.equal(await selected.count(),1);
   assert.equal(await selected.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(16, 43, 70)');
   assert.equal(await selected.evaluate(n=>getComputedStyle(n).forcedColorAdjust),'auto');
   assert.ok(await page.locator('#candidateCloudAlertRoot :is(input,select,button)').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44)));
   await page.emulateMedia({forcedColors:'active'});
   assert.equal(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches),true);
   assert.equal(await selected.evaluate(n=>getComputedStyle(n).forcedColorAdjust),'none');
   await page.emulateMedia({forcedColors:'none'});
   assert.equal(await selected.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(16, 43, 70)');
   await page.evaluate(()=>window.switchAccount());
   assert.equal(await page.locator('input').count(),0);
   assert.equal(await page.evaluate(()=>window.calls),1);
   await page.getByRole('button',{name:label,exact:true}).click();
   await page.locator('input').first().waitFor();
   assert.equal(await page.evaluate(()=>window.calls),2);
   if(width===320){
    const [create,edit,resume,pause,remove,confirmation]={
     en:['Create paused alert','Review edit','Resume','Pause','Delete','Confirm change'],
     km:['បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បន្ត','ផ្អាក','លុប','បញ្ជាក់ការផ្លាស់ប្តូរ'],
     'zh-Hans':['创建暂停的提醒','审核编辑','恢复','暂停','删除','确认变更']
    }[locale];
    const click=async name=>page.getByRole('button',{name,exact:true}).click();
    const refresh=async()=>{await click(label);await page.locator('input').first().waitFor();};
    const confirm=async()=>{await click(confirmation);await page.locator('input').first().waitFor({state:'detached'});await page.getByRole('button',{name:label,exact:true}).waitFor();};
    await page.locator('input').first().fill('Synthetic engineer');
    await click(create);
    assert.equal(await page.evaluate(()=>window.writes),0);
    await confirm();await refresh();
    await page.locator('article').getByRole('heading',{name:'Synthetic engineer'}).waitFor();
    await page.locator('article input').first().fill('Synthetic analyst');
    await click(edit);await confirm();await refresh();
    await page.locator('article').getByRole('heading',{name:'Synthetic analyst'}).waitFor();
    await click(resume);await confirm();await refresh();
    await click(pause);await confirm();await refresh();
    await click(remove);await confirm();await refresh();
    assert.equal(await page.locator('article').count(),0);
    assert.equal(await page.evaluate(()=>window.writes),5);
    console.log('PASS synthetic alert lifecycle '+locale);
    await page.evaluate(()=>{window.loseReply=true;});
    await page.locator('input').first().fill('Synthetic uncertain alert');
    await click(create);await confirm();
    assert.equal(await page.evaluate(()=>window.writes),6);
    assert.equal(await page.getByRole('button',{name:create,exact:true}).count(),0);
    await refresh();
    await page.locator('article').getByRole('heading',{name:'Synthetic uncertain alert'}).waitFor();
    assert.equal(await page.locator('article').count(),1);
    assert.equal(await page.evaluate(()=>window.writes),6);
    await click(remove);await confirm();await refresh();
    assert.equal(await page.locator('article').count(),0);
    assert.equal(await page.evaluate(()=>window.writes),7);
    await page.evaluate(()=>window.expire());
    assert.equal(await page.locator('#candidateCloudAlertRoot button').count(),0);
    console.log('PASS uncertain write and session expiry '+locale);
   }
   await page.evaluate(()=>window.signout());
   assert.equal(await page.locator('#candidateCloudAlertRoot').locator('button').count(),0);
   console.log('PASS browser locale '+locale+' width '+width);
  }finally{await page.close();}
  }
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
