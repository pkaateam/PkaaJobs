// Review-only presentation. No API calls, persistence or live release activation.
// The caller must supply an authenticated, participant-authorized thread.
// Message text is always inserted as text, never HTML.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const copy={
 en:{heading:'Application conversation',empty:'No messages yet.',you:'You',other:'Other participant',unavailable:'Messaging is not enabled.',older:'Earlier messages may exist.'},
 km:{heading:'ការសន្ទនាអំពីពាក្យសុំការងារ',empty:'មិនទាន់មានសារទេ។',you:'អ្នក',other:'អ្នកចូលរួមផ្សេងទៀត',unavailable:'មុខងារផ្ញើសារមិនទាន់បើកដំណើរការ។',older:'អាចមានសារមុនៗ។'},
 zh:{heading:'求职申请对话',empty:'暂无消息。',you:'你',other:'另一位参与者',unavailable:'消息功能尚未启用。',older:'可能还有更早的消息。'}
};
export function renderApplicationThread({document,root,locale='en',session=null,thread=null}={}){
 if(!document||typeof document.createElement!=='function'||!root||typeof root.replaceChildren!=='function')throw Error('Message view unavailable');
 root.replaceChildren(); // Clear previous identity's content even if replacement is invalid.
 const lang=locale==='km'?'km':locale==='zh'||locale==='zh-Hans'?'zh':'en',labels=copy[lang];
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 const section=node('section'),heading=node('h2',labels.heading);
 section.setAttribute('lang',lang==='zh'?'zh-Hans':lang);section.append(heading);
 if(!id(session?.owner)||!Number.isSafeInteger(session.generation)||session.generation<0||!['candidate','employer'].includes(session.role)||session.verified!==true||!thread){
  section.append(node('p',labels.unavailable));root.replaceChildren(section);return false;
 }
 if(!id(thread.applicationId)||thread.owner!==session.owner||thread.generation!==session.generation||!id(thread.participantId)||thread.participantId===session.owner||typeof thread.hasEarlier!=='boolean'||!Array.isArray(thread.messages)||thread.messages.length>50)throw Error('Invalid message thread');
 const seen=new Set();
 const rows=thread.messages.map(m=>{
  if(!id(m?.id)||seen.has(m.id)||m.application_id!==thread.applicationId||![session.owner,thread.participantId].includes(m.sender_id)||typeof m.body!=='string'||!m.body.trim()||[...m.body].length>2000||typeof m.created_at!=='string'||!Number.isFinite(Date.parse(m.created_at)))throw Error('Invalid message record');
  seen.add(m.id);return {own:m.sender_id===session.owner,body:m.body,createdAt:m.created_at};
 });
 if(thread.hasEarlier)section.append(node('p',labels.older));
 if(!rows.length)section.append(node('p',labels.empty));
 const list=node('ol');list.setAttribute('aria-label',labels.heading);
 for(const row of rows){
  const item=node('li'),sender=node('strong',row.own?labels.you:labels.other),body=node('p',row.body),time=node('time',row.createdAt);
  time.setAttribute('datetime',row.createdAt);item.append(sender,body,time);list.append(item);
 }
 section.append(list,node('p',labels.unavailable));root.replaceChildren(section);return true;
}
