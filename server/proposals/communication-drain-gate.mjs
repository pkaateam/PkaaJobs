// Review-only host lifecycle boundary. No route registration, distributed
// coordination or production activation. Create a fresh instance for each
// explicitly approved host lifecycle; a closed instance cannot reopen.
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createCommunicationDrainGate({enabled=false,handler}={}){
 if(typeof enabled!=='boolean'||typeof handler!=='function')throw Error('Trusted communication lifecycle required');
 let accepting=enabled,active=0;
 const waiters=new Set();
 function settle(){
  if(!accepting&&active===0){for(const resolve of waiters)resolve();waiters.clear();}
 }
 async function handle(request){
  if(!accepting)return unavailable();
  active++;
  try{return await handler(request);}
  finally{active--;settle();}
 }
 // Admission closes synchronously before awaiting admitted work. No abort,
 // retry or claim that a failed/uncertain transaction was rolled back.
 function close(){
  accepting=false;
  if(active===0)return Promise.resolve();
  return new Promise(resolve=>waiters.add(resolve));
 }
 function status(){return Object.freeze({accepting,inFlight:active,drained:!accepting&&active===0});}
 return Object.freeze({handle,close,status});
}
