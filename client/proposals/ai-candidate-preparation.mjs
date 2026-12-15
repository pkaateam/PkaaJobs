// AI-R03-A: opt-in local preparation support. No storage, network, account
// data, eligibility decision or submission action. Not yet mounted in the UI.
const copy=Object.freeze({
 en:Object.freeze(['Review the vacancy and confirm its requirements before applying.','Check each required skill and prepare truthful evidence of your experience.','Choose one skill to practice, and prepare a truthful example for the interview.']),
 km:Object.freeze(['ពិនិត្យការងារ និងផ្ទៀងផ្ទាត់តម្រូវការមុនដាក់ពាក្យ។','ពិនិត្យជំនាញនីមួយៗ និងត្រៀមភស្តុតាងពិតនៃបទពិសោធន៍របស់អ្នក។','ជ្រើសរើសជំនាញមួយសម្រាប់ហាត់ និងត្រៀមឧទាហរណ៍ពិតសម្រាប់ការសម្ភាសន៍។']),
 zh:Object.freeze(['申请前请阅读职位并确认其要求。','逐项核对所需技能，准备真实的经验依据。','选择一项技能练习，并为面试准备真实的案例。'])
});
// Fixed public synthetic training set: counts of two explicitly selected
// preparation goals, not personal characteristics or hiring outcomes.
// Laplace-smoothed categorical likelihoods, with abstention on ties.
const rows=Object.freeze([
 ['requirements',0],['requirements',0],['requirements',0],['evidence',1],['evidence',1],['evidence',1],['practice',2],['practice',2],['practice',2],
 ['requirements',1],['evidence',2],['practice',0]
]);
const goals=Object.freeze(['requirements','evidence','practice']);
function select(goal){
 const scores=[0,1,2].map(label=>{
  const examples=rows.filter(row=>row[1]===label);
  return (examples.filter(row=>row[0]===goal).length+1)/(examples.length+goals.length);
 });
 const max=Math.max(...scores);
 return scores.filter(s=>s===max).length===1?scores.indexOf(max):-1;
}
const unavailable=()=>Object.freeze({status:'unavailable',text:null,humanReviewRequired:true,eligibility:'not-assessed',applicationSent:false});
export function prepareCandidateGuidance(input){
 if(!input||Object.getPrototypeOf(input)!==Object.prototype)return unavailable();
 const keys=Reflect.ownKeys(input),allowed=['consent','locale','goal'];
 if(keys.length!==allowed.length||!allowed.every(key=>keys.includes(key)&&Object.hasOwn(Object.getOwnPropertyDescriptor(input,key),'value')))return unavailable();
 const {consent,locale,goal}=input;
 if(consent!==true||typeof locale!=='string'||!Object.hasOwn(copy,locale)||!goals.includes(goal))return unavailable();
 const index=select(goal);
 if(index<0)return unavailable();
 return Object.freeze({status:'local-model-selection',text:copy[locale][index],humanReviewRequired:true,eligibility:'not-assessed',applicationSent:false});
}
