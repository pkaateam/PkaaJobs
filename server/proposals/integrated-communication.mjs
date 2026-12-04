// Review-only composition root for all communication database adapters.
// No environment discovery, credentials, grants, route registration or deployment.
// The host must supply independently reviewed least-privilege participant and
// administrator connection factories, live credential/session verification and
// durable admission. Feature gates remain false unless expressly selected.
import {createCommunicationRouter} from './communication-router.mjs';
import {createCommunicationReadStore} from './communication-read-store.mjs';
import {createApplicationMessageTransaction} from './application-message-transaction.mjs';
import {createCommunicationModerationStore} from './communication-moderation-store.mjs';
import {guardCommunicationConnection} from './communication-connection-guard.mjs';
import {createCommunicationAuthContext} from './communication-auth-context.mjs';
const participant=['thread','submit','inbox','read','safety','receipt'];
const moderation=['moderationList','moderationEvidence','moderationResolve','moderationAudit'];
const keys=[...participant,...moderation];
export function createIntegratedCommunication({enabled=false,features={},origin,connectParticipant,connectModerator,verifyCredential,verifySession,readRoles,admit,now=Date.now}={}){
 if(typeof enabled!=='boolean'||!features||typeof features!=='object'||Array.isArray(features)||Object.keys(features).some(k=>!keys.includes(k)||typeof features[k]!=='boolean'))throw Error('Invalid communication release gates');
 const selected=Object.freeze(Object.fromEntries(keys.map(k=>[k,enabled===true&&Object.hasOwn(features,k)&&features[k]===true])));
 const participantActive=participant.some(k=>selected[k]),moderationActive=moderation.some(k=>selected[k]);
 if(!participantActive&&!moderationActive)return createCommunicationRouter({enabled:false,features:selected,origin});
 if(readRoles!==undefined&&verifySession!==undefined)throw Error('Select one trusted Auth context');
 const sessionVerifier=readRoles===undefined?verifySession:createCommunicationAuthContext({enabled:true,verifyCredential,readRoles,now});
 if([verifyCredential,sessionVerifier,admit,now].some(f=>typeof f!=='function'))throw Error('Trusted communication verification and admission required');
 if(participantActive&&typeof connectParticipant!=='function'||moderationActive&&typeof connectModerator!=='function')throw Error('Dedicated communication connection required');
 if(participantActive&&moderationActive&&connectParticipant===connectModerator)throw Error('Separate participant and moderation connection factories required');
 // Unified runtime always selects the scoped capability path. Legacy direct
 // queries remain only for the pre-cutover review adapter fixtures.
 const p={enabled:true,scopedLocks:true,connect:participantActive?guardCommunicationConnection(connectParticipant,'participant'):undefined,verifyCredential,now},m={enabled:true,scopedLocks:true,connect:moderationActive?guardCommunicationConnection(connectModerator,'moderator'):undefined,verifyCredential,now};
 const read=participant.some(k=>k!=='submit'&&selected[k])?createCommunicationReadStore(p):{};
 const submit=selected.submit?createApplicationMessageTransaction(p):undefined;
 const moderator=moderationActive?createCommunicationModerationStore(m):{};
 return createCommunicationRouter({enabled:true,features:selected,origin,verifySession:sessionVerifier,admit,...read,submit,...moderator});
}
