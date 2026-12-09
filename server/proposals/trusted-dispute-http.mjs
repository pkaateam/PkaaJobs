import {createCommunicationAuthContext} from './communication-auth-context.mjs';
import {createDisputeAdmission} from './recruitment-dispute-admission.mjs';
import {createDisputeHttpHandler} from './recruitment-dispute-http.mjs';
// Review-only entry point. No external admission override or live route registration.
export function createTrustedDisputeHttpHandler({enabled=false,origin,verifyCredential,readRoles,checkout,loginName}={}){
 if(enabled!==true)return createDisputeHttpHandler();
 if([verifyCredential,readRoles,checkout].some(f=>typeof f!=='function')||typeof loginName!=='string'||!/^pkaa_dispute_[a-z0-9_]+$/.test(loginName))throw Error('Trusted dispute configuration required');
 const auth=createCommunicationAuthContext({enabled:true,verifyCredential,readRoles});
 const verifySession=async credential=>{try{return await auth(credential);}catch{return null;}};
 const admit=createDisputeAdmission({enabled:true,checkout,verifySession,loginName,strictOutcomes:true});
 return createDisputeHttpHandler({enabled:true,origin,verifyCredential,readRoles,checkout,loginName,admit});
}
