// AI-R02-A: local, learned binary text classifier. Not a generative LLM.
// Trained in-process on fixed synthetic/public guidance; no network or dependencies.
const examples=Object.freeze({
 en:Object.freeze([
  [0,'Check the evidence and review available records.'],[0,'Review the facts before making a decision.'],[0,'Inspect available information and supporting evidence.'],
  [1,'A human makes the final decision after review.'],[1,'Follow the established review workflow with human approval.'],[1,'Human review is required; the final decision belongs to a human.']
 ]),
 km:Object.freeze([
  [0,'ពិនិត្យភស្តុតាង និងព័ត៌មានដែលមាន។'],[0,'ពិនិត្យការពិតមុនពេលធ្វើការសម្រេចចិត្ត។'],[0,'ពិនិត្យព័ត៌មាន និងឯកសារភស្តុតាង។'],
  [1,'មនុស្សជាអ្នកសម្រេចចិត្តចុងក្រោយ។'],[1,'ប្រើដំណើរការត្រួតពិនិត្យដែលបានកំណត់។'],[1,'មនុស្សត្រូវត្រួតពិនិត្យ និងសម្រេចចិត្តចុងក្រោយ។']
 ]),
 zh:Object.freeze([
  [0,'请审查证据和现有资料。'],[0,'作出决定前，请检查事实。'],[0,'核查现有证据与信息。'],
  [1,'由人工作出最终决定。'],[1,'请遵循既定审核流程，确保人工审核。'],[1,'人工审核后，由人工作出最终决定。']
 ])
});
function grams(text){
 const chars=Array.from(text.normalize('NFC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,''));
 const out=new Set();
 for(let i=0;i+1<chars.length;i++)out.add(chars[i]+chars[i+1]);
 return out;
}
function fit(rows){
 const counts=[new Map(),new Map()],docs=[0,0];
 for(const [label,text] of rows){
  docs[label]++;
  for(const gram of grams(text))counts[label].set(gram,(counts[label].get(gram)||0)+1);
 }
 // Bernoulli feature likelihood ratios with Laplace smoothing; ignore unseen features.
 const weights=new Map();
 for(const gram of new Set([...counts[0].keys(),...counts[1].keys()])){
  const p0=((counts[0].get(gram)||0)+1)/(docs[0]+2);
  const p1=((counts[1].get(gram)||0)+1)/(docs[1]+2);
  weights.set(gram,Math.log(p1/p0));
 }
 return weights;
}
const models=Object.freeze(Object.fromEntries(Object.entries(examples).map(([locale,rows])=>[locale,fit(rows)])));
function score(weights,text){
 let sum=0,matched=0;
 for(const gram of grams(text)){
  if(!weights.has(gram))continue;
  sum+=weights.get(gram);matched++;
 }
 return matched?sum/matched:null;
}
// The only allowed inference payload is the immutable public guidance from the
// accepted core. The caller cannot supply free-form text, tools or account data.
import {reviewGuidanceTemplates} from './ai-model-provider.mjs';
export async function localGuidanceProvider(payload,{signal}={}){
 if(!(signal instanceof AbortSignal)||signal.aborted)return null;
 if(!payload||typeof payload!=='object'||Object.getPrototypeOf(payload)!==Object.prototype)return null;
 const keys=Reflect.ownKeys(payload);
 if(keys.length!==3||!['task','locale','choices'].every(k=>keys.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(payload,k),'value')))return null;
 const {task,locale,choices}=payload;
 if(task!=='select-template'||typeof locale!=='string'||!Object.hasOwn(models,locale)||choices!==reviewGuidanceTemplates[locale])return null;
 const scores=choices.map(text=>score(models[locale],text));
 if(scores.some(x=>x===null||!Number.isFinite(x)))return null;
 if(scores[0]===scores[1])return null;
 if(signal.aborted)return null;
 return {index:scores[1]>scores[0]?1:0};
}
