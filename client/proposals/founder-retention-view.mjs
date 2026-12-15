// Founder retention dashboard prototype. Read-only and closed by default.
// loadReport is a trusted owner-bound server transport contract, not a browser policy file.
const ids=['auth-sessions','candidate-profiles-saved-jobs','applications-cv-documents','company-verification-documents','published-vacancies-public-assets','messages-notifications','audit-security-incidents','financial-records','privacy-requests-review-events','rate-limit-metadata','telegram-identity-delivery','backups-downstream-copies'];
const missing=['retention-duration','retention-trigger','legal-basis-evidence'];
const approvals=['qualified-legal-review','founder-policy-approval','verified-hold-process','verified-dependency-and-backup-review'];
const counts=['pendingRequests','underReviewRequests','closedRequests','reviewEvents','previousIntakeBuckets','previousReadBuckets'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const safeCount=v=>Number.isSafeInteger(v)&&v>=0;
export function projectRetentionDashboard(value){
 const a=value?.assessment,i=value?.inventory;
 if(a?.schema!=='pkaajobs-retention-assessment-v1'||a.categoryCount!==12||a.retentionApproved!==false||a.deletionEnabled!==false||a.releaseReady!==false||!Array.isArray(a.categories)||a.categories.length!==12||!Array.isArray(a.requiredApprovals)||a.requiredApprovals.length!==4||!approvals.every(k=>a.requiredApprovals.includes(k)))throw Error('Governance assessment unconfirmed');
 const seen=new Set();
 const categories=a.categories.map(r=>{
  if(!ids.includes(r?.category)||seen.has(r.category)||r.holdReviewRequired!==true||r.disposition!=='manual-review-only'||!Array.isArray(r.missing)||r.missing.length>3||new Set(r.missing).size!==r.missing.length||!r.missing.every(k=>missing.includes(k)))throw Error('Governance category unconfirmed');
  seen.add(r.category);return {category:r.category,missing:[...r.missing]};
 });
 const complete=categories.filter(r=>r.missing.length===0).length;
 if(a.completeDraftCategories!==complete||i?.scope!=='privacy-review-metadata-only'||i.retentionApproved!==false||i.deletionEnabled!==false||!counts.every(k=>safeCount(i[k])))throw Error('Retention inventory unconfirmed');
 return {complete,categoryCount:12,categories,counts:Object.fromEntries(counts.map(k=>[k,i[k]])),approvals:[...approvals],retentionApproved:false,deletionEnabled:false};
}
const labels={
 heading:['Privacy retention governance','អភិបាលកិច្ចរក្សាទុកទិន្នន័យឯកជន','隐私保留治理'],
 notice:['Draft only. No retention approval or deletion.','សេចក្តីព្រាងប៉ុណ្ណោះ។ មិនទាន់អនុម័តការរក្សាទុក ឬការលុប។','仅为草案，未批准保留或删除。'],
 refresh:['Refresh review','ផ្ទុកការពិនិត្យឡើងវិញ','刷新审核'],
 loading:['Loading review…','កំពុងផ្ទុក…','正在加载审核…'],
 unavailable:['Review unavailable','មិនអាចបង្ហាញការពិនិត្យ','审核暂不可用'],
 complete:['Draft categories with evidence','ប្រភេទសេចក្តីព្រាងមានភស្តុតាង','已填写证据的草案类别'],
 hold:['Legal-hold verification required','ត្រូវផ្ទៀងផ្ទាត់ការផ្អាកការលុបតាមច្បាប់','必须核实法律保留要求'],
 pendingRequests:['Pending requests','សំណើរង់ចាំ','待处理请求'],
 underReviewRequests:['Under review','កំពុងពិនិត្យ','审核中'],
 closedRequests:['Closed requests','សំណើបានបិទ','已关闭请求'],
 reviewEvents:['Review events','ព្រឹត្តិការណ៍ពិនិត្យ','审核事件'],
 previousIntakeBuckets:['Previous intake quota buckets','កូតាសំណើមុន','历史提交配额桶'],
 previousReadBuckets:['Previous read quota buckets','កូតាអានមុន','历史读取配额桶']
};
export function mountFounderRetentionView({enabled=false,founderId,document,root,getSession,loadReport,getLocale=()=> 'en'}={}){
 if(!enabled)return Object.freeze({sync(){},reset(){},destroy(){}});
 if(!uuid(founderId)||!root||typeof getSession!=='function'||typeof loadReport!=='function')throw Error('Trusted founder view configuration required');
 let destroyed=false,identity=null,operation=null,data=null,state='idle',version=0;
 const current=()=>{const s=getSession();return !destroyed&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k][getLocale()==='km'?1:['zh','zh-Hans','zh-CN','zh-TW','zh-Hant'].includes(getLocale())?2:0];
 function clear(){operation?.abort();operation=null;data=null;state='idle';}
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;}render();}
 function render(){
  // Preserve keyboard focus only when the replaced view owned it.
  // Move to the live status while refresh is disabled, then back to refresh.
  const focused=document.activeElement;
  const restoreFocus=Boolean(focused&&typeof root.contains==='function'&&root.contains(focused)&&(focused.tagName==='BUTTON'||focused.getAttribute?.('role')==='status'));
  const v=++version;root.replaceChildren();if(!identity||identity!==current())return;
  const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;root.append(n);return n;};
  add('h3',tr('heading'));add('p',tr('notice'));add('p',tr('hold'));
  const button=add('button',tr('refresh'));button.type='button';button.disabled=Boolean(operation);
  button.addEventListener('click',()=>{if(v===version&&identity===current()&&!operation)void refresh();});
  const status=add('p',state==='loading'?tr('loading'):state==='error'?tr('unavailable'):'');status.setAttribute('role','status');
  status.setAttribute('tabindex','-1');
  if(restoreFocus)(button.disabled?status:button).focus();
  if(!data)return;
  add('p',tr('complete')+': '+data.complete+' / '+data.categoryCount);
  for(const k of counts)add('p',tr(k)+': '+data.counts[k]);
  // Stable governance codes, no identifiers, references, request bodies or policy approval controls.
  for(const r of data.categories)add('p',r.category+' — '+(r.missing.length?r.missing.join(', '):'draft-evidence-entered'));
  for(const k of data.approvals)add('p',k+' — required');
 }
 async function refresh(){
  const original=identity,controller=new AbortController();operation=controller;data=null;state='loading';render();
  const live=()=>identity===original&&current()===original&&operation===controller&&!controller.signal.aborted;
  try{const response=await loadReport({signal:controller.signal});if(live()){data=projectRetentionDashboard(response);state='ready';}}
  catch{if(live()){data=null;state='error';}}
  finally{if(operation===controller){operation=null;sync();}}
 }
 sync();return Object.freeze({sync,reset(){clear();identity=null;render();},destroy(){destroyed=true;clear();identity=null;render();}});
}
