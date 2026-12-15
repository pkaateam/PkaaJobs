// Offline draft governance assessment; no storage access, approvals or deletion.
const categories=Object.freeze(['auth-sessions','candidate-profiles-saved-jobs','applications-cv-documents','company-verification-documents','published-vacancies-public-assets','messages-notifications','audit-security-incidents','financial-records','privacy-requests-review-events','rate-limit-metadata','telegram-identity-delivery','backups-downstream-copies']);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const ref=v=>v===null||typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(v);
export function assessRetentionGovernance(manifest){
 if(!exact(manifest,['schema','version','status','retentionApproved','deletionEnabled','founderApprovalRef','legalReviewRef','categories'])||manifest.schema!=='pkaajobs-retention-governance-v1'||manifest.version!==1||manifest.status!=='draft'||manifest.retentionApproved!==false||manifest.deletionEnabled!==false||manifest.founderApprovalRef!==null||manifest.legalReviewRef!==null||!Array.isArray(manifest.categories)||manifest.categories.length!==categories.length)throw Error('Unapproved retention draft required');
 const seen=new Set(),results=[];
 for(const row of manifest.categories){
  if(!exact(row,['category','retentionDays','triggerRef','legalBasisRef','holdReviewRequired','disposition'])||!categories.includes(row.category)||seen.has(row.category)||row.holdReviewRequired!==true||row.disposition!=='manual-review-only'||!(row.retentionDays===null||Number.isSafeInteger(row.retentionDays)&&row.retentionDays>=1&&row.retentionDays<=36500)||!ref(row.triggerRef)||!ref(row.legalBasisRef))throw Error('Invalid retention category');
  seen.add(row.category);
  const gaps=[];
  if(row.retentionDays===null)gaps.push('retention-duration');
  if(row.triggerRef===null)gaps.push('retention-trigger');
  if(row.legalBasisRef===null)gaps.push('legal-basis-evidence');
  results.push({category:row.category,missing:gaps,holdReviewRequired:true,disposition:'manual-review-only'});
 }
 return {schema:'pkaajobs-retention-assessment-v1',categoryCount:results.length,completeDraftCategories:results.filter(r=>!r.missing.length).length,retentionApproved:false,deletionEnabled:false,releaseReady:false,requiredApprovals:['qualified-legal-review','founder-policy-approval','verified-hold-process','verified-dependency-and-backup-review'],categories:results.sort((a,b)=>a.category.localeCompare(b.category))};
}
export function retentionReviewDisposition(manifest,{holdStatus='unknown',dependencyStatus='unknown'}={}){
 const report=assessRetentionGovernance(manifest);
 if(!['unknown','active','none-confirmed'].includes(holdStatus)||!['unknown','unresolved','reviewed'].includes(dependencyStatus))throw Error('Invalid review status');
 return {allowed:false,deletionEnabled:false,retentionApproved:report.retentionApproved,reason:holdStatus==='active'?'legal-hold-active':holdStatus!=='none-confirmed'?'legal-hold-unverified':dependencyStatus!=='reviewed'?'dependencies-unverified':'policy-not-approved'};
}
