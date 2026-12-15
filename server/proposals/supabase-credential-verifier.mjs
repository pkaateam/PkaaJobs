// Server-only credential verifier proposal. Inject a project-pinned Supabase
// Auth client configured without session persistence or automatic refresh.
// getClaims verifies signature; getUser checks the same token with Auth.
// Database transaction authorization must independently check the live session
// and administrator role. Never log or return the credential/user record.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
function createCredentialVerifier({auth,issuer,now=Date.now},issuerAllowed){
 if(typeof auth?.getClaims!=='function'||typeof auth?.getUser!=='function'||typeof issuer!=='string'||!issuerAllowed(issuer)||typeof now!=='function')throw Error('Trusted Auth configuration required');
 return async credential=>{
  if(typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))throw Error('Invalid credential');
  try{
   const verified=await auth.getClaims(credential);
   const c=verified?.data?.claims;
   const fresh=()=>Number.isSafeInteger(c?.exp)&&c.exp>now()/1000;
   if(verified?.error||!c||c.iss!==issuer||!(c.aud==='authenticated'||(Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]==='authenticated'))||c.role!=='authenticated'||c.is_anonymous!==false||!validId(c.sub)||!validId(c.session_id)||!fresh()||!Number.isSafeInteger(c.iat)||c.iat>now()/1000+30||c.iat>=c.exp)throw Error('Invalid claims');
   const result=await auth.getUser(credential);
   const u=result?.data?.user;
   if(result?.error||u?.id!==c.sub||u.is_anonymous!==false||u.role!=='authenticated'||!fresh())throw Error('Unconfirmed account');
   if(u.banned_until!=null&&(!Number.isFinite(Date.parse(u.banned_until))||Date.parse(u.banned_until)>now()))throw Error('Account unavailable');
   return Object.freeze({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,exp:c.exp});
  }catch{throw Error('Credential verification failed');}
 };
}

export function createSupabaseCredentialVerifier(options){
 return createCredentialVerifier(options,issuer=>/^https:\/\/[a-z0-9-]+\.supabase\.co\/auth\/v1$/.test(issuer));
}
export function createDisposableSupabaseCredentialVerifier(options){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.PK_AI_AUTH_OPT_IN!=='disposable-ai-auth-only')throw Error('Disposable Auth unavailable');
 return createCredentialVerifier(options,issuer=>issuer==='http://127.0.0.1:54321/auth/v1'||issuer==='http://localhost:54321/auth/v1');
}
