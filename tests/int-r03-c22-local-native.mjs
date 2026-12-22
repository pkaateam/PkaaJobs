// Derive from the pinned accepted native harness; C20's CI-only entrypoint remains intact.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {release} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildC20Native} from './int-r03-c20-native-auth-tracker.mjs';
import {authorizeRuntime} from './int-r03-c22-wsl-guard.mjs';
const root=new URL('../',import.meta.url),path='tests/ai-candidate-native-browser.mjs';
const ref='9ae7a04d6aabd4ab3829135739ec1f26d8613220';
const old="assert.equal(process.env.GITHUB_ACTIONS,'true');\nassert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');";
const replacement="import {authorizeRuntime} from './int-r03-c22-wsl-guard.mjs';\nimport {release} from 'node:os';\nimport {execFileSync} from 'node:child_process';\nauthorizeRuntime(process.env,execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),release(),process.env.PK_C22_DB_ID);";
export function buildLocalNative(source){
 const derived=buildC20Native(source);
 assert.equal(derived.split(old).length,2);
 return derived.replace(old,replacement);
}
export async function runLocalNative(args){
 authorizeRuntime(process.env,execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),release(),process.env.PK_C22_DB_ID);
 const source=readFileSync(new URL(path,root),'utf8');
 assert.equal(source,execFileSync('git',['show',ref+':'+path],{cwd:root,encoding:'utf8'}));
 const file=fileURLToPath(new URL('./.c22-native-'+randomUUID()+'.mjs',import.meta.url));
 try{
  writeFileSync(file,buildLocalNative(source),{mode:0o600,flag:'wx'});
  execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
  const {runNativeCandidateBrowser}=await import(pathToFileURL(file).href);
  await runNativeCandidateBrowser(args);
 }finally{rmSync(file,{force:true});}
}
