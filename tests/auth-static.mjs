import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const line=source.split('\n').find(x=>x.startsWith('const accountPage = '));
assert.ok(line,'Embedded account page exists');
const account=JSON.parse(line.slice('const accountPage = '.length).replace(/;$/,''));
const checks=[
['Foundation',source.includes('https://oqpnpmlhmkrdrncczjgp.supabase.co')],
['Login',source.includes('/auth/v1/token?grant_type=password')],
['Signup',source.includes('/auth/v1/signup')],
['Recovery',source.includes('/auth/v1/recover')],
['Reset',source.includes('/auth/v1/user')],
['CAPTCHA payload',source.includes('gotrue_meta_security')],
['No simulated CAPTCHA',!account.includes('Math.random')],
['Localization',account.includes('authTranslations')],
['Message source check',source.includes("event.source!==$('accountFrame').contentWindow")],
['Refresh',source.includes('grant_type=refresh_token')]
];
checks.push(...[["Session restoration","async function restoreSession()"],["Session removal","sessionStorage.removeItem(sessionKey)"],["Signup confirmation","body.password!==el('cloudSignupConfirm').value"],["Profile update allowlist","await persistAccountProfile({full_name:name,phone,location,bio,discipline,experience,education,employment_history,skills,qualifications,job_preferences});"],["Profile identity retained","currentUser={...currentUser,name:"],["Email locked","$('profEmail').readOnly=true"],["Role locked","$('profRole').disabled=true"],["Authentication response validation","!signedIn?.user?.id||!signedIn.access_token||!signedIn.refresh_token"],["Cloud translations","const cloudAuthTranslations="]].map(([name,anchor])=>[name,source.includes(anchor)]));
for(const [name,ok] of checks){assert.ok(ok,name);console.log('PASS '+name);}
for(const [name,html] of [['main',source],['account',account]]){
 let count=0;
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=|type\s*=\s*["'](?:application\/|text\/plain|module)/i.test(m[1]))continue;
  new Script(m[2],{filename:name+'-'+(++count)+'.js'});
 }
 assert.ok(count>0,name+' scripts found');
 console.log('PASS '+name+' inline JavaScript syntax ('+count+')');
}
console.log('Static checks only. Live authentication remains unverified.');

for(const id of ['profileCompleteness','prof_education','prof_employment_history','prof_skills','prof_qualifications','prof_job_preferences']){
  const label=source.match(new RegExp('<label for="'+id+'" data-profile-en="[^"]+" data-profile-km="[^"]+" data-profile-zh="[^"]+">'));
  assert.ok(label,'Missing three-language profile label: '+id);
}
assert.ok(source.includes('tr(label.dataset.profileEn,label.dataset.profileKm,label.dataset.profileZh)'));
console.log('PASS extended profile three-language labels and locale refresh');
