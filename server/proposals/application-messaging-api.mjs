// Review-only composition. The host supplies trusted session, quota and
// participant-scoped read adapters. No public endpoint is registered here.
import {createApplicationMessageSubmitHandler} from './application-message-submit-http.mjs';
import {createApplicationMessageTransaction} from './application-message-transaction.mjs';
import {createApplicationThreadHandler} from './application-thread-http.mjs';

export function createApplicationMessagingApi({
  enabled=false, origin, verifySession, admit, readPage, connect, verifyCredential, now
}={}) {
  const error=status=>Response.json({status:status===404?'not_found':'unavailable'},
    {status,headers:{'Cache-Control':'no-store, private'}});
  if(enabled!==true) return async()=>error(503);
  const shared={enabled,origin,verifySession,admit};
  const submit=createApplicationMessageTransaction({enabled,connect,verifyCredential,now});
  const send=createApplicationMessageSubmitHandler({...shared,submit});
  const thread=createApplicationThreadHandler({...shared,readPage});
  return async request=>{
    switch(new URL(request.url).pathname){
      case '/communication/application-messages': return send(request);
      case '/communication/application-thread': return thread(request);
      default: return error(404);
    }
  };
}
