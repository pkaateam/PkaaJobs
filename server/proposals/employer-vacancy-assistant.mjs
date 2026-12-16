// PK-EMP-AI-001 / P4: deterministic employer vacancy drafting assistant foundation.
// Advisory quality checks only. No AI hiring decisions, publication, messaging or candidate ranking.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const clean=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
const list=(v,maxItems,maxLength)=>Array.isArray(v)&&v.length<=maxItems&&v.every(x=>clean(x,maxLength)&&x.length>0);
const denied=()=>Object.freeze({status:'unavailable',publicationAuthorized:false,decisionAuthority:false});
const suggestions=Object.freeze({
 title:'Use a clear role title that candidates commonly search for.',
 description:'Explain the role, main outcomes and working environment in plain language.',
 responsibilities:'Add concrete day-to-day responsibilities so applicants understand the work.',
 requirements:'Separate essential requirements from skills that can be learned on the job.',
 location:'Specify the work location and whether remote or hybrid work is available.',
 employmentType:'Choose the correct employment arrangement.',
 salary:'Consider publishing a realistic salary range and explain any variable components.'
});
export function reviewEmployerVacancyDraft(context,draft,{enabled=false}={}){
 if(enabled!==true||!context||typeof context!=='object'||Array.isArray(context)||Reflect.ownKeys(context).length!==5||
 !uuid(context.ownerId)||context.role!=='employer'||!uuid(context.companyId)||context.verificationStatus!=='verified'||context.active!==true)return denied();
 const keys=['title','description','responsibilities','requirements','location','employmentType','salaryRange'];
 if(!draft||typeof draft!=='object'||Array.isArray(draft)||Reflect.ownKeys(draft).length!==keys.length||!keys.every(k=>Object.hasOwn(draft,k)))return denied();
 const {title,description,responsibilities,requirements,location,employmentType,salaryRange}=draft;
 if(!clean(title,120)||!clean(description,4000)||!list(responsibilities,20,300)||!list(requirements,20,300)||!clean(location,160)||!clean(employmentType,40)||!(salaryRange===null||clean(salaryRange,120)))return denied();
 const issues=[];
 const add=(field,severity,reason)=>issues.push(Object.freeze({field,severity,reason,suggestion:suggestions[field]}));
 if(title.length<5||title.split(/\s+/u).length<2)add('title','needs_attention','Title may be too vague.');
 if(description.length<80)add('description','needs_attention','Description is too short to explain the role clearly.');
 if(responsibilities.length===0)add('responsibilities','needs_attention','No responsibilities are listed.');
 if(requirements.length===0)add('requirements','needs_attention','No requirements are listed.');
 if(location.length<3)add('location','needs_attention','Work location is missing or unclear.');
 if(!['Full-time','Part-time','Contract','Internship','Temporary','Freelance'].includes(employmentType))add('employmentType','needs_attention','Employment type is not a recognized option.');
 if(salaryRange===null)add('salary','recommended','Salary information has not been provided.');
 const score=Math.max(0,100-issues.reduce((n,x)=>n+(x.severity==='needs_attention'?15:5),0));
 return Object.freeze({status:issues.some(x=>x.severity==='needs_attention')?'review_recommended':'ready_for_employer_review',companyId:context.companyId,qualityScore:score,issues:Object.freeze(issues),summary:Object.freeze({blockingItems:issues.filter(x=>x.severity==='needs_attention').length,recommendedItems:issues.filter(x=>x.severity==='recommended').length}),publicationAuthorized:false,decisionAuthority:false,candidateRanking:false,automaticRejection:false,externalContactAuthorized:false});
}
