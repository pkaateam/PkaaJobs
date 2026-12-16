import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const html=await readFile('index.html','utf8');
const css=html.split('\n').filter(l=>l.includes('#candidateCloudAlertRoot')).filter(l=>!l.trim().startsWith('//')&&!l.includes("root.id=")).join('\n');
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
    window.calls=0;
    const workspace=createCandidateAlertWorkspace({enabled:true,document,root:document.querySelector('#candidateCloudAlertRoot'),getSession:()=>session,newId:()=>owner,request:async()=>{window.calls++;return [];}});
    window.signout=()=>{session=null;workspace.sync(locale);};
    window.switchAccount=()=>{session={owner:'97000000-0000-4000-8000-000000000099',generation:2,role:'candidate',verified:true};workspace.sync(locale);};
    workspace.sync(locale);
   },locale);
   await page.getByRole('button',{name:label,exact:true}).click();
   await page.locator('input').first().waitFor();
   assert.equal(await page.evaluate(()=>window.calls),1);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.evaluate(()=>window.switchAccount());
   assert.equal(await page.locator('input').count(),0);
   assert.equal(await page.evaluate(()=>window.calls),1);
   await page.getByRole('button',{name:label,exact:true}).click();
   await page.locator('input').first().waitFor();
   assert.equal(await page.evaluate(()=>window.calls),2);
   await page.evaluate(()=>window.signout());
   assert.equal(await page.locator('#candidateCloudAlertRoot').locator('button').count(),0);
   console.log('PASS browser locale '+locale+' width '+width);
  }finally{await page.close();}
  }
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
