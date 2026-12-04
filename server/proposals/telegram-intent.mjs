// Offline intent routing only; no model, network, execution or identity grants.
// Role must be supplied by the trusted bot handler after authentication.
const founder=new Map(Object.entries({
 '/start':'help','/help':'help','/status':'platform','platform status':'platform',
 '/development':'development','overall development':'development','github status':'development','ci status':'development',
 '/security':'security','security status':'security','/release':'release','release readiness':'release',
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
 return {intent:'search',query};
}
