// AI-R05-B: fixed phrase selection only; separate from free-text translation.
import {recruitmentLocale,recruitmentPhraseIds,prepareRecruitmentPhrase} from './ai-multilingual-foundation.mjs';
const labels=Object.freeze({
 en:['Local recruitment phrases','Fixed phrases only. No free text or personal information is used.','Choose a phrase','Confirm requirements','Confirm interview','Confirm working conditions','Source language','Target language','English','Khmer','Simplified Chinese','I consent to prepare this phrase for the selected languages.','Prepare phrase','Clear and withdraw consent','Source text','Target text','Review both texts before use. Nothing is sent.','Choose a language'],
 km:['ឃ្លាសម្រាប់ការជ្រើសរើសបុគ្គលិក','ប្រើតែឃ្លាគំរូ។ មិនប្រើអត្ថបទផ្ទាល់ខ្លួន ឬព័ត៌មានផ្ទាល់ខ្លួនទេ។','ជ្រើសរើសឃ្លា','បញ្ជាក់តម្រូវការ','បញ្ជាក់ការសម្ភាសន៍','បញ្ជាក់លក្ខខណ្ឌការងារ','ភាសាដើម','ភាសាគោលដៅ','អង់គ្លេស','ខ្មែរ','ចិនសាមញ្ញ','ខ្ញុំយល់ព្រមត្រៀមឃ្លានេះសម្រាប់ភាសាដែលបានជ្រើស។','ត្រៀមឃ្លា','សម្អាត និងដកការយល់ព្រម','អត្ថបទដើម','អត្ថបទគោលដៅ','សូមពិនិត្យអត្ថបទទាំងពីរមុនប្រើ។ មិនមានការផ្ញើទេ។','ជ្រើសរើសភាសា'],
 zh:['本地招聘短语','仅使用固定短语，不使用自由文本或个人信息。','选择短语','确认职位要求','确认面试','确认工作条件','源语言','目标语言','英语','高棉语','简体中文','我同意为所选语言准备此短语。','准备短语','清除并撤回同意','源文本','目标文本','使用前请审核两种文本。不会发送任何消息。','选择语言']
});
export function mountRecruitmentPhraseWorkspace({document,panel,getLocale,isActive}={}){
 if(!document||!panel||typeof getLocale!=='function'||typeof isActive!=='function'||document.getElementById('localRecruitmentPhrase'))return null;
 const make=(tag,suffix)=>{const node=document.createElement(tag);if(suffix!==undefined)node.id='localRecruitmentPhrase'+suffix;return node;};
 const root=make('fieldset',''),legend=make('legend'),notice=make('p'),phraseLabel=make('label'),fromLabel=make('label'),toLabel=make('label');
 const phrase=make('select','Choice'),from=make('select','From'),to=make('select','To');
 phraseLabel.htmlFor=phrase.id;fromLabel.htmlFor=from.id;toLabel.htmlFor=to.id;
 const options=(select,values)=>values.map(value=>{const o=make('option');o.value=value;select.append(o);return o;});
 const phraseOptions=options(phrase,['',...recruitmentPhraseIds]),fromOptions=options(from,['','en','km','zh']),toOptions=options(to,['','en','km','zh']);
 const consentLabel=make('label'),consent=make('input','Consent'),consentCopy=make('span');consent.type='checkbox';consentLabel.append(consent,consentCopy);
 const run=make('button','Run'),clear=make('button','Clear'),out=make('p','Result'),review=make('p');run.type=clear.type='button';
 out.setAttribute('role','status');out.setAttribute('aria-live','polite');out.style.whiteSpace='pre-wrap';out.style.overflowWrap='anywhere';root.style.minWidth='0';
 root.append(legend,notice,phraseLabel,phrase,fromLabel,from,toLabel,to,consentLabel,run,clear,out,review);panel.append(root);
 let granted=null,copy=labels.en;
 const active=()=>{try{return isActive()===true;}catch{return false;}};
 const selection=()=>JSON.stringify([phrase.value,from.value,to.value]);
 const valid=()=>{const a=recruitmentLocale(from.value),b=recruitmentLocale(to.value);return active()&&recruitmentPhraseIds.includes(phrase.value)&&Boolean(a&&b&&a.language!==b.language);};
 const withdraw=()=>{granted=null;consent.checked=false;out.textContent='';run.disabled=true;};
 const reset=()=>{phrase.value='';from.value='';to.value='';withdraw();};
 const sync=()=>{reset();const lang=recruitmentLocale(getLocale());copy=labels[lang?.language]??labels.en;
  legend.textContent=copy[0];notice.textContent=copy[1];phraseLabel.textContent=copy[2];fromLabel.textContent=copy[6];toLabel.textContent=copy[7];
  phraseOptions.forEach((o,i)=>o.textContent=copy[2+i]);for(const group of [fromOptions,toOptions])group.forEach((o,i)=>o.textContent=i?copy[7+i]:copy[17]);
  consentCopy.textContent=copy[11];run.textContent=copy[12];clear.textContent=copy[13];review.textContent=copy[16];
 };
 for(const field of [phrase,from,to])field.addEventListener('change',withdraw);
 consent.addEventListener('change',()=>{out.textContent='';granted=consent.checked&&valid()?selection():null;if(!granted)consent.checked=false;run.disabled=!granted;});
 run.addEventListener('click',()=>{out.textContent='';if(!valid()||!consent.checked||granted!==selection()){withdraw();return;}
  const result=prepareRecruitmentPhrase({consent:true,phraseId:phrase.value,from:from.value,to:to.value});
  if(result.status==='local-reviewed-phrase'&&result.humanReviewRequired===true&&result.messageSent===false)out.textContent=copy[14]+': '+result.source+'\n'+copy[15]+': '+result.target;else withdraw();
 });
 clear.addEventListener('click',reset);sync();return Object.freeze({reset,sync});
}
