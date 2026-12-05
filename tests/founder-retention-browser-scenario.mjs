// Disposable Chromium fixture for founder retention. No production account or network.
import {mountFounderRetentionView} from '/client/proposals/founder-retention-view.mjs';
import {createFounderRetentionClient} from '/client/proposals/founder-retention-client.mjs';
const root=document.getElementById('fixture'),founderId='92000000-0000-4000-8000-000000000001',other='92000000-0000-4000-8000-000000000002';
const token='founder.fixture.token',origin='https://review.example.invalid';
let session={owner:founderId,verifiedAdmin:true,generation:1,accessToken:token},locale='en',stage='boot',calls=0,wait=false,resolveFetch,signal;
const check=(value,label)=>{stage=label;if(!value)throw Error(label);};
const until=async(fn,label)=>{stage=label;for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error(label);};
const json=()=>new Response(JSON.stringify({status:'ok',report:window.retentionFixture}),{headers:{'content-type':'application/json'}});
const getSession=()=>session,ensureSession=async()=>{};
const fetchImpl=async(url,opts)=>{
 calls++;check(url===origin+'/privacy-founder/retention-report'&&opts.method==='POST'&&opts.body===undefined&&opts.headers.Authorization==='Bearer '+token,'exact read-only route');
 check(opts.credentials==='omit'&&opts.redirect==='error'&&opts.cache==='no-store','transport boundary');
 signal=opts.signal;if(wait)return new Promise(r=>{resolveFetch=r;});return json();
};
const client=createFounderRetentionClient({enabled:true,origin,founderId,getSession,ensureSession,fetchImpl});
const options={enabled:true,founderId,document,root,getSession,loadReport:client,getLocale:()=>locale};
const layout=()=>{check(document.documentElement.scrollWidth<=innerWidth+1,'no horizontal overflow');check(root.querySelectorAll('button').length===1,'only refresh action');check(!root.querySelector('input,select,textarea,form,img'),'no mutation controls or injected markup');check(root.querySelector('[role="status"]'),'status region');};
try{
 const closed=mountFounderRetentionView({...options,enabled:false});closed.sync();check(!root.childElementCount&&calls===0,'closed gate');
 const view=mountFounderRetentionView(options);
 const button=()=>root.querySelector('button');
 check(button()&&!button().disabled,'founder refresh available');button().focus();check(document.activeElement===button(),'keyboard focus available');
 button().click();await until(()=>root.textContent.includes('Pending requests: 7'),'report loaded');
 check(root.textContent.includes('0 / 12')&&!root.textContent.includes('PRIVATE-FIXTURE'),'projected assessment');layout();
 check(document.activeElement===button(),'focus restored after refresh');
 for(const lang of ['km','zh-Hans','en']){locale=lang;view.sync();check(document.activeElement===button(),'focus retained after locale change');check(lang==='en'?button().textContent==='Refresh review':lang==='km'?/\p{Script=Khmer}/u.test(button().textContent):/\p{Script=Han}/u.test(button().textContent),'locale '+lang);layout();}
 const stale=button();wait=true;button().click();await until(()=>typeof resolveFetch==='function','pending report');check(button().disabled,'duplicate refresh disabled');check(document.activeElement===root.querySelector('[role="status"]'),'loading status receives focus');
 session={owner:other,verifiedAdmin:true,generation:2,accessToken:token};view.sync();check(signal.aborted&&!root.childElementCount,'foreign administrator clears and aborts');resolveFetch(json());await new Promise(r=>setTimeout(r,50));check(!root.childElementCount,'late response ignored');
 session={owner:founderId,verifiedAdmin:true,generation:3,accessToken:token};view.sync();check(!root.textContent.includes('Pending requests: 7'),'new session no stale data');
 const before=calls;stale.click();check(calls===before,'stale button inert');
 session=null;view.sync();check(!root.childElementCount,'logout clears');view.destroy();
 await window.reportFixture({ok:true});
}catch{await window.reportFixture({ok:false,stage});}
