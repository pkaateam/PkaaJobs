import {createDisputeIdentitySnapshotLookup} from './dispute-identity-transaction.mjs';
import {createDisputeProviderAuth} from './dispute-provider-auth.mjs';
import {createTrustedDisputeHttpHandler} from './trusted-dispute-http.mjs';
// Server-only review composition; requires reviewed locked mutation SQL and isolated SDK/database clients.
export function createSupabaseDisputeHttpHandler({enabled=false,origin,authClient,checkout,loginName}={}){
 if(enabled!==true)return createTrustedDisputeHttpHandler();
 if(typeof authClient?.auth?.getClaims!=='function'||typeof authClient?.auth?.getUser!=='function'||typeof checkout!=='function')throw Error('Trusted provider configuration required');
 const verifyClaims=async token=>{
  const result=await authClient.auth.getClaims(token);
  return result?.error?null:result?.data?.claims;
 };
 // Advisory snapshots never acquire the account lock held by admission/persistence.
 // Both mutation functions must independently enforce locked, single-role authorization.
 const readLiveIdentity=createDisputeIdentitySnapshotLookup({enabled:true,checkout,loginName,verifyClaims});
 const provider=createDisputeProviderAuth({enabled:true,getClaims:token=>authClient.auth.getClaims(token),getUser:token=>authClient.auth.getUser(token),readLiveIdentity});
 return createTrustedDisputeHttpHandler({enabled:true,origin,checkout,loginName,...provider});
}
