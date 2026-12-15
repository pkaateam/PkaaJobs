import {searchPreviewJobs,previewLocale} from './telegram-mini-app-model.mjs';
const translations={
 en:['Language','Offline preview','Example vacancies only. No live jobs, Telegram connection or account access.','Find jobs','Job title or keyword','Location','All locations','Search jobs','Example vacancies','Account linking, applications and alerts are disabled in this preview. Never enter passwords or CV information here.','No matching example vacancies.','Example vacancies shown:'],
 km:['ភាសា','គំរូក្រៅបណ្ដាញ','ការងារគំរូប៉ុណ្ណោះ។ មិនភ្ជាប់ការងារផ្ទាល់ Telegram ឬគណនីទេ។','ស្វែងរកការងារ','មុខតំណែង ឬពាក្យគន្លឹះ','ទីតាំង','គ្រប់ទីតាំង','ស្វែងរកការងារ','ការងារគំរូ','ការភ្ជាប់គណនី ការដាក់ពាក្យ និងការជូនដំណឹងមិនទាន់បើកទេ។ កុំបញ្ចូលពាក្យសម្ងាត់ ឬ CV នៅទីនេះ។','រកមិនឃើញការងារគំរូ។','ចំនួនការងារគំរូ៖'],
 'zh-Hans':['语言','离线预览','仅展示示例职位，未连接实时职位、Telegram 或账户。','查找职位','职位或关键词','地点','所有地点','搜索职位','示例职位','本预览未启用账户绑定、申请或提醒。请勿输入密码或简历信息。','未找到匹配的示例职位。','显示示例职位：']
};
const ids=['languageLabel','previewHeading','previewNotice','searchHeading','queryLabel','locationLabel','allLocations','searchButton','resultsHeading','footerNote'];
const el=id=>document.getElementById(id);
function render(){
 const lang=previewLocale(el('language').value),t=translations[lang];document.documentElement.lang=lang;
 ids.forEach((id,i)=>{el(id).textContent=t[i]});
 const rows=searchPreviewJobs({query:el('query').value,location:el('location').value});
 el('resultsStatus').textContent=rows.length?t[11]+' '+rows.length:t[10];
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
