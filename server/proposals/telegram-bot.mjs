// UI-06 inactive proposal. No webhook registration, account linking or network calls by default.
import {timingSafeEqual} from 'node:crypto';
import {recognizeTelegramIntent} from './telegram-intent.mjs';
import {publicGuidanceFallback,publicGuidanceTemplates} from './ai-model-provider.mjs';
const guidanceCommands=Object.freeze({'/assistant':'help','/ai':'help','/jobhelp':'jobs','/cvhelp':'cv','/applicationhelp':'applications','/employerhelp':'employer','/support':'support','/privacy':'privacy'});
// The Assistant offers fixed, localized guidance topics without storing conversation
// history or introducing any new service or execution permissions.
const assistantTopics=Object.freeze({
 en:Object.freeze({jobs:'Job Guidance',cv:'CV Guidance',applications:'Application Guidance',employer:'Employer Guidance',support:'Support',privacy:'Privacy',menu:'Main Menu'}),
 km:Object.freeze({jobs:'ការណែនាំស្វែងរកការងារ',cv:'ការណែនាំអំពី CV',applications:'ការណែនាំដាក់ពាក្យ',employer:'ការណែនាំនិយោជក',support:'ជំនួយពីសេវាកម្ម',privacy:'ឯកជនភាព',menu:'ម៉ឺនុយមេ'}),
 zh:Object.freeze({jobs:'职位指引',cv:'简历指引',applications:'申请指引',employer:'雇主指引',support:'客服支持',privacy:'隐私',menu:'主菜单'})
});
const guidanceHint=Object.freeze({en:'Assistant: /assistant /jobhelp /cvhelp /applicationhelp /employerhelp /support /privacy',km:'ជំនួយការ៖ /assistant /jobhelp /cvhelp /applicationhelp /employerhelp /support /privacy',zh:'助手：/assistant /jobhelp /cvhelp /applicationhelp /employerhelp /support /privacy'});
// Treat even a misconfigured presentation adapter as untrusted output.
async function guidance(present,intent,locale){
 const fallback=publicGuidanceFallback(intent,locale).text;
 if(typeof present!=='function')return fallback;
 try{
  const result=await present(Object.freeze({intent,locale}));
  if(!result||Object.getPrototypeOf(result)!==Object.prototype||Reflect.ownKeys(result).length!==2)return fallback;
  const source=Object.getOwnPropertyDescriptor(result,'source'),text=Object.getOwnPropertyDescriptor(result,'text');
  if(!source||!text||!Object.hasOwn(source,'value')||!Object.hasOwn(text,'value'))return fallback;
  if(!['offline','model-selection'].includes(source.value)||!publicGuidanceTemplates[intent][locale].includes(text.value))return fallback;
  return text.value;
 }catch{return fallback;}
}
const copy={
 en:{welcome:'PkaaJobs Smart Bot\nWelcome to PkaaJobs! Find your next opportunity.',menuJobs:'Find Jobs',menuSearch:'Search Jobs',menuHelp:'Help',menuAssistant:'Assistant',menuAccount:'Connect Account',help:'PkaaJobs | /jobs — latest vacancies; /search <job title> — search; /help — commands. Never send passwords or CVs here.',empty:'No matching public vacancies found.',unavailable:'Public vacancies are temporarily unavailable.',deferred:'Account linking and alerts are not enabled. Use the PkaaJobs website.',heading:'Public vacancies'},
 km:{welcome:'PkaaJobs Smart Bot\nសូមស្វាគមន៍មកកាន់ PkaaJobs! ស្វែងរកឱកាសការងារបន្ទាប់របស់អ្នក។',menuJobs:'ស្វែងរកការងារ',menuSearch:'ស្វែងរកតាមពាក្យ',menuHelp:'ជំនួយ',menuAssistant:'ជំនួយការ',menuAccount:'ភ្ជាប់គណនី',help:'PkaaJobs | /jobs — ការងារថ្មីៗ; /search <មុខតំណែង> — ស្វែងរក; /help — ជំនួយ។ កុំផ្ញើពាក្យសម្ងាត់ ឬ CV នៅទីនេះ។',empty:'រកមិនឃើញការងារសាធារណៈដែលត្រូវគ្នា។',unavailable:'មិនអាចបង្ហាញការងារសាធារណៈនៅពេលនេះ។',deferred:'ការភ្ជាប់គណនី និងការជូនដំណឹងមិនទាន់បើកទេ។ សូមប្រើគេហទំព័រ PkaaJobs។',heading:'ការងារសាធារណៈ'},
 zh:{welcome:'PkaaJobs Smart Bot\n欢迎使用 PkaaJobs！寻找您的下一份工作机会。',menuJobs:'查找职位',menuSearch:'搜索职位',menuHelp:'帮助',menuAssistant:'助手',menuAccount:'连接账户',help:'PkaaJobs | /jobs — 最新职位；/search <职位名称> — 搜索；/help — 帮助。请勿在此发送密码或简历。',empty:'未找到匹配的公开职位。',unavailable:'暂时无法获取公开职位。',deferred:'账户绑定和提醒尚未启用。请使用 PkaaJobs 网站。',heading:'公开职位'}
};
const secretPattern=/^[A-Za-z0-9_-]{32,256}$/;
function authorized(expected,received){
 if(typeof expected!=='string'||typeof received!=='string'||!secretPattern.test(expected)||!secretPattern.test(received))return false;
 const a=Buffer.from(expected),b=Buffer.from(received);return a.length===b.length&&timingSafeEqual(a,b);
}
function field(value,max=120){return typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,' ').trim()).slice(0,max).join(''):'';}
function locale(value){return typeof value==='string'&&/^km(?:-|$)/i.test(value)?'km':typeof value==='string'&&/^zh(?:-|$)/i.test(value)?'zh':'en';}
const languageLabels={en:{language:'Language',choose:'Choose your language:',saved:'Language preference saved.',failed:'Could not save your language preference. Please try again.',en:'English',km:'ភាសាខ្មែរ',zh:'中文'},km:{language:'ភាសា',choose:'សូមជ្រើសរើសភាសា៖',saved:'បានរក្សាទុកចំណូលចិត្តភាសា។',failed:'មិនអាចរក្សាទុកភាសាបានទេ។ សូមព្យាយាមម្ដងទៀត។',en:'English',km:'ភាសាខ្មែរ',zh:'中文'},zh:{language:'语言',choose:'请选择您的语言：',saved:'语言偏好已保存。',failed:'无法保存语言偏好，请重试。',en:'English',km:'ភាសាខ្មែរ',zh:'中文'}};
function response(status,body=null){return {status,body};}
export function createTelegramBotProposal({enabled=false,webhookSecret,readPublicJobs,presentGuidance,admitUpdate,getLanguagePreference,saveLanguagePreference,now=()=>Date.now()}={}){
 return async function handle({method,secretHeader,body}={}){
  if(!enabled)return response(503);
  if(method!=='POST')return response(405);
  if(!authorized(webhookSecret,secretHeader))return response(403);
  if(typeof body!=='string'||Buffer.byteLength(body)>32768)return response(413);
  let update;try{update=JSON.parse(body);}catch{return response(400);}
  if(!Number.isSafeInteger(update?.update_id)||update.update_id<0)return response(400);
  const m=update.message;
  if(!m||m.chat?.type!=='private'||!Number.isSafeInteger(m.chat.id)||m.chat.id<=0||m.from?.id!==m.chat.id||m.from?.is_bot!==false||typeof m.text!=='string')return response(200);
  if(typeof admitUpdate!=='function')return response(503);
  try{if(await admitUpdate({updateId:update.update_id,chatId:m.chat.id})!==true)return response(200);}catch{return response(503);}
  let selected=locale(m.from.language_code);
  if(typeof getLanguagePreference==='function'){try{const saved=await getLanguagePreference({telegramUserId:m.from.id});if(['en','km','zh','zh-Hans'].includes(saved))selected=saved==='zh-Hans'?'zh':saved;}catch{}}
  const t=copy[selected],labels=languageLabels[selected];
  const reply=text=>response(200,{method:'sendMessage',chat_id:m.chat.id,text,link_preview_options:{is_disabled:true}});
  const menu=()=>response(200,{method:'sendMessage',chat_id:m.chat.id,text:t.welcome,reply_markup:{keyboard:[[{text:t.menuJobs},{text:t.menuSearch}],[{text:t.menuHelp},{text:t.menuAccount}],[{text:labels.language}],[{text:t.menuAssistant}]],resize_keyboard:true,is_persistent:true},link_preview_options:{is_disabled:true}});
  if(m.text.length>256)return reply(t.help+'\n'+guidanceHint[selected]);
  const command=m.text.trim();
  const guidanceCommand=command===t.menuAssistant?'/assistant':command.toLowerCase();
  const topics=assistantTopics[selected];
  if(command===topics.menu)return menu();
  const selectedTopic=Object.keys(topics).find(key=>key!=='menu'&&topics[key]===command);
  const guidanceIntent=Object.hasOwn(guidanceCommands,guidanceCommand)?guidanceCommands[guidanceCommand]:selectedTopic;
  if(guidanceIntent){
   const text=await guidance(presentGuidance,guidanceIntent,selected);
   const keyboard=[['jobs','cv'],['applications','employer'],['support','privacy'],['menu']].map(row=>row.map(key=>({text:topics[key]})));
   return response(200,{method:'sendMessage',chat_id:m.chat.id,text,reply_markup:{keyboard,resize_keyboard:true,is_persistent:true},link_preview_options:{is_disabled:true}});
  }
  if(/^\/(?:start|menu)(?:@[^\s]+)?$/i.test(command))return menu();
  if(command==='/language'||command===labels.language)return response(200,{method:'sendMessage',chat_id:m.chat.id,text:labels.choose,reply_markup:{keyboard:[[{text:labels.en},{text:labels.km},{text:labels.zh}]],resize_keyboard:true,one_time_keyboard:true}});
  const chosenLanguage=command===labels.en?'en':command===labels.km?'km':command===labels.zh?'zh':null;
  if(chosenLanguage){if(typeof saveLanguagePreference!=='function')return reply(labels.failed);try{const saved=await saveLanguagePreference({telegramUserId:m.from.id,language:chosenLanguage,explicitUserChoice:true});return reply(saved===true?languageLabels[chosenLanguage].saved:labels.failed);}catch{return reply(labels.failed);}}
  if(command===t.menuJobs)m.text='/jobs';
  if(command===t.menuSearch)return reply(({en:'Send: /search <job title>. Example: /search Accountant in Phnom Penh',km:'ផ្ញើ៖ /search <មុខតំណែង>។ ឧទាហរណ៍៖ /search Accountant in Phnom Penh',zh:'发送：/search <职位名称>。例如：/search Accountant in Phnom Penh'})[selected]);
  if(command===t.menuHelp)return reply(t.help+'\n'+guidanceHint[selected]);
  if(command===t.menuAccount)return reply(t.deferred);
  const {intent,query='',location='',employmentType=''}=recognizeTelegramIntent({role:'user',text:m.text});
  if(intent==='unknown'||intent==='help')return reply(t.help+'\n'+guidanceHint[selected]);
  if(intent==='deferred')return reply(t.deferred);
  if(intent==='unsupported')return reply(({en:'This search constraint is not supported yet. Try a job title, location and employment type.',km:'លក្ខខណ្ឌស្វែងរកនេះមិនទាន់គាំទ្រទេ។ សូមសាកល្បងមុខតំណែង ទីតាំង និងប្រភេទការងារ។',zh:'暂不支持此搜索条件。请尝试职位、地点和就业类型。'})[selected]);
  if(intent!=='jobs'&&intent!=='search')return reply(t.help+'\n'+guidanceHint[selected]);
  if(typeof readPublicJobs!=='function')return reply(t.unavailable);
  try{
   const stamp=now();if(!Number.isFinite(stamp))throw Error('Invalid clock');
   const rows=await readPublicJobs({query,limit:5,...(location?{location}:{}),...(employmentType?{employmentType}:{})});
   if(!Array.isArray(rows)||rows.length>5)throw Error('Invalid public result');
   const visible=rows.filter(r=>r?.status==='approved'&&r.companies?.verification_status==='verified'&&(r.expires_at===null||(typeof r.expires_at==='string'&&Date.parse(r.expires_at)>stamp))&&field(r.title)&&(!location||(typeof r.location==='string'&&r.location.toLowerCase().includes(location.toLowerCase())))&&(!employmentType||r.employment_type===employmentType));
   if(!visible.length)return reply(t.empty);
   return reply(t.heading+'\n\n'+visible.map((r,i)=>(i+1)+'. '+field(r.title)+'\n'+[field(r.companies.name),field(r.location),field(r.employment_type)].filter(Boolean).join(' · ')).join('\n\n'));
  }catch{return reply(t.unavailable);}
 };
}
