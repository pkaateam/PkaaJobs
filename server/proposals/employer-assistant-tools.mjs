// PK-EMP-AI-001.1: employer drafting and structured interview-preparation helpers.
// Deterministic templates only. Employer reviews/edits all output; no candidate scoring or decisions.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const clean=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const employer=c=>exact(c,['ownerId','role','companyId','verificationStatus','active'])&&uuid(c.ownerId)&&c.role==='employer'&&uuid(c.companyId)&&c.verificationStatus==='verified'&&c.active===true;
const unavailable=()=>Object.freeze({status:'unavailable',publicationAuthorized:false,externalContactAuthorized:false,decisionAuthority:false});
export function buildEmployerVacancyDescription(context,input,{enabled=false}={}){
 if(enabled!==true||!employer(context)||!exact(input,['title','companySummary','responsibilities','requirements','location','employmentType','salaryRange'])||
 !clean(input.title,120)||!clean(input.companySummary,500)||!Array.isArray(input.responsibilities)||input.responsibilities.length<1||input.responsibilities.length>12||!input.responsibilities.every(x=>clean(x,240))||
 !Array.isArray(input.requirements)||input.requirements.length>12||!input.requirements.every(x=>clean(x,240))||
 !clean(input.location,160)||!['Full-time','Part-time','Contract','Internship','Temporary','Freelance'].includes(input.employmentType)||
 !(input.salaryRange===null||clean(input.salaryRange,120)))return unavailable();
 const sections=[
  'About the role\n'+input.title+'\n'+input.companySummary,
  'Key responsibilities\n'+input.responsibilities.map(x=>'- '+x).join('\n'),
  'Requirements\n'+(input.requirements.length?input.requirements.map(x=>'- '+x).join('\n'):'The employer should add role-related requirements before publication.'),
  'Work arrangement\n'+input.employmentType+' · '+input.location,
  'Compensation\n'+(input.salaryRange??'Not provided by employer; consider adding a clear range.')
 ];
 return Object.freeze({status:'draft_for_employer_editing',companyId:context.companyId,title:input.title,description:sections.join('\n\n'),source:'employer_supplied_fields',requiresEmployerReview:true,publicationAuthorized:false,externalContactAuthorized:false,decisionAuthority:false});
}
export function suggestEmployerInterviewQuestions(context,input,{enabled=false}={}){
 if(enabled!==true||!employer(context)||!exact(input,['title','responsibilities','requirements'])||!clean(input.title,120)||
 !Array.isArray(input.responsibilities)||input.responsibilities.length<1||input.responsibilities.length>12||!input.responsibilities.every(x=>clean(x,240))||
 !Array.isArray(input.requirements)||input.requirements.length>12||!input.requirements.every(x=>clean(x,240)))return unavailable();
 const questions=[
  Object.freeze({topic:'Relevant experience',question:'Please describe a project or responsibility that best demonstrates your experience relevant to this role.',evidence:'Specific contribution, context and outcomes.'}),
  ...input.responsibilities.slice(0,5).map((r,i)=>Object.freeze({topic:'Role responsibility',question:'How would you approach this responsibility: '+r+'?',evidence:'A clear, role-related approach and practical examples.'})),
  ...input.requirements.slice(0,3).map((r,i)=>Object.freeze({topic:'Role requirement',question:'Can you share an example of how you have used or developed this skill: '+r+'?',evidence:'Relevant skill evidence, learning process and application.'})),
  Object.freeze({topic:'Candidate questions',question:'What would you like to understand about the role, team or working environment?',evidence:'Candidate has an opportunity to ask questions.'})
 ];
 return Object.freeze({status:'interview_guide_for_employer_review',companyId:context.companyId,roleTitle:input.title,questions:Object.freeze(questions),fairnessNote:'Ask the same core role-related questions consistently. Avoid questions about age, religion, family status, health, ethnicity or other protected/personal characteristics.',scoring:'No automated candidate scoring. Employer evaluates evidence against documented, job-related criteria.',requiresEmployerReview:true,decisionAuthority:false,candidateRanking:false,automaticRejection:false,externalContactAuthorized:false});
}
