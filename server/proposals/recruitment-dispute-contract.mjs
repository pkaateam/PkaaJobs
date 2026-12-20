// Review-only contract; no persistence, route, provider or authorization grant.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const categories=new Set(['application_process','vacancy_terms','recruitment_outcome']);
export function validateDisputeIntake(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='applicationId,category,reason')throw Error('Invalid dispute');
 const {applicationId,category,reason}=input;
 if(!uuid(applicationId)||!categories.has(category)||typeof reason!=='string'||!reason.trim()||[...reason].length>1000||/[\u0000-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(reason))throw Error('Invalid dispute');
 return Object.freeze({applicationId,category,reason:reason.trim()});
}
// Pure lifecycle validation only. Caller must separately verify live administrator
// authorization, ownership, atomic state comparison and audit persistence.
export function validateDisputeTransition(from,to,confirmation){
 if(confirmation!==true||!((from==='pending'&&to==='in_review')||(from==='in_review'&&['resolved','dismissed'].includes(to))))throw Error('Invalid dispute transition');
 return Object.freeze({from,to});
}
