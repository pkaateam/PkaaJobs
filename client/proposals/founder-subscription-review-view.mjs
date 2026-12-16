// Founder-only subscription review interface; review decisions never grant entitlements.
import {createFounderSubscriptionReviewClient} from './founder-subscription-review-client.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const validReason=v=>typeof v==='string'&&v.trim().length>=10&&v.trim().length<=500&&!/[\x00-\x1f\x7f]/.test(v);
const messages={
 idle:['Load the exact company and quotation.','ផ្ទុកក្រុមហ៊ុន និងសម្រង់តម្លៃជាក់លាក់។','加载指定公司及报价。'],
 loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],
 ready:['Review the quotation and confirm a decision.','ពិនិត្យសម្រង់តម្លៃ និងបញ្ជាក់ការសម្រេច។','审核报价并确认决定。'],
 recorded:['Review decision recorded; reload before another decision.','បានកត់ត្រាការសម្រេច។ សូមផ្ទុកឡើងវិញ។','审核决定已记录，请刷新后再操作。'],
 uncertain:['Outcome unconfirmed. Check the original event; do not submit again.','លទ្ធផលមិនទាន់បញ្ជាក់។ ពិនិត្យព្រឹត្តិការណ៍ដើម។','结果未确认，请核查原事件，不要重复提交。'],
 error:['Review unavailable. Reload the quotation.','មិនអាចពិនិត្យបាន។ សូមផ្ទុកសម្រង់តម្លៃឡើងវិញ។','审核暂不可用，请重新加载报价。']
};
const decisions={eligible_for_review:['Eligible for further review','មានសិទ្ធិសម្រាប់ការពិនិត្យបន្ថែម','符合进一步审核条件'],defer:['Defer','ពន្យារការសម្រេច','暂缓'],reject:['Reject','បដិសេធ','拒绝']};
// Contextual guidance is presentation-only: it describes the reviewed quotation,
// never a customer's active subscription, payment, usage balance or entitlement.
const guidance={
 pending:['Review the current quotation before making a decision.','សូមពិនិត្យសម្រង់តម្លៃបច្ចុប្បន្នមុនសម្រេច។','请先审核当前报价，再作决定。'],
 eligible_for_review:['Eligible for further review only. Verify remaining prerequisites before any separate activation decision.','មានសិទ្ធិសម្រាប់ការពិនិត្យបន្ថែមប៉ុណ្ណោះ។ ផ្ទៀងផ្ទាត់លក្ខខណ្ឌដែលនៅសល់មុនសម្រេចបើកដំណើរការដោយឡែក។','仅符合进一步审核条件。作出单独启用决定前，请核实其余前提条件。'],
 defer:['Review deferred. Gather the required evidence and reload the quotation before deciding again.','ការពិនិត្យត្រូវបានពន្យារ។ ប្រមូលភស្តុតាងដែលត្រូវការ និងផ្ទុកសម្រង់តម្លៃឡើងវិញមុនសម្រេចម្ដងទៀត។','审核已暂缓。再次决定前，请收集所需证据并重新加载报价。'],
 reject:['Review rejected. This quotation does not grant benefits.','ការពិនិត្យត្រូវបានបដិសេធ។ សម្រង់តម្លៃនេះមិនផ្ដល់អត្ថប្រយោជន៍ទេ។','审核已拒绝。此报价不授予权益。'],
 cancelled:['Quotation cancelled. Do not treat it as an active subscription.','សម្រង់តម្លៃត្រូវបានបោះបង់។ កុំចាត់ទុកថាជាការជាវសកម្ម។','报价已取消。请勿将其视为有效订阅。'],
 boundary:['Review only. No payment, subscription activation, benefit grant or automatic renewal.','សម្រាប់ពិនិត្យប៉ុណ្ណោះ។ មិនមានការទូទាត់ ការបើកការជាវ ការផ្ដល់អត្ថប្រយោជន៍ ឬការបន្តដោយស្វ័យប្រវត្តិទេ។','仅供审核。不会付款、启用订阅、授予权益或自动续订。']
};
export function mountFounderSubscriptionReviewView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,newId}={}){
 const names=['Controls','Company','Request','Load','Decision','Reason','Confirm','Submit','Recover','Next','Status','Quote','Current','Records'];
 const n=Object.fromEntries(names.map(k=>[k,document.getElementById('founderSubscription'+k)]));
 if(names.some(k=>!n[k]))throw Error('Subscription review controls missing');
 let destroyed=false,identity=null,busy=false,page=null,scope=null,consent=null,state='idle';
 const client=createFounderSubscriptionReviewClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl,newId});
 const tr=v=>v[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0];
 const line=v=>{const p=document.createElement('p');p.textContent=v;return p;};
 const selection=()=>({companyId:n.Company.value,requestId:n.Request.value});
 const key=v=>JSON.stringify([v.companyId,v.requestId]);
 const resetConsent=()=>{n.Confirm.checked=false;consent=null;};
 const payload=()=>{const v=selection(),q=page?.quote,d=n.Decision.value,r=n.Reason.value;
  if(!q||scope!==key(v)||q.companyId!==v.companyId||q.requestId!==v.requestId||!Object.hasOwn(decisions,d)||!validReason(r)||d==='eligible_for_review'&&q.status!=='quote_review')return null;
  return {...v,planId:q.planId,priceRevision:q.priceRevision,expectedAmount:q.amount,expectedCurrency:q.currency,expectedStatus:q.status,expectedPreviousEventId:page.current?.eventId??null,decision:d,reason:r.trim()};
 };
 const fingerprint=()=>JSON.stringify([identity,payload()]);
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;busy=false;page=null;scope=null;state='idle';resetConsent();n.Company.value='';n.Request.value='';n.Decision.value='defer';n.Reason.value='';}
  const v=selection(),valid=uuid(v.companyId)&&uuid(v.requestId),attempt=active&&valid?client.status(v.companyId,v.requestId):null,uncertain=attempt?.state==='unconfirmed';
  const ready=active&&!busy&&state==='ready'&&Boolean(payload())&&!uncertain;
  n.Controls.disabled=!active;
  for(const k of ['Company','Request','Decision','Reason'])n[k].disabled=!active||busy;
  n.Load.disabled=!active||busy||!valid;n.Confirm.disabled=!ready;n.Submit.disabled=!ready||n.Confirm.checked!==true||consent!==fingerprint();
  n.Recover.disabled=!active||busy||!uncertain;n.Next.disabled=!active||busy||!page?.nextCursor||scope!==key(v);
  for(const k of ['Status','Quote','Current','Records'])n[k].replaceChildren();if(!active)return;
  n.Status.append(line(tr(messages[busy?'loading':uncertain?'uncertain':state])));
  if(uncertain)n.Status.append(line(attempt.eventId));
  if(!busy&&page&&scope===key(v)){
   const q=page.quote;const quoteState=q.status==='cancelled'?tr(['Cancelled','បានបោះបង់','已取消']):tr(['Awaiting quotation review','រង់ចាំការពិនិត្យសម្រង់តម្លៃ','等待报价审核']);
   n.Quote.append(line([q.planId,q.priceRevision,q.amount+' '+q.currency,quoteState].join(' · ')));
   const c=page.current;
   const guidanceKey=q.status==='cancelled'?'cancelled':c?.decision??'pending';
   n.Quote.append(line(tr(guidance.boundary)),line(tr(guidance[guidanceKey])));
   n.Current.append(line(c?[tr(decisions[c.decision]),c.eventId,c.reason].join(' · '):tr(['No review decision','មិនមានការសម្រេច','暂无审核决定'])));
   for(const r of page.records)n.Records.append(line([tr(decisions[r.decision]),r.reason,r.createdAt,r.eventId].join(' · ')));
  }
 }
 async function run(kind){
  const choice=payload(),approved=n.Confirm.checked===true&&consent===fingerprint();render();
  const control={load:n.Load,submit:n.Submit,recover:n.Recover,next:n.Next}[kind];
  if(control.disabled||busy){if(kind==='submit'&&!approved){resetConsent();render();}return;}
  if(kind==='submit'&&(!choice||!approved)){resetConsent();render();return;}
  const original=identity,v=selection(),k=key(v),cursor=page?.nextCursor;busy=true;resetConsent();state='idle';render();
  try{
   if(kind==='submit'){await client.decide({...choice,confirmed:true});if(identity===original){page=null;state='recorded';n.Reason.value='';}}
   else{
    const attempt=kind==='recover'?client.status(v.companyId,v.requestId):null;
    if(kind==='recover'&&attempt?.state!=='unconfirmed')throw Error('No original event');
    const result=await client.history({...v,...(kind==='next'?{cursor}:kind==='recover'?{eventId:attempt.eventId,limit:1}:{})});
    if(identity===original&&key(selection())===k){scope=k;page=result;state=kind==='recover'&&client.status(v.companyId,v.requestId)?.state==='recorded'?'recorded':'ready';if(state==='recorded')n.Reason.value='';}
   }
  }catch{if(identity===original){state='error';page=null;}}
  finally{if(identity===original){busy=false;render();}}
 }
 const listeners=[],bind=(el,event,fn)=>{el.addEventListener(event,fn);listeners.push(()=>el.removeEventListener(event,fn));};
 const changeScope=()=>{resetConsent();page=null;scope=null;state='idle';n.Reason.value='';render();};
 bind(n.Company,'input',changeScope);bind(n.Request,'input',changeScope);
 for(const [el,event] of [[n.Decision,'change'],[n.Reason,'input']])bind(el,event,()=>{resetConsent();render();});
 bind(n.Confirm,'change',()=>{consent=n.Confirm.checked===true?fingerprint():null;render();});
 for(const [kind,el] of Object.entries({load:n.Load,submit:n.Submit,recover:n.Recover,next:n.Next}))bind(el,'click',()=>run(kind));
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const remove of listeners)remove();render();}});
}
