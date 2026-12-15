// Browser-side review client, not enabled or imported by the hosted interface.
// Capture identity/generation before any async work. The caller must supply
// the current verified admin session and re-check it when rendering results.
const routes=Object.freeze({services:'/business-admin/service-requests',audit:'/business-admin/financial-audit',cancellations:'/business-admin/service-cancellations',overview:'/business-review',export:'/business-review/export'});
const isId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>isId(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
async function readBounded(response,maximum,guard){
 if(!response.body)throw Error('Business response unavailable');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{
  while(true){
   const {done,value}=await reader.read();guard();if(done)break;
   size+=value.byteLength;if(size>maximum)throw Error('Business response too large');
   text+=decoder.decode(value,{stream:true});
  }
  return text+decoder.decode();
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
export function createBusinessAdminClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted business client configuration required');
 return async function request(kind,filter,signal){
  if(enabled!==true)throw Error('Business review unavailable');
  if(!Object.hasOwn(routes,kind))throw Error('Unknown business review route');
  const start=getSession();
  if(!active(start))throw Error('Administrator session required');
  const owner=start.owner,generation=start.generation;
  const guard=()=>{
   const current=getSession();
   if(signal?.aborted||!active(current)||current.owner!==owner||current.generation!==generation)throw Error('Administrator session changed');
   return current;
  };
  const directory=kind==='services'||kind==='audit'||kind==='cancellations';
  if(!directory&&filter!==undefined)throw Error('Unexpected business filter');
  let body;
  if(directory&&filter!==undefined){
   if(!filter||typeof filter!=='object'||Array.isArray(filter))throw Error('Invalid business filter');
   body=JSON.stringify(filter);if(new TextEncoder().encode(body).length>4096)throw Error('Business filter too large');
  }
  await ensureSession();const current=guard();
  const token=current.accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Administrator credential unavailable');
  const response=await fetchImpl(origin+routes[kind],{method:'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();
  if(response.status!==200)throw Error('Business review request failed');
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(kind==='export'){
   if(mime!=='text/csv'||response.headers.get('content-disposition')!=='attachment; filename="pkaajobs-business-review.csv"')throw Error('Unexpected report format');
   const content=await readBounded(response,65536,guard);guard();
   if(!content.startsWith('section,currency,metric,count,recorded_amount\r\n'))throw Error('Unexpected report schema');
   return {filename:'pkaajobs-business-review.csv',content};
  }
  if(mime!=='application/json')throw Error('Unexpected business response');
  const result=JSON.parse(await readBounded(response,262144,guard));guard();
  if(result?.status!=='ok')throw Error('Business review unavailable');
  if(directory){
   if(!Array.isArray(result.page?.records)||result.page.records.length>50||result.page.paymentActionsEnabled!==false)throw Error('Invalid directory response');
   return result.page;
  }
  if(result.review?.paymentActionsEnabled!==false)throw Error('Invalid review response');
  return result.review;
 };
}
