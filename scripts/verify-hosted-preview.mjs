// Read-only hosted preview acceptance. Uses a separately trusted build manifest.
import assert from 'node:assert/strict';
import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
const types={'index.html':['text/html'],'manifest.webmanifest':['application/manifest+json','application/json'],'apple-touch-icon.png':['image/png'],'pkaajobs-app-icon.svg':['image/svg+xml'],'pkaajobs-maskable-icon.svg':['image/svg+xml']};
const max=20*1024*1024;
export async function verifyHostedPreview(origin,manifest,fetchImpl=fetch){
 const base=new URL(origin);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('Explicit HTTPS site origin required');
 if(manifest?.scope!=='development-preview-only'||!Array.isArray(manifest.files)||manifest.files.length!==Object.keys(types).length)throw Error('Invalid trusted manifest');
 const names=new Set();
 for(const entry of manifest.files){
  if(!entry||!Object.hasOwn(types,entry.name)||Object.hasOwn(entry,'route')||names.has(entry.name)||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||entry.bytes>max||typeof entry.sha256!=='string'||! /^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid manifest entry');
  names.add(entry.name);
 }
 const verified=[];
 // The root route must serve the exact same trusted HTML as /index.html.
 const rootEntry=manifest.files.find(x=>x.name==='index.html');
 let rootVerified=false;
 for(const {entry,route} of [...manifest.files.map(entry=>({entry,route:'/'+entry.name})),{entry:rootEntry,route:'/'}]){
  const url=new URL(route,base);
  const response=await fetchImpl(url.href,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
  const target=route;
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(response.status!==200||response.redirected||!response.body||response.url&&response.url!==url.href||!types[entry.name].includes(mime)){
   await response.body?.cancel();
   throw Error('Unexpected asset response or MIME: '+target);
  }
  const hash=createHash('sha256'),reader=response.body.getReader();let bytes=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>entry.bytes){await reader.cancel();throw Error('Asset size exceeded: '+entry.name);}hash.update(value);}
  }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
  if(bytes!==entry.bytes||hash.digest('hex')!==entry.sha256)throw Error('Asset integrity mismatch: '+target);
  if(route==='/')rootVerified=true;else verified.push({name:entry.name,bytes,mime});
 }
 return {origin:base.origin,scope:manifest.scope,verified,rootVerified,productionApproved:false,limitations:'Exact public asset bytes only; no private paths, authentication, security-header policy, hosting rollback or production approval verified.'};
}
async function selfTest(){
 const assets=Object.fromEntries(Object.keys(types).map(name=>[name,Buffer.from('fixture:'+name)]));
 const manifest={scope:'development-preview-only',files:Object.entries(assets).map(([name,b])=>({name,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}))};
 let mode='normal',calls=0;
 const mock=async(url,options)=>{
  calls++;assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  const pathname=new URL(url).pathname,name=pathname==='/'?'index.html':pathname.slice(1),bytes=assets[name];
  return new Response(mode==='tampered'||(mode==='root-stale'&&pathname==='/')?Buffer.alloc(bytes.length):mode==='oversize'?Buffer.concat([bytes,bytes]):bytes,{status:mode==='missing'||(mode==='root-missing'&&pathname==='/')?404:200,headers:{'content-type':mode==='mime'||(mode==='root-mime'&&pathname==='/')?'text/plain':types[name][0]}});
 };
 const origin='https://preview.example.invalid';
 const result=await verifyHostedPreview(origin,manifest,mock);assert.equal(result.verified.length,5);assert.equal(result.rootVerified,true);assert.equal(calls,6);assert.equal(result.productionApproved,false);
 for(const failure of ['tampered','oversize','missing','mime','root-stale','root-missing','root-mime']){mode=failure;await assert.rejects(()=>verifyHostedPreview(origin,manifest,mock));}
 mode='normal';const before=calls;
 for(const bad of ['http://preview.example.invalid','https://user@preview.example.invalid','https://preview.example.invalid/private','https://preview.example.invalid/?x=1'])await assert.rejects(()=>verifyHostedPreview(bad,manifest,mock));
 await assert.rejects(()=>verifyHostedPreview(origin,{...manifest,files:manifest.files.map((x,i)=>i===0?{...x,name:'../private.sql'}:x)},mock));await assert.rejects(()=>verifyHostedPreview(origin,{...manifest,files:manifest.files.map((x,i)=>i===0?{...x,route:'https://other.example.invalid/'}:x)},mock));assert.equal(calls,before);
 let cancelled=false;
 await assert.rejects(()=>verifyHostedPreview(origin,manifest,async()=>new Response(new ReadableStream({pull(){},cancel(){cancelled=true;}}),{status:403})));assert.equal(cancelled,true);
 console.log('PASS hosted preview verifier: trusted asset hashes, MIME, bounded reads, HTTPS origin, no redirects or credentials, and invalid path rejection');
}
if(process.argv[2]==='--self-test'&&process.argv.length===3)await selfTest();
else if(process.argv[2]==='--check'&&process.argv.length===5){
 const file=process.argv[4],info=lstatSync(file);
 if(!info.isFile()||info.isSymbolicLink()||info.size>65536)throw Error('Invalid trusted manifest file');
 try{console.log(JSON.stringify(await verifyHostedPreview(process.argv[3],JSON.parse(readFileSync(file,'utf8'))),null,2));}catch(e){console.error('Hosted preview verification failed: '+e.message);process.exitCode=1;}
}else throw Error('Usage: node scripts/verify-hosted-preview.mjs --self-test | --check <https-origin> <trusted-manifest>');
