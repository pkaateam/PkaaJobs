// UI-06/07 public read adapter proposal. Not mounted on a live endpoint.
const origin='https://oqpnpmlhmkrdrncczjgp.supabase.co';
const allowedFields='id,title,location,employment_type,status,expires_at,companies!inner(name,verification_status)';
const clean=(v,max=120)=>typeof v==='string'?Array.from(v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,' ').trim()).slice(0,max).join(''):'';
const fail=()=>Error('Public vacancies unavailable');
export function createTelegramPublicVacancyReader({enabled=false,publishableKey,fetchImpl,now=()=>Date.now()}={}){
 return async function readPublicJobs({query='',limit=5,location='',employmentType=''}={}){
  if(!enabled||typeof fetchImpl!=='function'||typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))throw fail();
  if(typeof query!=='string'||query.length>80||!Number.isSafeInteger(limit)||limit<1||limit>5)throw fail();
  const normalized=query.normalize('NFKC').trim().replace(/\s+/gu,' ');
  // Only safe literal title terms are admitted to the PostgREST filter grammar.
  if(normalized&&!/^[\p{L}\p{M}\p{N} -]+$/u.test(normalized))throw fail();
  if(typeof location!=='string'||(location&&!/^(Phnom Penh|Siem Reap|Battambang|Sen Sok|Chamkar Mon|Kandal|Sihanoukville)$/i.test(location)))throw fail();
  if(typeof employmentType!=='string'||(employmentType&&!['Full-time','Part-time','Internship','Contract','Freelance'].includes(employmentType)))throw fail();
  const stamp=now();if(!Number.isFinite(stamp))throw fail();
  const url=new URL('/rest/v1/jobs',origin);
  url.search=new URLSearchParams({select:allowedFields,status:'eq.approved','companies.verification_status':'eq.verified',company_id:'not.is.null',or:'(expires_at.is.null,expires_at.gt.'+new Date(stamp).toISOString()+')',order:'published_at.desc.nullslast,id.asc',limit:String(limit)});
  if(normalized)url.searchParams.set('title','ilike.*'+normalized+'*');
  if(location)url.searchParams.set('location','ilike.*'+location+'*');
  if(employmentType)url.searchParams.set('employment_type','eq.'+employmentType);
  try{
   const res=await fetchImpl(url.href,{method:'GET',headers:{apikey:publishableKey,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!res.ok||res.redirected)throw fail();
   const body=await res.text();if(Buffer.byteLength(body)>65536)throw fail();
   const rows=JSON.parse(body);if(!Array.isArray(rows)||rows.length>limit)throw fail();
   return rows.filter(r=>r?.status==='approved'&&r.companies?.verification_status==='verified'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.id||'')&&clean(r.title)&&(r.expires_at===null||(typeof r.expires_at==='string'&&Date.parse(r.expires_at)>stamp))&&(!location||(typeof r.location==='string'&&r.location.toLowerCase().includes(location.toLowerCase())))&&(!employmentType||r.employment_type===employmentType)&&(!normalized||r.title.normalize('NFKC').toLocaleLowerCase().includes(normalized.toLocaleLowerCase()))).map(r=>({id:r.id,title:clean(r.title),location:clean(r.location),employment_type:clean(r.employment_type),status:'approved',expires_at:r.expires_at,companies:{name:clean(r.companies.name),verification_status:'verified'}}));
  }catch{throw fail();}
 };
}
