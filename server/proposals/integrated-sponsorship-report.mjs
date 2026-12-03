// Server-only composition proposal. No hosted route or connection is configured.
// connect must provide a dedicated session-mode server database connection.
// verifyCredential must independently verify the token and session identity.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createSponsorshipSnapshotReader} from './sponsorship-snapshot-reader.mjs';
import {createSponsorshipReportHandler} from './sponsorship-reporting-http.mjs';
export function createIntegratedSponsorshipReport({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 const authorizeRequest=createAdministratorRequestAuthorizer({connect,verifyCredential,now});
 const readSnapshot=createSponsorshipSnapshotReader({enabled,connect,verifyCredential,now});
 const handler=createSponsorshipReportHandler({enabled,origin,authorizeRequest,readSnapshot});
 return async request=>{
  // Explicit route boundary; no caller-supplied query, actor or SQL.
  if(new URL(request.url).pathname!=='/business/sponsorship-report')
   return new Response(JSON.stringify({status:'not_found'}),{status:404,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  return handler(request);
 };
}
