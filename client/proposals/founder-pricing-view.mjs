// Explicitly mounted, private founder pricing controls. No publication action.
import {createFounderPricingClient} from './founder-pricing-client.mjs';
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const messages={idle:['Private price revisions only.','កំណែតម្លៃឯកជនប៉ុណ្ណោះ។','仅限私有价格版本。'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],recorded:['Revision recorded privately. Not published.','បានកត់ត្រាកំណែឯកជន។ មិនបានផ្សព្វផ្សាយទេ។','私有版本已记录，尚未发布。'],unconfirmed:['Outcome unconfirmed. Check the exact revision.','លទ្ធផលមិនទាន់បានបញ្ជាក់។ ពិនិត្យកំណែជាក់លាក់។','结果未确认，请核查指定版本。'],error:['Operation unavailable.','មិនអាចដំណើរការបានទេ។','操作暂不可用。'],ready:['Price history loaded.','បានផ្ទុកប្រវត្តិតម្លៃ។','价格历史已加载。'],empty:['No matching revision. Absence does not confirm a failed write.','មិនមានកំណែត្រូវគ្នា។ មិនអាចបញ្ជាក់ថាការកត់ត្រាបរាជ័យទេ។','未找到匹配版本，不能据此确认写入失败。']};
export function mountFounderPricingView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 const el=id=>document.getElementById('founderPricing'+id);
 const ids=['Controls','Plan','Revision','Amount','Currency','Confirm','Record','History','Lookup','Next','Status','Records'];
 const nodes=Object.fromEntries(ids.map(id=>[id,el(id)]));
 if(ids.some(id=>!nodes[id]))throw Error('Founder pricing controls missing');
 const {Controls:group,Plan:plan,Revision:revision,Amount:price,Currency:currency,Confirm:confirm,Record:record,History:history,Lookup:lookup,Next:next,Status:out,Records:records}=nodes;
 let destroyed=false,identity=null,busy=false,page=null,scope=null,state='idle',confirmedPrice=null;
 const client=createFounderPricingClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=values=>values[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0];
 const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
 const listeners=[];
 const reset=()=>{revision.value='';price.value='';currency.value='USD';plan.value='featured-single';confirm.checked=false;confirmedPrice=null;page=null;scope=null;busy=false;state='idle';};
 const selected=()=>({planId:plan.value,revision:revision.value,amount:price.value,currency:currency.value});
 const fingerprint=()=>JSON.stringify([identity,selected()]);
 function render(){
  const active=client.sync(),s=active?getSession():null,current=s?s.owner+':'+s.generation:null;
  if(current!==identity||!current){identity=current;reset();}
  const data=selected(),validPlan=plans.has(data.planId),validRevision=rev(data.revision);
  const attempt=active&&validPlan&&validRevision?client.status(data.planId,data.revision):null;
  if(scope&&scope.planId!==data.planId){scope=null;page=null;}
  group.disabled=!active;
  for(const n of [plan,revision,price,currency,confirm])n.disabled=!active||busy;
  record.disabled=!active||busy||!validPlan||!validRevision||!amount(data.amount)||!['USD','KHR'].includes(data.currency)||confirm.checked!==true||confirmedPrice!==fingerprint()||Boolean(attempt);
  history.disabled=!active||busy||!validPlan;lookup.disabled=!active||busy||!validPlan||!validRevision;next.disabled=!active||busy||!scope||!page?.nextCursor;
  out.replaceChildren();records.replaceChildren();
  if(!active)return false;
  out.append(node('p',tr(messages[busy?'loading':attempt==='unconfirmed'?'unconfirmed':attempt==='recorded'?'recorded':state]||messages.error)));
  if(!busy&&page)for(const row of page.records)records.append(node('p',[row.planId,row.revision,row.amount+' '+row.currency,row.approvedAt].join(' · ')));
  return true;
 }
 async function run(kind){
  const control={record,history,lookup,next}[kind];if(!control||control.disabled||busy)return;
  const original=identity,data=selected();
  if(kind==='record'&&(confirm.checked!==true||confirmedPrice!==fingerprint())){confirm.checked=false;confirmedPrice=null;render();return;}
  busy=true;state='idle';render();
  try{
   if(kind==='record'){await client.record({...data,confirmed:true});if(identity===original)state='recorded';}
   else{
    const filter=kind==='next'?{...scope,cursor:page.nextCursor}:kind==='lookup'?{planId:data.planId,revision:data.revision,limit:1}:{planId:data.planId,limit:25};
    const result=await client.history(filter);
    if(identity===original){page=result;scope=kind==='next'?scope:filter;state=result.records.length?'ready':'empty';}
   }
  }catch{if(identity===original)state='error';}
  finally{if(identity===original){busy=false;confirm.checked=false;confirmedPrice=null;render();}}
 }
 const bind=(n,event,fn)=>{n.addEventListener(event,fn);listeners.push(()=>n.removeEventListener(event,fn));};
 const change=()=>{confirm.checked=false;confirmedPrice=null;state='idle';render();};
 for(const n of [plan,currency])bind(n,'change',change);
 for(const n of [revision,price])bind(n,'input',change);
 bind(confirm,'change',()=>{confirmedPrice=confirm.checked===true?fingerprint():null;render();});
 for(const [kind,n] of Object.entries({record,history,lookup,next}))bind(n,'click',()=>run(kind));
 render();
 return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const remove of listeners)remove();render();}});
}
