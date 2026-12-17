// AI-R03-B: scoped, synchronous UI composition. No CV, vacancy, session, network or storage API.
import {prepareCandidateGuidance} from './ai-candidate-preparation.mjs';
const goals=new Set(['requirements','evidence','practice']);
export function mountCandidatePreparation({root,getLocale,isActive}={}){
 if(!root||typeof getLocale!=='function'||typeof isActive!=='function')return null;
 const find=id=>root.querySelector('#smartLocalPreparation'+id);
 const goal=find('Goal'),consent=find('Consent'),run=find('Run'),clear=find('Clear'),out=find('Result');
 if(![goal,consent,run,clear,out].every(Boolean))return null;
 // Bind consent to the actual goal and locale, not just the checkbox.
 let granted=null;
 const scope=()=>{try{const lang=getLocale();return isActive()===true&&goals.has(goal.value)&&['en','km','zh','zh-Hans'].includes(lang)?JSON.stringify([goal.value,lang]):null;}catch{return null;}};
 const valid=()=>consent.checked===true&&granted!==null&&granted===scope();
 const withdraw=()=>{granted=null;consent.checked=false;out.textContent='';run.disabled=true;};
 const reset=()=>{goal.value='';withdraw();};
 goal.addEventListener('input',withdraw);
 goal.addEventListener('change',withdraw);
 consent.addEventListener('change',()=>{out.textContent='';granted=consent.checked===true?scope():null;if(!granted)withdraw();else run.disabled=false;});
 clear.addEventListener('click',reset);
 run.addEventListener('click',()=>{
   out.textContent='';
   if(!valid()){reset();return;}
   const language=getLocale(),locale=language==='zh-Hans'?'zh':language;
   const result=prepareCandidateGuidance({consent:true,locale,goal:goal.value});
   if(result.status==='local-model-selection'&&valid())out.textContent=result.text;
   else reset();
 });
 reset();root.hidden=false;
 return Object.freeze({reset});
}
