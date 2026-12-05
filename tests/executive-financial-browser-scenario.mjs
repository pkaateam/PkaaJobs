// Real DOM, synthetic accounts and transport; no production requests.
import {mountExecutiveFinancialView} from '/client/proposals/executive-financial-view.mjs';
import {createExecutiveFinancialClient} from '/client/proposals/executive-financial-client.mjs';
const root=document.getElementById('fixture'),founderId='92000000-0000-4000-8000-000000000001',other='92000000-0000-4000-8000-000000000002',origin='https://review.example.invalid',token='founder.fixture.token';
let session={owner:founderId,verifiedAdmin:true,generation:1,accessToken:token},locale='en',stage='boot',calls=0,files=[],mode='normal',resolveFetch,signal;
const check=(v,label)=>{stage=label;if(!v)throw Error(label);};
const until=async(fn,label)=>{stage=label;for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error(label);};
const json=()=>new Response(JSON.stringify({status:'ok',report:mode==='invalid'?{...window.financialFixture,paymentActionsEnabled:true}:window.financialFixture}),{headers:{'content-type':'application/json'}});
const getSession=()=>session,ensureSession=async()=>{};
const fetchImpl=async(url,opts)=>{
 calls++;check(url===origin+'/business-admin/executive-financial-review'&&opts.method==='POST'&&opts.body===undefined&&opts.headers.Authorization==='Bearer '+token,'exact review route');
 check(opts.credentials==='omit'&&opts.redirect==='error'&&opts.cache==='no-store','transport boundary');
 signal=opts.signal;if(mode==='wait')return new Promise(r=>{resolveFetch=r;});return json();
};
const client=createExecutiveFinancialClient({enabled:true,origin,founderId,getSession,ensureSession,fetchImpl});
const options={enabled:true,founderId,document,root,getSession,getLocale:()=>locale,loadReport:client,saveFile:(filename,content)=>files.push({filename,content})};
const buttons=()=>[...root.querySelectorAll('button')];
const layout=()=>{check(window.frameElement?.clientWidth===innerWidth&&[320,390,1440].includes(innerWidth),'exact fixture viewport');check(document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1,'no horizontal overflow');check(buttons().length===2,'load and export only');check(!root.querySelector('input,select,textarea,form,img'),'no mutation controls or injected markup');check(root.querySelector('[role="status"]'),'status region');};
try{
 const closed=mountExecutiveFinancialView({...options,enabled:false});closed.sync();check(root.childElementCount===0&&calls===0,'closed gate');
 const view=mountExecutiveFinancialView(options);
 check(buttons().length===1&&!buttons()[0].disabled,'founder load available');
 buttons()[0].focus();check(document.activeElement===buttons()[0],'keyboard focus available');
 buttons()[0].click();await until(()=>buttons().length===2,'report loaded');
 check(root.textContent.includes('USD 12.34')&&root.textContent.includes('KHR 40000.00'),'separate exact currencies');
 check(root.textContent.includes('counts unknown')&&root.textContent.includes('Recognized revenue: not established')&&!root.textContent.includes('PRIVATE-FIXTURE'),'evidence limits and projection');
 layout();buttons()[1].focus();check(document.activeElement===buttons()[1],'export focus');buttons()[1].click();
 check(files.length===1&&files[0].filename==='pkaajobs-executive-financial-review.csv','explicit CSV export');
 check(files[0].content.includes('recorded_payment,USD,paid,1,12.34')&&files[0].content.includes('recorded_payment,KHR,pending,1,40000.00')&&!files[0].content.includes('PRIVATE-FIXTURE'),'safe exact CSV');
 for(const lang of ['km','zh-Hans','en']){locale=lang;view.sync();check(lang==='en'?buttons()[0].textContent==='Load financial review':lang==='km'?/\p{Script=Khmer}/u.test(buttons()[0].textContent):/\p{Script=Han}/u.test(buttons()[0].textContent),'locale '+lang);layout();}
 const stale=buttons()[1];mode='invalid';buttons()[0].click();await until(()=>root.textContent.includes('Review unavailable'),'invalid activation flag rejected');check(buttons().length===1,'invalid report cannot export');stale.click();check(files.length===1,'stale export inert');
 mode='wait';buttons()[0].click();await until(()=>typeof resolveFetch==='function','pending report');check(buttons()[0].disabled,'duplicate request disabled');
 session={owner:other,verifiedAdmin:true,generation:2,accessToken:token};view.sync();check(signal.aborted&&root.childElementCount===0,'foreign administrator clears and aborts');
 mode='normal';resolveFetch(json());await new Promise(r=>setTimeout(r,50));check(root.childElementCount===0,'late response ignored');
 session={owner:founderId,verifiedAdmin:true,generation:3,accessToken:token};view.sync();check(buttons().length===1&&!root.textContent.includes('USD 12.34'),'new session no stale report');
 view.reset();view.sync();check(root.childElementCount===0,'reset blocks same generation');session={...session,generation:4};view.sync();check(buttons().length===1,'new generation restored');
 // Revoke administrator authorization without relying on a changed generation.
 buttons()[0].click();await until(()=>buttons().length===2,'fresh authorized report');
 const revokedExport=buttons()[1],filesBeforeRevocation=files.length;
 session={...session,verifiedAdmin:false};view.sync();
 check(root.childElementCount===0,'same generation administrator revocation clears');
 revokedExport.click();check(files.length===filesBeforeRevocation,'revoked administrator cannot export');
 session=null;view.sync();check(root.childElementCount===0,'logout clears');view.destroy();await window.reportFixture({ok:true});
}catch{await window.reportFixture({ok:false,stage});}
