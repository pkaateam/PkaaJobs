// AI-R01/P0.2 shared review-only template provider. Adapted from AI-R01
// d335e99ceaf533db7e6d4f6ce92699ebcac13cf2. No network, credentials,
// account data, arbitrary generated text, tools or write capability.
const catalog=entries=>Object.freeze(Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,Object.freeze(v)])));
export const reviewGuidanceTemplates = catalog({
 en:['Review the available evidence before making a decision.','Use the established review workflow; a human makes the final decision.'],
 km:['ពិនិត្យភស្តុតាងដែលមាន មុនពេលធ្វើការសម្រេចចិត្ត។','ប្រើដំណើរការត្រួតពិនិត្យដែលបានកំណត់។ មនុស្សជាអ្នកសម្រេចចិត្តចុងក្រោយ។'],
 zh:['作出决定前，请审查现有证据。','请遵循既定审核流程，由人工作出最终决定。']
});
// Static, public information only. These responses never claim an account,
// vacancy, CV, application, interview or employment outcome was verified.
export const publicGuidanceTemplates=Object.freeze({
 help:catalog({
  en:['Use the job search to discover approved vacancies.','Use the PkaaJobs website to apply securely.'],
  km:['ប្រើការស្វែងរកការងារ ដើម្បីរកមើលការងារដែលបានអនុម័ត។','ប្រើគេហទំព័រ PkaaJobs ដើម្បីដាក់ពាក្យដោយសុវត្ថិភាព។'],
  zh:['使用职位搜索查看已审核的公开职位。','请通过 PkaaJobs 网站安全地申请职位。']
 }),
 jobs:catalog({
  en:['Search approved public vacancies.','Refine your search by job title, location or employment type.'],
  km:['ស្វែងរកការងារសាធារណៈដែលបានអនុម័ត។','កំណត់ការស្វែងរកតាមមុខតំណែង ទីតាំង ឬប្រភេទការងារ។'],
  zh:['搜索已审核的公开职位。','按职位名称、地点或就业类型缩小搜索范围。']
 }),
 cv:catalog({
  en:['Use PkaaCV to prepare a CV. Do not send your CV or personal details in chat.','In PkaaCV, review your skills, work experience and qualifications before saving. Share the CV only through the authorized application workflow.'],
  km:['ប្រើ PkaaCV ដើម្បីរៀបចំ CV។ កុំផ្ញើ CV ឬព័ត៌មានផ្ទាល់ខ្លួនក្នុងការជជែក។','នៅក្នុង PkaaCV សូមពិនិត្យជំនាញ បទពិសោធន៍ការងារ និងគុណវុឌ្ឍិមុនរក្សាទុក។ ចែករំលែក CV តាមដំណើរការដាក់ពាក្យដែលមានការអនុញ្ញាតប៉ុណ្ណោះ។'],
  zh:['使用 PkaaCV 准备简历。请勿在聊天中发送简历或个人资料。','在 PkaaCV 中检查技能、工作经历和资历后再保存。仅通过授权的申请流程分享简历。']
 }),
 applications:catalog({
  en:['Application status is private. Use your authenticated PkaaJobs account to review it.','Sign in to PkaaJobs and open your own applications to review their recorded status. Do not share sign-in credentials here.'],
  km:['ស្ថានភាពពាក្យសុំការងារជាព័ត៌មានឯកជន។ ប្រើគណនី PkaaJobs ដែលបានផ្ទៀងផ្ទាត់ដើម្បីពិនិត្យ។','ចូលគណនី PkaaJobs ហើយបើកពាក្យសុំការងាររបស់អ្នក ដើម្បីពិនិត្យស្ថានភាពដែលបានកត់ត្រា។ កុំចែករំលែកព័ត៌មានចូលគណនីនៅទីនេះ។'],
  zh:['申请状态属于私人信息。请登录自己的 PkaaJobs 账户查看。','登录 PkaaJobs，打开自己的申请并查看已记录的状态。请勿在此分享登录凭据。']
 }),
 employer:catalog({
  en:['Prepare job information in the authorized employer workspace. Human review is required.','In the employer workspace, review the job title, responsibilities, qualifications and location before submitting for human review.'],
  km:['រៀបចំព័ត៌មានការងារក្នុងកន្លែងធ្វើការនិយោជកដែលមានការអនុញ្ញាត។ ត្រូវមានការត្រួតពិនិត្យដោយមនុស្ស។','ក្នុងកន្លែងធ្វើការនិយោជក សូមពិនិត្យមុខតំណែង ភារកិច្ច គុណវុឌ្ឍិ និងទីតាំង មុនបញ្ជូនឱ្យមនុស្សត្រួតពិនិត្យ។'],
  zh:['在授权的雇主工作区准备职位信息，必须由人工审核。','在雇主工作区核对职位名称、职责、资历要求和地点，然后提交人工审核。']
 }),
 support:catalog({
  en:['Use the official help options for PkaaJobs. Never share passwords or verification codes.','For account or security problems, use the official account recovery or support workflow. Do not send passwords or verification codes in Telegram.'],
  km:['ប្រើជម្រើសជំនួយផ្លូវការរបស់ PkaaJobs។ កុំចែករំលែកពាក្យសម្ងាត់ ឬលេខកូដផ្ទៀងផ្ទាត់។','ចំពោះបញ្ហាគណនី ឬសុវត្ថិភាព ប្រើដំណើរការស្ដារគណនី ឬជំនួយផ្លូវការ។ កុំផ្ញើពាក្យសម្ងាត់ ឬលេខកូដផ្ទៀងផ្ទាត់ក្នុង Telegram។'],
  zh:['使用 PkaaJobs 官方帮助选项。切勿分享密码或验证码。','如遇到账户或安全问题，请使用官方账户恢复或支持流程。不要在 Telegram 中发送密码或验证码。']
 }),
 privacy:catalog({
  en:['Never send passwords, verification codes or private documents in chat.','Keep CVs and application records in their authorized workspace. Use only the approved privacy and account controls.'],
  km:['កុំផ្ញើពាក្យសម្ងាត់ លេខកូដផ្ទៀងផ្ទាត់ ឬឯកសារឯកជនក្នុងការជជែក។','រក្សា CV និងកំណត់ត្រាពាក្យសុំការងារក្នុងកន្លែងធ្វើការដែលមានការអនុញ្ញាត។ ប្រើការគ្រប់គ្រងឯកជនភាព និងគណនីដែលបានអនុម័តប៉ុណ្ណោះ។'],
  zh:['切勿在聊天中发送密码、验证码或私人文件。','将简历和申请记录保存在授权的工作区。仅使用已批准的隐私和账户控制功能。']
 })
});
export function normalizeGuidanceLocale(locale){
 if(locale==='zh-Hans')return 'zh';
 return typeof locale==='string'&&Object.hasOwn(reviewGuidanceTemplates,locale)?locale:null;
}
const unavailable=()=>({source:'unavailable',text:null});
const approvedPublicIntent=intent=>typeof intent==='string'&&Object.hasOwn(publicGuidanceTemplates,intent);
export function publicGuidanceFallback(intent,locale='en'){
 const normalized=normalizeGuidanceLocale(locale);
 return approvedPublicIntent(intent)&&normalized?{source:'offline',text:publicGuidanceTemplates[intent][normalized][0]}:unavailable();
}
function selectionIndex(value,length){
 if(value===null||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)return -1;
 const keys=Reflect.ownKeys(value);
 if(keys.length!==1||keys[0]!=='index')return -1;
 const descriptor=Object.getOwnPropertyDescriptor(value,'index');
 if(!descriptor||!Object.hasOwn(descriptor,'value'))return -1;
 const index=descriptor.value;
 return Number.isSafeInteger(index)&&index>=0&&index<length?index:-1;
}
// Single admission/provider deadline and bounded outstanding work. An expired
// promise retains its slot until it actually settles; no late invocation,
// refund, retry, or unbounded accumulation if a dependency ignores abort.
// Durable reservation and provider cost constraints are trusted host obligations.
// Usage counters are redacted, per instance, and NOT durable quotas or billing.
export function createApprovedGuidanceGateway({enabled=false,provider,admitRequest,timeoutMs=1000}={}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>5000)throw Error('Invalid provider deadline');
 let active=0;
 const counters={requests:0,selected:0,offline:0,unavailable:0,admitted:0,providerCalls:0,disabled:0,busy:0,denied:0,timeout:0,invalidOutput:0,error:0};
 const done=(response,reason)=>{counters[response.source==='model-selection'?'selected':response.source]++;if(reason)counters[reason]++;return response;};
 async function select(intent,locale,admin){
  counters.requests++;
  const normalized=normalizeGuidanceLocale(locale);
  if(!normalized||(!admin&&!approvedPublicIntent(intent)))return done(unavailable());
  const choices=admin?reviewGuidanceTemplates[normalized]:publicGuidanceTemplates[intent][normalized];
  const fallback={source:'offline',text:choices[0]};
  if(enabled!==true||typeof provider!=='function'||typeof admitRequest!=='function')return done(fallback,'disabled');
  if(active>=2)return done(fallback,'busy');
  active++;
  const reservation=Object.freeze(admin?{task:'public-review-guidance',units:1}:{role:'user',intent,units:1});
  const controller=new AbortController(),signal=controller.signal,options=Object.freeze({signal});
  let timer;
  const deadline=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({reason:'timeout'});},timeoutMs);});
  const work=(async()=>{
   try{
    const allowed=await admitRequest(reservation,options);
    if(signal.aborted)return {reason:'timeout'};
    if(allowed!==true)return {reason:'denied'};
    counters.admitted++;counters.providerCalls++;
    const output=await provider(Object.freeze({task:'select-template',locale:normalized,choices}),options);
    if(signal.aborted)return {reason:'timeout'};
    const index=selectionIndex(output,choices.length);
    return index===-1?{reason:'invalidOutput'}:{index};
   }catch{return {reason:signal.aborted?'timeout':'error'};}
   finally{active--;}
  })();
  try{
   const result=await Promise.race([deadline,work]);
   return Object.hasOwn(result,'index')?done({source:'model-selection',text:choices[result.index]}):done(fallback,result.reason);
  }finally{clearTimeout(timer);controller.abort();}
 }
 return Object.freeze({
  reviewGuidance:(locale='en')=>select(null,locale,true),
  publicGuidance:(intent,locale='en')=>select(intent,locale,false),
  getUsageSnapshot:()=>Object.freeze({...counters,inFlight:active})
 });
}
// Backward-compatible AI-R01 administrator provider contract. This does not
// mount an administrator service or grant access; the existing consumer owns
// authorization. Only the exact existing reviewed templates are exposed.
export function createModelProvider({enabled=false,provider,admitFreeRequest,timeoutMs=1000}={}){
 const gateway=createApprovedGuidanceGateway({enabled,provider,admitRequest:admitFreeRequest,timeoutMs});
 return Object.freeze({
  async reviewGuidance(locale='en'){return {...await gateway.reviewGuidance(locale),humanReviewRequired:true};}
 });
}
