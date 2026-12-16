import {searchPreviewJobs,previewLocale,fixtureJobs} from './telegram-mini-app-model.mjs';
const translations={
 en:{brand:'Your next opportunity starts here',welcome:'Find work that moves you forward.',sub:'Explore opportunities from employers on PkaaJobs.',tag:'Preview mode · Sample jobs',language:'Language',preview:'Preview only',notice:'These are sample vacancies. Live job search and account features are not connected.',search:'Find your next job',query:'Job title or keyword',placeholder:'e.g. Accountant',location:'Location',all:'Any location',button:'Search sample jobs',results:'Explore sample jobs',footer:'This is an offline preview. Account linking, applications and alerts are not active. Never enter passwords or personal documents here.',empty:'No sample jobs match your search.',count:'{n} sample jobs',details:'View job details',contact:'Employer contact',company:'Employer',salary:'Salary',summary:'About this role',requirements:'What you will need',back:'Close details',contactTitle:'Contact this employer',contactNotice:'This is a demonstration employer. Verified contact details are not available in this preview.',notLive:'Not connected'},
 km:{brand:'ឱកាសការងារថ្មីរបស់អ្នក ចាប់ផ្ដើមនៅទីនេះ',welcome:'ស្វែងរកការងារដែលជួយអ្នកឈានទៅមុខ។',sub:'ស្វែងយល់ពីឱកាសការងារពីនិយោជកនៅលើ PkaaJobs។',tag:'របៀបមើលជាមុន · ការងារគំរូ',language:'ភាសា',preview:'សម្រាប់មើលជាមុនប៉ុណ្ណោះ',notice:'នេះជាការងារគំរូប៉ុណ្ណោះ។ ការស្វែងរកការងារផ្ទាល់ និងមុខងារគណនីមិនទាន់ភ្ជាប់ទេ។',search:'ស្វែងរកការងារបន្ទាប់របស់អ្នក',query:'មុខតំណែង ឬពាក្យគន្លឹះ',placeholder:'ឧ. គណនេយ្យករ',location:'ទីតាំង',all:'គ្រប់ទីតាំង',button:'ស្វែងរកការងារគំរូ',results:'ស្វែងយល់ពីការងារគំរូ',footer:'នេះជាគំរូក្រៅបណ្ដាញ។ ការភ្ជាប់គណនី ការដាក់ពាក្យ និងការជូនដំណឹងមិនទាន់ដំណើរការទេ។ សូមកុំបញ្ចូលពាក្យសម្ងាត់ ឬឯកសារផ្ទាល់ខ្លួននៅទីនេះ។',empty:'មិនមានការងារគំរូដែលត្រូវនឹងការស្វែងរករបស់អ្នកទេ។',count:'ការងារគំរូចំនួន {n}',details:'មើលព័ត៌មានការងារ',contact:'ទំនាក់ទំនងនិយោជក',company:'និយោជក',salary:'ប្រាក់ខែ',summary:'អំពីតួនាទីនេះ',requirements:'លក្ខខណ្ឌតម្រូវ',back:'បិទព័ត៌មាន',contactTitle:'ទាក់ទងនិយោជកនេះ',contactNotice:'នេះជានិយោជកសាកល្បង។ មិនមានព័ត៌មានទំនាក់ទំនងដែលបានផ្ទៀងផ្ទាត់នៅក្នុងគំរូនេះទេ។',notLive:'មិនទាន់ភ្ជាប់'},
 'zh-Hans':{brand:'您的下一份工作，从这里开始',welcome:'寻找让您不断成长的工作机会。',sub:'探索 PkaaJobs 雇主发布的职位。',tag:'预览模式 · 示例职位',language:'语言',preview:'仅供预览',notice:'以下为示例职位。实时职位搜索和账户功能尚未连接。',search:'寻找您的下一份工作',query:'职位名称或关键词',placeholder:'例如：会计',location:'地点',all:'不限地点',button:'搜索示例职位',results:'浏览示例职位',footer:'这是离线预览。账户绑定、职位申请和提醒尚未启用。请勿在此输入密码或个人文件。',empty:'没有找到符合条件的示例职位。',count:'共显示 {n} 个示例职位',details:'查看职位详情',contact:'联系雇主',company:'雇主',salary:'薪资',summary:'职位介绍',requirements:'任职要求',back:'关闭详情',contactTitle:'联系这位雇主',contactNotice:'这是演示雇主。此预览中没有经过验证的联系方式。',notLive:'尚未连接'}
};
const el=id=>document.getElementById(id);
let activeJob=null;
function node(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
function renderDetails(job,t){
 activeJob=job;const box=el('jobDetails');box.replaceChildren();box.hidden=false;
 box.append(node('h3',job.title),node('p',job.company+' · '+job.location+' · '+job.type));
 box.append(node('h4',t.salary),node('p',job.salary),node('h4',t.summary),node('p',job.summary),node('h4',t.requirements),node('p',job.requirements));
 const close=node('button',t.back);close.type='button';close.addEventListener('click',()=>{box.hidden=true;el('employerContact').hidden=true;activeJob=null;});box.append(close);
}
function renderContact(job,t){
 const box=el('employerContact');box.replaceChildren();box.hidden=false;
 box.append(node('h3',t.contactTitle),node('p',job.contact),node('p',t.contactNotice));
 const close=node('button',t.back,'secondary');close.type='button';close.addEventListener('click',()=>box.hidden=true);box.append(close);
}
function render(){
 const lang=previewLocale(el('language').value),t=translations[lang];document.documentElement.lang=lang;
 const labels={brandCaption:t.brand,welcomeHeading:t.welcome,welcomeText:t.sub,previewTag:t.tag,languageLabel:t.language,previewHeading:t.preview,previewNotice:t.notice,searchHeading:t.search,queryLabel:t.query,locationLabel:t.location,allLocations:t.all,searchButton:t.button,resultsHeading:t.results,footerNote:t.footer};
 for(const [id,value] of Object.entries(labels))el(id).textContent=value;
 el('query').placeholder=t.placeholder;
 const rows=searchPreviewJobs({query:el('query').value,location:el('location').value});
 el('resultsStatus').textContent=rows.length?t.count.replace('{n}',rows.length):t.empty;
 const fragment=document.createDocumentFragment();
 for(const job of rows){
  const card=node('article',undefined,'job-card'),title=node('h3',job.title),company=node('p',job.company,'company'),meta=node('div',undefined,'job-meta');
  for(const value of [job.location,job.type,job.salary])meta.append(node('span',value));
  const actions=node('div',undefined,'job-actions'),details=node('button',t.details),contact=node('button',t.contact,'secondary');
  details.type=contact.type='button';details.addEventListener('click',()=>renderDetails(job,t));contact.addEventListener('click',()=>{renderDetails(job,t);renderContact(job,t);});
  actions.append(details,contact);card.append(title,company,meta,actions);fragment.append(card);
 }
 el('results').replaceChildren(fragment);
 if(activeJob){const still=rows.find(job=>job.id===activeJob.id);if(still)renderDetails(still,t);else{el('jobDetails').hidden=true;el('employerContact').hidden=true;activeJob=null;}}
}
el('searchForm').addEventListener('submit',event=>{event.preventDefault();render()});
el('language').addEventListener('change',()=>{activeJob=null;el('jobDetails').hidden=true;el('employerContact').hidden=true;render()});
render();
