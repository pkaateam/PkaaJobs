// AI-R03-B: scoped, synchronous UI composition. No CV, vacancy, session, network or storage API.
import {prepareCandidateGuidance} from './ai-candidate-preparation.mjs';
const goals=new Set(['requirements','evidence','practice']);
export function mountCandidatePreparation({root,getLocale,isActive}={}){
 if(!root||typeof getLocale!=='function'||typeof isActive!=='function')return null;
 const find=id=>root.querySelector('#smartLocalPreparation'+id);
 const goal=find('Goal'),consent=find('Consent'),run=find('Run'),clear=find('Clear'),out=find('Result');
 if(![goal,consent,run,clear,out].every(Boolean))return null;
 const valid=()=>isActive()===true&&consent.checked===true&&goals.has(goal.value);
 const sync=()=>{run.disabled=!valid();};
 const reset=()=>{goal.value='';consent.checked=false;out.textContent='';run.disabled=true;};
 goal.addEventListener('change',()=>{consent.checked=false;out.textContent='';sync();});
 consent.addEventListener('change',()=>{out.textContent='';sync();});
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
