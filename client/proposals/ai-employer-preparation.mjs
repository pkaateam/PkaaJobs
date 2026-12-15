// AI-R04-A: local employer vacancy preparation only. Not mounted in the UI.
// Fixed public templates and synthetic training labels; no applicant data,
// hiring decisions, storage, remote inference or publication capability.
const copy=Object.freeze({
 en:Object.freeze([
  'Describe the main duties and essential job-related skills in clear, specific language. Distinguish required skills from preferred skills.',
  'State the work location, employment type, working hours and pay range when known. Confirm each detail before publication.',
  'Use neutral, job-related language and remove unnecessary personal-characteristic requirements. Review the wording with a human before posting.'
 ]),
 km:Object.freeze([
  'ពិពណ៌នាភារកិច្ចសំខាន់ៗ និងជំនាញដែលពាក់ព័ន្ធនឹងការងារឱ្យច្បាស់។ បែងចែកជំនាញចាំបាច់ និងជំនាញដែលចង់បាន។',
  'បញ្ជាក់ទីតាំង ប្រភេទការងារ ម៉ោងធ្វើការ និងជួរប្រាក់ខែប្រសិនបើដឹង។ ផ្ទៀងផ្ទាត់ព័ត៌មានមុនផ្សាយ។',
  'ប្រើភាសាអព្យាក្រឹតដែលពាក់ព័ន្ធនឹងការងារ និងដកលក្ខខណ្ឌលក្ខណៈផ្ទាល់ខ្លួនដែលមិនចាំបាច់។ ពិនិត្យដោយមនុស្សមុនផ្សាយ។'
 ]),
 zh:Object.freeze([
  '清楚具体地描述主要职责和与岗位相关的必要技能，并区分必备技能与优先考虑的技能。',
  '注明工作地点、雇佣类型、工作时间及已知薪资范围，发布前核实各项信息。',
  '使用中立且与岗位相关的措辞，删除不必要的个人特征要求，发布前由人工审核。'
 ])
});
const goals=Object.freeze(['duties','conditions','inclusive-wording']);
// Categorical likelihoods estimated solely from fixed synthetic examples.
const rows=Object.freeze([
 ['duties',0],['duties',0],['duties',0],['conditions',1],['conditions',1],['conditions',1],
 ['inclusive-wording',2],['inclusive-wording',2],['inclusive-wording',2],
 ['duties',1],['conditions',2],['inclusive-wording',0]
]);
const unavailable=()=>Object.freeze({status:'unavailable',text:null,humanReviewRequired:true,applicantAssessment:'not-performed',vacancyPublished:false});
export function prepareEmployerGuidance(input){
 try{
  if(!input||Object.getPrototypeOf(input)!==Object.prototype)return unavailable();
  const keys=Reflect.ownKeys(input),allowed=['consent','locale','goal'];
  if(keys.length!==allowed.length||!allowed.every(k=>keys.includes(k)))return unavailable();
  const fields=Object.getOwnPropertyDescriptors(input);
  if(!allowed.every(k=>fields[k]&&Object.hasOwn(fields[k],'value')))return unavailable();
  const {consent,locale,goal}=Object.fromEntries(allowed.map(k=>[k,fields[k].value]));
  if(consent!==true||typeof locale!=='string'||!Object.hasOwn(copy,locale)||!goals.includes(goal))return unavailable();
  const scores=[0,1,2].map(label=>{
   const examples=rows.filter(row=>row[1]===label);
   return (examples.filter(row=>row[0]===goal).length+1)/(examples.length+goals.length);
  });
  const best=Math.max(...scores);
  if(scores.filter(v=>v===best).length!==1)return unavailable();
  return Object.freeze({status:'local-model-selection',text:copy[locale][scores.indexOf(best)],humanReviewRequired:true,applicantAssessment:'not-performed',vacancyPublished:false});
 }catch{return unavailable();}
}
