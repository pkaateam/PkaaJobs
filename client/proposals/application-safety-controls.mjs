// Review-only explicit participant safety and read controls. No automatic writes.
const labels={
 en:['Check block status','Block conversation','Unblock conversation','Mark displayed messages as read','Report message','Report reason','Operation confirmed','Operation unconfirmed. Refresh before retrying.','Report already exists','Incoming message','Category','Spam','Harassment','Fraud','Inappropriate','Other','Your block status is unknown','You blocked this conversation','You have not blocked this conversation'],
 km:['ពិនិត្យស្ថានភាពទប់ស្កាត់','ទប់ស្កាត់ការសន្ទនា','ដោះការទប់ស្កាត់','សម្គាល់សារថាបានអាន','រាយការណ៍សារ','មូលហេតុ','បានបញ្ជាក់','មិនទាន់បញ្ជាក់។ សូមផ្ទុកឡើងវិញ។','មានរបាយការណ៍រួចហើយ','សារចូល','ប្រភេទ','សារឥតបានការ','ការយាយី','ការឆបោក','មិនសមរម្យ','ផ្សេងទៀត','មិនទាន់ដឹងស្ថានភាព','អ្នកបានទប់ស្កាត់','អ្នកមិនបានទប់ស្កាត់'],
 zh:['检查屏蔽状态','屏蔽对话','解除屏蔽','将显示消息标记为已读','举报消息','举报理由','操作已确认','操作未确认，请刷新后再试。','举报已存在','收到的消息','类别','垃圾信息','骚扰','欺诈','不当内容','其他','屏蔽状态未知','您已屏蔽此对话','您未屏蔽此对话']
};
export function createApplicationSafetyControls({document,root,getSession,request,markRead,onBlockChange=()=>{}}){
 let revision=0,op=null,blocked=null,notice=null;
 const identity=()=>{const s=getSession();return s?.verified===true?s.owner+':'+s.generation+':'+s.role:null;};
 function reset(){revision++;op?.abort();op=null;blocked=notice=null;root.replaceChildren();}
 function render(thread,locale='en'){
  const rev=++revision,key=identity(),s=getSession(),t=labels[locale]??labels.en;
  root.replaceChildren();
  if(!key||!thread||thread.owner!==s.owner||thread.generation!==s.generation)return;
  const el=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
  const current=()=>revision===rev&&identity()===key;
  const status=el('p',t[notice??(blocked===null?16:blocked?17:18)]);status.setAttribute('role','status');root.append(status);
  async function perform(action,options={}){
   if(!current()||op)return;
   const controller=new AbortController();op=controller;render(thread,locale);
   try{
    const result=action==='read'?await markRead(thread):await request(thread,action,{...options,signal:controller.signal});
    if(op!==controller||identity()!==key)return;
    if(['status','block','unblock'].includes(action))blocked=result.ownBlocked;
    notice=result.status==='report_exists'?8:6;
   }catch{if(op===controller&&identity()===key){notice=7;if(['status','block','unblock'].includes(action))blocked=null;}}
   finally{if(op===controller){op=null;if(identity()===key){render(thread,locale);onBlockChange(blocked);}else reset();}}
  }
  const button=(label,fn,disabled=false)=>{const b=el('button',t[label]);b.type='button';b.disabled=disabled||Boolean(op);b.addEventListener('click',()=>{if(current()&&!b.disabled&&!op)void fn();});return b;};
  root.append(button(0,()=>perform('status')));
  if(blocked!==null)root.append(button(blocked?2:1,()=>perform(blocked?'unblock':'block')));
  const incoming=thread.messages.filter(m=>m.sender_id===thread.participantId);
  if(incoming.length){
   root.append(button(3,()=>perform('read')));
   const messages=el('select'),category=el('select'),reason=el('textarea');
   messages.setAttribute('aria-label',t[9]);category.setAttribute('aria-label',t[10]);reason.setAttribute('aria-label',t[5]);reason.rows=2;
   for(const m of incoming){const o=el('option',m.body.slice(0,100));o.value=m.id;messages.append(o);}messages.value=incoming[0].id;
   for(const [i,c] of ['spam','harassment','fraud','inappropriate','other'].entries()){const o=el('option',t[11+i]);o.value=c;category.append(o);}category.value='spam';
   const submit=button(4,()=>perform('report',{messageId:messages.value,category:category.value,reason:reason.value}),true);
   reason.addEventListener('input',()=>{submit.disabled=!current()||Boolean(op)||!reason.value?.trim()||[...reason.value].length>1000;});
   root.append(messages,category,reason,submit);
  }
 }
 return Object.freeze({render,reset});
}
