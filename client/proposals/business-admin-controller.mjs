// Review interface controller. No hosted activation or direct DOM injection.
// The view must render text safely and call reset on logout/role changes.
const kinds=['services','audit','cancellations','overview','export'];
const directory=kind=>kind==='services'||kind==='audit'||kind==='cancellations';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const blank=()=>({status:'idle',records:[],nextCursor:null,filter:null});
export function createBusinessAdminController({enabled=false,request,getSession,render,download}={}){
 if([request,getSession,render,download].some(f=>typeof f!=='function'))throw Error('Trusted interface dependencies required');
 const state=new Map(),operations=new Map();
 let identity=null;
 const emit=(kind,value)=>{state.set(kind,value);render(kind,structuredClone(value));};
 function reset(){
  for(const operation of operations.values())operation.abort();
  operations.clear();identity=null;
  for(const kind of kinds)emit(kind,blank());
 }
 const same=()=>{const s=getSession();return active(s)&&identity?.owner===s.owner&&identity?.generation===s.generation;};
 function sync(){
  if(enabled!==true){reset();return false;}
  if(same())return true;
  reset();const s=getSession();
  if(!active(s))return false;
  identity={owner:s.owner,generation:s.generation};return true;
 }
 async function run(kind,filter,next=false){
  if(!kinds.includes(kind)||!sync())return false;
  const previous=state.get(kind)??blank();
  if(next&&(!directory(kind)||previous.status!=='ready'||!previous.nextCursor))return false;
  const selected=directory(kind)?structuredClone(next?previous.filter:(filter??{})):undefined;
  if(directory(kind)&&!next&&(!selected||typeof selected!=='object'||Array.isArray(selected)||Object.hasOwn(selected,'cursor')))throw Error('Invalid directory filter');
  const query=directory(kind)?{...selected,...(next?{cursor:previous.nextCursor}:{})}:undefined;
  operations.get(kind)?.abort();
  const operation=new AbortController();operations.set(kind,operation);
  const valid=()=>operations.get(kind)===operation&&!operation.signal.aborted&&same();
  emit(kind,{...blank(),status:'loading',filter:selected??null});
  try{
   const result=await request(kind,query,operation.signal);
   if(!valid()){if(!same())reset();return false;}
   if(directory(kind)){
    if(!Array.isArray(result?.records)||result.records.length>50||result.paymentActionsEnabled!==false)throw Error('Directory response invalid');
    emit(kind,{status:result.records.length?'ready':'empty',records:result.records,nextCursor:result.nextCursor??null,filter:selected});
   }else if(kind==='overview'){
    if(result?.paymentActionsEnabled!==false)throw Error('Overview invalid');
    emit(kind,{...blank(),status:'ready',overview:result});
   }else{
    if(result?.filename!=='pkaajobs-business-review.csv'||typeof result.content!=='string')throw Error('Export invalid');
    // Download is synchronous and only called while the original session is current.
    download(result.filename,result.content);
    emit(kind,{...blank(),status:'ready'});
   }
   return true;
  }catch{
   if(valid())emit(kind,{...blank(),status:'error',filter:selected??null});
   else if(!same())reset();
   return false;
  }finally{if(operations.get(kind)===operation)operations.delete(kind);}
 }
 return Object.freeze({load:(kind,filter)=>run(kind,filter),next:kind=>run(kind,undefined,true),reset,sync});
}
