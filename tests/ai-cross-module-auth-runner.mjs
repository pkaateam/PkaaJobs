// CI-only derivative of the accepted Auth fixture; never alters its historical source.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url);
const accepted='3288cd458cb54891327ff62a830b118be6407708';
const sourcePath='tests/ai-local-auth-acceptance.mjs';
export const extensions=Object.freeze([{"anchor":"import {runNativeMultilingualBrowser} from './ai-multilingual-native-browser.mjs';\n","addition":"import {runNativeCrossModuleBrowser} from './ai-cross-module-native-browser.mjs';\n"},{"anchor":" console.log('PASS native multilingual sessions removed and administrator quota unchanged');\n","addition":" phase='native integrated cross-module full-page browser';\n assert.equal(used(),3);\n await runNativeCrossModuleBrowser({key:status.ANON_KEY,first:candidate,second:employerFirst,candidate:second});\n phase='native integrated cross-module session and quota confirmation';\n for(const a of [candidate,employerFirst,second])assert.equal(sql(\"select count(*) from auth.sessions where user_id=\"+literal(a.id)+\"::uuid\"),'0');\n assert.equal(used(),3);\n console.log('PASS native cross-module sessions removed and actual administrator quota unchanged');\n"}].map(Object.freeze));
export function buildCrossModuleFixture(source){
 for(const {anchor,addition} of extensions){
  assert.equal(source.split(anchor).length,2,'Unexpected accepted fixture anchor');
  source=source.replace(anchor,()=>anchor+addition);
 }
 return source;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PK_AI_AUTH_OPT_IN,'disposable-ai-auth-only');
 assert.equal(process.env.PK_AI_CROSS_MODULE_OPT_IN,'disposable-cross-module-only');
 const [statusPath,container]=process.argv.slice(2);
 assert.ok(statusPath);assert.match(container,/^[a-f0-9]{12}$/);
 const source=readFileSync(new URL(sourcePath,root),'utf8');
 assert.equal(source,execFileSync('git',['show',accepted+':'+sourcePath],{cwd:root,encoding:'utf8'}));
 const generated=buildCrossModuleFixture(source);
 const file=fileURLToPath(new URL('./.ai-cross-module-'+randomUUID()+'.mjs',import.meta.url));
 try{
  writeFileSync(file,generated,{flag:'wx',mode:0o600});
  execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
  execFileSync(process.execPath,[file,statusPath,container],{stdio:'inherit'});
 }finally{rmSync(file,{force:true});}
}
