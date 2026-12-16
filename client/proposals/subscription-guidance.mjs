// SUB-R01-A03: advisory-only plan comparison, using the caller's reviewed catalog.
// No pricing registry, account data, billing, entitlement mutation or delivery.
const planNames=Object.freeze({candidate:['free','plus','pro','max'],recruiter:['free','plus','pro','business','enterprise']});
const periods=Object.freeze([1,3,6,12]);
const essential=Object.freeze({
 candidate:['job-search','job-applications','job-alerts','cv-guidance','career-guidance','interview-preparation','open-to-opportunities'],
 recruiter:['job-posting','applicant-management','talent-alerts','interview-management','actively-hiring']
});
const features=Object.freeze({
 candidate:[...essential.candidate,'advanced-cv-guidance','advanced-career-guidance','interview-coaching','workflow-guidance'],
 recruiter:[...essential.recruiter,'team-collaboration','recruitment-insights','workflow-guidance']
});
const copy={
 en:{unavailable:'Subscription guidance is unavailable until the reviewed catalog is complete.',recommend:'This plan matches your selected needs and budget. It does not change your subscription.',noMatch:'No reviewed plan meets every selected need within your budget.',custom:'Custom pricing requires a separate confirmed quotation.'},
 km:{unavailable:'ការណែនាំអំពីការជាវមិនអាចប្រើបានទេ រហូតដល់បញ្ជីគម្រោងដែលបានពិនិត្យរួចរាល់។',recommend:'គម្រោងនេះត្រូវនឹងតម្រូវការ និងថវិកាដែលអ្នកបានជ្រើសរើស។ វាមិនផ្លាស់ប្ដូរការជាវរបស់អ្នកទេ។',noMatch:'គ្មានគម្រោងដែលបានពិនិត្យណាមួយបំពេញតម្រូវការទាំងអស់ក្នុងថវិការបស់អ្នកទេ។',custom:'តម្លៃតាមតម្រូវការត្រូវការសម្រង់តម្លៃបញ្ជាក់ដោយឡែក។'},
 zh:{unavailable:'订阅指南暂不可用，需先完成已审核的套餐目录。',recommend:'此套餐符合你选择的需求和预算，不会更改订阅。',noMatch:'没有已审核的套餐能在预算内满足所有选定需求。',custom:'定制价格需要另行确认报价。'}
};
const money=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000;
const localeKey=v=>v==='km'?'km':['zh','zh-Hans','zh-CN'].includes(v)?'zh':'en';
export function compareSubscriptionPlans({catalog,role,period=1,desiredFeatures=[],budgetCents=100000000,locale='en'}={}){
 const c=copy[localeKey(locale)],unavailable=()=>({status:'unavailable',message:c.unavailable,plans:[],recommendedPlan:null});
 if(!Object.hasOwn(planNames,role)||!periods.includes(period)||!money(budgetCents)||!Array.isArray(desiredFeatures)||desiredFeatures.length>features[role].length||new Set(desiredFeatures).size!==desiredFeatures.length||desiredFeatures.some(f=>!features[role].includes(f)))return unavailable();
 const names=planNames[role];
 if(catalog?.product!=='PkaaJobs'||catalog.reviewed!==true||catalog.currency!=='USD'||typeof catalog.revision!=='string'||!catalog.revision.trim()||!Array.isArray(catalog.plans)||catalog.plans.length!==9)return unavailable();
 const keys=new Set();
 for(const p of catalog.plans){
  if(!p||!Object.hasOwn(planNames,p.role)||!planNames[p.role].includes(p.id)||keys.has(p.role+':'+p.id)||!Array.isArray(p.features)||new Set(p.features).size!==p.features.length||p.features.some(f=>!features[p.role].includes(f))||essential[p.role].some(f=>!p.features.includes(f))||!p.prices||periods.some(n=>!money(p.prices[n])||(p.id==='free'?p.prices[n]!==0:p.prices[n]===0))||p.customPrice!==(p.id==='enterprise'))return unavailable();
  keys.add(p.role+':'+p.id);
 }
 const rows=names.map(id=>{
  const p=catalog.plans.find(x=>x.role===role&&x.id===id),missingFeatures=desiredFeatures.filter(f=>!p.features.includes(f));
  return {id,totalCents:p.prices[period],customPrice:p.customPrice,matchedFeatures:desiredFeatures.filter(f=>p.features.includes(f)),missingFeatures,withinBudget:p.prices[period]<=budgetCents,message:p.customPrice?c.custom:null};
 });
 const eligible=rows.filter(p=>!p.customPrice&&p.withinBudget&&!p.missingFeatures.length).sort((a,b)=>a.totalCents-b.totalCents);
 const recommendedPlan=eligible[0]?.id??null;
 return {status:'review_only',catalogRevision:catalog.revision,currency:'USD',role,period,plans:rows,recommendedPlan,message:recommendedPlan?c.recommend:c.noMatch};
}
