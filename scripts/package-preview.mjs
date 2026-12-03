// Development preview packaging only. No network, credentials, deployment or release activation.
import {readFileSync,writeFileSync,mkdirSync,lstatSync,readdirSync,realpathSync,rmSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const publicFiles=Object.freeze(['index.html','manifest.webmanifest','apple-touch-icon.png','pkaajobs-app-icon.svg','pkaajobs-maskable-icon.svg']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function packagePreview(source,destination){
 source=realpathSync(source);
 destination=resolve(destination);
 const parent=realpathSync(dirname(destination));
 destination=join(parent,destination.split(/[\\/]/).at(-1));
 if(destination===source||destination.startsWith(source+'/'))throw Error('Package destination must be outside source checkout');
 const assets=new Map(publicFiles.map(name=>{
  const file=join(source,name),info=lstatSync(file);
  if(!info.isFile()||info.isSymbolicLink()||info.size===0||info.size>20*1024*1024)throw Error('Invalid public asset: '+name);
  return [name,readFileSync(file)];
 }));
 const html=assets.get('index.html').toString('utf8');
 assert.match(html,/<meta name="robots" content="noindex">/);
 for(const flag of ['businessAdministrationReleased','sharedVacancyImportReleased','applicationMessagingReleased'])
  assert.match(html,new RegExp('const '+flag+'=false;'));
 const manifest=JSON.parse(assets.get('manifest.webmanifest'));
 assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
 assert.deepEqual(manifest.icons.map(x=>x.src).sort(),['./pkaajobs-app-icon.svg','./pkaajobs-maskable-icon.svg']);
 const entries=[...assets].map(([name,bytes])=>({name,bytes:bytes.length,sha256:digest(bytes)}));
 // Non-recursive mkdir rejects existing destinations; no stale files or overwrites.
 mkdirSync(destination,{mode:0o700});
 try{
  for(const [name,bytes] of assets)writeFileSync(join(destination,name),bytes,{flag:'wx'});
  assert.deepEqual(readdirSync(destination).sort(),[...publicFiles].sort());
  for(const entry of entries)assert.equal(digest(readFileSync(join(destination,entry.name))),entry.sha256);
 }catch(error){rmSync(destination,{recursive:true,force:true});throw error;}
 return {scope:'development-preview-only',files:entries};
}
if(process.argv[2]==='--self-test'){
 const temp=mkdtempSync(join(tmpdir(),'pkaa-preview-'));
 try{
  const target=join(temp,'public');const result=packagePreview(root,target);
  assert.equal(result.files.length,5);assert.throws(()=>packagePreview(root,target));
  assert.throws(()=>packagePreview(root,join(root,'unexpected-preview')));
  const synthetic=join(temp,'source');mkdirSync(synthetic);
  for(const name of publicFiles)writeFileSync(join(synthetic,name),readFileSync(join(root,name)));
  mkdirSync(join(synthetic,'database'));writeFileSync(join(synthetic,'database','private.sql'),'PRIVATE');
  const isolated=join(temp,'isolated');packagePreview(synthetic,isolated);
  assert.deepEqual(readdirSync(isolated).sort(),[...publicFiles].sort());
  const html=readFileSync(join(synthetic,'index.html'),'utf8');
  writeFileSync(join(synthetic,'index.html'),html.replace('const businessAdministrationReleased=false;','const businessAdministrationReleased=true;'));
  assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe')));
  writeFileSync(join(synthetic,'index.html'),html.replace('<meta name="robots" content="noindex">',''));
  assert.throws(()=>packagePreview(synthetic,join(temp,'unsafe-index')));
  console.log('PASS isolated preview package, public asset allowlist, SHA-256 integrity, no overwrites and release gates');
 }finally{rmSync(temp,{recursive:true,force:true});}
}else if(process.argv[2]==='--output'&&process.argv.length===4){
 console.log(JSON.stringify(packagePreview(root,process.argv[3]),null,2));
}else{throw Error('Usage: node scripts/package-preview.mjs --self-test | --output <new-directory-outside-checkout>');}
