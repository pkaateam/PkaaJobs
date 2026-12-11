import {activeDisputeAdmin} from './dispute-admin-queue-client.mjs';
import {createDisputeAdminAuditClient} from './dispute-admin-audit-client.mjs';
const labels={
 title:['Decision history','ប្រវត្តិសេចក្តីសម្រេច','决定历史'],
 load:['View history','មើលប្រវត្តិ','查看历史'],
 empty:['No recorded decisions','គ្មានសេចក្តីសម្រេចដែលបានកត់ត្រា','暂无决定记录'],
 loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],
 error:['History unavailable','មិនអាចមើលប្រវត្តិបាន','历史不可用'],
 pending:['Pending','រង់ចាំ','待处理'],in_review:['In review','កំពុងពិនិត្យ','审核中'],resolved:['Resolved','បានដោះស្រាយ','已解决'],dismissed:['Dismissed','បានបិទ','已驳回'],
 review_started:['Review started','បានចាប់ផ្តើមពិនិត្យ','开始审核'],review_completed:['Review completed','បានបញ្ចប់ការពិនិត្យ','审核完成'],closed_without_action:['Closed without action','បិទដោយមិនចាត់ការ','未采取行动而关闭']
};
export function startDisputeAdminAudit({enabled=false,root,document,getSession,getLocale=()=> 'en',...deps}={}){
 if(enabled!==true)return Object.freeze({select:()=>false,clear:()=>{},sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Audit root unavailable');
 const request=createDisputeAdminAuditClient({...deps,enabled:true,getSession});
 let dead=false,owner=null,selected=null,pending=null,items=null,status='';
 const current=()=>{const s=getSession();return !dead&&activeDisputeAdmin(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:/^zh/.test(getLocale())?2:0]??k;
 const el=(tag,t)=>{const n=document.createElement(tag);n.textContent=t;return n;};
 function clear(){pending?.abort();pending=null;selected=null;items=null;status='';render();}
 function render(){root.replaceChildren();if(!owner||owner!==current()||!selected)return;
 const shown=selected,identity=owner;const b=el('button',tr('load'));b.type='button';b.disabled=!!pending;b.addEventListener('click',()=>{if(shown===selected&&identity===current())return load();});
 root.append(el('h3',tr('title')),el('p',selected.id),b);
 const message=el('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
 if(items){const list=document.createElement('ul');for(const r of items)list.append(el('li',r.createdAt+' · '+tr(r.priorStatus)+' → '+tr(r.nextStatus)+' · '+tr(r.reasonCode)));root.append(list);}
 }
 async function load(){if(!selected||pending||owner!==current())return;const c=new AbortController();pending=c;items=null;status='loading';render();const fresh=()=>pending===c&&owner===current()&&!c.signal.aborted;
 try{const rows=await request({disputeId:selected.id},c.signal);if(fresh()){items=rows;status=rows.length?'':'empty';}}catch{if(fresh())status='error';}finally{if(pending===c){pending=null;render();}}
 }
 function sync(){const next=current();if(next!==owner||!next){clear();owner=next;}render();return !!next;}
 function select(row){sync();if(!owner||typeof row?.id!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id))return false;clear();selected={id:row.id};render();return true;}
 sync();return Object.freeze({select,clear,sync,destroy(){dead=true;clear();owner=null;render();}});
}
