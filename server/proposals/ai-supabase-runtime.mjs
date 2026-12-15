// Inactive server-only composition. No mounted route or hosted configuration.
import {createSupabaseCredentialVerifier} from './supabase-credential-verifier.mjs';
import {createVerifiedLocalAdvisory} from './ai-verified-runtime.mjs';
export function createSupabaseVerifiedLocalAdvisory({enabled=false,auth,issuer,connect,now=Date.now,deadlineMs=1000}={}){
 if(enabled!==true)return createVerifiedLocalAdvisory({enabled:false,now,deadlineMs});
 return createVerifiedLocalAdvisory({enabled,connect,now,deadlineMs,scopedIdentityLocks:true,verifyCredential:createSupabaseCredentialVerifier({auth,issuer,now})});
}
