import {prepareFounderSummary} from './founder-summary-preview.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export async function previewFromBackend({env,sessionToken,fetchImpl=globalThis.fetch}){
 if(env?.PKAA_FOUNDER_PREVIEW!=='true')return {status:'disabled'};
 const origin=env.PKAA_SUPABASE_URL,key=env.PKAA_SUPABASE_PUBLISHABLE_KEY;
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin)||typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw Error('Invalid backend configuration');
 const request=async(path,token,method='GET')=>{
 const res=await fetchImpl(origin+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error('Backend request rejected');return res.json();
 };
 const verifySession=async token=>{
 const user=await request('/auth/v1/user',token);
 if(!uuid(user?.id)||!uuid(env.PKAA_FOUNDER_USER_ID)||user.id.toLowerCase()!==env.PKAA_FOUNDER_USER_ID.toLowerCase())throw Error('Unauthorized');
 const rows=await request('/rest/v1/user_roles?select=role&user_id=eq.'+user.id,token);
 if(!Array.isArray(rows)||rows.length>4||rows.some(r=>!['candidate','employer','admin','moderator'].includes(r?.role))||new Set(rows.map(r=>r.role)).size!==rows.length)throw Error('Invalid roles');
 if(!rows.some(r=>r.role==='admin')||await request('/rest/v1/rpc/founder_active_session',token,'POST')!==true)throw Error('Unauthorized');
 return {id:user.id,rolesVerified:true,roles:rows.map(r=>r.role)};
 };
 const result=await prepareFounderSummary({env,sessionToken,verifySession,loadOverview:token=>request('/rest/v1/rpc/admin_control_overview',token,'POST'),loadIncidentCount:async token=>{
 const d=await request('/rest/v1/rpc/admin_security_incident_summary',token,'POST');
 if(!d||!['total','open','investigating','resolved'].every(k=>Number.isSafeInteger(d[k])&&d[k]>=0)||d.open+d.investigating+d.resolved!==d.total)throw Error('Invalid incident summary');
 return d.open;
 }});
 const identity=await verifySession(sessionToken).catch(()=>null);
 if(!identity?.roles.includes('admin'))throw Error('Founder authorization required');
 return result;
}
