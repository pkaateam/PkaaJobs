import {createDisputeProviderAuth} from './dispute-provider-auth.mjs';
import {createTrustedDisputeHttpHandler} from './trusted-dispute-http.mjs';
// Server-only review composition; caller supplies isolated SDK client and trusted live lookup.
export function createSupabaseDisputeHttpHandler({enabled=false,origin,authClient,readLiveIdentity,checkout,loginName}={}){
 if(enabled!==true)return createTrustedDisputeHttpHandler();
 if(typeof authClient?.auth?.getClaims!=='function'||typeof authClient?.auth?.getUser!=='function'||typeof readLiveIdentity!=='function')throw Error('Trusted provider configuration required');
 const provider=createDisputeProviderAuth({enabled:true,getClaims:token=>authClient.auth.getClaims(token),getUser:token=>authClient.auth.getUser(token),readLiveIdentity});
 return createTrustedDisputeHttpHandler({enabled:true,origin,checkout,loginName,...provider});
}
