import {createCommunicationAuthContext} from './communication-auth-context.mjs';
import {createDisputeStore} from './recruitment-dispute-store.mjs';
import {createDisputeIntake} from './recruitment-dispute-intake.mjs';
// Review-only composition. Admission and provider verification must be trusted
// server dependencies; no route, provider activation or production pool supplied.
export function createIntegratedDisputeIntake({enabled=false,verifyCredential,readRoles,admit,checkout,loginName}={}){
 if(enabled!==true)return async()=>({status:503,body:{status:'unavailable'}});
 if([verifyCredential,readRoles,admit,checkout].some(f=>typeof f!=='function'))throw Error('Trusted dispute configuration required');
 const auth=createCommunicationAuthContext({enabled:true,verifyCredential,readRoles});
 const verifySession=async credential=>{try{return await auth(credential);}catch{return null;}};
 const persist=createDisputeStore({enabled:true,checkout,verifySession,loginName});
 return createDisputeIntake({enabled:true,verifySession,admit,persist});
}
