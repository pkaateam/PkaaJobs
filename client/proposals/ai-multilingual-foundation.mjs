// AI-R05-A: shared locale contract and local fixed recruitment phrase service.
// No free text, private records, remote provider, publication, or message sending.
const locales=Object.freeze({
 en:Object.freeze({language:'en',ui:'en',translation:'en'}),
 km:Object.freeze({language:'km',ui:'km',translation:'km'}),
 zh:Object.freeze({language:'zh',ui:'zh-Hans',translation:'zh-CN'})
});
const aliases=Object.freeze({'en':'en','km':'km','zh':'zh','zh-Hans':'zh','zh-CN':'zh'});
export function recruitmentLocale(value){
 return typeof value==='string'&&Object.hasOwn(aliases,value)?locales[aliases[value]]:null;
}
const phrases=Object.freeze({
 'confirm-requirements':Object.freeze({en:'Please confirm the job requirements before applying.',km:'សូមផ្ទៀងផ្ទាត់តម្រូវការការងារមុនដាក់ពាក្យ។',zh:'请在申请前确认职位要求。'}),
 'confirm-interview':Object.freeze({en:'Please confirm the interview date and time.',km:'សូមបញ្ជាក់កាលបរិច្ឆេទ និងម៉ោងសម្ភាសន៍។',zh:'请确认面试日期和时间。'}),
 'confirm-conditions':Object.freeze({en:'Please confirm the working hours, location and employment conditions.',km:'សូមបញ្ជាក់ម៉ោងធ្វើការ ទីតាំង និងលក្ខខណ្ឌការងារ។',zh:'请确认工作时间、地点和雇佣条件。'})
});
export const recruitmentPhraseIds=Object.freeze(Object.keys(phrases));
const unavailable=()=>Object.freeze({status:'unavailable',source:null,target:null,humanReviewRequired:true,messageSent:false});
export function prepareRecruitmentPhrase(input){
 try{
  if(!input||Object.getPrototypeOf(input)!==Object.prototype)return unavailable();
  const keys=Reflect.ownKeys(input),allowed=['consent','phraseId','from','to'];
  if(keys.length!==allowed.length||!allowed.every(k=>keys.includes(k)))return unavailable();
  const descriptors=Object.getOwnPropertyDescriptors(input);
  if(!allowed.every(k=>descriptors[k]&&Object.hasOwn(descriptors[k],'value')))return unavailable();
  const {consent,phraseId,from,to}=Object.fromEntries(allowed.map(k=>[k,descriptors[k].value]));
  if(consent!==true||typeof phraseId!=='string'||!Object.hasOwn(phrases,phraseId))return unavailable();
  const source=recruitmentLocale(from),target=recruitmentLocale(to);
  if(!source||!target||source.language===target.language)return unavailable();
  return Object.freeze({status:'local-reviewed-phrase',source:phrases[phraseId][source.language],target:phrases[phraseId][target.language],humanReviewRequired:true,messageSent:false});
 }catch{return unavailable();}
}
