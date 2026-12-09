// Review-only client and dashboard. Host must call sync/reset on session changes.
// No suspension, deletion, bulk evidence, polling or automatic mutation retry.
const routes={list:'/communication-admin/reports',evidence:'/communication-admin/evidence',resolve:'/communication-admin/decisions',audit:'/communication-admin/audit'};
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const identity=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;
const states=['pending','resolved','dismissed'],categories=['spam','harassment','fraud','inappropriate','other'];
const cursor=v=>v&&Object.keys(v).sort().join(',')==='created_at,id'&&id(v.id)&&stamp(v.created_at);
const before=(a,b)=>a.created_at<b.created_at||(a.created_at===b.created_at&&a.id<b.id);
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&[...v].length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function createApplicationModerationClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted moderation configuration required');
 return async (kind,input,signal)=>{
  const key=identity(getSession());if(enabled!==true||!key||!Object.hasOwn(routes,kind))throw Error('Moderation unavailable');
  if(kind==='list'){
   if(!exact(input,['status','category','before','limit'])||input.status!==null&&!states.includes(input.status)||input.category!==null&&!categories.includes(input.category)||input.before!==null&&!cursor(input.before)||!Number.isInteger(input.limit)||input.limit<1||input.limit>49)throw Error('Invalid filter');
  }else if(kind==='resolve'){
   if(!exact(input,['reportId','decision','reason','confirmation'])||!id(input.reportId)||!['resolved','dismissed'].includes(input.decision)||!text(input.reason,1000)||input.confirmation!==true)throw Error('Invalid decision');
  }else if(!exact(input,['reportId'])||!id(input.reportId))throw Error('Invalid report');
  const guard=()=>{const s=getSession();if(signal?.aborted||identity(s)!==key)throw Error('Session changed');return s;};
  const body=JSON.stringify(input);await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+routes[kind],{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Review unconfirmed');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const r=JSON.parse(raw),s=guard();
  if(r?.suspensionEnabled!==false||r.accountChanged!==false||r.messageDeleted!==false||r.status!==(kind==='resolve'?'recorded':'ok'))throw Error('Invalid review result');
  if(kind==='list'){
   if(!Array.isArray(r.rows)||r.rows.length>input.limit||typeof r.hasMore!=='boolean')throw Error('Invalid queue');
   let prior=input.before;const seen=new Set();
   const rows=r.rows.map(x=>{const k={id:x?.id,created_at:x?.created_at};if(!cursor(k)||seen.has(k.id)||!id(x.message_id)||!categories.includes(x.category)||!states.includes(x.status)||input.status!==null&&x.status!==input.status||input.category!==null&&x.category!==input.category||prior&&!before(k,prior))throw Error('Invalid report');seen.add(k.id);prior=k;return {...k,message_id:x.message_id,category:x.category,status:x.status};});
   if(r.hasMore?(rows.length!==input.limit||!cursor(r.nextCursor)||r.nextCursor.id!==prior.id||r.nextCursor.created_at!==prior.created_at):r.nextCursor!==null)throw Error('Invalid cursor');
   return {rows,nextCursor:r.nextCursor,hasMore:r.hasMore};
  }
  if(r.reportId!==input.reportId)throw Error('Mismatched report');
  if(kind==='evidence'){
   const m=r.message;if(!id(m?.message_id)||!id(m.sender_id)||!text(m.body,2000)||!stamp(m.created_at))throw Error('Invalid evidence');
   return {reportId:r.reportId,message:{message_id:m.message_id,sender_id:m.sender_id,body:m.body,created_at:m.created_at}};
  }
  const e=r.event;if(!id(e?.id)||!id(e.reviewer_id)||e.report_id!==input.reportId||!['resolved','dismissed'].includes(e.decision)||!stamp(e.created_at)||kind==='resolve'&&(e.reviewer_id!==s.owner||e.decision!==input.decision))throw Error('Invalid audit');
  return {reportId:r.reportId,event:{id:e.id,reviewer_id:e.reviewer_id,report_id:e.report_id,decision:e.decision,created_at:e.created_at}};
 };
}
const labels={
 title:['Communication moderation','ការត្រួតពិនិត្យសារ','消息审核'],note:['Review only. No suspension or deletion.','សម្រាប់ពិនិត្យប៉ុណ្ណោះ។ មិនផ្អាក ឬលុបគណនីទេ។','仅供审核，不暂停或删除账户。'],
 all:['All','ទាំងអស់','全部'],status:['Status','ស្ថានភាព','状态'],category:['Category','ប្រភេទ','类别'],pending:['Pending','រង់ចាំ','待审核'],resolved:['Resolved','បានដោះស្រាយ','已处理'],dismissed:['Dismissed','បានច្រានចោល','已驳回'],
 spam:['Spam','សារឥតបានការ','垃圾信息'],harassment:['Harassment','ការយាយី','骚扰'],fraud:['Fraud','ការឆបោក','欺诈'],inappropriate:['Inappropriate','មិនសមរម្យ','不当内容'],other:['Other','ផ្សេងទៀត','其他'],
 load:['Search','ស្វែងរក','搜索'],next:['Next page','ទំព័របន្ទាប់','下一页'],evidence:['View reported message','មើលសារដែលបានរាយការណ៍','查看被举报消息'],audit:['Review history','ប្រវត្តិពិនិត្យ','审核记录'],reason:['Review reason','មូលហេតុពិនិត្យ','审核理由'],confirm:['Confirm review decision','បញ្ជាក់ការសម្រេច','确认审核决定'],submit:['Record decision','កត់ត្រាការសម្រេច','记录决定'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],empty:['No matching reports.','មិនមានរបាយការណ៍ត្រូវគ្នា។','没有匹配的举报。'],error:['Request unconfirmed. Refresh before retrying.','មិនបានបញ្ជាក់។ សូមផ្ទុកឡើងវិញ។','请求未确认，请刷新后再试。'],recorded:['Review recorded.','បានកត់ត្រាការពិនិត្យ។','审核已记录。']
};
export function startApplicationModerationDashboard({enabled=false,document,root,getSession,getLocale=()=> 'en',request}={}){
 if(!document?.createElement||!root?.replaceChildren||[getSession,getLocale,request].some(f=>typeof f!=='function'))throw Error('Trusted moderation dashboard required');
 let key=null,page=null,selection=null,filter=null,op=null,status='',stateValue='',categoryValue='',revision=0,destroyed=false;
 const current=()=>enabled===true&&!destroyed?identity(getSession()):null;
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
 function clear(){op?.abort();op=null;page=selection=filter=null;status='';stateValue=categoryValue='';}
 function sync(){const next=current();if(next!==key||!next){clear();key=next;}render();return Boolean(next);}
 function render(){
  const rev=++revision;root.replaceChildren();if(!key||current()!==key)return;
  const fresh=()=>revision===rev&&current()===key;
  const button=(label,fn,disabled=false)=>{const b=node('button',tr(label));b.type='button';b.disabled=disabled||Boolean(op);b.addEventListener('click',()=>{if(fresh()&&!b.disabled&&!op)void fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const select=(label,options,value,change)=>{const l=node('label',tr(label)),s=node('select');for(const v of options){const o=node('option',tr(v||'all'));o.value=v;s.append(o);}s.value=value;s.disabled=Boolean(op);s.addEventListener('change',()=>{if(fresh()&&!op)change(s.value);});l.append(s);root.append(l);};
  select('status',['',...states],stateValue,v=>stateValue=v);select('category',['',...categories],categoryValue,v=>categoryValue=v);
  root.append(button('load',()=>load({status:stateValue||null,category:categoryValue||null,before:null,limit:25})),button('next',()=>load({...filter,before:page.nextCursor}),!page?.nextCursor));
  const live=node('p',status?tr(status):'');live.setAttribute('role','status');root.append(live);
  for(const r of page?.rows??[]){
   const card=node('section');card.append(node('p',r.id+' · '+tr(r.category)+' · '+tr(r.status)),button('evidence',()=>inspect(r)));
   if(r.status!=='pending')card.append(button('audit',()=>history(r)));
   root.append(card);
  }
  if(selection?.message){
   root.append(node('h4',tr('evidence')),node('p',selection.report.id),node('p',selection.message.body));
   if(selection.report.status==='pending'){
    const decision=node('select');for(const v of ['resolved','dismissed']){const o=node('option',tr(v));o.value=v;decision.append(o);}decision.value='resolved';decision.setAttribute('aria-label',tr('status'));
    const reason=node('textarea');reason.setAttribute('aria-label',tr('reason'));
    const confirmation=node('input');confirmation.type='checkbox';const label=node('label',tr('confirm'));label.append(confirmation);
    const submit=button('submit',()=>{if(confirmation.checked&&text(reason.value,1000)&&['resolved','dismissed'].includes(decision.value))return decide({reportId:selection.report.id,decision:decision.value,reason:reason.value,confirmation:true});},true);
    const update=()=>{submit.disabled=!fresh()||Boolean(op)||!confirmation.checked||!text(reason.value,1000);};confirmation.addEventListener('change',update);reason.addEventListener('input',update);
    root.append(decision,reason,label,submit);
   }
  }
  if(selection?.event)root.append(node('h4',tr('audit')),node('p',selection.event.id+' · '+tr(selection.event.decision)+' · '+selection.event.created_at));
 }
 async function run(kind,input,accept){
  if(op||!key||current()!==key)return false;
  const original=key,controller=new AbortController();op=controller;status='loading';render();
  const fresh=()=>op===controller&&current()===original&&!controller.signal.aborted;
  try{const r=await request(kind,input,controller.signal);if(!fresh())return false;accept(r);return true;}
  catch{if(fresh()){page=selection=null;status='error';}return false;}
  finally{if(fresh()){op=null;render();}else if(op===controller){clear();key=current();render();}}
 }
 function load(input){page=selection=null;filter={...input};return run('list',input,r=>{page=r;status=r.rows.length?'':'empty';});}
 function inspect(report){selection=null;return run('evidence',{reportId:report.id},r=>{if(r.reportId!==report.id||r.message.message_id!==report.message_id)throw Error('Evidence mismatch');selection={report,message:r.message};status='';});}
 function history(report){selection=null;return run('audit',{reportId:report.id},r=>{if(r.reportId!==report.id||r.event.decision!==report.status)throw Error('Audit mismatch');selection={report,event:r.event};status='';});}
 function decide(input){selection=null;return run('resolve',input,r=>{if(r.reportId!==input.reportId||r.event.decision!==input.decision)throw Error('Decision mismatch');page=null;status='recorded';});}
 sync();return Object.freeze({sync,reset(){clear();key=current();render();},destroy(){destroyed=true;clear();key=null;render();}});
}
