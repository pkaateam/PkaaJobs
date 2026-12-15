// Owner-bound privacy client, inactive until hosted acceptance. No deletion route.
const paths={export:'/privacy/profile-export',submit:'/privacy/requests',status:'/privacy/request-status'};
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const types=['account-erasure-review','data-access-review','data-correction-review'];
const states=['pending_review','under_review','closed'];
const fields={full_name:120,phone:40,location:120,bio:1000,discipline:70,experience:100,education:2000,employment_history:4000,skills:1000,qualifications:2000,job_preferences:2000};
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const valid=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAccount===true;
export function createUserPrivacyClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted privacy client configuration required');
 return async function request(kind,input,signal){
  if(enabled!==true||!Object.hasOwn(paths,kind))throw Error('Privacy operation unavailable');
  const initial=getSession();if(!valid(initial))throw Error('Verified account required');
  const {owner,generation}=initial;
  const guard=()=>{const s=getSession();if(signal?.aborted||!valid(s)||s.owner!==owner||s.generation!==generation)throw Error('Account changed');return s;};
  let data;
  if(kind==='export'){if(input!==undefined)throw Error('Unexpected export input');}
  else if(kind==='submit'){
   if(!input||Object.keys(input).sort().join(',')!=='confirmation,requestId,type'||!id(input.requestId)||!types.includes(input.type)||input.confirmation!==true)throw Error('Invalid request');
   data={requestId:input.requestId,type:input.type,confirmation:true};
  }else{
   if(!input||Object.keys(input).join(',')!=='requestId'||!id(input.requestId))throw Error('Invalid request');
   data={requestId:input.requestId};
  }
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+paths[kind],{method:'POST',headers:{Authorization:'Bearer '+token,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();if(!(kind==='submit'?[200,202]:[200]).includes(response.status)||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Privacy response unavailable');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const r=JSON.parse(raw);guard();
  if(kind==='submit'){
   if(r?.status!=='pending_review'||r.requestId!==data.requestId||r.type!==data.type||r.accountDeleted!==false)throw Error('Request unconfirmed');
   return {requestId:r.requestId,type:r.type,reviewState:'pending_review',accountDeleted:false};
  }
  if(kind==='status'){
   if(r?.status!=='ok'||r.requestId!==data.requestId||!types.includes(r.type)||!states.includes(r.reviewState)||!stamp(r.createdAt)||!stamp(r.updatedAt)||r.updatedAt<r.createdAt||r.scope!=='review-status-only')throw Error('Invalid status');
   return {requestId:r.requestId,type:r.type,reviewState:r.reviewState,createdAt:r.createdAt,updatedAt:r.updatedAt};
  }
  if(r?.status!=='ok'||r.schema!=='pkaajobs-profile-export-v1'||r.scope!=='selected-profile-fields-only'||!stamp(r.exportedAt)||!r.profile)throw Error('Invalid profile export');
  const profile={};for(const [key,max] of Object.entries(fields)){if(!Object.hasOwn(r.profile,key))throw Error('Incomplete export');const v=r.profile[key];if(v!==null&&(typeof v!=='string'||v.length>max))throw Error('Invalid profile field');profile[key]=v;}
  return {schema:r.schema,scope:r.scope,exportedAt:r.exportedAt,profile};
 };
}
