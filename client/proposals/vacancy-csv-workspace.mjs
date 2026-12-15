// Explicitly mounted CSV review workspace. Local preview, one confirmed submission.
// An uncertain write is never retried automatically. Caller must sync on auth changes.
import {readVacancyCsvFile,vacancyCsvHeader} from './vacancy-csv-intake.mjs';
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const labels={
 title:['CSV vacancy intake','នាំចូលការងារពី CSV','CSV 职位导入'],
 note:['Use an authorized source. Preview is local; server permission and duplicate checks occur on submission. No publication.','ប្រើប្រភពដែលបានអនុញ្ញាត។ ការមើលជាមុននៅក្នុងឧបករណ៍។ ម៉ាស៊ីនមេពិនិត្យការអនុញ្ញាត និងការស្ទួនពេលដាក់ស្នើ។ មិនផ្សព្វផ្សាយទេ។','使用已获授权的来源。本地预览；提交时服务器检查权限和重复记录。不发布职位。'],
 file:['Select UTF-8 CSV','ជ្រើស CSV UTF-8','选择 UTF-8 CSV'],preview:['Preview rows','មើលជួរជាមុន','预览记录'],
 confirm:['I confirm these records are authorized for private import review.','ខ្ញុំបញ្ជាក់ថាកំណត់ត្រាទាំងនេះត្រូវបានអនុញ្ញាតសម្រាប់ការពិនិត្យនាំចូលឯកជន។','我确认这些记录获准进行私有导入审核。'],
 submit:['Submit private review batch','ដាក់ស្នើកញ្ចប់ពិនិត្យឯកជន','提交私有审核批次'],cancel:['Clear preview','សម្អាតការមើលជាមុន','清除预览'],
 reading:['Reading CSV…','កំពុងអាន CSV…','正在读取 CSV…'],invalid:['Invalid CSV. Check the header and limits.','CSV មិនត្រឹមត្រូវ។ សូមពិនិត្យក្បាលតារាង និងដែនកំណត់។','CSV 无效，请检查表头和限制。'],
 sending:['Submitting…','កំពុងដាក់ស្នើ…','正在提交…'],recorded:['Private batch recorded. Review the import history.','បានកត់ត្រាកញ្ចប់ឯកជន។ សូមពិនិត្យប្រវត្តិនាំចូល។','私有批次已记录，请查看导入历史。'],
 uncertain:['Submission unconfirmed. Do not resubmit. Reconcile this batch in import history before further action.','ការដាក់ស្នើមិនទាន់បានបញ្ជាក់។ កុំដាក់ស្នើម្តងទៀត។ សូមពិនិត្យកញ្ចប់នេះក្នុងប្រវត្តិនាំចូល។','提交未确认。请勿重新提交；先在导入历史核对该批次。'],
 recover:['Check recorded batch','ពិនិត្យកញ្ចប់ដែលបានកត់ត្រា','核对已记录批次'],notObserved:['No matching committed batch observed. Do not retry.','មិនទាន់រកឃើញកញ្ចប់ដែលបានកត់ត្រា។ កុំដាក់ស្នើម្តងទៀត។','未观察到匹配的已提交批次。请勿重试。'],storageError:['Recovery storage unavailable or invalid. Import blocked.','មិនអាចប្រើកន្លែងរក្សាទុកសម្រាប់ស្តារទិន្នន័យ។ ការនាំចូលត្រូវបានរារាំង។','恢复存储不可用或无效，导入已阻止。'],
 batch:['Batch reference','លេខសម្គាល់កញ្ចប់','批次编号'],rows:['Rows','ជួរ','记录数'],
 'pending-review':['Pending review','រង់ចាំពិនិត្យ','待审核'],duplicate:['Exact duplicate','ស្ទួនដូចគ្នា','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected','បដិសេធ','已拒绝']
};
export function startVacancyCsvWorkspace({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID(),getStorage=()=>globalThis.localStorage}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof makeId!=='function')throw Error('CSV workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,revision=0,busy=false,preview=null,receipt=null,uncertain=null,status='',storageBlocked=false;
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);return el;};
 function clear(){revision++;pending?.abort();pending=null;busy=false;preview=null;receipt=null;uncertain=null;status='';}
 const storageKey=()=> 'pkaajobs:manual-import-pending:v1:'+getSession().owner;
 function readJournal(){const s=getStorage(),key=storageKey(),raw=s.getItem(key);if(raw===null)return null;if(!id(raw))throw Error('Invalid recovery reference');return raw;}
 function restore(){try{uncertain=readJournal();storageBlocked=false;if(uncertain)status='uncertain';}catch{storageBlocked=true;status='storageError';}}
 function sync(){const next=current();if(!next||next!==identity){clear();identity=next;if(next)restore();}render();return Boolean(next);}
 function reserve(batchId){const s=getStorage(),key=storageKey();if(readJournal()!==null)throw Error('Pending import');s.setItem(key,batchId);if(s.getItem(key)!==batchId)throw Error('Recovery reference unconfirmed');}
 function releaseReference(batchId){const s=getStorage(),key=storageKey();if(s.getItem(key)!==batchId)throw Error('Recovery reference changed');s.removeItem(key);if(s.getItem(key)!==null)throw Error('Recovery reference not cleared');}

 function render(){
  root.replaceChildren();if(!identity||current()!==identity)return;
  root.append(node('h3',tr('title')),node('p',tr('note')),node('p',vacancyCsvHeader.join(', ')));
  const file=node('input');file.type='file';file.accept='.csv,text/csv';file.disabled=busy||storageBlocked||Boolean(uncertain);
  file.addEventListener('change',()=>{const selected=file.files?.[0];if(selected)read(selected);});
  const label=node('label',tr('file')+' ');label.append(file);root.append(label);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(uncertain){root.append(node('p',tr('batch')+': '+uncertain));const recover=node('button',tr('recover'));recover.type='button';recover.disabled=busy;recover.addEventListener('click',reconcile);root.append(recover);}
  if(receipt){root.append(node('p',tr('batch')+': '+receipt.batchId));const list=node('dl');for(const k of outcomes)list.append(node('dt',tr(k)),node('dd',receipt.counts[k]));root.append(list);}
  if(!preview)return;
  const chosen=preview;root.append(node('h4',tr('preview')+': '+chosen.rows.length),node('p',tr('batch')+': '+chosen.batchId));
  const list=node('ol');for(const r of chosen.rows){const item=node('li');item.append(node('p',r.title+' · '+r.company+' · '+r.location),node('p',r.sourceId+' / '+r.externalId+' · '+r.closingDate),node('p',r.sourceUrl));list.append(item);}root.append(list);
  const check=node('input');check.type='checkbox';check.disabled=busy;const consent=node('label',tr('confirm'));consent.append(check);
  const submit=node('button',tr('submit'));submit.type='button';submit.disabled=true;
  check.addEventListener('change',()=>{submit.disabled=!check.checked||busy||preview!==chosen||current()!==identity;});
  submit.addEventListener('click',()=>{if(check.checked&&preview===chosen&&!busy&&current()===identity)send(chosen);});
  const cancel=node('button',tr('cancel'));cancel.type='button';cancel.disabled=busy;cancel.addEventListener('click',()=>{if(!busy&&preview===chosen){preview=null;status='';render();}});
  root.append(consent,submit,cancel);
 }
 async function read(file){
  if(busy||uncertain||storageBlocked||!identity||current()!==identity)return;
  const before=identity,token=++revision;preview=null;receipt=null;busy=true;status='reading';render();
  const fresh=()=>token===revision&&current()===before;
  try{const data=await readVacancyCsvFile(file,makeId());if(fresh()){preview=data;status='';}}catch{if(fresh())status='invalid';}
  finally{if(fresh()){busy=false;render();}}
 }
 async function send(batch){
  if(busy||uncertain||storageBlocked||preview!==batch||!identity||current()!==identity)return;
  try{reserve(batch.batchId);}catch{preview=null;restore();if(!uncertain){storageBlocked=true;status='storageError';}render();return;}
  const before=identity,controller=new AbortController();pending=controller;busy=true;preview=null;status='sending';render();
  const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{
   const r=await request('batch',batch,controller.signal);
   if(fresh()){
    if(r.batchId!==batch.batchId||r.publicationEnabled!==false||r.persisted!==true||r.results.length!==batch.rows.length||r.results.some((x,i)=>x?.index!==i||!outcomes.includes(x.status)))throw Error('Unconfirmed batch');
    const counts=Object.fromEntries(outcomes.map(k=>[k,0]));for(const x of r.results)counts[x.status]++;
    releaseReference(batch.batchId);receipt={batchId:batch.batchId,counts};status='recorded';
   }
  }catch{if(fresh()){uncertain=batch.batchId;status='uncertain';}}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 async function reconcile(){
  if(busy||!uncertain||!identity||current()!==identity)return;
  const batchId=uncertain,before=identity,controller=new AbortController();pending=controller;busy=true;status='sending';render();
  const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const r=await request('receipt',{batchId},controller.signal);if(fresh()){
   if(r.status==='recorded'&&r.persisted===true){releaseReference(batchId);receipt={batchId,counts:r.counts};uncertain=null;storageBlocked=false;status='recorded';}
   else status='notObserved';
  }}catch{if(fresh())status='uncertain';}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
