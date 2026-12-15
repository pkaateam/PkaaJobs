// Disabled read-only source health workspace. No publication or retrieval controls.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const states=['reserved','uncertain','recorded','empty'],outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'],fresh=['expired','closing-soon','open-date'];
const sum=a=>{const n=a.reduce((x,y)=>x+y,0);if(!Number.isSafeInteger(n))throw Error('Invalid total');return n;};
const count=n=>{if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid count');return n;};
const group=(v,keys)=>Object.fromEntries(keys.map(k=>[k,count(v?.[k])]));
const valid=f=>source(f?.sourceId)&&day(f.from)&&day(f.through)&&f.from<=f.through&&(Date.parse(f.through)-Date.parse(f.from))/86400000<=365;
export function validateSourceHealthReport(r,f){
 if(!valid(f)||r?.scope!=='own-sync-attempts-and-committed-feed-rows'||['sourceId','from','through'].some(k=>r[k]!==f[k])||!day(r.asOf)||!day(r.permissionThrough)||r.publicationEnabled!==false||r.retryAuthorized!==false||r.mutated!==false||r.permissionIndependentlyVerified!==false||r.closingSoonDays!==7)throw Error('Invalid report');
 if(['importAllowed','feedConfigured','retrievalConfigured'].some(k=>typeof r[k]!=='boolean')||!r.feedConfigured&&r.retrievalConfigured)throw Error('Invalid configuration');
 const cutoff=new Date(Date.parse(r.asOf)+30*86400000).toISOString().slice(0,10);
 const permissionStatus=r.permissionThrough<r.asOf?'expired':!r.importAllowed?'disabled':r.permissionThrough<=cutoff?'expiring-soon':'configured-enabled';
 if(permissionStatus!==r.permissionStatus)throw Error('Invalid permission status');
 const attempts=group(r.attempts,states),rows=group(r.rows,outcomes),freshness=group(r.freshness,fresh),attemptTotal=sum(Object.values(attempts)),terminalAttempts=sum([attempts.recorded,attempts.empty]),rowTotal=sum(Object.values(rows)),batchTotal=count(r.batchTotal);
 if(r.attemptTotal!==attemptTotal||r.terminalAttempts!==terminalAttempts||r.rowTotal!==rowTotal||sum(Object.values(freshness))!==rowTotal-rows.rejected||batchTotal>rowTotal||!Number.isSafeInteger(batchTotal*200)||rowTotal>batchTotal*200)throw Error('Invalid totals');
 return {sourceId:f.sourceId,from:f.from,through:f.through,asOf:r.asOf,permissionThrough:r.permissionThrough,permissionStatus,importAllowed:r.importAllowed,feedConfigured:r.feedConfigured,retrievalConfigured:r.retrievalConfigured,attempts,attemptTotal,terminalAttempts,batchTotal,rows,rowTotal,freshness};
}
// Fixed machine-readable columns; only allowlisted, validated scalar values.
// Prefix potentially executable spreadsheet cells, even if future formats change.
const csvCell=value=>{let s=String(value);if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(s)||/^[\t\r\n]/u.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function buildSourceHealthCsv(raw,filter){
 const r=validateSourceHealthReport(raw,filter);
 const pairs=[
  ['metadata','format_version','1'],['metadata','scope','own-sync-attempts-and-committed-feed-rows'],
  ['metadata','source_id',r.sourceId],['metadata','from_utc',r.from],['metadata','through_utc',r.through],['metadata','as_of_utc',r.asOf],
  ['metadata','attempt_date_basis','UTC start date'],['metadata','batch_date_basis','review date'],
  ['metadata','independent_permission_verification',false],['metadata','public_job_count_available',false],['metadata','source_uptime_available',false],
  ['permission','through',r.permissionThrough],['permission','status',r.permissionStatus],['permission','import_configured',r.importAllowed],['permission','feed_configured',r.feedConfigured],['permission','retrieval_configured',r.retrievalConfigured],
  ['attempts','total',r.attemptTotal],['attempts','recorded_or_empty',r.terminalAttempts],...states.map(k=>['attempts',k,r.attempts[k]]),
  ['quality','committed_batches',r.batchTotal],['quality','imported_rows',r.rowTotal],...outcomes.map(k=>['quality',k,r.rows[k]]),
  ['freshness','closing_soon_days_inclusive',7],...fresh.map(k=>['freshness',k,r.freshness[k]])
 ];
 const csv=[['section','metric','value'],...pairs].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
 return {filename:'pkaajobs-source-health-'+r.sourceId+'-'+r.from+'-'+r.through+'.csv',csv};
}
function downloadCsv(document,file){
 if(!document.body||typeof globalThis.URL?.createObjectURL!=='function'||typeof globalThis.Blob!=='function')throw Error('Download unavailable');
 const url=globalThis.URL.createObjectURL(new Blob([file.csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 try{a.href=url;a.download=file.filename;a.rel='noopener noreferrer';a.hidden=true;document.body.append(a);a.click();}
 finally{try{a.remove();}finally{globalThis.setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000);}}
}
const labels={
 export:['Export fresh CSV','នាំចេញ CSV ថ្មី','导出最新 CSV'],exportStarted:['CSV download requested. Keep this private report secure.','បានស្នើទាញយក CSV។ សូមរក្សារបាយការណ៍ឯកជនដោយសុវត្ថិភាព។','已请求下载 CSV，请妥善保管私有报告。'],
 title:['Source health and quality','ស្ថានភាព និងគុណភាពប្រភព','来源健康与质量'],
 note:['Your own attempts by UTC start date and committed feed rows by review date. Different populations; not uptime or published jobs.','ការសាកល្បងរបស់អ្នកតាមថ្ងៃចាប់ផ្តើម UTC និងជួរទិន្នន័យតាមថ្ងៃពិនិត្យ។ មិនមែនជាអត្រាដំណើរការ ឬការងារដែលបានផ្សព្វផ្សាយទេ។','仅统计自己的尝试（UTC 开始日）及已提交记录（审核日）。不同统计总体，并非可用率或已发布职位。'],
 source:['Source ID','លេខសម្គាល់ប្រភព','来源编号'],from:['From (UTC)','ចាប់ពី (UTC)','开始日期 (UTC)'],through:['Through (UTC)','ដល់ (UTC)','截止日期 (UTC)'],load:['Load source health','ផ្ទុកស្ថានភាពប្រភព','加载来源健康'],loading:['Loading…','កំពុងផ្ទុក…','加载中…'],error:['Report unavailable. Check source and date range (maximum 366 days).','មិនអាចផ្ទុករបាយការណ៍។ សូមពិនិត្យប្រភព និងកាលបរិច្ឆេទ (អតិបរមា ៣៦៦ ថ្ងៃ)។','报告不可用，请检查来源及日期范围（最多 366 天）。'],
 asOf:['As of (UTC)','គិតត្រឹម (UTC)','截至 (UTC)'],permission:['Permission configuration','ការកំណត់សិទ្ធិ','权限配置'],permissionThrough:['Permission through','សិទ្ធិដល់','权限有效期'],warning:['Configuration only; independent permission verification is not included.','បង្ហាញការកំណត់ប៉ុណ្ណោះ។ មិនបានផ្ទៀងផ្ទាត់សិទ្ធិដោយឯករាជ្យទេ។','仅为配置状态，未独立核实权限。'],
 expired:['Expired','ផុតកំណត់','已过期'],disabled:['Disabled','បានបិទ','已停用'],'expiring-soon':['Permission expires within 30 days','សិទ្ធិផុតក្នុង ៣០ ថ្ងៃ','权限将在 30 天内到期'],'configured-enabled':['Configured enabled','បានកំណត់ឱ្យដំណើរការ','配置为启用'],
 importAllowed:['Import configured','កំណត់ការនាំចូល','导入配置'],feedConfigured:['Feed configured','បានកំណត់ប្រភពទិន្នន័យ','已配置数据源'],retrievalConfigured:['Retrieval configured','កំណត់ការទាញយក','获取配置'],yes:['Yes','បាទ/ចាស','是'],no:['No','ទេ','否'],
 attempts:['Synchronization attempts','ការសាកល្បងសមកាលកម្ម','同步尝试'],attemptTotal:['All attempts in range','ការសាកល្បងក្នុងចន្លោះ','期间全部尝试'],terminalAttempts:['Recorded or empty attempts','បានកត់ត្រា ឬទទេ','已记录或空结果'],reserved:['Reserved','បានកក់','已预留'],uncertain:['Uncertain','មិនទាន់បញ្ជាក់','不确定'],recorded:['Recorded','បានកត់ត្រា','已记录'],empty:['Empty','ទទេ','空结果'],
 quality:['Committed feed quality','គុណភាពទិន្នន័យបានកត់ត្រា','已提交数据质量'],batchTotal:['Committed batches','កញ្ចប់បានកត់ត្រា','已提交批次'],rowTotal:['Imported rows','ជួរនាំចូល','导入记录'],'pending-review':['Pending review','រង់ចាំពិនិត្យ','待审核'],duplicate:['Exact duplicate','ស្ទួន','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected','បដិសេធ','已拒绝'],
 freshness:['Closing dates of nonrejected rows','កាលបរិច្ឆេទបិទនៃជួរមិនបានបដិសេធ','未拒绝记录的截止日期'],'closing-soon':['Closing within 7 days (inclusive)','បិទក្នុង ៧ ថ្ងៃ','7 天内截止（含）'],'open-date':['Closing later','បិទពេលក្រោយ','稍后截止']
};
export function startVacancySourceHealth({enabled=false,allowExport=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,download= file=>downloadCsv(document,file)}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Source health unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,busy=false,renderRevision=0,filter={sourceId:'',from:'',through:''},report=null,status='';
 const current=()=>{const s=getSession();return !dead&&id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 function clear(){pending?.abort();pending=null;busy=false;filter={sourceId:'',from:'',through:''};report=null;status='';}
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;}render();return Boolean(next);}
 function render(){
  const revision=++renderRevision;
  root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&revision===renderRevision&&identity===owner&&current()===owner;
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const inputs={};for(const [k,l] of [['sourceId','source'],['from','from'],['through','through']]){const input=node('input');input.type=k==='sourceId'?'text':'date';input.value=filter[k];input.disabled=busy;if(k==='sourceId')input.maxLength=100;inputs[k]=input;const label=node('label',tr(l)+' ');label.append(input);root.append(label);}
  const capture=()=>Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]));
  const b=node('button',tr('load'));b.type='button';b.disabled=busy;b.addEventListener('click',()=>{if(live()&&!b.disabled)load(capture());});root.append(b);
  const results=node('section');root.append(results);const msg=node('p',status?tr(status):'');msg.setAttribute('role','status');results.append(msg);
  for(const input of Object.values(inputs))input.addEventListener('input',()=>{if(!live()||busy)return;filter=capture();report=null;status='';results.replaceChildren();});
  if(!report)return;
  if(allowExport===true){const shown=report,e=node('button',tr('export'));e.type='button';e.disabled=busy;e.addEventListener('click',()=>{if(live()&&!e.disabled&&report===shown)load({...filter},true);});results.append(e);}
  results.append(node('h4',report.sourceId),node('p',report.from+' — '+report.through),node('p',tr('asOf')+': '+report.asOf),node('h4',tr('permission')),node('p',tr(report.permissionStatus)),node('p',tr('permissionThrough')+': '+report.permissionThrough),node('p',tr('warning')));
  const flags=node('dl');for(const k of ['importAllowed','feedConfigured','retrievalConfigured'])flags.append(node('dt',tr(k)),node('dd',tr(report[k]?'yes':'no')));results.append(flags);
  function metrics(title,values,total,extras={}){
   const section=node('section');section.append(node('h4',tr(title)));const dl=node('dl');
   for(const [k,n] of Object.entries(extras))dl.append(node('dt',tr(k)),node('dd',n));
   for(const [k,n] of Object.entries(values)){const dt=node('dt',tr(k)),dd=node('dd',n);if(total>0){const m=node('meter');m.min=0;m.max=total;m.value=n;m.setAttribute('aria-label',tr(k)+': '+n+' / '+total);dd.append(m);}dl.append(dt,dd);}
   section.append(dl);results.append(section);
  }
  metrics('attempts',report.attempts,report.attemptTotal,{attemptTotal:report.attemptTotal,terminalAttempts:report.terminalAttempts});
  metrics('quality',report.rows,report.rowTotal,{batchTotal:report.batchTotal,rowTotal:report.rowTotal});
  metrics('freshness',report.freshness,report.rowTotal-report.rows.rejected);
 }
 async function load(f,exporting=false){
  if(busy||!identity||current()!==identity||exporting&&(allowExport!==true||!report||typeof download!=='function'))return;filter=f;report=null;
  if(!valid(f)){status='error';render();return;}
  const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();
  const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const r=await request('sourceHealth',f,controller.signal);if(fresh()){report=validateSourceHealthReport(r,f);status='';if(exporting){const file=buildSourceHealthCsv(r,f);if(!fresh())throw Error('Session changed');download(file);if(fresh())status='exportStarted';}}}catch{if(fresh()){report=null;status='error';}}finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
