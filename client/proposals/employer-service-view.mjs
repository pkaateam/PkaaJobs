// Employer quote view, explicitly gated and never auto-mounted.
// Remote catalog is the default; injected getCatalog remains available for isolated fixtures.
import {createEmployerServiceClient} from './employer-service-client.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const planIds=['free-employer','featured-single','featured-weekly','sponsorship-monthly'];
const messages={
 choose:['Select a verified company and available service.','ជ្រើសក្រុមហ៊ុនដែលបានផ្ទៀងផ្ទាត់ និងសេវាដែលមាន។','请选择已验证公司和可用服务。'],
 unavailable:['Service is unavailable.','សេវាមិនទាន់មានទេ។','服务暂不可用。'],
 loading:['Submitting quotation request…','កំពុងបញ្ជូនសំណើសម្រង់តម្លៃ…','正在提交报价申请…'],
 recorded:['Request recorded for review. No payment or activation.','បានកត់ត្រាសំណើសម្រាប់ពិនិត្យ។ មិនមានការទូទាត់ ឬបើកសេវាទេ។','申请已记录，等待审核。未付款或激活。'],
 unconfirmed:['Outcome unconfirmed. Review request history before retrying.','មិនទាន់បញ្ជាក់លទ្ធផល។ សូមពិនិត្យប្រវត្តិសំណើមុនព្យាយាមម្តងទៀត។','结果未确认。重试前请查看申请历史。'],
 cancelled:['Request cancelled. No service was activated.','បានលុបចោលសំណើ។ មិនបានបើកសេវាទេ។','申请已取消。未激活服务。'],
 error:['Request unavailable. Refresh verified company and service information.','មិនអាចស្នើបាន។ សូមផ្ទុកព័ត៌មានក្រុមហ៊ុន និងសេវាឡើងវិញ។','无法提交申请。请刷新已验证公司与服务信息。']
};
export function mountEmployerServiceView({enabled=false,origin,document,getSession,ensureSession,getCatalog,getLocale=()=> 'en',fetchImpl,newId}={}){
 if(typeof document?.getElementById!=='function'||(getCatalog!==undefined&&typeof getCatalog!=='function'))throw Error('Trusted employer view dependencies required');
 const el=id=>document.getElementById('employerCommercial'+id);
 const group=el('Controls'),company=el('Company'),plan=el('Plan'),button=el('Request'),out=el('Status');
 if([group,company,plan,button,out].some(v=>!v))throw Error('Employer service controls missing');
 const client=createEmployerServiceClient({enabled,origin,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl,newId});
 let identity=null,busy=false,destroyed=false,error=false,displayedQuote=null;
 const remoteCatalog=getCatalog===undefined,refreshButton=el('Refresh');
 let catalogScope=null,catalogPage=null,catalogBusy=false,catalogError=false;
 const historyGroup=document.getElementById('employerHistoryControls'),historyFilter=document.getElementById('employerHistoryFilter'),historyLoad=document.getElementById('employerHistoryLoad'),historyNext=document.getElementById('employerHistoryNext'),historyRecover=document.getElementById('employerHistoryRecover'),historyOut=document.getElementById('employerHistoryRecords');
 const hasHistory=[historyGroup,historyFilter,historyLoad,historyNext,historyRecover,historyOut].every(Boolean);
 let historyScope=null,historyPage=null,historyError=false,historyBusy=false,historyLookup=false;
 const cancelGroup=document.getElementById('employerCancellationControls'),cancelRequest=document.getElementById('employerCancellationRequest'),cancelReason=document.getElementById('employerCancellationReason'),cancelConfirm=document.getElementById('employerCancellationConfirm'),cancelSubmit=document.getElementById('employerCancellationSubmit'),cancelOut=document.getElementById('employerCancellationStatus');
 const hasCancel=[cancelGroup,cancelRequest,cancelReason,cancelConfirm,cancelSubmit,cancelOut].every(Boolean);
 let cancelScope=null,cancelError=false;
 const subGroup=document.getElementById('employerSubscriptionControls'),subRequest=document.getElementById('employerSubscriptionRequest'),subLoad=document.getElementById('employerSubscriptionLoad'),subOut=document.getElementById('employerSubscriptionStatus');
 const hasSubscription=[subGroup,subRequest,subLoad,subOut].every(Boolean);
 let subScope=null,subResult=null,subError=false;
 const entGroup=document.getElementById('employerEntitlementControls'),entRequest=document.getElementById('employerEntitlementRequest'),entTarget=document.getElementById('employerEntitlementTarget'),entLoad=document.getElementById('employerEntitlementLoad'),entOut=document.getElementById('employerEntitlementStatus');
 const hasEntitlement=[entGroup,entRequest,entTarget,entLoad,entOut].every(Boolean);
 const lifeDays=document.getElementById('employerEntitlementNoticeDays'),lifeLoad=document.getElementById('employerEntitlementLifecycle'),lifeOut=document.getElementById('employerEntitlementLifecycleResult');
 const hasLifecycle=hasEntitlement&&[lifeDays,lifeLoad,lifeOut].every(Boolean);
 const horizon=()=>hasLifecycle&&/^(?:[1-9]|[12][0-9]|30)$/.test(lifeDays.value)?Number(lifeDays.value):null;
 let entScope=null,entResult=null,entError=false,entHistoryScope=null,lifeResult=null,lifeError=false;
 function resetEntitlement(){entResult=null;entError=false;lifeResult=null;lifeError=false;}
 const entitlementRows=()=>historyScope&&!historyError?(historyPage?.records||[]).filter(r=>r.planId!=='free-employer'):[];
 const entitlementKey=(row,target)=>row&&uuid(target)?JSON.stringify([historyScope,row.requestId,row.planId,row.status,row.priceRevision,row.amount,row.currency,target]):null;
 function renderEntitlement(){
  if(!hasEntitlement)return;
  if(entHistoryScope!==historyScope){entHistoryScope=historyScope;entRequest.value='';entTarget.value='';entScope=null;if(hasLifecycle)lifeDays.value='7';resetEntitlement();}
  const rows=entitlementRows(),old=entRequest.value;
  entRequest.replaceChildren(option('',tr(['Choose paid-service quotation','ជ្រើសសំណើសេវាបង់ប្រាក់','选择付费服务报价'])),...rows.map(r=>option(r.requestId,r.requestId+' · '+r.planId)));
  entRequest.value=rows.some(r=>r.requestId===old)?old:'';
  const row=rows.find(r=>r.requestId===entRequest.value),key=entitlementKey(row,entTarget.value);
  if(key!==entScope){entScope=key;resetEntitlement();}
  const locked=!historyScope||busy||historyBusy||catalogBusy;
  entGroup.disabled=!historyScope||!rows.length;entRequest.disabled=locked||!rows.length;entTarget.disabled=locked||!row;entLoad.disabled=locked||!key;
  if(hasLifecycle){lifeDays.disabled=locked||!row;lifeLoad.disabled=locked||!key||horizon()===null;lifeOut.replaceChildren();}
  entOut.replaceChildren();if(!historyScope||historyBusy||!row||!key)return;
  if(hasLifecycle){
   const addLife=v=>{const p=document.createElement('p');p.textContent=v;lifeOut.append(p);};
   const windows={ended:['Target ended','គោលដៅបានបញ្ចប់','对象已结束'],scheduled:['Target scheduled','គោលដៅបានកំណត់ពេល','对象已排期'],no_expiry_recorded:['No target expiry recorded','មិនមានថ្ងៃផុតកំណត់គោលដៅ','未记录对象到期日'],expiring_within_horizon:['Target expiring soon','គោលដៅជិតផុតកំណត់','对象即将到期'],not_due:['Target expiry not due','គោលដៅមិនទាន់ជិតផុតកំណត់','对象尚未临近到期']};
   const renewals={not_recurring:['Not recurring','មិនមែនសេវាបន្ត','非周期性服务'],quotation_cancelled:['Quotation cancelled','សំណើត្រូវបានលុបចោល','报价已取消'],target_ended:['Target ended','គោលដៅបានបញ្ចប់','对象已结束'],founder_review_required:['Founder review required','ត្រូវការស្ថាបនិកពិនិត្យ','需要创始人审核'],historical_review_rejected:['Historical review rejected','ការពិនិត្យពីមុនត្រូវបានបដិសេធ','历史审核已拒绝'],historical_review_deferred:['Historical review deferred','ការពិនិត្យពីមុនត្រូវបានពន្យារ','历史审核已暂缓'],verified_service_period_required:['Verified paid service period required','ត្រូវការផ្ទៀងផ្ទាត់រយៈពេលសេវាបង់ប្រាក់','需要已验证的付费服务期限']};
   if(lifeError)addLife(tr(['Lifecycle review unavailable. Refresh the quotation and target.','មិនអាចពិនិត្យវដ្តសេវាបាន។ សូមផ្ទុកសំណើ និងគោលដៅឡើងវិញ។','生命周期审核暂不可用，请刷新报价及对象。']));
   else if(lifeResult&&lifeResult.noticeDays===horizon()){
    addLife(tr(windows[lifeResult.targetWindow]));addLife(tr(renewals[lifeResult.renewalReview]));
    addLife(lifeResult.quotedPrice.amount+' '+lifeResult.quotedPrice.currency+' · '+lifeResult.quotedPrice.revision);
    if(lifeResult.targetStartsAt)addLife(tr(['Target start: ','គោលដៅចាប់ផ្តើម៖ ','对象开始：'])+lifeResult.targetStartsAt);
    if(lifeResult.targetExpiresAt)addLife(tr(['Target expiry: ','គោលដៅផុតកំណត់៖ ','对象到期：'])+lifeResult.targetExpiresAt);
    if(lifeResult.targetExpiryReviewNeeded)addLife(tr(['Target expiry review needed','ត្រូវការពិនិត្យថ្ងៃផុតកំណត់គោលដៅ','需要审核对象到期']));
    addLife(tr(['No paid service period verified; no renewal, activation or notification sent.','មិនបានផ្ទៀងផ្ទាត់រយៈពេលសេវាបង់ប្រាក់ ឬបន្ត បើកសេវា និងផ្ញើការជូនដំណឹងទេ។','未验证付费服务期限，未续订、启用或发送通知。']));
   }
  }
  const add=v=>{const p=document.createElement('p');p.textContent=v;entOut.append(p);};
  if(entError)add(tr(['Entitlement review unavailable. Refresh the quotation and target.','មិនអាចពិនិត្យសិទ្ធិសេវាបាន។ សូមផ្ទុកសំណើ និងគោលដៅឡើងវិញ។','权益审核暂不可用，请刷新报价及对象。']));
  else if(entResult){
   const labels={not_reviewed:['Not reviewed','មិនទាន់ពិនិត្យ','尚未审核'],quotation_cancelled:['Quotation cancelled','សំណើត្រូវបានលុបចោល','报价已取消'],further_review_required:['Further review required','ត្រូវការពិនិត្យបន្ថែម','需要进一步审核'],review_deferred:['Review deferred','ការពិនិត្យត្រូវបានពន្យារ','审核暂缓'],review_rejected:['Review rejected','ការពិនិត្យត្រូវបានបដិសេធ','审核被拒绝']};
   add(tr(labels[entResult.reviewStatus]));add(entResult.quotedPrice.amount+' '+entResult.quotedPrice.currency+' · '+entResult.quotedPrice.revision);
   if(entResult.lastReviewedAt)add(entResult.lastReviewedAt);
   add(tr(['Historical review only. Current eligibility is not verified; no entitlement, payment or promotion is activated.','ប្រវត្តិពិនិត្យប៉ុណ្ណោះ។ មិនបានបញ្ជាក់សិទ្ធិបច្ចុប្បន្ន ឬបើកសេវា ការទូទាត់ និងការផ្សព្វផ្សាយទេ។','仅为历史审核记录，当前资格未验证；未授予权益、付款或启用推广。']));
  }
 }
 async function loadEntitlement(){
  if(!hasEntitlement||entLoad.disabled||busy||historyBusy||catalogBusy)return;
  const row=entitlementRows().find(r=>r.requestId===entRequest.value),targetId=entTarget.value,selection=entitlementKey(row,targetId),scope=historyScope,companyId=company.value;
  if(!selection||selection!==entScope)return;
  const targetKind=row.planId==='sponsorship-monthly'?'advertisement':'job';
  resetEntitlement();historyBusy=true;render();
  try{const result=await client.entitlementReviewStatus({companyId,requestId:row.requestId,targetKind,targetId});
   if(historyScope===scope&&entScope===selection){
    if(result.companyId!==companyId||result.requestId!==row.requestId||result.targetId!==targetId||result.targetKind!==targetKind||result.planId!==row.planId||result.quoteStatus!==row.status||result.quotedPrice.revision!==row.priceRevision||result.quotedPrice.amount!==row.amount||result.quotedPrice.currency!==row.currency)throw Error('Quotation changed; refresh history');
    entResult=result;
   }
  }catch{if(historyScope===scope&&entScope===selection)entError=true;}
  finally{if(historyScope===scope){historyBusy=false;render();}}
 }
 async function loadLifecycle(){
  if(!hasLifecycle||lifeLoad.disabled||busy||historyBusy||catalogBusy)return;
  const row=entitlementRows().find(r=>r.requestId===entRequest.value),targetId=entTarget.value,selection=entitlementKey(row,targetId),scope=historyScope,companyId=company.value,noticeDays=horizon();
  if(!selection||selection!==entScope||noticeDays===null)return;
  const targetKind=row.planId==='sponsorship-monthly'?'advertisement':'job';
  resetEntitlement();historyBusy=true;render();
  const stillCurrent=()=>!destroyed&&historyScope===scope&&entScope===selection&&horizon()===noticeDays;
  try{
   const result=await client.lifecycleReview({companyId,requestId:row.requestId,targetKind,targetId,noticeDays});
   if(stillCurrent()){
    if(result.companyId!==companyId||result.requestId!==row.requestId||result.targetId!==targetId||result.targetKind!==targetKind||result.planId!==row.planId||result.quoteStatus!==row.status||result.quotedPrice.revision!==row.priceRevision||result.quotedPrice.amount!==row.amount||result.quotedPrice.currency!==row.currency||result.noticeDays!==noticeDays)throw Error('Quotation changed; refresh history');
    lifeResult=result;
   }
  }catch{if(stillCurrent())lifeError=true;}
  finally{if(historyScope===scope){historyBusy=false;render();}}
 }
 const lifecycleChange=()=>{lifeResult=null;lifeError=false;render();};
 const entitlementChange=()=>{resetEntitlement();render();};
 const tr=v=>v[getLocale()==='km'?1:['zh','zh-Hans'].includes(getLocale())?2:0];
 const option=(value,label)=>{const item=document.createElement('option');item.value=value;item.textContent=label;return item;};
 function current(){
  const s=getSession();
  return !destroyed&&enabled===true&&uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedEmployer===true?s:null;
 }
 function available(){
  const list=remoteCatalog?(catalogScope===identity+':'+company.value?catalogPage?.plans:[]):getCatalog();
  if(!Array.isArray(list)||list.length>4)return [];
  return list.filter(p=>planIds.includes(p?.id)&&p.checkoutEnabled===false&&p.automaticActivation===false&&((p.id==='free-employer'&&p.status==='baseline'&&p.price?.revision===null&&p.price.amount==='0.00'&&p.price.currency==='USD')||(p.id!=='free-employer'&&p.status==='quote_review'&&typeof p.price?.revision==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(p.price.revision)&&typeof p.price.amount==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(p.price.amount)&&/[1-9]/.test(p.price.amount)&&['USD','KHR'].includes(p.price.currency))));
 }
 function renderSubscription(){
  if(!hasSubscription)return;
  const rows=historyScope&&!historyError&&!historyBusy?(historyPage?.records||[]).filter(r=>['featured-weekly','sponsorship-monthly'].includes(r.planId)):[];
  const old=subRequest.value;
  subRequest.replaceChildren(option('',tr(['Choose recurring quotation','ជ្រើសសំណើសម្រង់តម្លៃប្រចាំកាល','选择周期性报价'])),...rows.map(r=>option(r.requestId,r.requestId+' · '+tr(r.planId==='featured-weekly'?['Weekly featured jobs','ការងារពិសេសប្រចាំសប្តាហ៍','每周精选职位']:['Monthly sponsorship','ការឧបត្ថម្ភប្រចាំខែ','每月赞助']))));
  // Preserve selection during the shared read lock, but never preserve visible stale results.
  subRequest.value=rows.some(r=>r.requestId===old)?old:historyBusy&&historyScope===subScope?.history?old:'';
  const row=rows.find(r=>r.requestId===subRequest.value);
  const key=row?JSON.stringify([historyScope,row.requestId,row.status,row.priceRevision,row.amount,row.currency]):null;
  if(!historyBusy&&(key!==subScope?.key||historyScope!==subScope?.history)){subResult=null;subError=false;subScope=key?{key,history:historyScope}:null;}
  const locked=!historyScope||busy||historyBusy||catalogBusy;
  subGroup.disabled=!historyScope||!rows.length;subRequest.disabled=locked||!rows.length;subLoad.disabled=locked||!row;
  subOut.replaceChildren();if(!historyScope||historyBusy||!row)return;
  const messages={manual_review_required:['Manual review required','ត្រូវការការពិនិត្យដោយផ្ទាល់','需要人工审核'],cancelled:['Quotation cancelled','សំណើត្រូវបានលុបចោល','报价已取消'],service_unavailable:['Service unavailable','សេវាមិនមានទេ','服务不可用'],price_changed:['Price changed; refresh quotation','តម្លៃបានផ្លាស់ប្តូរ សូមពិនិត្យសំណើឡើងវិញ','价格已变更，请刷新报价']};
  const add=value=>{const p=document.createElement('p');p.textContent=value;subOut.append(p);};
  if(subError)add(tr(['Subscription review unavailable.','មិនអាចពិនិត្យការជាវបាន។','订阅审核暂不可用。']));
  else if(subResult){add(tr(messages[subResult.readiness]));add(subResult.quotedPrice.amount+' '+subResult.quotedPrice.currency+' · '+subResult.quotedPrice.revision);add(tr(['No subscription, payment or renewal activated.','មិនបានបើកការជាវ ការទូទាត់ ឬបន្តដោយស្វ័យប្រវត្តិទេ។','未创建订阅、付款或自动续订。']));}
 }
 async function loadSubscription(){
  if(!hasSubscription||subLoad.disabled||busy||historyBusy||catalogBusy)return;
  const scope=historyScope,selection=subScope,requestId=subRequest.value,companyId=company.value;
  const originalRow=historyPage?.records.find(r=>r.requestId===requestId);
  if(!selection||!originalRow)return;
  subResult=null;subError=false;resetEntitlement();historyBusy=true;render();
  try{const result=await client.subscriptionReadiness({companyId,requestId});if(historyScope===scope&&subScope===selection){
    // Reject any response inconsistent with the exact historical quote selected.
    if(result.companyId!==companyId||result.requestId!==requestId||result.planId!==originalRow.planId||result.quotedPrice.revision!==originalRow.priceRevision||result.quotedPrice.amount!==originalRow.amount||result.quotedPrice.currency!==originalRow.currency||originalRow.status==='cancelled'&&result.readiness!=='cancelled')throw Error('Subscription quotation changed; refresh history');
    subResult=result;
   }}
  catch{if(historyScope===scope&&subScope===selection)subError=true;}
  finally{if(historyScope===scope){historyBusy=false;render();}}
 }
 const subscriptionChange=()=>{subResult=null;subError=false;render();};
 function clearCancellationInput(){if(hasCancel){cancelReason.value='';cancelConfirm.checked=false;}}
 function renderCancellation(){
  if(!hasCancel)return;
  if(cancelScope!==historyScope){cancelScope=historyScope;cancelRequest.value='';clearCancellationInput();cancelError=false;}
  const old=cancelRequest.value;
  const rows=historyScope&&!historyError?historyPage?.records||[]:[];
  cancelRequest.replaceChildren(option('',tr(['Choose recorded request','ជ្រើសសំណើដែលបានកត់ត្រា','选择已记录申请'])),...rows.map(row=>option(row.requestId,row.requestId+' · '+tr(row.status==='cancelled'?['Cancelled','បានលុបចោល','已取消']:['Awaiting review','រង់ចាំការពិនិត្យ','等待审核']))));
  cancelRequest.value=rows.some(row=>row.requestId===old)?old:'';
  if(!cancelRequest.value)clearCancellationInput();
  const row=rows.find(row=>row.requestId===cancelRequest.value),state=row?client.cancellationStatus(company.value,row.requestId):null;
  const locked=!historyScope||busy||historyBusy||catalogBusy;
  cancelGroup.disabled=!historyScope||!rows.length;cancelRequest.disabled=locked||!rows.length;
  const canCancel=!locked&&row?.status==='quote_review'&&!state;
  cancelReason.disabled=!canCancel;cancelConfirm.disabled=!canCancel;
  cancelSubmit.disabled=!canCancel||cancelConfirm.checked!==true||typeof cancelReason.value!=='string'||cancelReason.value.trim().length<10||cancelReason.value.length>500||/[\u0000-\u001f\u007f-\u009f]/u.test(cancelReason.value);
  cancelOut.replaceChildren();
  if(row&&(state||row.status==='cancelled'||cancelError)){
   const note=document.createElement('p');note.textContent=tr(state?.state==='cancelled'||row.status==='cancelled'?messages.cancelled:state?.state==='unconfirmed'?['Cancellation unconfirmed. Check history before retrying.','ការលុបចោលមិនទាន់បានបញ្ជាក់។ សូមពិនិត្យប្រវត្តិ។','取消结果未确认。请核查历史。']:messages.error);cancelOut.append(note);
  }
 }
 async function submitCancellation(){
  if(!hasCancel||cancelSubmit.disabled||busy||historyBusy||catalogBusy)return;
  const scope=historyScope,requestId=cancelRequest.value,companyId=company.value;
  const data={companyId,requestId,reason:cancelReason.value,confirmed:cancelConfirm.checked===true};
  subResult=null;subError=false;resetEntitlement();historyBusy=true;cancelError=false;render();
  try{
   try{await client.cancel(data);}catch{if(historyScope===scope)cancelError=true;}
   // Reconcile only the original request via a read, never repeat a cancellation.
   if(historyScope===scope&&client.cancellationStatus(companyId,requestId)){
    const page=await client.history({companyId,requestId,limit:1});
    if(historyScope===scope){
     if(page.records.length){historyPage=page;historyLookup=true;cancelRequest.value=requestId;}
     cancelError=client.cancellationStatus(companyId,requestId)?.state!=='cancelled';
    }
   }
  }catch{if(historyScope===scope)cancelError=true;}
  finally{if(historyScope===scope){historyBusy=false;clearCancellationInput();render();}}
 }
 const cancelChange=()=>{clearCancellationInput();cancelError=false;render();};
 function recoverableCancellation(){
  if(!hasCancel||!historyScope||historyError)return null;
  const row=historyPage?.records.find(r=>r.requestId===cancelRequest.value);
  return row&&client.cancellationStatus(company.value,row.requestId)?.state==='unconfirmed'?row.requestId:null;
 }
 const cancelInput=()=>renderCancellation();
 function renderHistory(s,attempt){
  if(!hasHistory)return;
  const scope=s&&company.value?identity+':'+company.value+':'+historyFilter.value:null;
  if(scope!==historyScope){historyScope=scope;historyPage=null;historyError=false;historyBusy=false;historyLookup=false;}
  const locked=!scope||busy||historyBusy||catalogBusy;
  historyGroup.disabled=!scope;historyFilter.disabled=locked;historyLoad.disabled=locked;historyNext.disabled=locked||!historyPage?.nextCursor||historyLookup;
  historyRecover.disabled=locked||(!recoverableCancellation()&&attempt?.state!=='unconfirmed');
  historyOut.replaceChildren();
  if(!scope)return;
  const notice=document.createElement('p');
  notice.textContent=tr(historyBusy?['Loading history…','កំពុងផ្ទុកប្រវត្តិ…','正在加载历史…']:historyError?['History unavailable.','មិនអាចបង្ហាញប្រវត្តិបាន។','历史暂不可用。']:!historyPage?['Load recorded requests.','បង្ហាញសំណើដែលបានកត់ត្រា។','加载已记录申请。']:historyPage.records.length?['Recorded requests','សំណើដែលបានកត់ត្រា','已记录申请']:historyLookup?['No matching record found. Outcome remains unconfirmed.','រកមិនឃើញសំណើ។ លទ្ធផលមិនទាន់បានបញ្ជាក់។','未找到匹配记录。结果仍未确认。']:['No recorded requests.','មិនមានសំណើដែលបានកត់ត្រា។','没有已记录申请。']);
  historyOut.append(notice);
  if(historyBusy||historyError||!historyPage)return;
  const labels={'free-employer':['Free employer','និយោជកឥតគិតថ្លៃ','免费雇主'],'featured-single':['Single placement','ការផ្សាយម្តង','单次推广'],'featured-weekly':['Weekly featured jobs','ការងារពិសេសប្រចាំសប្តាហ៍','每周精选职位'],'sponsorship-monthly':['Monthly sponsorship','ការឧបត្ថម្ភប្រចាំខែ','每月赞助']};
  for(const row of historyPage.records){
   const item=document.createElement('p');
   item.textContent=[tr(labels[row.planId]),tr(row.status==='cancelled'?['Cancelled','បានលុបចោល','已取消']:['Awaiting review','រង់ចាំការពិនិត្យ','等待审核']),row.amount===null?'0.00 USD':row.amount+' '+row.currency,row.createdAt,row.requestId].join(' · ');
   historyOut.append(item);
  }
 }
 async function loadHistory(kind){
  if(!hasHistory||!historyScope||busy||historyBusy||catalogBusy)return;
  const scope=historyScope,companyId=company.value;
  const attempt=client.status(companyId,plan.value);
  const cancellationId=kind==='recover'?recoverableCancellation():null;
  if(kind==='recover'&&!cancellationId&&attempt?.state!=='unconfirmed')return;
  if(kind==='next'&&(!historyPage?.nextCursor||historyLookup))return;
  const filter={companyId,...(kind==='recover'?{requestId:cancellationId||attempt.requestId,limit:1}:{status:historyFilter.value||null,limit:25,...(kind==='next'?{cursor:historyPage.nextCursor}:{})})};
  subResult=null;subError=false;resetEntitlement();historyBusy=true;historyError=false;render();
  try{
   const page=await client.history(filter);
   if(historyScope===scope){
    if(cancellationId){
     if(page.records.length){historyPage=page;historyLookup=true;cancelRequest.value=cancellationId;}
     cancelError=client.cancellationStatus(companyId,cancellationId)?.state!=='cancelled';
    }else{historyPage=page;historyLookup=kind==='recover';}
   }
  }catch{if(historyScope===scope){if(cancellationId)cancelError=true;else historyError=true;}}
  finally{if(historyScope===scope){historyBusy=false;render();}}
 }
 const loadHistoryFirst=()=>loadHistory('first'),loadHistoryNext=()=>loadHistory('next'),recoverHistory=()=>loadHistory('recover');
 function render(){
  const s=current(),selectedCompany=company.value;
  const next=s?s.owner+':'+s.generation:null;
  client.sync();
  const sameIdentity=next===identity;
  if(!sameIdentity){identity=next;busy=false;error=false;company.value='';plan.value='free-employer';if(hasHistory)historyFilter.value='';}
  const companies=s&&Array.isArray(s.companies)?s.companies.filter(c=>uuid(c?.id)&&c.owner_id===s.owner&&c.verification_status==='verified').slice(0,100):[];
  company.replaceChildren(option('',tr(['Choose company','ជ្រើសក្រុមហ៊ុន','选择公司'])),...companies.map(c=>option(c.id,typeof c.name==='string'?c.name.slice(0,120):c.id)));
  company.value=sameIdentity&&companies.some(c=>c.id===selectedCompany)?selectedCompany:'';
  const nextCatalogScope=s&&company.value?identity+':'+company.value:null;
  if(nextCatalogScope!==catalogScope){catalogScope=nextCatalogScope;catalogPage=null;catalogBusy=false;catalogError=false;}
  let catalog=[];try{if(s)catalog=available();}catch{}
  for(const item of plan.options)item.disabled=!catalog.some(p=>p.id===item.value);
  const selected=catalog.find(p=>p.id===plan.value);
  displayedQuote=s&&company.value&&selected?JSON.stringify([identity,company.value,selected.id,selected.price.revision,selected.price.amount,selected.price.currency]):null;
  const attempt=s&&company.value&&planIds.includes(plan.value)?client.status(company.value,plan.value):null;
  group.disabled=!s;company.disabled=!s||busy||historyBusy||catalogBusy;plan.disabled=!s||busy||historyBusy||catalogBusy;button.disabled=!s||busy||historyBusy||catalogBusy||!company.value||!selected||Boolean(attempt);
  if(refreshButton)refreshButton.disabled=!remoteCatalog||!catalogScope||busy||historyBusy||catalogBusy;
  renderHistory(s,attempt);
  renderCancellation();
  renderSubscription();
  renderEntitlement();
  out.replaceChildren();
  if(!s)return;
  const state=busy?'loading':attempt?.state==='recorded'?'recorded':attempt?.state==='unconfirmed'?'unconfirmed':attempt?.state==='cancelled'?'cancelled':error?'error':!selected?'unavailable':'choose';
  const notice=document.createElement('p');notice.textContent=tr(catalogBusy?['Loading approved prices…','កំពុងផ្ទុកតម្លៃដែលបានអនុម័ត…','正在加载已批准价格…']:catalogError?['Catalog unavailable. Refresh approved prices.','មិនអាចបង្ហាញបញ្ជីសេវា។ សូមផ្ទុកតម្លៃឡើងវិញ។','服务目录暂不可用。请刷新已批准价格。']:messages[state]);out.append(notice);
  if(selected){const price=document.createElement('p');price.textContent=selected.price.amount+' '+selected.price.currency;out.append(price);}
  if(attempt){const ref=document.createElement('p');ref.textContent=tr(['Request ID: ','លេខសម្គាល់សំណើ៖ ','申请 ID：'])+attempt.requestId;out.append(ref);}
 }
 async function submit(){
  if(button.disabled||busy||historyBusy||catalogBusy)return;
  const s=current(),original=identity;let selected;
  try{selected=available().find(p=>p.id===plan.value);}catch{}
  if(!s||!selected||!company.value)return;
  const quote=JSON.stringify([identity,company.value,selected.id,selected.price.revision,selected.price.amount,selected.price.currency]);
  if(quote!==displayedQuote){error=true;render();return;}
  const data={companyId:company.value,planId:selected.id,expectedRevision:selected.price.revision,expectedAmount:selected.price.amount,expectedCurrency:selected.price.currency};
  busy=true;error=false;render();
  try{await client.submit(data);}catch{if(identity===original)error=true;}
  finally{if(identity===original){busy=false;render();}}
 }
 async function refreshCatalog(){
  if(!remoteCatalog||!catalogScope||catalogBusy||busy||historyBusy)return;
  const scope=catalogScope,companyId=company.value;
  catalogPage=null;catalogBusy=true;catalogError=false;render();
  try{const result=await client.catalog({companyId});if(catalogScope===scope)catalogPage=result;}
  catch{if(catalogScope===scope)catalogError=true;}
  finally{if(catalogScope===scope){catalogBusy=false;render();}}
 }
 const change=()=>{error=false;render();};
 const companyChange=()=>{change();return refreshCatalog();};
 if(refreshButton)refreshButton.addEventListener('click',refreshCatalog);
 company.addEventListener('change',companyChange);plan.addEventListener('change',change);button.addEventListener('click',submit);
 if(hasHistory){historyFilter.addEventListener('change',change);historyLoad.addEventListener('click',loadHistoryFirst);historyNext.addEventListener('click',loadHistoryNext);historyRecover.addEventListener('click',recoverHistory);}
 if(hasEntitlement){entRequest.addEventListener('change',entitlementChange);entTarget.addEventListener('input',entitlementChange);entLoad.addEventListener('click',loadEntitlement);}
 if(hasLifecycle){lifeLoad.addEventListener('click',loadLifecycle);lifeDays.addEventListener('input',lifecycleChange);}
 if(hasSubscription){subRequest.addEventListener('change',subscriptionChange);subLoad.addEventListener('click',loadSubscription);}
 if(hasCancel){cancelRequest.addEventListener('change',cancelChange);cancelReason.addEventListener('input',cancelInput);cancelConfirm.addEventListener('change',cancelInput);cancelSubmit.addEventListener('click',submitCancellation);}
 render();
 return Object.freeze({sync:render,refreshCatalog,destroy:()=>{destroyed=true;if(hasLifecycle){lifeLoad.removeEventListener('click',loadLifecycle);lifeDays.removeEventListener('input',lifecycleChange);}if(hasEntitlement){entRequest.removeEventListener('change',entitlementChange);entTarget.removeEventListener('input',entitlementChange);entLoad.removeEventListener('click',loadEntitlement);}if(hasSubscription){subRequest.removeEventListener('change',subscriptionChange);subLoad.removeEventListener('click',loadSubscription);}if(refreshButton)refreshButton.removeEventListener('click',refreshCatalog);if(hasCancel){cancelRequest.removeEventListener('change',cancelChange);cancelReason.removeEventListener('input',cancelInput);cancelConfirm.removeEventListener('change',cancelInput);cancelSubmit.removeEventListener('click',submitCancellation);}if(hasHistory){historyFilter.removeEventListener('change',change);historyLoad.removeEventListener('click',loadHistoryFirst);historyNext.removeEventListener('click',loadHistoryNext);historyRecover.removeEventListener('click',recoverHistory);}company.removeEventListener('change',companyChange);plan.removeEventListener('change',change);button.removeEventListener('click',submit);render();}});
}
