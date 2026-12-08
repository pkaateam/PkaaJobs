// Inactive server-only composition. No router registration or production credentials.
// Both endpoints share one verified credential-bound administrator admission.
// Reconciliation is observational; recovery always requires an explicit request.
import {createAccountAccessService} from './account-access-service.mjs';
import {createReconciliationService} from './account-access-reconciliation-service.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createAccountAccessHandler} from './account-access-http-handler.mjs';
import {createReconciliationHandler} from './account-access-reconciliation-http.mjs';
export function createAccountAccessRecoveryHandlers({enabled=false,origin,connect,verifyCredential,admin,authorizeBanOwnership,revokeSessions,now=Date.now}={}){
 if(typeof enabled!=='boolean')throw Error('Invalid recovery configuration');
 const authority={connect,verifyCredential,now};
 const authorizeRequest=createAdministratorRequestAuthorizer(authority);
 const execute=createAccountAccessService({...authority,admin,authorizeBanOwnership,revokeSessions});
 const readStatus=createReconciliationService(authority);
 const boundary={enabled,origin,authorizeRequest};
 return Object.freeze({mutation:createAccountAccessHandler({...boundary,execute}),reconciliation:createReconciliationHandler({...boundary,readStatus})});
}
