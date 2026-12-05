// UI-07 offline preview only. No Telegram SDK, credentials, hosted APIs or account sessions.
export const languages=Object.freeze(['km','en','zh-Hans']);
export const fixtureJobs=Object.freeze([
 Object.freeze({id:'preview-1',title:'Site Engineer',company:'Demo Company A',location:'Phnom Penh',type:'Full-time'}),
 Object.freeze({id:'preview-2',title:'Customer Service Officer',company:'Demo Company B',location:'Siem Reap',type:'Full-time'}),
 Object.freeze({id:'preview-3',title:'Accounting Assistant',company:'Demo Company C',location:'Battambang',type:'Part-time'})
]);
const normalize=value=>typeof value==='string'?value.normalize('NFKC').trim().toLocaleLowerCase():'';
export function searchPreviewJobs({query='',location=''}={}){
 const q=normalize(query).slice(0,80),place=normalize(location);
 return fixtureJobs.filter(job=>(!q||[job.title,job.company,job.location,job.type].some(v=>normalize(v).includes(q)))&&(!place||normalize(job.location)===place));
}
export function previewLocale(value){return languages.includes(value)?value:'en';}
