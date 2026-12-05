// Founder-only historical quotation summaries, no delivery or commercial actions.
import {quotationTrendWindow} from './business-quotation-trends.mjs';
import {projectQuotationTrends} from '../../client/proposals/business-quotation-trends-client.mjs';
import {previousQuotationFilter} from '../../client/proposals/business-quotation-trends-comparison.mjs';
import {deriveQuotationStrategicInsights} from '../../client/proposals/business-quotation-trends-intelligence.mjs';
const DAY=86400000,OFFSET=7*3600000;
export function founderQuotationFilters(period,now){
 if(!['day','week','month','year'].includes(period)||!Number.isSafeInteger(now)||now<0||now>8640000000000000-OFFSET)throw Error('Invalid historical reporting clock');
 const d=new Date(now+OFFSET),y=d.getUTCFullYear(),m=d.getUTCMonth(),today=Date.UTC(y,m,d.getUTCDate());
 let start,end;
 if(period==='day'){end=today;start=end-DAY;}
 if(period==='week'){end=today-((d.getUTCDay()+6)%7)*DAY;start=end-7*DAY;}
 if(period==='month'){end=Date.UTC(y,m,1);start=Date.UTC(y,m-1,1);}
 if(period==='year'){end=Date.UTC(y,0,1);start=Date.UTC(y-1,0,1);}
 const current=Object.freeze({startDate:new Date(start).toISOString().slice(0,10),endDate:new Date(end).toISOString().slice(0,10),period});
 quotationTrendWindow(current);
 return Object.freeze({current,previous:previousQuotationFilter(current)});
}
const labels={
 en:{title:'PkaaJobs | Historical quotation intelligence',current:'Completed period (end exclusive)',previous:'Preceding equal-duration range',requests:'Quotation requests',paid:'Paid-service quotations',companies:'Requesting companies',cancelled:'Currently cancelled',growth:'Quotation activity change',zero:'Not applicable (zero baseline)',unavailable:'Comparison unavailable',review:'Manual review',interest:'Review paid-service quotation interest',risk:'Investigate current cancellation status',collect:'Collect more quotation evidence',note:'Cambodia time (UTC+7). Separate snapshots. Cancellation status is current, not historical cancellation events. Rule-based only; not sales or revenue.'},
 km:{title:'PkaaJobs | វិភាគប្រវត្តិសម្រង់តម្លៃ',current:'រយៈពេលបានបញ្ចប់ (មិនរាប់ថ្ងៃចុងក្រោយ)',previous:'រយៈពេលមុនស្មើគ្នា',requests:'សំណើសម្រង់តម្លៃ',paid:'សម្រង់តម្លៃសេវាបង់ប្រាក់',companies:'ក្រុមហ៊ុនដែលបានស្នើ',cancelled:'បានលុបចោលបច្ចុប្បន្ន',growth:'ការផ្លាស់ប្ដូរសម្រង់តម្លៃ',zero:'មិនអាចគណនាបាន (មូលដ្ឋានសូន្យ)',unavailable:'មិនអាចប្រៀបធៀបបាន',review:'ពិនិត្យដោយដៃ',interest:'ពិនិត្យចំណាប់អារម្មណ៍លើសេវាបង់ប្រាក់',risk:'ពិនិត្យស្ថានភាពលុបចោលបច្ចុប្បន្ន',collect:'ប្រមូលទិន្នន័យសម្រង់តម្លៃបន្ថែម',note:'ម៉ោងកម្ពុជា (UTC+7)។ របាយការណ៍ដាច់ដោយឡែក។ ស្ថានភាពលុបចោលបច្ចុប្បន្ន មិនមែនព្រឹត្តិការណ៍អតីតកាល។ ផ្អែកលើច្បាប់ មិនមែនការលក់ ឬចំណូល។'},
 zh:{title:'PkaaJobs | 历史报价分析',current:'已完成期间（不含结束日）',previous:'前一个等长期间',requests:'报价申请',paid:'付费服务报价',companies:'申请公司数',cancelled:'当前已取消',growth:'报价活动变化',zero:'不适用（基数为零）',unavailable:'对比不可用',review:'人工审核',interest:'审核付费服务报价意向',risk:'调查当前取消状态',collect:'收集更多报价证据',note:'柬埔寨时间（UTC+7）。独立快照。取消状态为当前状态，并非历史取消事件。仅规则分析，不代表销售或收入。'}
};
export function formatFounderQuotationSummary(snapshot,{filters,locale='en'}={}){
 if(snapshot?.complete!==true||!filters?.current||!filters?.previous)throw Error('Historical evidence unavailable');
 const current=projectQuotationTrends(snapshot.current,filters.current);
 const expected=previousQuotationFilter(filters.current);
 if(['startDate','endDate','period'].some(k=>filters.previous[k]!==expected[k]))throw Error('Invalid comparison range');
 const previous=snapshot.previous===null?null:projectQuotationTrends(snapshot.previous,expected);
 const data=deriveQuotationStrategicInsights(current,filters.current,previous);
 const l=Object.hasOwn(labels,locale)?labels[locale]:labels.en;
 const lines=[l.title,l.current+': '+current.startDate+' – '+current.endDate,l.requests+': '+current.requestCount,l.paid+': '+data.currentShares.paid.numerator,l.companies+': '+current.distinctRequestingCompanies,l.cancelled+': '+data.currentShares.cancelled.numerator];
 if(previous){
  const change=current.requestCount-previous.requestCount;
  const growth=previous.requestCount===0?l.zero:new Intl.NumberFormat(locale==='km'?'km':locale==='zh'?'zh':'en',{style:'percent',maximumFractionDigits:2,signDisplay:'exceptZero'}).format(change/previous.requestCount);
  lines.push(l.previous+': '+previous.startDate+' – '+previous.endDate,l.requests+': '+previous.requestCount+' → '+current.requestCount,l.growth+': '+growth);
 }else lines.push(l.unavailable);
 const advice={review_paid_service_interest:l.interest,investigate_current_cancellation_status:l.risk,collect_quotation_evidence:l.collect};
 for(const i of data.insights)if(Object.hasOwn(advice,i.code))lines.push(l.review+': '+advice[i.code]);
 lines.push(l.note);
 return lines.join('\n');
}
