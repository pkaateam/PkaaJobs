// Read-only founder audit dashboard. All counters describe the displayed page only.
import {createFounderNotificationHistoryClient,exportFounderNotificationCsv} from './founder-notification-history-client.mjs';
const labels={
 idle:['Load notification history.','ផ្ទុកប្រវត្តិការជូនដំណឹង។','加载通知历史。'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['History unavailable. Retry the read.','មិនអាចផ្ទុកប្រវត្តិបាន។ សូមសាកល្បងម្តងទៀត។','历史暂不可用，请重试读取。'],empty:['No matching receipts.','មិនមានកំណត់ត្រាត្រូវគ្នា។','无匹配回执。'],
 note:['Displayed page only. Recorded outcomes are not proof of reading. No resend or delivery action is available.','សម្រាប់ទំព័រនេះប៉ុណ្ណោះ។ លទ្ធផលកត់ត្រាមិនមែនជាភស្តុតាងនៃការអានទេ។ មិនអាចផ្ញើឡើងវិញបានទេ។','仅当前页。记录结果不代表已读。不提供重发或发送操作。'],
 claimed:['Claimed','បានរក្សាទុកសិទ្ធិផ្ញើ','已预留'],delivered:['Delivered','បានបញ្ជូន','已送达'],not_sent:['Not sent','មិនបានផ្ញើ','未发送'],uncertain:['Uncertain','មិនប្រាកដ','不确定'],
 ci_result:['Development verification','ការផ្ទៀងផ្ទាត់ការអភិវឌ្ឍ','开发验证'],security_alert:['Security alert','ការជូនដំណឹងសុវត្ថិភាព','安全提醒'],infrastructure_alert:['Infrastructure alert','ការជូនដំណឹងហេដ្ឋារចនាសម្ព័ន្ធ','基础设施提醒'],daily_report:['Executive report','របាយការណ៍ស្ថាបនិក','创始人报告'],
 receipt:['Receipt','បង្កាន់ដៃ','回执'],event:['Event','ព្រឹត្តិការណ៍','事件'],created:['Reserved at (UTC)','ពេលរក្សាទុក (UTC)','预留时间 (UTC)'],authorized:['Authorized at (UTC)','ពេលអនុញ្ញាត (UTC)','授权时间 (UTC)'],manual:['Manual review required','ត្រូវពិនិត្យដោយដៃ','需要人工审核'],unavailable:['Not recorded','មិនបានកត់ត្រា','未记录'],page:['Page','ទំព័រ','页']
};
const outcomes=['claimed','delivered','not_sent','uncertain'];
export function mountFounderNotificationHistoryView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,saveFile}={}){
 const n=Object.fromEntries(['Controls','Kind','Outcome','Load','Previous','Next','Status','Summary','Records'].map(k=>[k,document.getElementById('founderNoticeHistory'+k)]));
 if(Object.values(n).some(v=>!v))throw Error('Founder notification history controls missing');
 const exportButton=document.getElementById('founderNoticeHistoryExport');
 if(exportButton&&typeof saveFile!=='function')throw Error('Trusted export callback required');
 let destroyed=false,identity=null,seq=0,state='idle',page=null,cursors=[null],index=0,scope=null;
 const client=createFounderNotificationHistoryClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=k=>labels[k][getLocale()==='km'?1:['zh','zh-CN','zh-Hans','zh-Hant'].includes(getLocale())?2:0];
 const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
 const metric=(parent,key,value)=>parent.append(node('dt',tr(key)),node('dd',value));
 const filters=()=>({kind:n.Kind.value||null,outcome:n.Outcome.value||null,limit:25});
 function clear(){seq++;state='idle';page=null;cursors=[null];index=0;scope=null;}
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;clear();n.Kind.value='';n.Outcome.value='';}
  const busy=state==='loading';n.Controls.disabled=!active;n.Load.disabled=!active||busy;n.Previous.disabled=!active||busy||!page||index===0;n.Next.disabled=!active||busy||!page?.nextCursor;
  n.Kind.disabled=!active||busy;n.Outcome.disabled=!active||busy;
  if(exportButton)exportButton.disabled=!active||busy||!page?.records.length;
  for(const k of ['Status','Summary','Records'])n[k].replaceChildren();
  if(!active)return;
  if(!page){n.Status.append(node('p',tr(state)));return;}
  n.Status.append(node('p',tr('note')),node('p',tr('page')+' '+(index+1)));
  if(!page.records.length)n.Status.append(node('p',tr('empty')));
  const summary=document.createElement('dl');
  for(const status of outcomes)metric(summary,status,String(page.records.filter(r=>r.outcome===status).length));
  n.Summary.append(summary);
  for(const r of page.records){
   const section=document.createElement('section'),details=document.createElement('dl');
   section.append(node('h5',tr(r.kind)+' · '+tr(r.outcome)));
   metric(details,'receipt',r.receiptId);metric(details,'event',r.eventId);metric(details,'created',r.createdAt);metric(details,'authorized',r.authorizedAt??tr('unavailable'));
   section.append(details);if(r.manualReviewRequired)section.append(node('p',tr('manual')));
   n.Records.append(section);
  }
 }
 async function load(target,filter,cursor){
  const current=identity,request=++seq;page=null;state='loading';render();
  try{const result=await client.history({...filter,cursor});if(seq===request&&identity===current){page=result;index=target;state='idle';}}
  catch{if(seq===request&&identity===current)state='error';}
  finally{render();}
 }
 function refresh(){render();if(n.Load.disabled)return;clear();scope=filters();return load(0,scope,null);}
 function next(){render();if(n.Next.disabled)return;const cursor=page.nextCursor,target=index+1;cursors=cursors.slice(0,target);cursors.push(cursor);return load(target,scope,cursor);}
 function previous(){render();if(n.Previous.disabled)return;return load(index-1,scope,cursors[index-1]);}
 function filterChange(){clear();render();}
 async function exportPage(){
  render();if(!exportButton||exportButton.disabled)return;
  const snapshot=page,original=identity,request=++seq,filter={...scope,cursor:cursors[index]};page=null;state='loading';render();
  try{
   // Re-read the same page with a verified active session before exporting.
   const fresh=await client.history(filter);
   const s=getSession();if(!client.sync()||identity!==original||s.owner+':'+s.generation!==original||seq!==request||n.Kind.value!==(filter.kind??'')||n.Outcome.value!==(filter.outcome??''))return;
   if(JSON.stringify(fresh)!==JSON.stringify(snapshot)){page=fresh;state='idle';return;}
   const file=exportFounderNotificationCsv(fresh,filter);saveFile(file.filename,file.content);page=fresh;state='idle';
  }catch{if(seq===request&&identity===original)state='error';}
  finally{if(seq===request&&state==='loading')state='idle';render();}
 }
 const handlers=[['Load','click',refresh],['Previous','click',previous],['Next','click',next],['Kind','change',filterChange],['Outcome','change',filterChange]];
 if(exportButton){n.Export=exportButton;handlers.push(['Export','click',exportPage]);}
 for(const [k,event,fn] of handlers)n[k].addEventListener(event,fn);
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const [k,event,fn] of handlers)n[k].removeEventListener(event,fn);render();}});
}
