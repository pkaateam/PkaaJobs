import {activeDisputeAdmin} from './dispute-admin-queue-client.mjs';
import {createDisputeAdminDecisionClient} from './dispute-admin-decision-client.mjs';
import {createDisputeAdminReconciliationClient} from './dispute-admin-reconciliation-client.mjs';
const labels={
 reconcile:['Check decision receipt','ពិនិត្យបង្កាន់ដៃសេចក្តីសម្រេច','核对决定回执'],
 title:['Human review decision','ការសម្រេចចិត្តដោយមនុស្ស','人工审核决定'],
 in_review:['Start review','ចាប់ផ្តើមពិនិត្យ','开始审核'],resolved:['Resolve','ដោះស្រាយ','解决'],dismissed:['Dismiss','បិទដោយមិនចាត់ការ','驳回'],
 confirm:['Confirm selected decision','បញ្ជាក់ការសម្រេចចិត្ត','确认所选决定'],cancel:['Cancel','បោះបង់','取消'],
 recorded:['Decision recorded. Refresh the queue.','បានកត់ត្រា។ សូមផ្ទុកបញ្ជីឡើងវិញ។','决定已记录。请刷新队列。'],
 conflict:['State changed. Refresh the queue.','ស្ថានភាពបានផ្លាស់ប្តូរ។ សូមផ្ទុកបញ្ជីឡើងវិញ។','状态已更改。请刷新队列。'],
 outcome_unconfirmed:['Outcome unconfirmed. Reconcile before any further decision.','លទ្ធផលមិនទាន់បញ្ជាក់។ សូមពិនិត្យមុនសម្រេចម្តងទៀត។','结果未确认。请先核对，勿重复提交。'],
 submitting:['Submitting…','កំពុងបញ្ជូន…','正在提交…']
};
export function startDisputeAdminDecision({enabled=false,root,document,getSession,getLocale=()=> 'en',newId=()=>globalThis.crypto.randomUUID(),reconciliationEnabled=false,...deps}={}){
 if(enabled!==true)return Object.freeze({select:()=>false,clearSelection:()=>true,sync:()=>false,destroy:()=>{}});
 const request=createDisputeAdminDecisionClient({...deps,enabled:true,getSession});
 const reconcile=createDisputeAdminReconciliationClient({...deps,enabled:reconciliationEnabled===true,getSession});
 let submitted=null;
 let dead=false,owner=null,row=null,choice=null,pending=null,result=null;
 const current=()=>{const s=getSession();return !dead&&activeDisputeAdmin(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:/^zh/.test(getLocale())?2:0]??k;
 const reset=()=>{pending?.abort();pending=null;row=null;choice=null;result=null;submitted=null;};
 const el=(tag,t)=>{const n=document.createElement(tag);n.textContent=t;return n;};
 function render(){root.replaceChildren();if(!owner||owner!==current()||!row)return;
 const shownRow=row,shownChoice=choice;
 const button=(key,fn)=>{const b=el('button',tr(key));b.type='button';b.addEventListener('click',()=>{if(row===shownRow&&choice===shownChoice&&owner===current())return fn();});return b;};
 root.append(el('h3',tr('title')),el('p',row.id));
 if(result||pending){const p=el('p',tr(result??'submitting'));p.setAttribute('role','status');root.append(p);if(!pending&&result==='outcome_unconfirmed'&&submitted&&reconciliationEnabled===true)root.append(button('reconcile',checkReceipt));return;}
 if(choice){root.append(el('p',tr(choice)),button('confirm',submit),button('cancel',()=>{choice=null;render();}));return;}
 for(const action of row.status==='pending'?['in_review']:['resolved','dismissed'])root.append(button(action,()=>{if(owner!==current()||pending||result)return;choice=action;render();}));
 }
 async function submit(){if(!row||!choice||pending||result||owner!==current())return;const c=new AbortController();pending=c;render();
 try{const input={requestId:newId(),disputeId:row.id,priorStatus:row.status,nextStatus:choice,confirmation:true};submitted=Object.freeze(input);const r=await request(submitted,c.signal);if(pending===c&&owner===current())result=r.status;}catch{if(pending===c&&owner===current())result='outcome_unconfirmed';}finally{if(pending===c){pending=null;render();}}
 }
 async function checkReceipt(){if(pending||result!=='outcome_unconfirmed'||!submitted||owner!==current())return;const c=new AbortController();pending=c;render();
 try{const r=await reconcile(submitted,c.signal);if(pending===c&&owner===current()&&r.status==='recorded')result='recorded';}catch{}finally{if(pending===c){pending=null;render();}}
 }
 function sync(){const next=current();if(next!==owner||!next){reset();owner=next;}render();return !!next;}
 function select(item){sync();if(!owner||pending||result||!item||typeof item.id!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item.id)||!['pending','in_review'].includes(item.status))return false;row={id:item.id,status:item.status};choice=null;result=null;render();return true;}
 function clearSelection(){sync();if(pending||result==='outcome_unconfirmed')return false;row=null;choice=null;result=null;submitted=null;render();return true;}
 sync();return Object.freeze({select,clearSelection,sync,destroy(){dead=true;reset();owner=null;render();}});
}
