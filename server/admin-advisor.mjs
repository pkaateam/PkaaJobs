// Pure advisory engine. No network, mutations, personal data or external AI provider.
export function administratorAdvice({identity,overview,incidents}={}){
 if(identity?.rolesVerified!==true||!Array.isArray(identity.roles)||!identity.roles.includes('admin'))throw Error('Administrator authorization required');
 const counts=[overview?.pending_verifications,overview?.vacancy_health?.pending,incidents?.open,incidents?.active_critical];
 if(counts.some(v=>!Number.isSafeInteger(v)||v<0))throw Error('Invalid advisory input');
 const [companies,vacancies,open,critical]=counts;
 const recommendations=[];
 if(critical)recommendations.push({code:'REVIEW_CRITICAL_INCIDENTS',priority:'high',count:critical});
 if(open)recommendations.push({code:'REVIEW_OPEN_INCIDENTS',priority:'high',count:open});
 if(companies)recommendations.push({code:'REVIEW_COMPANY_QUEUE',priority:'normal',count:companies});
 if(vacancies)recommendations.push({code:'REVIEW_VACANCY_QUEUE',priority:'normal',count:vacancies});
 return {mode:'rule-based-advisory',humanReviewRequired:true,recommendations};
}
