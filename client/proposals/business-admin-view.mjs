// Review-only DOM adapter for the existing administrator business panels.
// Explicit mounting and session synchronization required; never auto-enable.
import {createBusinessAdminController} from './business-admin-controller.mjs';
const labels={
 idle:['','',''],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],empty:['No matching records.','មិនមានកំណត់ត្រាដែលត្រូវគ្នា។','没有匹配记录。'],error:['Unable to load. Please retry.','មិនអាចផ្ទុកបាន។ សូមព្យាយាមម្តងទៀត។','无法加载，请重试。'],ready:['Review results loaded.','បានផ្ទុកលទ្ធផលពិនិត្យ។','审核结果已加载。']
};
const fieldLabels={
 eventId:['Cancellation event ID','លេខសម្គាល់ព្រឹត្តិការណ៍លុបចោល','取消事件 ID'],requestId:['Request ID','លេខសម្គាល់សំណើ','申请 ID'],companyId:['Company ID','លេខសម្គាល់ក្រុមហ៊ុន','公司 ID'],planId:['Service','សេវា','服务'],priceRevision:['Price revision','កំណែតម្លៃ','价格版本'],status:['Status','ស្ថានភាព','状态'],createdAt:['Created at','កាលបរិច្ឆេទ','创建时间'],amount:['Recorded amount','ចំនួនទឹកប្រាក់','记录金额'],currency:['Currency','រូបិយប័ណ្ណ','币种'],paymentId:['Payment ID','លេខសម្គាល់ការទូទាត់','支付 ID'],decision:['Decision','សេចក្តីសម្រេច','审核决定'],disposition:['Review result','លទ្ធផលពិនិត្យ','审核结果'],
 pending:['Pending','កំពុងរង់ចាំ','待处理'],paid:['Recorded paid','បានកត់ត្រាថាបានបង់','记录为已支付'],failed:['Failed','បរាជ័យ','失败'],refunded:['Refunded','បានសងប្រាក់','已退款'],
 matchedRecords:['Matched records','កំណត់ត្រាត្រូវគ្នា','匹配记录'],recordsWithDiscrepancies:['Records requiring review','កំណត់ត្រាត្រូវពិនិត្យ','待审核记录'],unmatchedStatementRows:['Unmatched statement rows','របាយការណ៍មិនត្រូវគ្នា','未匹配账单']
};
const controls={
 services:['adminBusinessServiceLoad','adminBusinessServiceNext','adminBusinessServiceRecords'],
 audit:['adminBusinessAuditLoad','adminBusinessAuditNext','adminBusinessAuditRecords'],
 cancellations:['adminBusinessCancellationLoad','adminBusinessCancellationNext','adminBusinessCancellationRecords'],
 overview:['adminBusinessReportLoad',null,'adminBusinessOverviewRecords'],
 export:['adminBusinessReportExport',null,'adminBusinessExportStatus']
};
const fields=['adminBusinessCompany','adminBusinessServiceStatus','adminBusinessPayment','adminBusinessDecision','adminBusinessCancellationCompany','adminBusinessCancellationRequest'];
const groups=['adminBusinessServiceControls','adminBusinessAuditControls','adminBusinessExportControls','adminBusinessCancellationControls'];
const columns={
 services:['requestId','companyId','planId','priceRevision','status','createdAt','amount','currency'],
 audit:['requestId','paymentId','decision','disposition','createdAt'],
 cancellations:['eventId','requestId','companyId','planId','status','createdAt']
};
const validSession=s=>typeof s?.owner==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function mountBusinessAdminView({enabled=false,document,request,getSession,getLocale=()=> 'en',saveFile}={}){
 if(typeof document?.getElementById!=='function'||typeof getSession!=='function'||typeof request!=='function'||typeof saveFile!=='function')throw Error('Trusted business view dependencies required');
 const el=id=>document.getElementById(id);
 const required=[...groups,...fields,...Object.values(controls).flat().filter(Boolean)];
 if(required.some(id=>!el(id)))throw Error('Business review controls missing');
 let destroyed=false,identity=null;const listeners=[],states=new Map();
 const allowed=()=>!destroyed&&enabled===true&&validSession(getSession());
 const tr=values=>values[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0];
 const fieldLabel=key=>fieldLabels[key]?tr(fieldLabels[key]):key;
 const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
 const text=value=>typeof value==='string'?value.slice(0,500):typeof value==='number'&&Number.isFinite(value)?String(value):'—';
 function render(kind,state){
  states.set(kind,state);
  const [load,next,target]=controls[kind],out=el(target),active=allowed();
  out.replaceChildren();
  el(load).disabled=!active||state.status==='loading';
  if(next)el(next).disabled=!active||state.status!=='ready'||!state.nextCursor;
  if(!active||state.status==='idle')return;
  const status=node('p',tr(labels[state.status]??labels.error));status.setAttribute('role','status');out.append(status);
  if(state.status!=='ready')return;
  if(columns[kind]){
   for(const record of state.records??[]){
    const list=document.createElement('dl');
    for(const key of columns[kind]){list.append(node('dt',fieldLabel(key)),node('dd',text(record?.[key])));}
    out.append(list);
   }
  }else if(kind==='overview'){
   const overview=state.overview;
   // Explicit projection: do not dump raw response or arbitrary nested fields.
   for(const entry of overview?.financial?.currencies??[]){
    if(!['USD','KHR'].includes(entry.currency))continue;
    out.append(node('h5',entry.currency));
    const list=document.createElement('dl');
    for(const status of ['pending','paid','failed','refunded']){
     const row=entry.statuses?.[status];if(!row)continue;
     list.append(node('dt',fieldLabel(status)),node('dd',text(row.count)+' / '+text(row.recordedAmount)));
    }
    out.append(list);
   }
   const workload=overview?.reviewWorkload;
   if(workload){
    const list=document.createElement('dl');
    for(const key of ['matchedRecords','recordsWithDiscrepancies','unmatchedStatementRows']){
     const value=workload[key];list.append(node('dt',fieldLabel(key)),node('dd',Number.isSafeInteger(value)&&value>=0?String(value):'—'));
    }
    out.append(list);
   }
   out.append(node('p',tr(['Recorded statuses are not verified settlement or revenue.','ស្ថានភាពកត់ត្រាមិនមែនជាការទូទាត់ ឬចំណូលដែលបានផ្ទៀងផ្ទាត់ទេ។','记录状态不代表已验证结算或收入。'])));
  }
 }
 const controller=createBusinessAdminController({enabled,request,getSession,render,download:(name,content)=>{if(allowed())saveFile(name,content);}});
 const bind=(id,fn)=>{const target=el(id);const cb=()=>{if(allowed())void fn();};target.addEventListener('click',cb);listeners.push(()=>target.removeEventListener('click',cb));};
 const filter=(field,choice,idKey,choiceKey)=>({[idKey]:el(field).value.trim()||null,[choiceKey]:el(choice).value||null});
 bind('adminBusinessServiceLoad',()=>controller.load('services',filter(fields[0],fields[1],'companyId','status')));
 bind('adminBusinessServiceNext',()=>controller.next('services'));
 bind('adminBusinessAuditLoad',()=>controller.load('audit',filter(fields[2],fields[3],'paymentId','decision')));
 bind('adminBusinessAuditNext',()=>controller.next('audit'));
 bind('adminBusinessCancellationLoad',()=>controller.load('cancellations',{companyId:el(fields[4]).value.trim()||null,requestId:el(fields[5]).value.trim()||null}));
 bind('adminBusinessCancellationNext',()=>controller.next('cancellations'));
 bind('adminBusinessReportLoad',()=>controller.load('overview'));
 bind('adminBusinessReportExport',()=>controller.load('export'));
 function sync(){
  const session=getSession();
  const nextIdentity=allowed()?session.owner+':'+session.generation:null;
  if(nextIdentity!==identity||!nextIdentity){controller.reset();for(const field of fields)el(field).value='';}
  identity=nextIdentity;
  const active=allowed()&&controller.sync();
  for(const group of groups)el(group).disabled=!active;
  for(const field of fields)el(field).disabled=!active;
  for(const [kind,state] of states)render(kind,state);
  return active;
 }
 function destroy(){destroyed=true;for(const remove of listeners)remove();sync();}
 controller.reset();sync();
 return Object.freeze({sync,destroy,reset:()=>{controller.reset();for(const field of fields)el(field).value='';sync();}});
}
