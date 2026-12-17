// AI-R04-B: read-only employer preparation guidance. No form submissions or account data.
import {prepareEmployerGuidance} from './ai-employer-preparation.mjs';
const goals=['duties','conditions','inclusive-wording'];
const labels=Object.freeze({
 en:['Local AI vacancy preparation','Preparation only: your selected goal and language stay on this device. No applicant or vacancy data is used.','Choose a preparation goal','Clarify duties','Clarify employment conditions','Review inclusive wording','I consent to local guidance for this goal.','Generate guidance','Clear and withdraw consent','Human review required. Nothing is published or assessed.'],
 km:['ការត្រៀមប្រកាសការងារដោយ AI លើឧបករណ៍','សម្រាប់ត្រៀមប៉ុណ្ណោះ៖ ប្រើតែគោលដៅ និងភាសាលើឧបករណ៍នេះ។ មិនប្រើទិន្នន័យបេក្ខជន ឬប្រកាសការងារទេ។','ជ្រើសរើសគោលដៅ','បញ្ជាក់ភារកិច្ច','បញ្ជាក់លក្ខខណ្ឌការងារ','ពិនិត្យពាក្យប្រើប្រាស់ដែលមិនរើសអើង','ខ្ញុំយល់ព្រមទទួលការណែនាំលើឧបករណ៍សម្រាប់គោលដៅនេះ។','បង្កើតការណែនាំ','សម្អាត និងដកការយល់ព្រម','ត្រូវការការពិនិត្យដោយមនុស្ស។ មិនផ្សាយ ឬវាយតម្លៃបេក្ខជនទេ។'],
 zh:['本地 AI 职位准备','仅供准备：只在本设备使用选定的目标和语言，不使用应聘者或职位数据。','选择准备目标','明确职责','明确雇佣条件','检查包容性措辞','我同意为此目标生成本地指导。','生成指导','清除并撤回同意','需要人工审核。不会发布职位或评估应聘者。']
});
export function mountEmployerWorkspace({document,panel,getLocale,isAllowed}={}){
 if(!document||!panel||typeof getLocale!=='function'||typeof isAllowed!=='function'||document.getElementById('localEmployerPreparation'))return null;
 const make=(tag,id)=>{const n=document.createElement(tag);if(id)n.id=id;return n;};
 const root=make('fieldset','localEmployerPreparation');root.hidden=true;
 const legend=make('legend'),notice=make('p'),goalLabel=make('label'),goal=make('select','localEmployerPreparationGoal');
 goalLabel.htmlFor=goal.id;
 const options=['',...goals].map(value=>{const o=make('option');o.value=value;goal.append(o);return o;});
 const consentLabel=make('label'),consent=make('input','localEmployerPreparationConsent'),consentText=make('span');consent.type='checkbox';consentLabel.append(consent,consentText);
 const run=make('button','localEmployerPreparationRun'),clear=make('button','localEmployerPreparationClear'),out=make('p','localEmployerPreparationResult'),review=make('p');
 run.type=clear.type='button';run.disabled=true;out.setAttribute('role','status');out.setAttribute('aria-live','polite');out.style.whiteSpace='pre-wrap';out.style.overflowWrap='anywhere';
 root.append(legend,notice,goalLabel,goal,consentLabel,run,clear,out,review);panel.append(root);
 const locale=()=>{const lang=getLocale();return lang==='zh-Hans'?'zh':lang;};
 const allowed=()=>{try{return isAllowed()===true;}catch{return false;}};
 const active=()=>allowed()&&panel.open===true&&!panel.hidden;
 let granted=null;
 const withdraw=()=>{granted=null;consent.checked=false;out.textContent='';run.disabled=true;};
 const reset=()=>{goal.value='';withdraw();};
 const sync=()=>{reset();const lang=locale(),copy=Object.hasOwn(labels,lang)?labels[lang]:labels.en;[legend.textContent,notice.textContent,goalLabel.textContent]=copy.slice(0,3);for(let i=0;i<options.length;i++)options[i].textContent=copy[2+i];consentText.textContent=copy[6];run.textContent=copy[7];clear.textContent=copy[8];review.textContent=copy[9];root.hidden=!allowed();};
 const invalidate=()=>{reset();root.hidden=!allowed();};
 const scope=()=>{try{const lang=getLocale();return active()&&goals.includes(goal.value)&&['en','km','zh','zh-Hans'].includes(lang)?JSON.stringify([goal.value,lang]):null;}catch{return null;}};
 const valid=()=>consent.checked===true&&granted!==null&&granted===scope();
 goal.addEventListener('input',withdraw);
 goal.addEventListener('change',withdraw);
 consent.addEventListener('change',()=>{out.textContent='';granted=consent.checked===true?scope():null;if(!granted)withdraw();else run.disabled=false;});
 clear.addEventListener('click',reset);
 run.addEventListener('click',()=>{out.textContent='';if(!valid()){invalidate();return;}const result=prepareEmployerGuidance({consent:true,locale:locale(),goal:goal.value});if(valid()&&result.status==='local-model-selection'&&result.humanReviewRequired===true&&result.vacancyPublished===false&&result.applicantAssessment==='not-performed')out.textContent=result.text;else reset();});
 sync();return Object.freeze({sync,invalidate});
}
