// Aggregate-only CSV exports. Fixed schema, validated dates and numeric values.
import {projectQuotationTrends} from './business-quotation-trends-client.mjs';
import {compareQuotationTrends} from './business-quotation-trends-comparison.mjs';
const filter=r=>({startDate:r?.startDate,endDate:r?.endDate,period:r?.period});
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
const file=(kind,r,rows)=>Object.freeze({filename:'pkaajobs-quotation-'+kind+'-'+r.startDate+'-to-'+r.endDate+'.csv',content:csv(rows)});
export function exportQuotationTrendsCsv(report,requestedFilter){
 const r=projectQuotationTrends(report,requestedFilter);
 const rows=[['scope','quotation_creation_cohorts'],['timezone',r.timeZone],['period',r.period],['range_start_inclusive',r.startDate],['range_end_exclusive',r.endDate],['cancellation_status','current_status_not_historical_cancellation_events'],['sales_verified','false'],['revenue_verified','false'],['total_quotation_requests',r.requestCount],['distinct_requesting_companies_entire_range',r.distinctRequestingCompanies],[],['start_inclusive','end_exclusive','quotation_requests','paid_service_quotations','currently_cancelled','distinct_requesting_companies']];
 for(const b of r.buckets)rows.push([b.startDate,b.endDate,b.requests,b.paidRequests,b.currentlyCancelled,b.distinctRequestingCompanies]);
 return file('trends',r,rows);
}
export function exportQuotationComparisonCsv(current,previous,requestedFilter){
 const r=projectQuotationTrends(current,requestedFilter),c=compareQuotationTrends(r,previous);
 const rows=[['scope','adjacent_equal_duration_quotation_creation_cohorts'],['timezone',c.timeZone],['period',r.period],['current_start_inclusive',c.current.startDate],['current_end_exclusive',c.current.endDate],['previous_start_inclusive',c.previous.startDate],['previous_end_exclusive',c.previous.endDate],['days_per_range',c.days],['snapshot_note','separate_report_snapshots'],['cancellation_status','current_status_not_historical_cancellation_events'],['sales_verified','false'],['revenue_verified','false'],[],['metric','current_count','previous_count','absolute_change','percentage_change','baseline_status']];
 for(const m of c.metrics)rows.push([m.code,m.current,m.previous,m.change,m.changeBasisPoints===null?'':(m.changeBasisPoints/100).toFixed(2),m.changeBasisPoints===null?'zero_baseline':'available']);
 return file('comparison',r,rows);
}
