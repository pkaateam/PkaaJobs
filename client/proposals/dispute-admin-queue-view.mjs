import {createDisputeAdminQueueClient,activeDisputeAdmin} from './dispute-admin-queue-client.mjs';
import {startDisputeAdminDecision} from './dispute-admin-decision-view.mjs';
import {startDisputeAdminAudit} from './dispute-admin-audit-view.mjs';
const labels={
 audit:['Decision history','ប្រវត្តិសេចក្តីសម្រេច','决定历史'],
 select:['Review dispute','ពិនិត្យវិវាទ','审核争议'],decisionNote:['Human decisions require explicit confirmation.','ការសម្រេចចិត្តត្រូវការការបញ្ជាក់។','人工决定需要明确确认。'],
 title:['Recruitment disputes','វិវាទជ្រើសរើសបុគ្គលិក','招聘争议'],note:['Read-only review queue. No decisions or sanctions.','បញ្ជីពិនិត្យតែប៉ុណ្ណោះ។ គ្មានការសម្រេចចិត្ត ឬទណ្ឌកម្ម។','只读审核队列。不作决定或处罚。'],
 refresh:['Refresh','ផ្ទុកឡើងវិញ','刷新'],next:['Next page','ទំព័របន្ទាប់','下一页'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],empty:['No open disputes.','គ្មានវិវាទបើកចំហ។','没有待处理争议。'],error:['Queue unavailable.','មិនអាចផ្ទុកបញ្ជីបាន។','队列不可用。'],
 application_process:['Application process','ដំណើរការដាក់ពាក្យ','申请流程'],vacancy_terms:['Vacancy terms','លក្ខខណ្ឌការងារ','职位条件'],recruitment_outcome:['Recruitment outcome','លទ្ធផលជ្រើសរើស','招聘结果'],pending:['Pending','រង់ចាំ','待处理'],in_review:['In review','កំពុងពិនិត្យ','审核中']
};
export function startDisputeAdminQueue({enabled=false,root,document,getLocale=()=> 'en',getSession,decisionEnabled=false,decisionRoot,auditEnabled=false,auditRoot,...deps}={}){
 if(!enabled)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Review root unavailable');
 const request=createDisputeAdminQueueClient({...deps,enabled:true,getSession});
 const decision=decisionEnabled===true&&decisionRoot&&decisionRoot!==root?startDisputeAdminDecision({...deps,enabled:true,root:decisionRoot,document,getSession,getLocale}):null;
 const audit=auditEnabled===true&&auditRoot&&auditRoot!==root&&auditRoot!==decisionRoot?startDisputeAdminAudit({...deps,enabled:true,root:auditRoot,document,getSession,getLocale}):null;
 let dead=false,identity=null,pending=null,page=null,status='';
 const current=()=>{const s=getSession();return !dead&&activeDisputeAdmin(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:/^zh/.test(getLocale())?2:0]??k;
 const element=(tag,text)=>{const x=document.createElement(tag);x.textContent=text;return x;};
 function clear(){pending?.abort();pending=null;page=null;status='';}
 function render(){root.replaceChildren();if(!identity||identity!==current())return;
  const button=(k,fn,disabled)=>{const b=element('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;};
  root.append(element('h3',tr('title')),element('p',tr(decision?'decisionNote':'note')),button('refresh',()=>load(null),!!pending),button('next',()=>load(page?.nextCursor),!!pending||!page?.nextCursor));
  const message=element('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(page){const list=document.createElement('ul');const shown=page;for(const row of page.items){const li=element('li',row.id+' · '+tr(row.category)+' · '+tr(row.status));if(decision)li.append(button('select',()=>{if(page===shown&&identity===current()&&!pending){if(decision.select(row))audit?.clear();}},false));if(audit)li.append(button('audit',()=>{if(page===shown&&identity===current()&&!pending)audit.select(row);},false));list.append(li);}root.append(list);}
 }
 async function load(after){if(!identity||identity!==current()||pending||after===undefined)return;if(decision&&!decision.clearSelection())return;audit?.clear();const c=new AbortController();pending=c;page=null;status='loading';render();const fresh=()=>pending===c&&!c.signal.aborted&&identity===current();
  try{const result=await request({after,limit:25},c.signal);if(fresh()){page=result;status=result.items.length?'':'empty';}}catch{if(fresh()){status='error';page=null;}}finally{if(fresh()){pending=null;render();}}
 }
 function sync(){decision?.sync();audit?.sync();const next=current();if(next!==identity||!next){clear();identity=next;}render();return !!next;}
 function destroy(){decision?.destroy();audit?.destroy();dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
