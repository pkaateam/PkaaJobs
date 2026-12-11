// Review-only workspace. Host must call render on controller/session changes.
// Application list, unread status, reporting, blocking and production wiring
// are separate release gates. No storage, polling or external requests here.
import {renderApplicationThread} from './application-messaging-view.mjs';
const identity=s=>typeof s?.owner==='string'&&/^[0-9a-f-]{36}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
const copy={
 en:{title:'Messages',review:'Review only — live messaging is not released.',idle:'Select an application to view its conversation.',loading:'Loading conversation…',ready:'Conversation loaded.',sending:'Recording message…',error:'Conversation unavailable. Refresh to check history.',outcome_unconfirmed:'Message outcome unconfirmed. Do not resend.',recorded_refresh_required:'Message recorded; refresh to check history.',pending:'An earlier send is unconfirmed. Further sends are disabled.',latest:'Latest messages',older:'Earlier messages',compose:'Write a message',send:'Record message',invalid:'Enter 1–2,000 characters.'},
 km:{title:'សារ',review:'សម្រាប់ពិនិត្យប៉ុណ្ណោះ — មុខងារផ្ញើសារមិនទាន់បើក។',idle:'ជ្រើសរើសពាក្យសុំការងារដើម្បីមើលការសន្ទនា។',loading:'កំពុងផ្ទុកការសន្ទនា…',ready:'បានផ្ទុកការសន្ទនា។',sending:'កំពុងរក្សាទុកសារ…',error:'មិនអាចបើកការសន្ទនាបាន។ សូមផ្ទុកឡើងវិញ។',outcome_unconfirmed:'មិនទាន់បញ្ជាក់លទ្ធផលសារ។ កុំផ្ញើម្តងទៀត។',recorded_refresh_required:'បានរក្សាទុកសារ។ សូមផ្ទុកឡើងវិញដើម្បីពិនិត្យ។',pending:'សារមុនមិនទាន់បានបញ្ជាក់។ មិនអាចផ្ញើបន្តបាន។',latest:'សារចុងក្រោយ',older:'សារមុនៗ',compose:'សរសេរសារ',send:'រក្សាទុកសារ',invalid:'បញ្ចូលពី ១ ដល់ ២,០០០ តួអក្សរ។'},
 zh:{title:'消息',review:'仅供审核 — 实时消息功能尚未发布。',idle:'请选择求职申请以查看对话。',loading:'正在加载对话…',ready:'对话已加载。',sending:'正在保存消息…',error:'无法查看对话，请刷新查看历史。',outcome_unconfirmed:'消息结果尚未确认，请勿重发。',recorded_refresh_required:'消息已记录，请刷新查看历史。',pending:'之前的发送尚未确认，暂时无法继续发送。',latest:'最新消息',older:'更早消息',compose:'输入消息',send:'保存消息',invalid:'请输入 1–2,000 个字符。'}
};
export function createApplicationMessagingWorkspace({enabled=false,document,root,getSession,actions}={}){
 if(!document?.createElement||!root?.replaceChildren||typeof getSession!=='function'||['latest','older','send'].some(k=>typeof actions?.[k]!=='function'))throw Error('Trusted communication workspace required');
 let revision=0;
 function render(state,locale='en'){
  const rev=++revision;root.replaceChildren();
  const lang=locale==='km'?'km':locale==='zh'||locale==='zh-Hans'?'zh':'en',t=copy[lang],session=getSession(),key=identity(session);
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const section=el('section');section.setAttribute('lang',lang==='zh'?'zh-Hans':lang);section.append(el('h2',t.title),el('p',t.review));
  const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');section.append(status);
  if(enabled!==true||!key||!state||!Object.hasOwn(t,state.status)){status.textContent=t.idle;root.replaceChildren(section);return false;}
  status.textContent=t[state.status];
  const current=()=>revision===rev&&identity(getSession())===key;
  if(state.thread){
   if(state.applicationId!==state.thread.applicationId||state.thread.owner!==session.owner||state.thread.generation!==session.generation)throw Error('Workspace identity mismatch');
   const history=el('div');
   renderApplicationThread({document,root:history,locale:lang,session,thread:state.thread});
   section.append(history);
  }
  if(state.pending)section.append(el('p',t.pending));
  const busy=['loading','sending'].includes(state.status);
  let invoked=false;
  const call=async(fn,...args)=>{if(!current()||invoked)return false;invoked=true;try{return await fn(...args);}finally{if(current())invoked=false;}};
  const button=(label,fn)=>{const b=el('button',label);b.type='button';b.disabled=busy;b.addEventListener('click',()=>{if(!b.disabled)void call(fn).catch(()=>{});});return b;};
  if(state.applicationId){
   section.append(button(t.latest,actions.latest));
   if(state.pending&&typeof actions.recover==='function')section.append(button({en:'Verify message receipt',km:'ផ្ទៀងផ្ទាត់បង្កាន់ដៃសារ',zh:'核实消息回执'}[lang],actions.recover));
   if(state.status==='ready'&&state.thread?.hasEarlier)section.append(button(t.older,actions.older));
  }
  if(state.status==='ready'&&state.thread&&state.latest===true&&state.canSend===true&&state.pending===false){
   const form=el('form'),label=el('label',t.compose),input=el('textarea'),send=el('button',t.send);
   input.required=true;input.rows=3;input.setAttribute('aria-label',t.compose);send.type='submit';label.append(input);form.append(label,send);
   form.addEventListener('submit',event=>{
    event.preventDefault();if(!current()||invoked)return;
    const body=input.value;
    if(typeof body!=='string'||!body.trim()||[...body].length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(body)){status.textContent=t.invalid;return;}
    send.disabled=true;input.disabled=true;
    void call(actions.send,body).catch(()=>{if(current())status.textContent=t.error;}).finally(()=>{if(current()){send.disabled=false;input.disabled=false;}});
   });
   section.append(form);
  }
  root.replaceChildren(section);return true;
 }
 function reset(){revision++;root.replaceChildren();}
 return Object.freeze({render,reset});
}
