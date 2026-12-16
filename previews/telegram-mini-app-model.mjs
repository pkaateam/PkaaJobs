// UI-07 offline preview only. Sample data only; no employer identity or real contact details.
export const languages=Object.freeze(['km','en','zh-Hans']);
export const fixtureJobs=Object.freeze([
 Object.freeze({id:'preview-1',title:'Site Engineer',company:'Demo Company A',location:'Phnom Penh',type:'Full-time',salary:'Salary discussed during interview',summary:'Support site operations, coordinate contractors and monitor construction quality.',requirements:'Relevant engineering qualification and site coordination experience.',contact:'Demo employer contact is not connected.'}),
 Object.freeze({id:'preview-2',title:'Customer Service Officer',company:'Demo Company B',location:'Siem Reap',type:'Full-time',salary:'Not provided in this sample',summary:'Assist customers, answer enquiries and maintain service records.',requirements:'Clear communication and customer support skills.',contact:'Demo employer contact is not connected.'}),
 Object.freeze({id:'preview-3',title:'Accounting Assistant',company:'Demo Company C',location:'Battambang',type:'Part-time',salary:'Not provided in this sample',summary:'Help maintain financial records and support routine accounting tasks.',requirements:'Basic accounting knowledge and attention to detail.',contact:'Demo employer contact is not connected.'})
]);
const normalize=value=>typeof value==='string'?value.normalize('NFKC').trim().toLocaleLowerCase():'';
export function searchPreviewJobs({query='',location=''}={}){
 const q=normalize(query).slice(0,80),place=normalize(location);
 return fixtureJobs.filter(job=>(!q||[job.title,job.company,job.location,job.type].some(v=>normalize(v).includes(q)))&&(!place||normalize(job.location)===place));
}
export function previewLocale(value){return languages.includes(value)?value:'en';}
