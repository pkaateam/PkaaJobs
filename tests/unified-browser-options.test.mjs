import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext,Script} from 'node:vm';
import {fixtureHtml} from './local-authenticated-browser.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const id='12345678-1234-4123-8123-123456789012';
for(const [role,options] of [['admin',{}],['candidate',{pkaaCvImport:true}],['candidate',{profileOverride:{profName:'Synthetic </script> candidate'}}]]){
 test('generated load handler initializes '+role+' '+Object.keys(options),()=>{
  const page=fixtureHtml(html,{key:'sb_publishable_fixture',identity:{id,role,email:'pkaajobs-admin-test-'+role+'-'+id+'@example.invalid',password:'x'.repeat(36)},report:'/result/'+id,...options});
  const script=page.split('<script>').find(s=>s.startsWith('window.addEventListener("load",async()=>{const fixture=')).split('</script>')[0];
  new Script(script);
  const init=script.slice(script.indexOf('const fixture='),script.indexOf('async function verifyPkaaCvImport'));
  const result=runInNewContext(init+';JSON.stringify([pkaaCvImport,profileOverride,profileFields.profName])',{sessionStorage:{getItem:()=>null}});
  assert.deepEqual(JSON.parse(result),[options.pkaaCvImport??false,options.profileOverride??null,options.profileOverride?.profName??'Synthetic browser candidate '+id.slice(-8)]);
 });
}
