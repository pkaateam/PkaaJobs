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
// Public guidance corpus: generic information vs actionable, reviewed
// next steps. All training text is fixed, synthetic and public. The same
// learner and selector serve task-specific catalogs; no private prompts.
const publicExamples=Object.freeze({
 en:Object.freeze([[0,'Search public jobs. Prepare a CV. Use official help. Private information.'],[0,'Application status is private. Human review is required.'],[0,'Search approved vacancies and account information.'],[1,'Review the job title, location, skills and qualifications.'],[1,'Sign in to your account, open the authorized workspace and review records.'],[1,'Use the website or official recovery workflow securely. Share only through authorized controls.']]),
 km:Object.freeze([[0,'ស្វែងរកការងារសាធារណៈ។ រៀបចំ CV។ ព័ត៌មានឯកជន។'],[0,'ស្ថានភាពពាក្យសុំការងារ។ ត្រូវមានការត្រួតពិនិត្យដោយមនុស្ស។'],[0,'ប្រើជំនួយផ្លូវការ។'],[1,'សូមពិនិត្យមុខតំណែង ទីតាំង ជំនាញ និងគុណវុឌ្ឍិ។'],[1,'ចូលគណនី និងបើកកន្លែងធ្វើការដែលមានការអនុញ្ញាត។'],[1,'ប្រើគេហទំព័រ ឬដំណើរការស្ដារគណនីដោយសុវត្ថិភាព។ ចែករំលែកតាមការអនុញ្ញាតប៉ុណ្ណោះ។']]),
 zh:Object.freeze([[0,'搜索公开职位，准备简历。私人信息。'],[0,'申请状态需要人工审核。'],[0,'使用官方帮助。'],[1,'核对职位名称、地点、技能和资历。'],[1,'登录账户，打开授权的工作区并查看记录。'],[1,'通过网站或官方恢复流程安全处理，仅通过授权控制分享。']])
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
const publicModels=Object.freeze(Object.fromEntries(Object.entries(publicExamples).map(([locale,rows])=>[locale,fit(rows)])));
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
import {reviewGuidanceTemplates,publicGuidanceTemplates} from './ai-model-provider.mjs';
export async function localGuidanceProvider(payload,{signal}={}){
 if(!(signal instanceof AbortSignal)||signal.aborted)return null;
 if(!payload||typeof payload!=='object'||Object.getPrototypeOf(payload)!==Object.prototype)return null;
 const keys=Reflect.ownKeys(payload);
 if(keys.length!==3||!['task','locale','choices'].every(k=>keys.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(payload,k),'value')))return null;
 const {task,locale,choices}=payload;
 if(task!=='select-template'||typeof locale!=='string'||!Object.hasOwn(models,locale))return null;
 const admin=choices===reviewGuidanceTemplates[locale];
 const publicChoice=Object.values(publicGuidanceTemplates).some(task=>choices===task[locale]);
 if(!admin&&!publicChoice)return null;
 const scores=choices.map(text=>score((admin?models:publicModels)[locale],text));
 if(scores.some(x=>x===null||!Number.isFinite(x)))return null;
 if(scores[0]===scores[1])return null;
 if(signal.aborted)return null;
 return {index:scores[1]>scores[0]?1:0};
}
