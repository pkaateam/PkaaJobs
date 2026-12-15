import {searchPreviewJobs,previewLocale} from './telegram-mini-app-model.mjs';
const translations={
 en:{brand:'Your next opportunity starts here',welcome:'Find work that moves you forward.',sub:'Explore opportunities from employers on PkaaJobs.',tag:'Preview mode · Sample jobs',language:'Language',preview:'Preview only',notice:'These are sample vacancies. Live job search and account features are not connected.',search:'Find your next job',query:'Job title or keyword',placeholder:'e.g. Accountant',location:'Location',all:'Any location',button:'Search sample jobs',results:'Explore sample jobs',footer:'This is an offline preview. Account linking, applications and alerts are not active. Never enter passwords or personal documents here.',empty:'No sample jobs match your search.',count:'{n} sample jobs'},
 km:{brand:'ឱកាសការងារថ្មីរបស់អ្នក ចាប់ផ្ដើមនៅទីនេះ',welcome:'ស្វែងរកការងារដែលជួយអ្នកឈានទៅមុខ។',sub:'ស្វែងយល់ពីឱកាសការងារពីនិយោជកនៅលើ PkaaJobs។',tag:'របៀបមើលជាមុន · ការងារគំរូ',language:'ភាសា',preview:'សម្រាប់មើលជាមុនប៉ុណ្ណោះ',notice:'នេះជាការងារគំរូប៉ុណ្ណោះ។ ការស្វែងរកការងារផ្ទាល់ និងមុខងារគណនីមិនទាន់ភ្ជាប់ទេ។',search:'ស្វែងរកការងារបន្ទាប់របស់អ្នក',query:'មុខតំណែង ឬពាក្យគន្លឹះ',placeholder:'ឧ. គណនេយ្យករ',location:'ទីតាំង',all:'គ្រប់ទីតាំង',button:'ស្វែងរកការងារគំរូ',results:'ស្វែងយល់ពីការងារគំរូ',footer:'នេះជាគំរូក្រៅបណ្ដាញ។ ការភ្ជាប់គណនី ការដាក់ពាក្យ និងការជូនដំណឹងមិនទាន់ដំណើរការទេ។ សូមកុំបញ្ចូលពាក្យសម្ងាត់ ឬឯកសារផ្ទាល់ខ្លួននៅទីនេះ។',empty:'មិនមានការងារគំរូដែលត្រូវនឹងការស្វែងរករបស់អ្នកទេ។',count:'ការងារគំរូចំនួន {n}'},
 'zh-Hans':{brand:'您的下一份工作，从这里开始',welcome:'寻找让您不断成长的工作机会。',sub:'探索 PkaaJobs 雇主发布的职位。',tag:'预览模式 · 示例职位',language:'语言',preview:'仅供预览',notice:'以下为示例职位。实时职位搜索和账户功能尚未连接。',search:'寻找您的下一份工作',query:'职位名称或关键词',placeholder:'例如：会计',location:'地点',all:'不限地点',button:'搜索示例职位',results:'浏览示例职位',footer:'这是离线预览。账户绑定、职位申请和提醒尚未启用。请勿在此输入密码或个人文件。',empty:'没有找到符合条件的示例职位。',count:'共显示 {n} 个示例职位'}
};
const el=id=>document.getElementById(id);
function render(){
 const lang=previewLocale(el('language').value),t=translations[lang];document.documentElement.lang=lang;
 const labels={brandCaption:t.brand,welcomeHeading:t.welcome,welcomeText:t.sub,previewTag:t.tag,languageLabel:t.language,previewHeading:t.preview,previewNotice:t.notice,searchHeading:t.search,queryLabel:t.query,locationLabel:t.location,allLocations:t.all,searchButton:t.button,resultsHeading:t.results,footerNote:t.footer};
 for(const [id,value] of Object.entries(labels))el(id).textContent=value;
 el('query').placeholder=t.placeholder;
 const rows=searchPreviewJobs({query:el('query').value,location:el('location').value});
 el('resultsStatus').textContent=rows.length?t.count.replace('{n}',rows.length):t.empty;
 const fragment=document.createDocumentFragment();
 for(const row of rows){
  const card=document.createElement('article'),title=document.createElement('h3'),meta=document.createElement('p');
  title.textContent=row.title;meta.textContent=[row.company,row.location,row.type].join(' · ');card.append(title,meta);fragment.append(card);
 }
 el('results').replaceChildren(fragment);
}
el('searchForm').addEventListener('submit',event=>{event.preventDefault();render()});
el('language').addEventListener('change',render);
render();
