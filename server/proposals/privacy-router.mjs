// Server-only composition; no hosted registration, no deletion or data mutation routes.
// Uses owner-bound database adapters by default; hosted session verification remains required.
import {createPrivacyRequestHandler} from './privacy-request-http.mjs';
import {createPrivacyStatusHandler} from './privacy-request-status-http.mjs';
import {createProfileExportHandler} from './profile-export-http.mjs';
import {createUserPrivacyStore} from './user-privacy-store.mjs';
import {createIntegratedPrivacyAdmin} from './privacy-admin-http.mjs';
import {createFounderRetentionHandler} from './founder-retention-http.mjs';
const paths=new Map([['/privacy/requests','intake'],['/privacy/request-status','status'],['/privacy/profile-export','export'],['/privacy-admin/requests','admin'],['/privacy-admin/decisions','admin'],['/privacy-founder/retention-report','retention']]);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createPrivacyRouter({enabled=false,features={},origin,connect,verifyCredential,verifySession,admitRead,readOwnProfile,founderId,loadRetentionManifest,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!features||typeof features!=='object'||Array.isArray(features))throw Error('Trusted privacy configuration required');
 const active=key=>enabled===true&&Object.hasOwn(features,key)&&features[key]===true;
 const enabledRoutes=new Set(['intake','status','export','admin','retention'].filter(active));
 const base={enabled:true,origin,connect,verifyCredential,now};
 if((enabledRoutes.has('intake')||enabledRoutes.has('status')||enabledRoutes.has('export'))&&typeof verifySession!=='function')throw Error('Current session verifier required');
 if(admitRead!==undefined&&typeof admitRead!=='function'||readOwnProfile!==undefined&&typeof readOwnProfile!=='function')throw Error('Invalid privacy adapter');
 const store=enabledRoutes.has('intake')||enabledRoutes.has('status')||enabledRoutes.has('export')?createUserPrivacyStore(base):null;
 const readAdmission=admitRead??store?.admitRead,profileReader=readOwnProfile??store?.readOwnProfile;
 const intake=enabledRoutes.has('intake')?createPrivacyRequestHandler({enabled:true,origin,verifySession,submitReview:store.submitReview}):null;
 const admin=enabledRoutes.has('admin')?createIntegratedPrivacyAdmin(base):null;
 const retention=enabledRoutes.has('retention')?createFounderRetentionHandler({...base,founderId,loadManifest:loadRetentionManifest}):null;
 return async request=>{
  const url=new URL(request.url),feature=paths.get(url.pathname);
  if(!feature)return reply(404,{status:'not_found'});
  if(!enabledRoutes.has(feature))return reply(503,{status:'unavailable'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(feature==='intake')return intake(request);
  if(feature==='admin')return admin(request);
  if(feature==='retention')return retention(request);
  // Bind the read admission to this exact HTTP credential, never to a browser-provided owner.
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  const operation=feature==='status'?'privacy-status':'profile-export';
  const admit=async scope=>{
   if(!credential||credential.length>16384||scope?.operation!==operation)return false;
   return await readAdmission({credential,ownerId:scope.ownerId,sessionId:scope.sessionId,operation})===true;
  };
  const handler=feature==='status'?createPrivacyStatusHandler({enabled:true,origin,verifySession,admit,readStatus:store.readStatus}):createProfileExportHandler({enabled:true,origin,verifySession,admit,readOwnProfile:profileReader,now:()=>new Date(now())});
  return handler(request);
 };
}
