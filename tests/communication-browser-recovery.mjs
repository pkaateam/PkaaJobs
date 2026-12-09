// Real tab reload and real sessionStorage; server-owned synthetic receipt state.
// Never connect to a hosted provider. The fixture transport deliberately loses
// the first committed response and returns one unconfirmed receipt.
import {mountApplicationCommunication} from '/client/proposals/application-communication-mount.mjs';
const root=document.getElementById('fixture'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(21),other=id(22),applicationId=id(23),origin='https://review.example.invalid',token='synthetic.fixture.token';
const key='pkaa:message-receipt:v1:'+owner+':candidate:'+applicationId;
const base={owner,generation:1,role:'candidate',verified:true,accessToken:token};
let session=base,locale='en',stage='recovery boot';
const check=(value,label)=>{stage=label;if(!value)throw Error(label);};
const until=async(fn,label)=>{stage=label;for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error(label);};
const btn=label=>[...root.querySelectorAll('button')].find(b=>b.textContent===label);
const click=label=>{const b=btn(label);check(b&&!b.disabled,'recovery action '+label);b.click();};
const compose=()=>root.querySelector('textarea[aria-label="Write a message"]');
const fixtureCall=async(path,input)=>fetch('/recovery-api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,input,owner:session?.owner})});
const fetchImpl=async(url,opts)=>{
 if(opts.headers.Authorization!=='Bearer '+token)throw Error('Fixture credential mismatch');
 const path=new URL(url).pathname,response=await fixtureCall(path,JSON.parse(opts.body));
 if(path==='/communication/application-messages'){
  // The server independently records the message before this simulated loss.
  if(response.status!==201)throw Error('Fixture send failed');
  throw Error('Synthetic interrupted response');
 }
 return response;
};
const config={enabled:true,safetyEnabled:true,recoveryStorage:window.sessionStorage,origin,document,root,applicationId,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl};
async function open(){const mount=mountApplicationCommunication(config);check(await mount.show(),'recovery thread loaded');return mount;}
try{
 if(location.hash!=='#reloaded'){
  check(sessionStorage.getItem(key)===null,'initial receipt absent');
  const mount=await open();click('Check block status');await until(compose,'initial composer');
  const draft=compose();draft.value='Synthetic recorded before response loss';draft.dispatchEvent(new Event('input',{bubbles:true}));
  click('Record message');await until(()=>btn('Verify message receipt')&&!btn('Verify message receipt').disabled,'pending recovery action');
  check(!compose(),'uncertain send disables composer');
  const pending=sessionStorage.getItem(key);check(/^[0-9a-f-]{36}$/.test(pending),'pending UUID persisted');
  check(!JSON.stringify(sessionStorage).includes(draft.value)&&!JSON.stringify(sessionStorage).includes(token),'no body or token persisted');
  mount.destroy();location.hash='reloaded';location.reload();
 }else{
  const pending=sessionStorage.getItem(key);check(/^[0-9a-f-]{36}$/.test(pending),'pending survives actual reload');
  check(performance.getEntriesByType('navigation')[0]?.type==='reload','actual reload navigation');
  session={...base,owner:other,role:'employer',generation:2};
  const switched=await open();check(!btn('Verify message receipt'),'other account cannot see pending receipt');switched.destroy();
  session={...base,generation:3};
  const mount=await open();check(btn('Verify message receipt')&&!compose(),'same account recovers pending lock');
  click('Verify message receipt');await until(()=>root.textContent.includes('Message outcome unconfirmed.')&&btn('Verify message receipt')&&!btn('Verify message receipt').disabled,'unknown receipt remains locked');
  check(sessionStorage.getItem(key)===pending&&!compose(),'unknown receipt does not clear identifier');
  click('Verify message receipt');await until(()=>root.textContent.includes('Synthetic recorded before response loss')&&sessionStorage.getItem(key)===null&&btn('Check block status'),'confirmed recovery reloads history');
  click('Check block status');await until(compose,'composer restored after confirmation');
  for(const lang of ['km','zh','en']){locale=lang;mount.sync();check(root.querySelector('[lang="'+(lang==='zh'?'zh-Hans':lang)+'"]'),'recovery locale');}
  const counts=await (await fixtureCall('/counts',{})).json();check(counts.sends===1&&counts.receipts===2,'one send two receipt lookups');
  session=null;mount.sync();check(root.childElementCount===0,'recovery logout clears workspace');mount.destroy();
  await window.reportFixture({ok:true});
 }
}catch{await window.reportFixture({ok:false,stage});}
