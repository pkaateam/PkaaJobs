// Founder-only quotation publication review, separately release-gated.
import {createFounderPricingClient} from './founder-pricing-client.mjs';
const plans=['featured-single','featured-weekly','sponsorship-monthly'];
const rev=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const messages={
 idle:['Load current decision and exact private revision.','ផ្ទុកសេចក្តីសម្រេច និងកំណែឯកជន។','加载当前决定及指定私有版本。'],
 loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],
 ready:['Review the verified price and confirm the decision.','ពិនិត្យតម្លៃ និងបញ្ជាក់សេចក្តីសម្រេច។','核查已验证价格并确认决定。'],
 missing:['Private revision not found.','រកមិនឃើញកំណែឯកជន។','未找到私有版本。'],
 recorded:['Decision recorded. Refresh before another decision.','បានកត់ត្រាសេចក្តីសម្រេច។ សូមផ្ទុកឡើងវិញ។','决定已记录，请刷新后再操作。'],
 uncertain:['Outcome unconfirmed. Check original event; do not repeat.','លទ្ធផលមិនទាន់បញ្ជាក់។ ពិនិត្យព្រឹត្តិការណ៍ដើម។','结果未确认，请核查原事件，不要重复提交。'],
 error:['Publication review unavailable.','មិនអាចពិនិត្យការផ្សព្វផ្សាយបាន។','发布审核暂不可用。']
};
export function mountFounderPublicationView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,newId}={}){
 const names=['Controls','Plan','Revision','Decision','Refresh','Inspect','Confirm','Submit','Recover','Next','Status','Records','Current','Price'];
 const n=Object.fromEntries(names.map(k=>[k,document.getElementById('founderPublication'+k)]));
 if(names.some(k=>!n[k]))throw Error('Publication controls missing');
 let destroyed=false,identity=null,busy=false,scope=null,verifiedPrice=null,page=null,consent=null,state='idle';
 const client=createFounderPricingClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl,newId});
 const tr=v=>v[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0];
 const line=(value)=>{const p=document.createElement('p');p.textContent=value;return p;};
 const resetConsent=()=>{n.Confirm.checked=false;consent=null;};
 const input=()=>({planId:n.Plan.value,revision:n.Revision.value,decision:n.Decision.value});
 const selected=()=>{const v=input(),h=page?.current;if(!verifiedPrice||!page||scope!==JSON.stringify([v.planId,v.revision])||verifiedPrice.planId!==v.planId||verifiedPrice.revision!==v.revision)return null;
  if(v.decision==='withdraw'&&(h?.decision!=='publish'||h.revision!==v.revision||h.amount!==verifiedPrice.amount||h.currency!==verifiedPrice.currency)||v.decision==='publish'&&h?.decision==='publish'&&h.revision===v.revision||!['publish','withdraw'].includes(v.decision))return null;
  return {...v,expectedAmount:verifiedPrice.amount,expectedCurrency:verifiedPrice.currency,expectedPreviousEventId:h?.eventId??null};
 };
 const fingerprint=()=>JSON.stringify([identity,selected()]);
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;scope=null;verifiedPrice=null;page=null;busy=false;state='idle';resetConsent();n.Plan.value='featured-single';n.Revision.value='';n.Decision.value='publish';}
  const v=input(),valid=plans.includes(v.planId)&&rev(v.revision),attempt=active?client.publicationStatus(v.planId):null,uncertain=attempt?.state==='unconfirmed';
  const ready=active&&!busy&&Boolean(selected())&&!uncertain;
  n.Controls.disabled=!active;
  for(const k of ['Plan','Revision','Decision'])n[k].disabled=!active||busy;
  n.Refresh.disabled=!active||busy||!plans.includes(v.planId);n.Inspect.disabled=!active||busy||!valid;
  n.Confirm.disabled=!ready;n.Submit.disabled=!ready||n.Confirm.checked!==true||consent!==fingerprint();
  n.Recover.disabled=!active||busy||!uncertain;n.Next.disabled=!active||busy||!page?.nextCursor||scope!==JSON.stringify([v.planId,v.revision]);
  for(const key of ['Status','Records','Current','Price'])n[key].replaceChildren();if(!active)return;
  n.Status.append(line(tr(messages[busy?'loading':uncertain?'uncertain':state])));
  if(!busy&&scope===JSON.stringify([v.planId,v.revision])){
   if(verifiedPrice)n.Price.append(line(tr(['Verified price revision','កំណែតម្លៃដែលបានផ្ទៀងផ្ទាត់','已核实价格版本'])+': '+verifiedPrice.revision+' · '+verifiedPrice.amount+' '+verifiedPrice.currency));
   if(page){const h=page.current;n.Current.append(line(h?[tr(['Current decision','ការសម្រេចបច្ចុប្បន្ន','当前决定']),h.decision,h.revision,h.amount+' '+h.currency,h.eventId].join(' · '):tr(['No current selection','មិនមានការជ្រើសរើស','暂无当前选择'])));
    for(const row of page.records)n.Records.append(line([row.decision,row.revision,row.amount+' '+row.currency,row.createdAt,row.eventId].join(' · ')));}
  }
  if(uncertain)n.Status.append(line(attempt.eventId));
 }
 async function run(kind){
  render();const control={refresh:n.Refresh,inspect:n.Inspect,submit:n.Submit,recover:n.Recover,next:n.Next}[kind];if(control.disabled||busy)return;
  const original=identity,v=input(),key=JSON.stringify([v.planId,v.revision]),choice=selected();
  if(kind==='submit'&&(!choice||consent!==fingerprint()||n.Confirm.checked!==true)){resetConsent();render();return;}
  const cursor=page?.nextCursor;busy=true;resetConsent();state='idle';render();
  try{
   if(kind==='submit'){await client.publicationDecision({...choice,confirmed:true});if(identity===original){state='recorded';page=null;verifiedPrice=null;}}
   else if(kind==='recover'){const attempt=client.publicationStatus(v.planId);if(attempt?.state!=='unconfirmed')throw Error('No original event');const result=await client.publicationHistory({planId:v.planId,eventId:attempt.eventId,limit:1});if(identity===original){scope=key;page=result;verifiedPrice=null;state=client.publicationStatus(v.planId)?.state==='recorded'?'recorded':'uncertain';}}
   else if(kind==='next'){const result=await client.publicationHistory({planId:v.planId,cursor});if(identity===original){page=result;state='ready';}}
   else if(kind==='refresh'){page=null;verifiedPrice=null;const result=await client.publicationHistory({planId:v.planId});if(identity===original){scope=key;page=result;state='idle';}}
   else{page=null;verifiedPrice=null;const prices=await client.history({planId:v.planId,revision:v.revision,limit:1});if(identity!==original)return;const result=await client.publicationHistory({planId:v.planId});if(identity===original){scope=key;page=result;verifiedPrice=prices.records[0]??null;state=verifiedPrice?'ready':'missing';}}
  }catch{if(identity===original){state='error';page=null;verifiedPrice=null;}}
  finally{if(identity===original){busy=false;render();}}
 }
 const listeners=[],bind=(el,event,fn)=>{el.addEventListener(event,fn);listeners.push(()=>el.removeEventListener(event,fn));};
 const change=()=>{resetConsent();scope=null;verifiedPrice=null;page=null;state='idle';render();};
 bind(n.Plan,'change',change);bind(n.Revision,'input',change);bind(n.Decision,'change',()=>{resetConsent();render();});
 bind(n.Confirm,'change',()=>{consent=n.Confirm.checked===true?fingerprint():null;render();});
 for(const [kind,el] of Object.entries({refresh:n.Refresh,inspect:n.Inspect,submit:n.Submit,recover:n.Recover,next:n.Next}))bind(el,'click',()=>run(kind));
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const remove of listeners)remove();render();}});
}
