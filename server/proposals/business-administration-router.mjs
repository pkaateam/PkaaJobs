// Unified server-only business administration router. No hosted deployment.
// All routes disabled unless individually enabled AND the global gate is true.
// No checkout, payment status mutation, or entitlement activation route exists.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createBusinessDirectoryHandler} from './business-directory-http.mjs';
import {createFounderEntitlementReviewHandler} from './founder-entitlement-review-http.mjs';
import {createFounderSubscriptionReviewHandler} from './founder-subscription-review-http.mjs';
import {createFounderPublicationHandler} from './founder-publication-http.mjs';
import {createFounderPricingHandler} from './founder-pricing-http.mjs';
import {createServiceCancellationDirectory} from './service-cancellation-directory.mjs';
import {createServiceReviewDirectory} from './service-review-directory.mjs';
import {createFinancialAuditDirectory} from './financial-audit-directory.mjs';
import {createFinancialReviewHandler} from './financial-review-http.mjs';
import {createFounderSecurityIncidentHandler} from './founder-security-incident-http.mjs';
import {createFounderNotificationAnalyticsHandler} from './telegram-founder-notification-analytics-http.mjs';
import {createFounderNotificationHistoryHandler} from './telegram-founder-notification-history-http.mjs';
import {createBusinessPerformanceHandler} from './business-performance-http.mjs';
import {createExecutiveFinancialHandler} from './executive-financial-http.mjs';
import {createBusinessQuotationTrendsHandler} from './business-quotation-trends-http.mjs';
import {createIntegratedBusinessReview} from './integrated-business-review.mjs';
import {createIntegratedSponsorshipReport,createIntegratedSponsorshipPeriods} from './integrated-sponsorship-report.mjs';
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const routes=new Map([
 ['/business/sponsorship-report','sponsorship'],
 ['/business/sponsorship-report/day','sponsorshipPeriods'],
 ['/business/sponsorship-report/month','sponsorshipPeriods'],
 ['/business/sponsorship-report/year','sponsorshipPeriods'],
 ['/business-admin/performance','performance'],
 ['/business-admin/executive-financial-review','executiveFinancialReview'],
 ['/business-admin/notification-history','notificationHistory'],
 ['/business-admin/notification-analytics','notificationAnalytics'],
 ['/business-admin/security-incidents-summary','securityIncidentSummary'],
 ['/business-admin/quotation-trends','quotationTrends'],
 ['/business-review','overview'],
 ['/business-review/export','overview'],
 ['/business-review/decisions','decisions'],
 ['/business-review/history','history'],
 ['/business-admin/financial-audit','history'],
 ['/business-admin/service-requests','services'],
 ['/business-admin/service-cancellations','cancellations'],
 ['/business-admin/price-revisions','priceHistory'],
 ['/business-admin/price-record','priceRecord'],
 ['/business-admin/price-publication-history','publicationHistory'],
 ['/business-admin/price-publication-decision','publicationDecision'],
 ['/business-admin/entitlement-review-inspect','entitlementReviewInspect'],
 ['/business-admin/entitlement-review-decision','entitlementReviewDecision'],
 ['/business-admin/entitlement-review-history','entitlementReviewHistory'],
 ['/business-admin/service-lifecycle-review','serviceLifecycleReview'],
 ['/business-admin/subscription-review-history','subscriptionReviewHistory'],
 ['/business-admin/subscription-review-decision','subscriptionReviewDecision']
]);
export function createBusinessAdministrationRouter({enabled=false,features={},origin,connect,verifyCredential,loadReviewScope,loadEvidence,founderId,notificationHistory,securityIncidents,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!features||typeof features!=='object'||Array.isArray(features))throw Error('Trusted business configuration required');
 const handlers=new Map(),base={enabled:true,origin,connect,verifyCredential,now};
 const active=feature=>enabled===true&&Object.hasOwn(features,feature)&&features[feature]===true;
 if(active('sponsorship'))handlers.set('sponsorship',createIntegratedSponsorshipReport(base));
 if(active('sponsorshipPeriods'))handlers.set('sponsorshipPeriods',createIntegratedSponsorshipPeriods(base));
 if(active('performance'))handlers.set('performance',createBusinessPerformanceHandler(base));
 if(active('executiveFinancialReview'))handlers.set('executiveFinancialReview',createExecutiveFinancialHandler({...base,founderId}));
 if(active('notificationHistory'))handlers.set('notificationHistory',createFounderNotificationHistoryHandler({enabled:true,origin,founderId,authorizeRequest:createAdministratorRequestAuthorizer(base),authorizeFounder:notificationHistory?.authorizeFounder,loadPage:notificationHistory?.loadPage,historyConnect:notificationHistory?.connect,verifyCredential,now}));
 if(active('notificationAnalytics'))handlers.set('notificationAnalytics',createFounderNotificationAnalyticsHandler({enabled:true,origin,founderId,authorizeRequest:createAdministratorRequestAuthorizer(base),historyConnect:notificationHistory?.connect,verifyCredential,now}));
 if(active('securityIncidentSummary'))handlers.set('securityIncidentSummary',createFounderSecurityIncidentHandler({enabled:true,origin,founderId,authorizeRequest:createAdministratorRequestAuthorizer(base),incidentConnect:securityIncidents?.connect,verifyCredential,now}));
 if(active('quotationTrends'))handlers.set('quotationTrends',createBusinessQuotationTrendsHandler(base));
 if(active('overview'))handlers.set('overview',createIntegratedBusinessReview({...base,loadReviewScope}));
 if(active('decisions'))handlers.set('decisions',createFinancialReviewHandler({...base,loadEvidence}));
 if(active('entitlementReviewInspect')||active('entitlementReviewDecision')||active('entitlementReviewHistory')||active('serviceLifecycleReview')){
  const entitlement=createFounderEntitlementReviewHandler({...base,founderId,allowInspect:active('entitlementReviewInspect'),allowDecision:active('entitlementReviewDecision'),allowHistory:active('entitlementReviewHistory'),allowLifecycle:active('serviceLifecycleReview'),authorizeRequest:createAdministratorRequestAuthorizer(base)});
  if(active('entitlementReviewInspect'))handlers.set('entitlementReviewInspect',entitlement);
  if(active('entitlementReviewDecision'))handlers.set('entitlementReviewDecision',entitlement);
  if(active('entitlementReviewHistory'))handlers.set('entitlementReviewHistory',entitlement);
  if(active('serviceLifecycleReview'))handlers.set('serviceLifecycleReview',entitlement);
 }
 if(active('subscriptionReviewHistory')||active('subscriptionReviewDecision')){
  const subscription=createFounderSubscriptionReviewHandler({...base,founderId,allowRead:active('subscriptionReviewHistory'),allowDecision:active('subscriptionReviewDecision'),authorizeRequest:createAdministratorRequestAuthorizer(base)});
  if(active('subscriptionReviewHistory'))handlers.set('subscriptionReviewHistory',subscription);
  if(active('subscriptionReviewDecision'))handlers.set('subscriptionReviewDecision',subscription);
 }
 if(active('publicationHistory')||active('publicationDecision')){
  const publication=createFounderPublicationHandler({...base,founderId,allowRead:active('publicationHistory'),allowDecision:active('publicationDecision'),authorizeRequest:createAdministratorRequestAuthorizer(base)});
  if(active('publicationHistory'))handlers.set('publicationHistory',publication);
  if(active('publicationDecision'))handlers.set('publicationDecision',publication);
 }
 if(active('priceHistory')||active('priceRecord')){
  const pricing=createFounderPricingHandler({...base,founderId,allowRead:active('priceHistory'),allowRecord:active('priceRecord'),authorizeRequest:createAdministratorRequestAuthorizer(base)});
  if(active('priceHistory'))handlers.set('priceHistory',pricing);
  if(active('priceRecord'))handlers.set('priceRecord',pricing);
 }
 if(active('services')||active('history')||active('cancellations')){
  const directory=createBusinessDirectoryHandler({...base,authorizeRequest:createAdministratorRequestAuthorizer(base),listServiceRequests:createServiceReviewDirectory(base),listFinancialAudit:createFinancialAuditDirectory(base),listServiceCancellations:createServiceCancellationDirectory(base)});
  if(active('services'))handlers.set('services',directory);
  if(active('history'))handlers.set('history',directory);
  if(active('cancellations'))handlers.set('cancellations',directory);
 }
 return async request=>{
  const path=new URL(request.url).pathname;
  const feature=routes.get(path);
  if(!feature)return reply(404,{status:'not_found'});
  const handler=handlers.get(feature);
  if(!handler)return reply(503,{status:'unavailable'});
  // Canonicalize the history alias without changing headers or body.
  // Preserve query strings so the downstream validator can reject them.
  if(path==='/business-review/history'){
   const url=new URL(request.url);url.pathname='/business-admin/financial-audit';
   return handler(new Request(url,request));
  }
  return handler(request);
 };
}
