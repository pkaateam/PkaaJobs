// CAN-R07-C01 review-only. No transport, browser mount, migration or delivery.
const keys=['keyword','industry','location','experience','frequency','paused'];
const fields='id,user_id,'+keys.join(',');
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>uuid(s?.owner)&&s.verified===true&&s.role==='candidate'&&Number.isSafeInteger(s.generation)&&s.generation>=0;
function preferences(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error('Invalid alert preferences');
 for(const k of keys.slice(0,4)){const x=v[k];if(typeof x!=='string'||[...x].length>(k==='keyword'?120:100)||x.trim()!==x||/[\u0000-\u001f\u007f-\u009f]/u.test(x))throw Error('Invalid alert filter');}
 if(!['instant','daily','weekly'].includes(v.frequency)||typeof v.paused!=='boolean')throw Error('Invalid alert state');
 return Object.freeze(Object.fromEntries(keys.map(k=>[k,v[k]])));
}
function checked(r,owner){
 if(!r||!uuid(r.id)||r.user_id!==owner||Object.keys(r).length!==keys.length+2)throw Error('Invalid alert response');
 return Object.freeze({id:r.id,...preferences(Object.fromEntries(keys.map(k=>[k,r[k]])))});
}
const same=(a,b)=>keys.every(k=>a[k]===b[k]);
// A conservative local check mirrors the database's ASCII case-insensitive
// keyword/location uniqueness. The database remains authoritative for Unicode
// collation and concurrent changes. Pausing is not a distinct preference.
const asciiLower=value=>value.replace(/[A-Z]/g,c=>c.toLowerCase());
export const duplicateAlertPreference=(a,b)=>asciiLower(a.keyword)===asciiLower(b.keyword)&&a.industry===b.industry&&asciiLower(a.location)===asciiLower(b.location)&&a.experience===b.experience&&a.frequency===b.frequency;
export function createCandidateCloudAlerts({enabled=false,getSession,request,newId}={}){
 if([getSession,request,newId].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 let identity=null,revision=0,busy=false,loaded=false,rows=new Map();
 function sync(){
  const s=getSession(),key=enabled===true&&active(s)?s.owner+':'+s.generation:null;
  if(key!==identity){identity=key;revision++;busy=false;loaded=false;rows.clear();}
  return key?s:null;
 }
 function clear(){identity=null;revision++;busy=false;loaded=false;rows.clear();}
 function begin(){
  const s=sync();if(!s||busy)throw Error('Cloud alerts unavailable or busy');
  busy=true;const key=identity,rev=++revision;
  return {owner:s.owner,guard(){if(!sync()||identity!==key||revision!==rev)throw Error('Alert session changed');},finish(){if(identity===key&&revision===rev)busy=false;}};
 }
 function path(owner,extra={}){return '/rest/v1/candidate_job_alerts?'+new URLSearchParams({select:fields,user_id:'eq.'+owner,...extra});}
 async function list(){
  const op=begin();loaded=false;rows.clear();
  try{
   const result=await request(path(op.owner,{order:'id.asc',limit:'31'}),'GET');op.guard();
   if(!Array.isArray(result)||result.length>30)throw Error('Invalid alert list');
   const next=result.map(r=>checked(r,op.owner));
   if(new Set(next.map(r=>r.id)).size!==next.length)throw Error('Duplicate alert identity');
   rows=new Map(next.map(r=>[r.id,r]));loaded=true;return Object.freeze(next);
  }finally{op.finish();}
 }
 async function mutate(action,id,values,confirmed){
  const desired=action==='delete'?null:preferences(values);
  const op=begin();
  try{
   if(!loaded)throw Error('Refresh alerts first');
   if(action==='create'){
    if(rows.size>=30||desired.paused!==true)throw Error('New alerts must be paused and within quota');
    id=newId();if(!uuid(id)||rows.has(id))throw Error('Invalid alert identity');
   }else if(!uuid(id)||!rows.has(id)||confirmed!==true)throw Error('Confirmed visible alert required');
   if(desired&&[...rows.values()].some(row=>row.id!==id&&duplicateAlertPreference(row,desired)))throw Error('Duplicate alert preferences');
   const prior=rows.get(id),extra={id:'eq.'+id};
   // Equality filters on the last loaded snapshot prevent silent stale edits.
   if(prior)for(const k of keys)extra[k]='eq.'+String(prior[k]);
   const method=action==='create'?'POST':action==='delete'?'DELETE':'PATCH';
   const body=action==='create'?{id,user_id:op.owner,...desired}:action==='delete'?undefined:desired;
   // A write can commit even if its response is lost: never retry automatically.
   loaded=false;rows.clear();
   const result=await request(path(op.owner,action==='create'?{}:extra),method,body,'return=representation');op.guard();
   if(!Array.isArray(result)||result.length!==1)throw Error('Alert change not confirmed');
   const saved=checked(result[0],op.owner);
   if(saved.id!==id||!same(saved,action==='delete'?prior:desired))throw Error('Alert change not confirmed');
   return saved; // Explicit reload required before next mutation.
  }finally{op.finish();}
 }
 return Object.freeze({list,create:values=>mutate('create',null,values,true),update:(id,values,confirmed=false)=>mutate('update',id,values,confirmed),remove:(id,confirmed=false)=>mutate('delete',id,null,confirmed),clear});
}
