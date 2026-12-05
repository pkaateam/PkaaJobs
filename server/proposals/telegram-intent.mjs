// Offline intent routing only; no model, network, execution or identity grants.
// Role must be supplied by the trusted bot handler after authentication.
const founder=new Map(Object.entries({
 '/start':'help','/help':'help','/status':'platform','platform status':'platform',
 '/development':'development','overall development':'development','github status':'development','ci status':'development','next development':'advice','/next':'advice','下一步开发':'advice','ការអភិវឌ្ឍបន្ទាប់':'advice',
 '/security':'security','security status':'security','/release':'release','release readiness':'release',
 '/incidents':'incidents','security incidents':'incidents','ហេតុការណ៍សុវត្ថិភាព':'incidents','安全事件':'incidents',
 '/business':'business','business performance':'business','business review':'business','លទ្ធផលអាជីវកម្ម':'business','业务表现':'business',
 '/financial':'financial','financial review':'financial','financial discrepancies':'financial','ពិនិត្យហិរញ្ញវត្ថុ':'financial','财务审核':'financial',
 '/trends_day':'trends_day','/trends_week':'trends_week','/trends_month':'trends_month','/trends_year':'trends_year',
 '/report':'report','executive report':'report','របាយការណ៍ស្ថាបនិក':'report','创始人报告':'report',
 'ស្ថានភាពប្រព័ន្ធ':'platform','ស្ថានភាពអភិវឌ្ឍន៍':'development','ស្ថានភាពសុវត្ថិភាព':'security','ភាពរួចរាល់សម្រាប់ចេញផ្សាយ':'release',
 '平台状态':'platform','开发进度':'development','安全状态':'security','发布准备情况':'release'
}));
const user=new Map(Object.entries({
 '/start':'help','/help':'help','/jobs':'jobs','latest jobs':'jobs','ការងារថ្មីៗ':'jobs','最新职位':'jobs',
 '/link':'deferred','/alerts':'deferred'
}));
const safeTitle=/^[\p{L}\p{M}\p{N} -]+$/u;
export function recognizeTelegramIntent({role,text}={}){
 const unknown={intent:'unknown'};
 if(!['user','founder'].includes(role)||typeof text!=='string'||text.length>256||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return unknown;
 const value=text.normalize('NFKC').trim().replace(/\s+/gu,' ');
 if(role==='founder')return {intent:founder.get(value.toLowerCase())||'unknown'};
 const direct=user.get(value.toLowerCase());
 if(direct)return {intent:direct};
 const match=value.match(/^(?:\/search |find jobs for |search jobs for |ស្វែងរកការងារ |搜索职位 )(.+)$/iu);
 if(!match)return unknown;
 const query=match[1].trim();
 if(query.length<1||query.length>80||!safeTitle.test(query))return unknown;
 // Explicit bounded English filters; do not silently ignore unsupported constraints.
 if(/(?:\b(?:salary|usd|above|below|at least|experience|years?|or)\b|[$€¥]|ប្រាក់ខែ|薪资|工资)/iu.test(query))return {intent:'unsupported'};
 let title=query,employmentType='',location='';
 const type=title.match(/(?:^| )(full-time|part-time|internship|contract|freelance)$/iu);
 if(type){employmentType=({'full-time':'Full-time','part-time':'Part-time',internship:'Internship',contract:'Contract',freelance:'Freelance'})[type[1].toLowerCase()];title=title.slice(0,type.index).trim();}
 const place=title.match(/^(.*?) in (Phnom Penh|Siem Reap|Battambang|Sen Sok|Chamkar Mon|Kandal|Sihanoukville)$/iu);
 if(place){title=place[1].trim();location=place[2];}
 else if(/\s+in\s+/iu.test(title))return {intent:'unsupported'};
 if(!title||!safeTitle.test(title))return unknown;
 return {intent:'search',query:title,...(location?{location}:{}),...(employmentType?{employmentType}:{})};
}
