// Public-only composition. No Founder context, credentials, record reads,
// tool calls, external network or production mount. Admission is injected by
// the trusted host and must represent one committed, no-charge reservation.
import {createApprovedGuidanceGateway} from './ai-model-provider.mjs';
import {localGuidanceProvider} from './ai-local-guidance-model.mjs';
export function createPublicTelegramGuidance({enabled=false,provider=localGuidanceProvider,admitRequest,timeoutMs=1000}={}){
 const gateway=createApprovedGuidanceGateway({enabled,provider,admitRequest,timeoutMs});
 const present=async(request={})=>{
  try{
   if(!request||![Object.prototype,null].includes(Object.getPrototypeOf(request)))return {source:'unavailable',text:null};
   const scope=Object.getOwnPropertyDescriptor(request,'role');
   if(scope&&(!Object.hasOwn(scope,'value')||scope.value!=='user'))return {source:'unavailable',text:null};
   const intent=Object.getOwnPropertyDescriptor(request,'intent'),locale=Object.getOwnPropertyDescriptor(request,'locale');
   if(!intent||!Object.hasOwn(intent,'value')||(locale&&!Object.hasOwn(locale,'value')))return {source:'unavailable',text:null};
   // Other fields (message, token, record etc.) are never read or forwarded.
   return gateway.publicGuidance(intent.value,locale?locale.value:'en');
  }catch{return {source:'unavailable',text:null};}
 };
 Object.defineProperty(present,'getUsageSnapshot',{value:gateway.getUsageSnapshot});
 return Object.freeze(present);
}
