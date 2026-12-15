// Inactive proposal. Only synthetic/public templates may reach an injected provider.
// No user messages, identities, credentials, private records, tools or execution.
const templates=Object.freeze({
 user:Object.freeze({help:['Use the job search to discover approved vacancies.','Use the PkaaJobs website to apply securely.'],jobs:['Search approved public vacancies.','Refine your search by job title, location or employment type.']}),
 founder:Object.freeze({help:['Review development evidence using the development command.','Administrative changes require a separate authorized workflow.']})
});
const locales=new Set(['en','km','zh']);
export function createTelegramAIOrchestrator({enabled=false,provider,admitRequest}={}){
 return async function present({role,intent,locale='en'}={}){
  if(!Object.hasOwn(templates,role)||!Object.hasOwn(templates[role],intent)||!locales.has(locale))return {source:'unavailable',text:null};
  const choices=templates[role][intent];
  const fallback={source:'offline',text:choices[0]};
  if(enabled!==true||typeof provider!=='function'||typeof admitRequest!=='function')return fallback;
  try{
   // Admission must implement durable atomic free-quota reservation, not just a local counter.
   if(await admitRequest({role,intent,units:1})!==true)return fallback;
   // Provider selects among trusted templates. Arbitrary generated text is never delivered.
   const result=await provider(Object.freeze({task:'select-template',locale,choices:Object.freeze([...choices])}),{signal:AbortSignal.timeout(5000)});
   if(!result||!Number.isSafeInteger(result.index)||result.index<0||result.index>=choices.length||Object.keys(result).length!==1)return fallback;
   return {source:'model-selection',text:choices[result.index]};
  }catch{return fallback;}
 };
}
