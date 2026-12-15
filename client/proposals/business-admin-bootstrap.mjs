// Composition root for the administrator review UI. Not enabled by default.
// Caller owns auth/locale lifecycle and must invoke sync on each change.
import {createBusinessAdminClient} from './business-admin-client.mjs';
import {mountBusinessAdminView} from './business-admin-view.mjs';
export function startBusinessAdmin({enabled=false,origin,document,getSession,ensureSession,getLocale,fetchImpl,saveFile}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 const request=createBusinessAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 return mountBusinessAdminView({enabled:true,document,request,getSession,getLocale,saveFile});
}
