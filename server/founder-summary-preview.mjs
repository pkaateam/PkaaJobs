// Server-only preview boundary. Never sends Telegram messages.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export async function prepareFounderSummary({env,sessionToken,verifySession,loadOverview,loadIncidentCount}){
 if(env?.PKAA_FOUNDER_PREVIEW!=='true')return {status:'disabled'};
 const founder=env.PKAA_FOUNDER_USER_ID;
 if(!uuid(founder)||typeof sessionToken!=='string'||!sessionToken)throw Error('Founder authorization required');
 let identity;
 try{identity=await verifySession(sessionToken);}catch{throw Error('Founder authorization required');}
 if(!uuid(identity?.id)||identity.id.toLowerCase()!==founder.toLowerCase()||identity.rolesVerified!==true||!Array.isArray(identity.roles)||!identity.roles.includes('admin'))throw Error('Founder authorization required');
 let overview,incidents;
 try{[overview,incidents]=await Promise.all([loadOverview(sessionToken),loadIncidentCount(sessionToken)]);}catch{throw Error('Founder summary unavailable');}
 const metrics={pending_companies:overview?.pending_verifications,pending_vacancies:overview?.vacancy_health?.pending,security_incidents:incidents};
 if(Object.values(metrics).some(v=>!Number.isSafeInteger(v)||v<0))throw Error('Founder summary unavailable');
 return {status:'preview',metrics};
}
