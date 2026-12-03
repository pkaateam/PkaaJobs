// Employer quote view, explicitly gated and never auto-mounted.
// getCatalog supplies a trusted current selection; no prices inferred from UI.
import {createEmployerServiceClient} from './employer-service-client.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const planIds=['free-employer','featured-single','featured-weekly','sponsorship-monthly'];
const messages={
 choose:['Select a verified company and available service.','ជ្រើសក្រុមហ៊ុនដែលបានផ្ទៀងផ្ទាត់ និងសេវាដែលមាន។','请选择已验证公司和可用服务。'],
 unavailable:['Service is unavailable.','សេវាមិនទាន់មានទេ។','服务暂不可用。'],
 loading:['Submitting quotation request…','កំពុងបញ្ជូនសំណើសម្រង់តម្លៃ…','正在提交报价申请…'],
 recorded:['Request recorded for review. No payment or activation.','បានកត់ត្រាសំណើសម្រាប់ពិនិត្យ។ មិនមានការទូទាត់ ឬបើកសេវាទេ។','申请已记录，等待审核。未付款或激活。'],
 unconfirmed:['Outcome unconfirmed. Review request history before retrying.','មិនទាន់បញ្ជាក់លទ្ធផល។ សូមពិនិត្យប្រវត្តិសំណើមុនព្យាយាមម្តងទៀត។','结果未确认。重试前请查看申请历史。'],
 error:['Request unavailable. Refresh verified company and service information.','មិនអាចស្នើបាន។ សូមផ្ទុកព័ត៌មានក្រុមហ៊ុន និងសេវាឡើងវិញ។','无法提交申请。请刷新已验证公司与服务信息。']
};
export function mountEmployerServiceView({enabled=false,origin,document,getSession,ensureSession,getCatalog,getLocale=()=> 'en',fetchImpl,newId}={}){
 if(typeof document?.getElementById!=='function'||typeof getCatalog!=='function')throw Error('Trusted employer view dependencies required');
 const el=id=>document.getElementById('employerCommercial'+id);
 const group=el('Controls'),company=el('Company'),plan=el('Plan'),button=el('Request'),out=el('Status');
 if([group,company,plan,button,out].some(v=>!v))throw Error('Employer service controls missing');
 const client=createEmployerServiceClient({enabled,origin,getSession,ensureSession,fetchImpl,newId});
 let identity=null,busy=false,destroyed=false,error=false;
 const tr=v=>v[getLocale()==='km'?1:['zh','zh-Hans'].includes(getLocale())?2:0];
 const option=(value,label)=>{const item=document.createElement('option');item.value=value;item.textContent=label;return item;};
 function current(){
  const s=getSession();
  return !destroyed&&enabled===true&&uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedEmployer===true?s:null;
 }
 function available(){
  const list=getCatalog();
  if(!Array.isArray(list)||list.length>4)return [];
  return list.filter(p=>planIds.includes(p?.id)&&p.checkoutEnabled===false&&p.automaticActivation===false&&((p.id==='free-employer'&&p.status==='baseline'&&p.price?.revision===null&&p.price.amount==='0.00'&&p.price.currency==='USD')||(p.id!=='free-employer'&&p.status==='quote_review'&&typeof p.price?.revision==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(p.price.revision)&&typeof p.price.amount==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(p.price.amount)&&/[1-9]/.test(p.price.amount)&&['USD','KHR'].includes(p.price.currency))));
 }
 function render(){
  const s=current(),selectedCompany=company.value;
  const next=s?s.owner+':'+s.generation:null;
  client.sync();
  const sameIdentity=next===identity;
  if(!sameIdentity){identity=next;busy=false;error=false;company.value='';plan.value='free-employer';}
  const companies=s&&Array.isArray(s.companies)?s.companies.filter(c=>uuid(c?.id)&&c.owner_id===s.owner&&c.verification_status==='verified').slice(0,100):[];
  company.replaceChildren(option('',tr(['Choose company','ជ្រើសក្រុមហ៊ុន','选择公司'])),...companies.map(c=>option(c.id,typeof c.name==='string'?c.name.slice(0,120):c.id)));
  company.value=sameIdentity&&companies.some(c=>c.id===selectedCompany)?selectedCompany:'';
  let catalog=[];try{if(s)catalog=available();}catch{}
  for(const item of plan.options)item.disabled=!catalog.some(p=>p.id===item.value);
  const selected=catalog.find(p=>p.id===plan.value);
  const attempt=s&&company.value&&selected?client.status(company.value,selected.id):null;
  group.disabled=!s;company.disabled=!s||busy;plan.disabled=!s||busy;button.disabled=!s||busy||!company.value||!selected||Boolean(attempt);
  out.replaceChildren();
  if(!s)return;
  const state=busy?'loading':attempt?.state==='recorded'?'recorded':attempt?.state==='unconfirmed'?'unconfirmed':error?'error':!selected?'unavailable':'choose';
  const notice=document.createElement('p');notice.textContent=tr(messages[state]);out.append(notice);
  if(selected){const price=document.createElement('p');price.textContent=selected.price.amount+' '+selected.price.currency;out.append(price);}
  if(attempt){const ref=document.createElement('p');ref.textContent=tr(['Request ID: ','លេខសម្គាល់សំណើ៖ ','申请 ID：'])+attempt.requestId;out.append(ref);}
 }
 async function submit(){
  if(button.disabled||busy)return;
  const s=current(),original=identity;let selected;
  try{selected=available().find(p=>p.id===plan.value);}catch{}
  if(!s||!selected||!company.value)return;
  const data={companyId:company.value,planId:selected.id,expectedRevision:selected.price.revision,expectedAmount:selected.price.amount,expectedCurrency:selected.price.currency};
  busy=true;error=false;render();
  try{await client.submit(data);}catch{if(identity===original)error=true;}
  finally{if(identity===original){busy=false;render();}}
 }
 const change=()=>{error=false;render();};
 company.addEventListener('change',change);plan.addEventListener('change',change);button.addEventListener('click',submit);
 render();
 return Object.freeze({sync:render,destroy:()=>{destroyed=true;company.removeEventListener('change',change);plan.removeEventListener('change',change);button.removeEventListener('click',submit);render();}});
}
