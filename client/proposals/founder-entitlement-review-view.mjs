// Founder review interface, not a promotion activation interface.
import {createFounderEntitlementReviewClient} from './founder-entitlement-review-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reason=v=>typeof v==='string'&&v.trim().length>=10&&v.trim().length<=500&&!/[\x00-\x1f\x7f]/.test(v);
const decisions={eligible_for_further_review:['Eligible for further review','មានសិទ្ធិពិនិត្យបន្ថែម','符合进一步审核条件'],defer:['Defer','ពន្យារ','暂缓'],reject:['Reject','បដិសេធ','拒绝']};
const messages={
 lifecycle:['Lifecycle assessment only. Inspect fresh evidence before deciding.','វាយតម្លៃវដ្តសេវាប៉ុណ្ណោះ។ សូមពិនិត្យភស្តុតាងថ្មីមុនសម្រេច។','仅供生命周期评估，决定前请重新检查证据。'],
 idle:['Inspect exact promotion evidence.','ពិនិត្យភស្តុតាងផ្សព្វផ្សាយជាក់លាក់។','检查指定推广证据。'],
 busy:['Loading…','កំពុងផ្ទុក…','正在加载…'],
 ready:['Review only. No payment or promotion activation.','សម្រាប់ពិនិត្យប៉ុណ្ណោះ។ មិនបើកការទូទាត់ ឬការផ្សព្វផ្សាយទេ។','仅供审核，不启用支付或推广。'],
 history:['Audit history is read-only. Inspect again before deciding.','ប្រវត្តិសវនកម្មសម្រាប់អានប៉ុណ្ណោះ។ សូមពិនិត្យម្តងទៀតមុនសម្រេច។','审计历史仅供读取，决定前请重新检查。'],
 recorded:['Decision recorded. Inspect again before another decision.','បានកត់ត្រាការសម្រេច។ សូមពិនិត្យម្តងទៀត។','决定已记录，再次决定前请重新检查。'],
 uncertain:['Outcome unconfirmed. Recover the original event; do not resubmit.','លទ្ធផលមិនទាន់បញ្ជាក់។ សូមស្វែងរកព្រឹត្តិការណ៍ដើម។','结果未确认，请恢复原事件，不要重复提交。'],
 error:['Review unavailable. Inspect again.','មិនអាចពិនិត្យបាន។ សូមពិនិត្យម្តងទៀត។','审核暂不可用，请重新检查。']
};
const blockers={
 company_not_eligible:['Company not eligible','ក្រុមហ៊ុនមិនមានសិទ្ធិ','公司不符合条件'],
 quotation_cancelled:['Quotation cancelled','សម្រង់តម្លៃត្រូវបានបោះបង់','报价已取消'],
 price_not_current:['Price is not current','តម្លៃមិនបច្ចុប្បន្ន','价格已变更'],
 target_not_approved:['Target not approved','គោលដៅមិនទាន់អនុម័ត','目标未获批准'],
 existing_promotion_requires_review:['Existing promotion requires review','ការផ្សព្វផ្សាយដែលមានស្រាប់ត្រូវការពិនិត្យ','现有推广需要审核'],
 target_expired:['Target expired','គោលដៅផុតកំណត់','目标已过期'],
 subscription_review_required:['Subscription review required','ត្រូវការពិនិត្យការជាវ','需要订阅审核']
};
export function mountFounderEntitlementReviewView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,newId}={}){
 const names=['Controls','Company','Request','Target','Kind','Inspect','History','Next','Recover','Decision','Reason','Confirm','Submit','Status','Evidence','Records'];
 const n=Object.fromEntries(names.map(k=>[k,document.getElementById('founderEntitlement'+k)]));
 if(names.some(k=>!n[k]))throw Error('Promotion review controls missing');
 const lifeButton=document.getElementById('founderEntitlementLifecycle'),lifeDays=document.getElementById('founderEntitlementNoticeDays'),lifeOut=document.getElementById('founderEntitlementLifecycleResult');
 const hasLifecycle=[lifeButton,lifeDays,lifeOut].every(Boolean);
 let destroyed=false,identity=null,busy=false,snapshot=null,page=null,scopeKey=null,consent=null,state='idle',epoch=0,life=null;
 const horizon=()=>hasLifecycle&&/^(?:[1-9]|[12][0-9]|30)$/.test(lifeDays.value)?Number(lifeDays.value):null;
 const client=createFounderEntitlementReviewClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl,newId});
 const tr=v=>v[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0];
 const line=v=>{const p=document.createElement('p');p.textContent=v;return p;};
 const scope=()=>({companyId:n.Company.value,requestId:n.Request.value,targetId:n.Target.value,targetKind:n.Kind.value});
 const key=s=>JSON.stringify([s.companyId,s.requestId,s.targetKind,s.targetId]);
 const valid=s=>[s.companyId,s.requestId,s.targetId].every(id)&&['job','advertisement'].includes(s.targetKind);
 const clearConsent=()=>{n.Confirm.checked=false;consent=null;};
 const reset=()=>{snapshot=null;page=null;life=null;scopeKey=null;state='idle';clearConsent();n.Reason.value='';};
 const payload=()=>{const s=scope(),d=n.Decision.value,r=n.Reason.value;
  if(!snapshot||scopeKey!==key(s)||!Object.hasOwn(decisions,d)||!reason(r)||d==='eligible_for_further_review'&&!snapshot.readiness.eligibleForFurtherReview)return null;
  return {...s,expectedFingerprint:snapshot.evidenceFingerprint,expectedPreviousEventId:snapshot.previousEventId,decision:d,reason:r.trim()};
 };
 const fingerprint=()=>JSON.stringify([identity,payload()]);
 function render(){
  const active=client.sync(),session=active?getSession():null,next=session?session.owner+':'+session.generation:null;
  if(next!==identity||!next){if(next!==identity)epoch++;identity=next;busy=false;reset();n.Company.value='';n.Request.value='';n.Target.value='';n.Kind.value='job';n.Decision.value='defer';if(hasLifecycle)lifeDays.value='7';}
  const s=scope(),ok=valid(s),attempt=active&&ok?client.status(s):null,uncertain=attempt?.state==='unconfirmed';
  const ready=active&&!busy&&!uncertain&&state==='ready'&&Boolean(payload());
  n.Controls.disabled=!active;
  for(const k of ['Company','Request','Target','Kind','Decision','Reason'])n[k].disabled=!active||busy;
  for(const k of ['Inspect','History'])n[k].disabled=!active||busy||!ok;
  if(hasLifecycle){lifeDays.disabled=!active||busy;lifeButton.disabled=!active||busy||!ok||horizon()===null;lifeOut.replaceChildren();}
  n.Next.disabled=!active||busy||!page?.nextCursor||scopeKey!==key(s);
  n.Recover.disabled=!active||busy||!uncertain;
  n.Confirm.disabled=!ready;n.Submit.disabled=!ready||!n.Confirm.checked||consent!==fingerprint();
  for(const k of ['Status','Evidence','Records'])n[k].replaceChildren();if(!active)return;
  n.Status.append(line(tr(messages[busy?'busy':uncertain?'uncertain':state])));
  if(uncertain)n.Status.append(line(attempt.eventId));
  if(!busy&&scopeKey===key(s)){
   if(snapshot){const q=snapshot.quote,t=snapshot.target,a=snapshot.readiness;
    n.Evidence.append(line([q.planId,q.priceRevision,q.amount+' '+q.currency,q.status,t.status].join(' · ')));
    n.Evidence.append(line(t.id),line(snapshot.evidenceFingerprint));
    if(t.expiresAt)n.Evidence.append(line(t.expiresAt));
    for(const b of a.blockers)n.Evidence.append(line(tr(blockers[b])));
   }
   if(hasLifecycle&&life&&life.noticeDays===horizon()){
    const windows={ended:['Target ended','គោលដៅបានបញ្ចប់','对象已结束'],scheduled:['Target scheduled','គោលដៅបានកំណត់ពេល','对象已排期'],no_expiry_recorded:['No target expiry recorded','មិនមានថ្ងៃផុតកំណត់គោលដៅ','未记录对象到期日'],expiring_within_horizon:['Target expiring soon','គោលដៅជិតផុតកំណត់','对象即将到期'],not_due:['Target expiry not due','គោលដៅមិនទាន់ជិតផុតកំណត់','对象尚未临近到期']};
    const renewals={not_recurring:['Not recurring','មិនមែនសេវាបន្ត','非周期性服务'],quotation_cancelled:blockers.quotation_cancelled,current_review_blocked:['Current review blocked','ការពិនិត្យបច្ចុប្បន្នត្រូវបានរារាំង','当前审核受阻'],founder_review_required:['Founder review required','ត្រូវការស្ថាបនិកពិនិត្យ','需要创始人审核'],historical_review_rejected:['Historical review rejected','ការពិនិត្យពីមុនត្រូវបានបដិសេធ','历史审核已拒绝'],historical_review_deferred:['Historical review deferred','ការពិនិត្យពីមុនត្រូវបានពន្យារ','历史审核已暂缓'],verified_service_period_required:['Verified paid service period required','ត្រូវការផ្ទៀងផ្ទាត់រយៈពេលសេវាបង់ប្រាក់','需要已验证的付费服务期限']};
    lifeOut.append(line(tr(windows[life.targetWindow])),line(tr(renewals[life.renewalReview])));
    if(life.targetStartsAt)lifeOut.append(line(tr(['Target start: ','គោលដៅចាប់ផ្តើម៖ ','对象开始：'])+life.targetStartsAt));
    if(life.targetExpiresAt)lifeOut.append(line(tr(['Target expiry: ','គោលដៅផុតកំណត់៖ ','对象到期：'])+life.targetExpiresAt));
    if(life.targetExpiryReviewNeeded)lifeOut.append(line(tr(['Target expiry review needed','ត្រូវការពិនិត្យថ្ងៃផុតកំណត់គោលដៅ','需要审核对象到期'])));
    for(const b of life.currentBlockers)lifeOut.append(line(tr(blockers[b])));
    lifeOut.append(line(tr(['No paid service period verified; no renewal, activation or notification sent.','មិនបានផ្ទៀងផ្ទាត់រយៈពេលសេវាបង់ប្រាក់ ឬបន្ត បើកសេវា និងផ្ញើការជូនដំណឹងទេ។','未验证付费服务期限，未续订、启用或发送通知。'])));
   }
   if(page){if(page.current)n.Records.append(line(tr(['Current decision','ការសម្រេចបច្ចុប្បន្ន','当前决定'])+' · '+tr(decisions[page.current.decision])+' · '+page.current.eventId));
    for(const r of page.records)n.Records.append(line([tr(decisions[r.decision]),r.reason,r.createdAt,r.eventId].join(' · ')));
   }
  }
 }
 async function run(kind){
  render();const control={inspect:n.Inspect,history:n.History,next:n.Next,recover:n.Recover,submit:n.Submit,lifecycle:lifeButton}[kind];
  if(!control||control.disabled||busy)return;
  const s=scope(),k=key(s),original=epoch,choice=payload(),cursor=page?.nextCursor,noticeDays=horizon(),attempt=kind==='recover'?client.status(s):null;
  if(kind==='submit'&&(!choice||!n.Confirm.checked||consent!==fingerprint()))return;
  busy=true;clearConsent();snapshot=null;page=null;life=null;scopeKey=null;state='idle';render();
  const stillCurrent=()=>!destroyed&&epoch===original&&key(scope())===k;
  try{
   if(kind==='inspect'){const result=await client.inspect(s);if(stillCurrent()){snapshot=result;scopeKey=k;state='ready';}}
   else if(kind==='lifecycle'){const result=await client.lifecycle({...s,noticeDays});if(stillCurrent()&&horizon()===noticeDays){life=result;scopeKey=k;state='lifecycle';}}
   else if(kind==='submit'){await client.decide({...choice,confirmed:true});if(stillCurrent()){state='recorded';n.Reason.value='';}}
   else{if(kind==='recover'&&attempt?.state!=='unconfirmed')throw Error('No uncertain event');
    const result=await client.history({...s,...(kind==='next'?{cursor}:kind==='recover'?{eventId:attempt.eventId,limit:1}:{})});
    if(stillCurrent()){page=result;scopeKey=k;state=kind==='recover'&&client.status(s)?.state==='recorded'?'recorded':'history';if(state==='recorded')n.Reason.value='';}
   }
  }catch{if(stillCurrent())state='error';}
  finally{if(!destroyed&&epoch===original){busy=false;render();}}
 }
 const listeners=[],bind=(el,event,fn)=>{el.addEventListener(event,fn);listeners.push(()=>el.removeEventListener(event,fn));};
 for(const k of ['Company','Request','Target','Kind'])bind(n[k],k==='Kind'?'change':'input',()=>{reset();render();});
 for(const [el,event] of [[n.Decision,'change'],[n.Reason,'input']])bind(el,event,()=>{clearConsent();render();});
 bind(n.Confirm,'change',()=>{consent=n.Confirm.checked?fingerprint():null;render();});
 for(const [kind,el] of Object.entries({inspect:n.Inspect,history:n.History,next:n.Next,recover:n.Recover,submit:n.Submit}))bind(el,'click',()=>run(kind));
 if(hasLifecycle){bind(lifeButton,'click',()=>run('lifecycle'));bind(lifeDays,'input',()=>{life=null;clearConsent();snapshot=null;scopeKey=null;state='idle';render();});}
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const remove of listeners)remove();render();}});
}
