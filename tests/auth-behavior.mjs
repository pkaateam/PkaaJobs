import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const line=source.split('\n').find(x=>x.startsWith('const accountPage = '));
const account=JSON.parse(line.slice('const accountPage = '.length).replace(/;$/,''));
const start=account.indexOf('const authTranslations='),end=account.indexOf('function changeMode(next)');
assert.ok(start>=0&&end>start);
const label={dataset:{},textContent:'Password'};
const context={document:{documentElement:{},querySelectorAll:()=>[label]},mode:'signin',changeMode:()=>{}};
runInNewContext(account.slice(start,end),context);
for(const [locale,expected] of [['km','ពាក្យសម្ងាត់'],['zh-Hans','密码'],['en','Password'],['km','ពាក្យសម្ងាត់']]){
 context.setAuthLocale(locale);assert.equal(label.textContent,expected);
}
console.log('PASS repeated language switching');
const signup=source.match(/async function apiAfterSignup\(\)\{[^\n]+\}/)?.[0];
assert.ok(signup);
let password='short',confirm='short',calls=0;
const fields={cloudPassword:{value:''},cloudSignupConfirm:{get value(){return confirm},set value(v){confirm=v}}};
const sandbox={credentials:()=>({email:'test@example.invalid',password}),el:id=>fields[id],withCaptcha:fn=>fn({gotrue_meta_security:{captcha_token:'mock'}}),api:async()=>{calls++}};
runInNewContext(signup,sandbox);
await assert.rejects(sandbox.apiAfterSignup(),/at least 8/);
password='long-password';confirm='different';
await assert.rejects(sandbox.apiAfterSignup(),/must match/);
assert.equal(calls,0);
confirm=password;await sandbox.apiAfterSignup();assert.equal(calls,1);assert.equal(confirm,'');
console.log('PASS signup validation with mocked transport');
